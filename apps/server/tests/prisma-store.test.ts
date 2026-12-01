import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PrismaAuctionStore } from "../src/auction/PrismaAuctionStore.js";
import type { PrismaClient } from "@prisma/client";
import type { AuthoritativeAuctionSnapshot } from "@auction-arena/shared";

describe("PrismaAuctionStore transactional behavior", () => {
  it("records bids with optimistic lot version guard and settles lots atomically", async () => {
    const calls: string[] = [];
    let updatedPurseDecrement: bigint | null = null;
    let saleCreated: { teamId: string; finalPrice: bigint } | null = null;

    const fakeTx = {
      auctionPlayer: {
        findUniqueOrThrow: async () => {
          calls.push("auctionPlayer.findUniqueOrThrow");
          return { version: 2, status: "ACTIVE" };
        },
        updateMany: async (args: { where: { version: number }; data: { status?: string } }) => {
          calls.push(`auctionPlayer.updateMany:v${args.where.version}`);
          assert.equal(args.where.version, 2);
          return { count: 1 };
        },
        update: async () => {
          calls.push("auctionPlayer.update");
          return {};
        },
      },
      bid: {
        create: async () => {
          calls.push("bid.create");
          return {};
        },
      },
      auction: {
        update: async () => {
          calls.push("auction.update");
          return {};
        },
      },
      auctionEvent: {
        create: async () => {
          calls.push("auctionEvent.create");
          return {};
        },
      },
      sale: {
        create: async (args: { data: { teamId: string; finalPrice: bigint } }) => {
          calls.push("sale.create");
          saleCreated = args.data;
          return { id: "sale-1" };
        },
      },
      teamSquadEntry: {
        create: async () => {
          calls.push("teamSquadEntry.create");
          return {};
        },
      },
      team: {
        update: async (args: { data: { remainingPurse: { decrement: bigint } } }) => {
          calls.push("team.update");
          updatedPurseDecrement = args.data.remainingPurse.decrement;
          return {};
        },
      },
      unsoldPlayer: {
        create: async () => {
          calls.push("unsoldPlayer.create");
          return {};
        },
      },
    };

    const fakePrisma = {
      $transaction: async <T>(fn: (tx: typeof fakeTx) => Promise<T>) => fn(fakeTx),
    } as unknown as PrismaClient;

    const store = new PrismaAuctionStore(fakePrisma);

    const snapshot: AuthoritativeAuctionSnapshot = {
      auctionId: "auc-1",
      roomCode: "ABC123",
      name: "Test Auction",
      mode: "HOST_CONTROLLED",
      status: "LIVE",
      eventSequence: 1,
      serverTimeUtc: "2026-11-26T12:00:00.000Z",
      rules: {
        startingPurse: 1000,
        minSquadSize: 2,
        maxSquadSize: 5,
        roleQuotas: { BATTER: { min: 1, max: 3 } },
        defaultBasePrice: 50,
        bidIncrementRules: { type: "FIXED", amount: 10 },
        minReservePerEmptySlot: 0,
        timerSeconds: 30,
        antiSnipeExtendSeconds: 10,
        antiSnipeWindowSeconds: 10,
        allowSpectators: true,
        preventInvalidRoleBids: true,
        enableBotBidders: false,
      },
      currentLot: {
        auctionPlayerId: "lot-1",
        playerId: "p-1",
        playerName: "Virat Kohli",
        primaryRole: "BATTER",
        basePrice: 100,
        status: "ACTIVE",
        currentHighestBid: 150,
        highestBidderTeamId: "team-1",
        lotEndsAtUtc: "2026-11-26T12:00:30.000Z",
      },
      teams: [
        {
          teamId: "team-1",
          name: "Team 1",
          ownerUserId: "user-1",
          isBot: false,
          remainingPurse: 1000,
          squadCount: 0,
          roleCounts: {},
        },
      ],
    };

    await store.recordBidAccepted(
      "lot-1",
      "req-1",
      {
        sequenceNumber: 1,
        eventType: "BID_ACCEPTED",
        payload: { amount: 150 },
        createdAtUtc: "2026-11-26T12:00:10.000Z",
      },
      snapshot
    );

    assert.ok(calls.includes("auctionPlayer.updateMany:v2"));
    assert.ok(calls.includes("bid.create"));
    assert.ok(calls.includes("auctionEvent.create"));

    await store.settleLotAtomically({
      auctionId: "auc-1",
      auctionPlayerId: "lot-1",
      soldToTeamId: "team-1",
      finalPrice: 150,
      nextLotId: "lot-2",
      nextLotEndsAtUtc: new Date("2026-11-26T12:01:00.000Z"),
      nextAuctionStatus: "LIVE",
      event: {
        sequenceNumber: 2,
        eventType: "LOT_SOLD",
        payload: { auctionPlayerId: "lot-1", teamId: "team-1", finalPrice: 150 },
        createdAtUtc: "2026-11-26T12:00:30.000Z",
      },
    });

    assert.deepEqual(saleCreated, {
      auctionPlayerId: "lot-1",
      teamId: "team-1",
      finalPrice: 150n,
    });
    assert.equal(updatedPurseDecrement, 150n);
    assert.ok(calls.includes("teamSquadEntry.create"));
  });
});
