import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server as SocketIOServer } from "socket.io";
import type { AuthoritativeAuctionSnapshot } from "@auction-arena/shared";
import { AuctionManager, InMemoryAuctionStore } from "../src/auction/AuctionManager.js";
import { AutomatedAuctionRunner } from "../src/auction/AutomatedRunner.js";

describe("AutomatedAuctionRunner", () => {
  it("places valid bot bids in AUTOMATED mode and broadcasts to room", async () => {
    const store = new InMemoryAuctionStore();
    const manager = new AuctionManager(store);

    const emitted: Array<{ room: string; event: string }> = [];
    const fakeIo = {
      to: (room: string) => ({
        emit: (event: string) => {
          emitted.push({ room, event });
        },
      }),
    } as unknown as SocketIOServer;

    const runner = new AutomatedAuctionRunner(manager, fakeIo);
    const auctionId = "99999999-9999-4999-8999-999999999999";
    const lotId = "88888888-8888-4888-8888-888888888888";
    const botTeamId = "77777777-7777-4777-8777-777777777777";

    const snapshot: AuthoritativeAuctionSnapshot = {
      auctionId,
      roomCode: "BOT123",
      name: "Automated Bot Test",
      mode: "AUTOMATED",
      status: "LIVE",
      eventSequence: 0,
      serverTimeUtc: "2026-11-26T12:00:00.000Z",
      rules: {
        startingPurse: 1000,
        minSquadSize: 2,
        maxSquadSize: 4,
        roleQuotas: { BATTER: { min: 0, max: 3 } },
        defaultBasePrice: 50,
        bidIncrementRules: { type: "FIXED", amount: 10 },
        minReservePerEmptySlot: 50,
        timerSeconds: 30,
        antiSnipeExtendSeconds: 10,
        antiSnipeWindowSeconds: 10,
        allowSpectators: true,
        preventInvalidRoleBids: true,
        enableBotBidders: true,
      },
      currentLot: {
        auctionPlayerId: lotId,
        playerId: "66666666-6666-4666-8666-666666666666",
        playerName: "Virat Kohli",
        primaryRole: "BATTER",
        basePrice: 100,
        status: "ACTIVE",
        currentHighestBid: null,
        highestBidderTeamId: null,
        lotEndsAtUtc: "2026-11-26T12:00:30.000Z",
      },
      teams: [
        {
          teamId: botTeamId,
          name: "Arena Bot XI",
          ownerUserId: null,
          isBot: true,
          remainingPurse: 1000,
          squadCount: 0,
          roleCounts: {},
        },
      ],
    };

    await manager.seedAuction(snapshot);
    await runner.tickAll(new Date("2026-11-26T12:00:10.000Z"));

    const sync = await manager.getSyncState(auctionId, 0);
    assert.ok(sync);
    assert.equal(sync.snapshot.currentLot?.currentHighestBid, 100);
    assert.equal(sync.snapshot.currentLot?.highestBidderTeamId, botTeamId);
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0].room, "room:BOT123");
    assert.equal(emitted[0].event, "auction:bid_accepted");
  });
});
