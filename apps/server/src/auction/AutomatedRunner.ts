import crypto from "node:crypto";
import type { Server as SocketIOServer } from "socket.io";
import { SOCKET_EVENTS } from "@auction-arena/shared";
import { decideBotBid } from "@auction-arena/auction-engine";
import type { AuctionManager } from "./AuctionManager.js";

/**
 * Drives automated lot expiry settlement and optional simulated bot bidders
 * for LIVE auctions running in AUTOMATED mode.
 */
export class AutomatedAuctionRunner {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private backoffUntilMs = 0;

  constructor(
    private readonly manager: AuctionManager,
    private readonly io: SocketIOServer
  ) {}

  start(intervalMs = 1000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tickAll();
    }, intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tickAll(nowUtc: Date = new Date()): Promise<void> {
    if (this.running || nowUtc.getTime() < this.backoffUntilMs) return;
    this.running = true;
    try {
      const auctionIds = await this.manager.listActiveAutomatedAuctionIds();
      for (const auctionId of auctionIds) {
        await this.tickAuction(auctionId, nowUtc);
      }
      this.backoffUntilMs = 0;
    } catch (error) {
      this.backoffUntilMs = nowUtc.getTime() + 15_000;
      console.warn(
        "AutomatedAuctionRunner tick skipped (backing off 15s):",
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      this.running = false;
    }
  }

  async tickAuction(auctionId: string, nowUtc: Date = new Date()): Promise<void> {
    const settled = await this.manager.settleExpiredLot(auctionId, nowUtc);
    if (settled) {
      const eventName =
        settled.event.eventType === "LOT_SOLD"
          ? SOCKET_EVENTS.LOT_SOLD
          : settled.event.eventType === "LOT_STARTED"
            ? SOCKET_EVENTS.LOT_STARTED
            : SOCKET_EVENTS.LOT_UNSOLD;
      this.io.to(`room:${settled.snapshot.roomCode}`).emit(eventName, settled);
      if (settled.snapshot.status === "COMPLETED") {
        this.io
          .to(`room:${settled.snapshot.roomCode}`)
          .emit(SOCKET_EVENTS.AUCTION_COMPLETED, settled);
      }
      return;
    }

    const sync = await this.manager.getSyncState(auctionId, 0);
    if (!sync || sync.snapshot.status !== "LIVE" || !sync.snapshot.currentLot) {
      return;
    }
    const { snapshot } = sync;
    if (snapshot.mode !== "AUTOMATED" || !snapshot.rules.enableBotBidders) {
      return;
    }

    const botConfigs = await this.manager.getBotConfigs(auctionId);
    const configByTeam = new Map(botConfigs.map((c) => [c.teamId, c.maxValuationMultiplier]));

    for (const team of snapshot.teams) {
      if (!team.isBot || !snapshot.currentLot) continue;
      const mult = configByTeam.get(team.teamId) ?? 2.5;
      const maxValuation = Math.round(snapshot.currentLot.basePrice * mult);
      const bidAmount = decideBotBid(
        team,
        snapshot.currentLot,
        snapshot.rules,
        maxValuation,
        nowUtc
      );
      if (bidAmount === null) continue;

      const outcome = await this.manager.placeBid(
        `bot:${team.teamId}`,
        {
          auctionId,
          auctionPlayerId: snapshot.currentLot.auctionPlayerId,
          teamId: team.teamId,
          amount: bidAmount,
          clientRequestId: `bot-${snapshot.eventSequence}-${crypto.randomUUID()}`,
        },
        nowUtc
      );
      if (outcome.accepted && !outcome.duplicate) {
        this.io.to(`room:${outcome.snapshot.roomCode}`).emit(SOCKET_EVENTS.BID_ACCEPTED, {
          event: outcome.event,
          snapshot: outcome.snapshot,
        });
        break;
      }
    }
  }
}
