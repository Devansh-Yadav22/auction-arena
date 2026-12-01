import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { AuctionManager, InMemoryAuctionStore } from "../src/auction/AuctionManager.js";
import type { AuthoritativeAuctionSnapshot } from "@auction-arena/shared";

describe("AuctionManager authoritative flows", () => {
  it("supports guest room creation, room-code join, serialized idempotent bids, and reconnect sync", async () => {
    const store = new InMemoryAuctionStore();
    const manager = new AuctionManager(store);

    const host = await manager.createRoom({
      roomName: "Friday Night Test Auction",
      hostDisplayName: "Devansh",
    });
    const participant = await manager.joinRoom({
      roomCode: host.roomCode,
      displayName: "Aarav",
      asSpectator: false,
    });
    const spectator = await manager.joinRoom({
      roomCode: host.roomCode,
      displayName: "Viewer",
      asSpectator: true,
    });

    assert.equal(host.role, "HOST");
    assert.equal(participant.role, "PARTICIPANT");
    assert.equal(spectator.role, "SPECTATOR");

    const auctionId = "11111111-1111-4111-8111-111111111111";
    const lotId = "22222222-2222-4222-8222-222222222222";
    const teamA = "33333333-3333-4333-8333-333333333333";
    const teamB = "44444444-4444-4444-8444-444444444444";

    const snapshot: AuthoritativeAuctionSnapshot = {
      auctionId,
      roomCode: host.roomCode,
      name: "Test Legends",
      mode: "HOST_CONTROLLED",
      status: "LIVE",
      eventSequence: 0,
      serverTimeUtc: "2026-11-26T12:00:00.000Z",
      rules: {
        startingPurse: 1000,
        minSquadSize: 2,
        maxSquadSize: 5,
        roleQuotas: { BATTER: { min: 1, max: 3 }, BOWLER: { min: 1, max: 3 } },
        defaultBasePrice: 50,
        bidIncrementRules: { type: "FIXED", amount: 20 },
        minReservePerEmptySlot: 50,
        timerSeconds: 30,
        antiSnipeExtendSeconds: 10,
        antiSnipeWindowSeconds: 10,
        allowSpectators: true,
        preventInvalidRoleBids: true,
        enableBotBidders: false,
      },
      currentLot: {
        auctionPlayerId: lotId,
        playerId: "55555555-5555-4555-8555-555555555555",
        playerName: "Sachin Tendulkar",
        primaryRole: "BATTER",
        basePrice: 100,
        status: "ACTIVE",
        currentHighestBid: null,
        highestBidderTeamId: null,
        lotEndsAtUtc: "2026-11-26T12:00:30.000Z",
      },
      teams: [
        {
          teamId: teamA,
          name: "Team Host",
          ownerUserId: host.userId,
          isBot: false,
          remainingPurse: 1000,
          squadCount: 0,
          roleCounts: {},
        },
        {
          teamId: teamB,
          name: "Team Aarav",
          ownerUserId: participant.userId,
          isBot: false,
          remainingPurse: 1000,
          squadCount: 0,
          roleCounts: {},
        },
      ],
    };

    await manager.seedAuction(snapshot);

    // Concurrent bids: Team A bids 100, Team B bids 100 simultaneously -> only first succeeds!
    const now = new Date("2026-11-26T12:00:10.000Z");
    const [resA, resB] = await Promise.all([
      manager.placeBid(
        host.userId,
        { auctionId, auctionPlayerId: lotId, teamId: teamA, amount: 100, clientRequestId: "req-a-1" },
        now
      ),
      manager.placeBid(
        participant.userId,
        { auctionId, auctionPlayerId: lotId, teamId: teamB, amount: 100, clientRequestId: "req-b-1" },
        now
      ),
    ]);

    assert.equal(resA.accepted, true);
    assert.equal(resB.accepted, false);
    if (!resB.accepted) assert.equal(resB.reasonCode, "BID_TOO_LOW");

    // Duplicate clientRequestId is idempotent and does not advance sequence.
    const dup = await manager.placeBid(
      host.userId,
      { auctionId, auctionPlayerId: lotId, teamId: teamA, amount: 100, clientRequestId: "req-a-1" },
      now
    );
    assert.equal(dup.accepted, true);
    if (dup.accepted) {
      assert.equal(dup.duplicate, true);
      assert.equal(dup.snapshot.eventSequence, 1);
    }

    // Spectator cannot bid.
    const specRes = await manager.placeBid(
      spectator.userId,
      { auctionId, auctionPlayerId: lotId, teamId: teamB, amount: 120, clientRequestId: "req-s-1" },
      now
    );
    assert.equal(specRes.accepted, false);
    if (!specRes.accepted) assert.equal(specRes.reasonCode, "UNAUTHORIZED_ROLE");

    // Reconnect sync returns missed events after sequence 0.
    const sync = await manager.getSyncState(auctionId, 0);
    assert.ok(sync);
    assert.equal(sync.missedEvents.length, 1);
    assert.equal(sync.snapshot.currentLot?.currentHighestBid, 100);
  });
});
