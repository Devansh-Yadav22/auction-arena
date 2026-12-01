import crypto from "node:crypto";
import {
  type AuctionResultsSummary,
  type AuthoritativeAuctionSnapshot,
  type BidRejectionCode,
  type CreateAuctionRequest,
  type CreateRoomRequest,
  type HostControlAction,
  type JoinRoomRequest,
  type PlaceBidPayload,
  type RoomMemberRole,
  type ScoringWeights,
} from "@auction-arena/shared";
import {
  computeAuctionResults,
  validateBid,
  type ResultsComputationInput,
} from "@auction-arena/auction-engine";

export interface GuestRoomSession {
  roomId: string;
  roomCode: string;
  roomName: string;
  userId: string;
  displayName: string;
  guestToken: string;
  role: RoomMemberRole;
}

export interface PersistedEventRecord {
  sequenceNumber: number;
  eventType: string;
  payload: Record<string, unknown>;
  createdAtUtc: string;
}

export interface LotSettlementRecord {
  auctionId: string;
  auctionPlayerId: string;
  soldToTeamId: string | null;
  finalPrice: number | null;
  reason?: string;
  nextLotId: string | null;
  nextLotEndsAtUtc: Date | null;
  nextAuctionStatus: "LIVE" | "COMPLETED";
  event: PersistedEventRecord;
}

export interface RoomDetailsView {
  roomId: string;
  roomCode: string;
  roomName: string;
  members: Array<{
    userId: string;
    displayName: string;
    role: RoomMemberRole;
  }>;
  auctions: Array<{
    auctionId: string;
    name: string;
    mode: string;
    status: string;
    formatCode: string;
  }>;
}

export interface BotTeamValuationConfig {
  teamId: string;
  maxValuationMultiplier: number;
}

export type PlaceBidOutcome =
  | {
      accepted: true;
      duplicate: boolean;
      event: PersistedEventRecord;
      snapshot: AuthoritativeAuctionSnapshot;
    }
  | {
      accepted: false;
      reasonCode: BidRejectionCode | "ROOM_OR_AUCTION_NOT_FOUND" | "TEAM_NOT_FOUND";
      message: string;
    };

export type ControlAuctionOutcome = {
  event: PersistedEventRecord;
  snapshot: AuthoritativeAuctionSnapshot;
};

export interface AuctionStore {
  createRoom(req: CreateRoomRequest): Promise<GuestRoomSession>;
  joinRoom(req: JoinRoomRequest): Promise<GuestRoomSession>;
  getRoomDetails?(roomCode: string): Promise<RoomDetailsView | null>;
  getMemberRole(roomCode: string, userId: string): Promise<RoomMemberRole | null>;
  getAuctionSnapshot(auctionId: string): Promise<AuthoritativeAuctionSnapshot | null>;
  getEventsSince(auctionId: string, afterSequence: number): Promise<PersistedEventRecord[]>;
  saveAuctionSnapshot(snapshot: AuthoritativeAuctionSnapshot): Promise<void>;
  hasBidRequest(auctionPlayerId: string, clientRequestId: string): Promise<PersistedEventRecord | null>;
  recordBidAccepted(
    auctionPlayerId: string,
    clientRequestId: string,
    event: PersistedEventRecord,
    snapshot: AuthoritativeAuctionSnapshot,
    meta?: { teamId: string; userId: string; amount: number }
  ): Promise<void>;
  createAuctionFromPool?(req: CreateAuctionRequest): Promise<AuthoritativeAuctionSnapshot>;
  getNextPendingLot?(auctionId: string): Promise<{ lotId: string } | null>;
  activateFirstLot?(
    auctionId: string,
    lotEndsAtUtc: Date,
    event: PersistedEventRecord
  ): Promise<void>;
  updateAuctionStatus?(
    auctionId: string,
    status: "LIVE" | "PAUSED",
    lotEndsAtUtc: Date | null,
    event: PersistedEventRecord
  ): Promise<void>;
  settleLotAtomically?(input: LotSettlementRecord): Promise<void>;
  activateUnsoldReauctionIfNeeded?(
    auctionId: string,
    timerSeconds: number,
    nowUtc: Date
  ): Promise<{ event: PersistedEventRecord; count: number } | null>;
  endAuctionAtomically?(
    auctionId: string,
    activeLotId: string | null,
    event: PersistedEventRecord
  ): Promise<void>;
  getBotConfigs?(auctionId: string): Promise<BotTeamValuationConfig[]>;
  listActiveAutomatedAuctionIds?(): Promise<string[]>;
  getAuctionResultsInput?(auctionId: string): Promise<ResultsComputationInput | null>;
}

function generateRoomCode(): string {
  return crypto.randomBytes(3).toString("hex").toUpperCase();
}

/**
 * In-memory authoritative store used for unit testing and fallback without DB.
 */
export class InMemoryAuctionStore implements AuctionStore {
  private readonly roomsByCode = new Map<
    string,
    {
      roomId: string;
      roomCode: string;
      roomName: string;
      membersByUserId: Map<string, GuestRoomSession>;
      userByGuestToken: Map<string, string>;
    }
  >();

  private readonly auctions = new Map<string, AuthoritativeAuctionSnapshot>();
  private readonly eventsByAuction = new Map<string, PersistedEventRecord[]>();
  private readonly idempotencyMap = new Map<string, PersistedEventRecord>();

  async createRoom(req: CreateRoomRequest): Promise<GuestRoomSession> {
    const roomId = crypto.randomUUID();
    const roomCode = generateRoomCode();
    const userId = crypto.randomUUID();
    const guestToken = crypto.randomUUID();

    const session: GuestRoomSession = {
      roomId,
      roomCode,
      roomName: req.roomName,
      userId,
      displayName: req.hostDisplayName,
      guestToken,
      role: "HOST",
    };

    this.roomsByCode.set(roomCode, {
      roomId,
      roomCode,
      roomName: req.roomName,
      membersByUserId: new Map([[userId, session]]),
      userByGuestToken: new Map([[guestToken, userId]]),
    });

    return session;
  }

  async joinRoom(req: JoinRoomRequest): Promise<GuestRoomSession> {
    const normalizedCode = req.roomCode.toUpperCase();
    const room = this.roomsByCode.get(normalizedCode);
    if (!room) {
      throw new Error(`Room '${normalizedCode}' not found.`);
    }

    if (req.guestToken) {
      const existingUserId = room.userByGuestToken.get(req.guestToken);
      if (existingUserId) {
        const existing = room.membersByUserId.get(existingUserId);
        if (existing) {
          return existing;
        }
      }
    }

    const userId = crypto.randomUUID();
    const guestToken = req.guestToken ?? crypto.randomUUID();
    const session: GuestRoomSession = {
      roomId: room.roomId,
      roomCode: room.roomCode,
      roomName: room.roomName,
      userId,
      displayName: req.displayName,
      guestToken,
      role: req.asSpectator ? "SPECTATOR" : "PARTICIPANT",
    };

    room.membersByUserId.set(userId, session);
    room.userByGuestToken.set(guestToken, userId);
    return session;
  }

  async getRoomDetails(roomCode: string): Promise<RoomDetailsView | null> {
    const room = this.roomsByCode.get(roomCode.toUpperCase());
    if (!room) return null;
    const auctions = [...this.auctions.values()]
      .filter((a) => a.roomCode === room.roomCode)
      .map((a) => ({
        auctionId: a.auctionId,
        name: a.name,
        mode: a.mode,
        status: a.status,
        formatCode: "TEST",
      }));

    return {
      roomId: room.roomId,
      roomCode: room.roomCode,
      roomName: room.roomName,
      members: [...room.membersByUserId.values()].map((m) => ({
        userId: m.userId,
        displayName: m.displayName,
        role: m.role,
      })),
      auctions,
    };
  }

  async getMemberRole(roomCode: string, userId: string): Promise<RoomMemberRole | null> {
    const room = this.roomsByCode.get(roomCode.toUpperCase());
    return room?.membersByUserId.get(userId)?.role ?? null;
  }

  async getAuctionSnapshot(auctionId: string): Promise<AuthoritativeAuctionSnapshot | null> {
    const snap = this.auctions.get(auctionId);
    return snap ? structuredClone(snap) : null;
  }

  async getEventsSince(auctionId: string, afterSequence: number): Promise<PersistedEventRecord[]> {
    const events = this.eventsByAuction.get(auctionId) ?? [];
    return events.filter((ev) => ev.sequenceNumber > afterSequence);
  }

  async saveAuctionSnapshot(snapshot: AuthoritativeAuctionSnapshot): Promise<void> {
    this.auctions.set(snapshot.auctionId, structuredClone(snapshot));
  }

  async hasBidRequest(
    auctionPlayerId: string,
    clientRequestId: string
  ): Promise<PersistedEventRecord | null> {
    return this.idempotencyMap.get(`${auctionPlayerId}:${clientRequestId}`) ?? null;
  }

  async recordBidAccepted(
    auctionPlayerId: string,
    clientRequestId: string,
    event: PersistedEventRecord,
    snapshot: AuthoritativeAuctionSnapshot
  ): Promise<void> {
    this.idempotencyMap.set(`${auctionPlayerId}:${clientRequestId}`, event);
    const events = this.eventsByAuction.get(snapshot.auctionId) ?? [];
    events.push(event);
    this.eventsByAuction.set(snapshot.auctionId, events);
    this.auctions.set(snapshot.auctionId, structuredClone(snapshot));
  }

  async listActiveAutomatedAuctionIds(): Promise<string[]> {
    return [...this.auctions.values()]
      .filter((a) => a.mode === "AUTOMATED" && a.status === "LIVE")
      .map((a) => a.auctionId);
  }
}

/**
 * Coordinates serialized, authoritative auction mutations per auctionId.
 */
export class AuctionManager {
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(private readonly store: AuctionStore) {}

  private withAuctionLock<T>(auctionId: string, work: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(auctionId) ?? Promise.resolve();
    const next = previous.then(work, work);
    const tail = next.then(
      () => undefined,
      () => undefined
    );
    this.locks.set(auctionId, tail);
    return next;
  }

  async createRoom(req: CreateRoomRequest): Promise<GuestRoomSession> {
    return this.store.createRoom(req);
  }

  async joinRoom(req: JoinRoomRequest): Promise<GuestRoomSession> {
    return this.store.joinRoom(req);
  }

  async getRoomDetails(roomCode: string): Promise<RoomDetailsView | null> {
    return this.store.getRoomDetails ? this.store.getRoomDetails(roomCode) : null;
  }

  async createAuctionFromPool(req: CreateAuctionRequest): Promise<AuthoritativeAuctionSnapshot> {
    if (!this.store.createAuctionFromPool) {
      throw new Error("Configured store does not support pool-backed auction creation.");
    }
    return this.store.createAuctionFromPool(req);
  }

  async seedAuction(snapshot: AuthoritativeAuctionSnapshot): Promise<void> {
    await this.store.saveAuctionSnapshot(snapshot);
  }

  async getSyncState(auctionId: string, lastSequence = 0) {
    const snapshot = await this.store.getAuctionSnapshot(auctionId);
    if (!snapshot) {
      return null;
    }
    const missedEvents = await this.store.getEventsSince(auctionId, lastSequence);
    return {
      snapshot: { ...snapshot, serverTimeUtc: new Date().toISOString() },
      missedEvents,
    };
  }

  async getBotConfigs(auctionId: string): Promise<BotTeamValuationConfig[]> {
    return this.store.getBotConfigs ? this.store.getBotConfigs(auctionId) : [];
  }

  async listActiveAutomatedAuctionIds(): Promise<string[]> {
    return this.store.listActiveAutomatedAuctionIds
      ? this.store.listActiveAutomatedAuctionIds()
      : [];
  }

  async getAuctionResults(
    auctionId: string,
    weights?: Partial<ScoringWeights>
  ): Promise<AuctionResultsSummary | null> {
    if (!this.store.getAuctionResultsInput) {
      return null;
    }
    const input = await this.store.getAuctionResultsInput(auctionId);
    if (!input) {
      return null;
    }
    return computeAuctionResults({ ...input, weights });
  }

  async placeBid(
    actorUserId: string,
    payload: PlaceBidPayload,
    nowUtc: Date = new Date()
  ): Promise<PlaceBidOutcome> {
    return this.withAuctionLock(payload.auctionId, async () => {
      const snapshot = await this.store.getAuctionSnapshot(payload.auctionId);
      if (!snapshot || !snapshot.currentLot) {
        return {
          accepted: false,
          reasonCode: "ROOM_OR_AUCTION_NOT_FOUND",
          message: "Auction or active lot not found.",
        };
      }

      if (snapshot.status !== "LIVE") {
        return {
          accepted: false,
          reasonCode: "LOT_NOT_ACTIVE",
          message: `Auction is currently ${snapshot.status}, not LIVE.`,
        };
      }

      if (snapshot.currentLot.auctionPlayerId !== payload.auctionPlayerId) {
        return {
          accepted: false,
          reasonCode: "LOT_NOT_ACTIVE",
          message: "Specified player lot is not the active lot.",
        };
      }

      const duplicateEvent = await this.store.hasBidRequest(
        payload.auctionPlayerId,
        payload.clientRequestId
      );
      if (duplicateEvent) {
        return {
          accepted: true,
          duplicate: true,
          event: duplicateEvent,
          snapshot,
        };
      }

      const team = snapshot.teams.find((t) => t.teamId === payload.teamId);
      if (!team) {
        return {
          accepted: false,
          reasonCode: "TEAM_NOT_FOUND",
          message: "Target bidding team not found in this auction.",
        };
      }

      let actorRole: RoomMemberRole = "PARTICIPANT";
      if (!team.isBot) {
        const memberRole = await this.store.getMemberRole(snapshot.roomCode, actorUserId);
        if (!memberRole) {
          return {
            accepted: false,
            reasonCode: "UNAUTHORIZED_ROLE",
            message: "User is not a member of this auction room.",
          };
        }
        actorRole = memberRole;
      }

      const validation = validateBid({
        actorRole,
        actorUserId,
        team,
        lot: snapshot.currentLot,
        rules: snapshot.rules,
        amount: payload.amount,
        nowUtc,
      });

      if (!validation.valid) {
        return {
          accepted: false,
          reasonCode: validation.reasonCode,
          message: validation.message,
        };
      }

      const nextSequence = snapshot.eventSequence + 1;
      const nextEndsAtIso = validation.nextLotEndsAtUtc
        ? validation.nextLotEndsAtUtc.toISOString()
        : null;

      const updatedSnapshot: AuthoritativeAuctionSnapshot = {
        ...snapshot,
        eventSequence: nextSequence,
        serverTimeUtc: nowUtc.toISOString(),
        currentLot: {
          ...snapshot.currentLot,
          currentHighestBid: payload.amount,
          highestBidderTeamId: team.teamId,
          lotEndsAtUtc: nextEndsAtIso,
        },
      };

      const event: PersistedEventRecord = {
        sequenceNumber: nextSequence,
        eventType: "BID_ACCEPTED",
        payload: {
          auctionPlayerId: payload.auctionPlayerId,
          teamId: team.teamId,
          amount: payload.amount,
          lotEndsAtUtc: nextEndsAtIso,
          extendedByAntiSnipe: validation.extendedByAntiSnipe,
        },
        createdAtUtc: nowUtc.toISOString(),
      };

      await this.store.recordBidAccepted(
        payload.auctionPlayerId,
        payload.clientRequestId,
        event,
        updatedSnapshot,
        { teamId: team.teamId, userId: actorUserId, amount: payload.amount }
      );

      return {
        accepted: true,
        duplicate: false,
        event,
        snapshot: updatedSnapshot,
      };
    });
  }

  async controlAuction(
    auctionId: string,
    actorUserId: string,
    action: HostControlAction,
    nowUtc: Date = new Date()
  ): Promise<ControlAuctionOutcome> {
    return this.withAuctionLock(auctionId, async () => {
      const snapshot = await this.store.getAuctionSnapshot(auctionId);
      if (!snapshot) {
        throw new Error("Auction not found.");
      }

      const role = await this.store.getMemberRole(snapshot.roomCode, actorUserId);
      if (role !== "HOST" && role !== "CO_HOST") {
        throw new Error("Only the host or co-host can perform auction control actions.");
      }

      if (action === "START") {
        if (snapshot.status !== "LOBBY" && snapshot.status !== "DRAFT") {
          throw new Error(`Cannot start auction from status ${snapshot.status}.`);
        }
        if (!this.store.activateFirstLot) {
          throw new Error("Store does not support lot activation.");
        }
        const lotEndsAt = new Date(nowUtc.getTime() + snapshot.rules.timerSeconds * 1000);
        const event: PersistedEventRecord = {
          sequenceNumber: snapshot.eventSequence + 1,
          eventType: "LOT_STARTED",
          payload: { lotEndsAtUtc: lotEndsAt.toISOString() },
          createdAtUtc: nowUtc.toISOString(),
        };
        await this.store.activateFirstLot(auctionId, lotEndsAt, event);
        const refreshed = await this.store.getAuctionSnapshot(auctionId);
        if (!refreshed) throw new Error("Failed to reload snapshot after start.");
        return { event, snapshot: refreshed };
      }

      if (action === "PAUSE") {
        if (snapshot.status !== "LIVE" || !this.store.updateAuctionStatus) {
          throw new Error("Auction must be LIVE to pause.");
        }
        const event: PersistedEventRecord = {
          sequenceNumber: snapshot.eventSequence + 1,
          eventType: "AUCTION_PAUSED",
          payload: {},
          createdAtUtc: nowUtc.toISOString(),
        };
        await this.store.updateAuctionStatus(auctionId, "PAUSED", null, event);
        const refreshed = await this.store.getAuctionSnapshot(auctionId);
        if (!refreshed) throw new Error("Failed to reload snapshot after pause.");
        return { event, snapshot: refreshed };
      }

      if (action === "RESUME") {
        if (snapshot.status !== "PAUSED" || !this.store.updateAuctionStatus) {
          throw new Error("Auction must be PAUSED to resume.");
        }
        const lotEndsAt = new Date(nowUtc.getTime() + snapshot.rules.timerSeconds * 1000);
        const event: PersistedEventRecord = {
          sequenceNumber: snapshot.eventSequence + 1,
          eventType: "AUCTION_RESUMED",
          payload: { lotEndsAtUtc: lotEndsAt.toISOString() },
          createdAtUtc: nowUtc.toISOString(),
        };
        await this.store.updateAuctionStatus(auctionId, "LIVE", lotEndsAt, event);
        const refreshed = await this.store.getAuctionSnapshot(auctionId);
        if (!refreshed) throw new Error("Failed to reload snapshot after resume.");
        return { event, snapshot: refreshed };
      }

      if (action === "END_AUCTION") {
        if (snapshot.status === "COMPLETED" || snapshot.status === "CANCELLED") {
          throw new Error(`Auction is already ${snapshot.status}.`);
        }
        if (!this.store.endAuctionAtomically) {
          throw new Error("Store does not support ending auctions early.");
        }
        const event: PersistedEventRecord = {
          sequenceNumber: snapshot.eventSequence + 1,
          eventType: "AUCTION_COMPLETED",
          payload: { endedEarlyByHost: true, actorUserId },
          createdAtUtc: nowUtc.toISOString(),
        };
        await this.store.endAuctionAtomically(
          auctionId,
          snapshot.currentLot?.auctionPlayerId ?? null,
          event
        );
        const refreshed = await this.store.getAuctionSnapshot(auctionId);
        if (!refreshed) throw new Error("Failed to reload snapshot after ending auction.");
        return { event, snapshot: refreshed };
      }

      return this.settleCurrentLotLocked(
        snapshot,
        action === "MARK_UNSOLD" || action === "SKIP_LOT",
        action === "SKIP_LOT" ? "HOST_SKIPPED" : undefined,
        nowUtc
      );
    });
  }

  async settleExpiredLot(
    auctionId: string,
    nowUtc: Date = new Date()
  ): Promise<ControlAuctionOutcome | null> {
    return this.withAuctionLock(auctionId, async () => {
      const snapshot = await this.store.getAuctionSnapshot(auctionId);
      if (!snapshot || snapshot.status !== "LIVE" || !snapshot.currentLot) {
        return null;
      }
      if (!snapshot.currentLot.lotEndsAtUtc) {
        return null;
      }
      if (Date.parse(snapshot.currentLot.lotEndsAtUtc) > nowUtc.getTime()) {
        return null;
      }
      return this.settleCurrentLotLocked(snapshot, false, "TIMER_EXPIRED", nowUtc);
    });
  }

  private async settleCurrentLotLocked(
    snapshot: AuthoritativeAuctionSnapshot,
    forceUnsold: boolean,
    unsoldReason: string | undefined,
    nowUtc: Date
  ): Promise<ControlAuctionOutcome> {
    if (!snapshot.currentLot || !this.store.settleLotAtomically || !this.store.getNextPendingLot) {
      throw new Error("No active lot or store lacks atomic settlement support.");
    }

    const soldToTeamId =
      !forceUnsold && snapshot.currentLot.highestBidderTeamId
        ? snapshot.currentLot.highestBidderTeamId
        : null;
    const finalPrice =
      soldToTeamId && snapshot.currentLot.currentHighestBid !== null
        ? snapshot.currentLot.currentHighestBid
        : null;

    const nextPending = await this.store.getNextPendingLot(snapshot.auctionId);
    const nextAuctionStatus = nextPending ? "LIVE" : "COMPLETED";
    const nextLotEndsAtUtc = nextPending
      ? new Date(nowUtc.getTime() + snapshot.rules.timerSeconds * 1000)
      : null;

    const event: PersistedEventRecord = {
      sequenceNumber: snapshot.eventSequence + 1,
      eventType: soldToTeamId ? "LOT_SOLD" : "LOT_UNSOLD",
      payload: {
        auctionPlayerId: snapshot.currentLot.auctionPlayerId,
        playerName: snapshot.currentLot.playerName,
        teamId: soldToTeamId,
        finalPrice,
        reason: soldToTeamId ? null : (unsoldReason ?? "NO_BIDS"),
        nextLotId: nextPending?.lotId ?? null,
        nextAuctionStatus,
      },
      createdAtUtc: nowUtc.toISOString(),
    };

    await this.store.settleLotAtomically({
      auctionId: snapshot.auctionId,
      auctionPlayerId: snapshot.currentLot.auctionPlayerId,
      soldToTeamId,
      finalPrice,
      reason: unsoldReason,
      nextLotId: nextPending?.lotId ?? null,
      nextLotEndsAtUtc,
      nextAuctionStatus,
      event,
    });

    let finalEvent = event;
    if (!nextPending && this.store.activateUnsoldReauctionIfNeeded) {
      const reauctioned = await this.store.activateUnsoldReauctionIfNeeded(
        snapshot.auctionId,
        snapshot.rules.timerSeconds,
        nowUtc
      );
      if (reauctioned) {
        finalEvent = reauctioned.event;
      }
    }

    const refreshed = await this.store.getAuctionSnapshot(snapshot.auctionId);
    if (!refreshed) {
      throw new Error("Failed to reload snapshot after lot settlement.");
    }
    return { event: finalEvent, snapshot: refreshed };
  }
}
