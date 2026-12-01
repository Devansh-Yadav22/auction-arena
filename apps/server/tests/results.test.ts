import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { AuctionManager } from "../src/auction/AuctionManager.js";
import { PrismaAuctionStore } from "../src/auction/PrismaAuctionStore.js";
import { CatalogueService } from "../src/catalogue/CatalogueService.js";

const DATABASE_URL = process.env.DATABASE_URL;

describe("End-to-end PostgreSQL lifecycle and results", () => {
  it(
    "runs room -> pool -> snapshot lock -> bid -> settle -> results against live PostgreSQL",
    { skip: !DATABASE_URL },
    async () => {
      const prisma = new PrismaClient();
      const store = new PrismaAuctionStore(prisma);
      const manager = new AuctionManager(store);
      const catalogue = new CatalogueService(prisma);

      let createdRoomId: string | null = null;
      let createdPoolId: string | null = null;
      let createdUserIds: string[] = [];

      try {
        const players = await catalogue.searchPlayers({ limit: 2 });
        assert.ok(players.length >= 2, "Expected seeded/loaded players in PostgreSQL");

        const host = await manager.createRoom({
          roomName: "E2E Integration Room",
          hostDisplayName: "IntegrationHost",
        });
        createdRoomId = host.roomId;
        createdUserIds.push(host.userId);

        const guest = await manager.joinRoom({
          roomCode: host.roomCode,
          displayName: "IntegrationGuest",
          asSpectator: false,
        });
        createdUserIds.push(guest.userId);

        const pool = await catalogue.createPool({
          ownerUserId: host.userId,
          name: "E2E Test Pool",
          formatCode: "T20I",
          visibility: "PRIVATE",
          players: players.slice(0, 2).map((p) => ({
            playerId: p.playerId,
            basePrice: 50,
          })),
        });
        createdPoolId = pool.poolId;

        const auction = await manager.createAuctionFromPool({
          roomCode: host.roomCode,
          hostUserId: host.userId,
          name: "E2E Live Auction",
          formatCode: "T20I",
          mode: "HOST_CONTROLLED",
          poolId: pool.poolId,
          rules: {
            startingPurse: 500,
            minSquadSize: 1,
            maxSquadSize: 2,
            roleQuotas: {
              BATTER: { min: 0, max: 2 },
              BOWLER: { min: 0, max: 2 },
              ALL_ROUNDER: { min: 0, max: 2 },
              WICKETKEEPER: { min: 0, max: 2 },
            },
            defaultBasePrice: 50,
            bidIncrementRules: { type: "FIXED", amount: 10 },
            minReservePerEmptySlot: 50,
            timerSeconds: 30,
            antiSnipeExtendSeconds: 10,
            antiSnipeWindowSeconds: 10,
            allowSpectators: true,
            preventInvalidRoleBids: true,
            enableBotBidders: false,
          },
          teams: [
            { name: "Host XI", ownerUserId: host.userId, isBot: false, maxValuationMultiplier: 2 },
            { name: "Guest XI", ownerUserId: guest.userId, isBot: false, maxValuationMultiplier: 2 },
          ],
        });

        const started = await manager.controlAuction(auction.auctionId, host.userId, "START");
        assert.equal(started.snapshot.status, "LIVE");
        assert.ok(started.snapshot.currentLot);

        const hostTeam = started.snapshot.teams.find((t) => t.ownerUserId === host.userId);
        assert.ok(hostTeam);

        const bidOutcome = await manager.placeBid(host.userId, {
          auctionId: auction.auctionId,
          auctionPlayerId: started.snapshot.currentLot.auctionPlayerId,
          teamId: hostTeam.teamId,
          amount: 100,
          clientRequestId: "e2e-bid-1",
        });
        assert.equal(bidOutcome.accepted, true);

        const settled1 = await manager.controlAuction(
          auction.auctionId,
          host.userId,
          "SETTLE_LOT"
        );
        assert.equal(settled1.event.eventType, "LOT_SOLD");
        assert.equal(settled1.snapshot.status, "LIVE");

        const settled2 = await manager.controlAuction(
          auction.auctionId,
          host.userId,
          "MARK_UNSOLD"
        );
        // Guest XI has 0 < minSquadSize (1), so lot 2 triggers one unsold re-auction round.
        assert.equal(settled2.event.eventType, "LOT_STARTED");
        assert.equal(settled2.snapshot.status, "LIVE");

        const finishedAfterUnsoldRound = await manager.controlAuction(
          auction.auctionId,
          host.userId,
          "MARK_UNSOLD"
        );
        assert.equal(finishedAfterUnsoldRound.event.eventType, "LOT_UNSOLD");
        assert.equal(finishedAfterUnsoldRound.snapshot.status, "COMPLETED");

        const results = await manager.getAuctionResults(auction.auctionId);
        assert.ok(results);
        assert.equal(results.soldPlayers.length, 1);
        assert.equal(results.unsoldPlayers.length, 1);
        assert.equal(results.soldPlayers[0].finalPrice, 100);
        const winnerTeam = results.teams.find((t) => t.teamId === hostTeam.teamId);
        assert.equal(winnerTeam?.remainingPurse, 400);
      } finally {
        if (createdRoomId) {
          await prisma.room.delete({ where: { id: createdRoomId } }).catch(() => undefined);
        }
        if (createdPoolId) {
          await prisma.playerPool
            .delete({ where: { id: createdPoolId } })
            .catch(() => undefined);
        }
        if (createdUserIds.length > 0) {
          await prisma.user
            .deleteMany({ where: { id: { in: createdUserIds } } })
            .catch(() => undefined);
        }
        await prisma.$disconnect();
      }
    }
  );

  it(
    "attaches all non-spectator room members automatically even if launch payload missed late joiners",
    { skip: !DATABASE_URL },
    async () => {
      const prisma = new PrismaClient();
      const store = new PrismaAuctionStore(prisma);
      const manager = new AuctionManager(store);
      const catalogue = new CatalogueService(prisma);

      let createdRoomId: string | null = null;
      let createdPoolId: string | null = null;
      const createdUserIds: string[] = [];

      try {
        const players = await catalogue.searchPlayers({ limit: 2 });
        assert.ok(players.length >= 2);

        const host = await manager.createRoom({
          roomName: "Late Joiner Sync Room",
          hostDisplayName: "RoomHost",
        });
        createdRoomId = host.roomId;
        createdUserIds.push(host.userId);

        const friend = await manager.joinRoom({
          roomCode: host.roomCode,
          displayName: "IncognitoFriend",
          asSpectator: false,
        });
        createdUserIds.push(friend.userId);

        const duplicateNamedFriend = await manager.joinRoom({
          roomCode: host.roomCode,
          displayName: "RoomHost",
          asSpectator: false,
        });
        createdUserIds.push(duplicateNamedFriend.userId);

        const pool = await catalogue.createPool({
          ownerUserId: host.userId,
          name: "Sync Room Pool",
          formatCode: "T20I",
          visibility: "PRIVATE",
          players: players.slice(0, 2).map((p) => ({
            playerId: p.playerId,
            basePrice: 50,
          })),
        });
        createdPoolId = pool.poolId;

        // Simulate stale host state that only submitted Host XI + fallback Bot XI.
        const auction = await manager.createAuctionFromPool({
          roomCode: host.roomCode,
          hostUserId: host.userId,
          name: "Late Joiner Sync Auction",
          formatCode: "T20I",
          mode: "HOST_CONTROLLED",
          poolId: pool.poolId,
          rules: {
            startingPurse: 500,
            minSquadSize: 1,
            maxSquadSize: 2,
            roleQuotas: {
              BATTER: { min: 0, max: 2 },
              BOWLER: { min: 0, max: 2 },
              ALL_ROUNDER: { min: 0, max: 2 },
              WICKETKEEPER: { min: 0, max: 2 },
            },
            defaultBasePrice: 50,
            bidIncrementRules: { type: "FIXED", amount: 10 },
            minReservePerEmptySlot: 50,
            timerSeconds: 30,
            antiSnipeExtendSeconds: 10,
            antiSnipeWindowSeconds: 10,
            allowSpectators: true,
            preventInvalidRoleBids: true,
            enableBotBidders: false,
          },
          teams: [
            { name: "RoomHost XI", ownerUserId: host.userId, isBot: false, maxValuationMultiplier: 2 },
            { name: "Arena Bot XI", ownerUserId: host.userId, isBot: true, maxValuationMultiplier: 2 },
          ],
        });

        assert.equal(auction.teams.length, 3);
        assert.ok(auction.teams.some((t) => !t.isBot && t.ownerUserId === host.userId));
        assert.ok(auction.teams.some((t) => !t.isBot && t.ownerUserId === friend.userId));
        assert.ok(
          auction.teams.some((t) => !t.isBot && t.ownerUserId === duplicateNamedFriend.userId)
        );
        assert.ok(!auction.teams.some((t) => t.isBot));
      } finally {
        if (createdRoomId) {
          await prisma.room.delete({ where: { id: createdRoomId } }).catch(() => undefined);
        }
        if (createdPoolId) {
          await prisma.playerPool.delete({ where: { id: createdPoolId } }).catch(() => undefined);
        }
        if (createdUserIds.length > 0) {
          await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => undefined);
        }
        await prisma.$disconnect();
      }
    }
  );

  it(
    "re-auctions unsold players once for short teams and supports early END_AUCTION by host",
    { skip: !DATABASE_URL },
    async () => {
      const prisma = new PrismaClient();
      const store = new PrismaAuctionStore(prisma);
      const manager = new AuctionManager(store);
      const catalogue = new CatalogueService(prisma);

      let createdRoomId: string | null = null;
      let createdPoolId: string | null = null;
      const createdUserIds: string[] = [];

      try {
        const players = await catalogue.searchPlayers({ limit: 3 });
        assert.ok(players.length >= 3);

        const host = await manager.createRoom({
          roomName: "Unsold Reauction Test Room",
          hostDisplayName: "HostReauction",
        });
        createdRoomId = host.roomId;
        createdUserIds.push(host.userId);

        const guest = await manager.joinRoom({
          roomCode: host.roomCode,
          displayName: "ShortTeamGuest",
          asSpectator: false,
        });
        createdUserIds.push(guest.userId);

        const pool = await catalogue.createPool({
          ownerUserId: host.userId,
          name: "Unsold Batch 3-Player Pool",
          formatCode: "T20I",
          visibility: "PRIVATE",
          players: players.slice(0, 3).map((p) => ({
            playerId: p.playerId,
            basePrice: 50,
          })),
        });
        createdPoolId = pool.poolId;

        const auction = await manager.createAuctionFromPool({
          roomCode: host.roomCode,
          hostUserId: host.userId,
          name: "Unsold Batch Auction",
          formatCode: "T20I",
          mode: "HOST_CONTROLLED",
          poolId: pool.poolId,
          rules: {
            startingPurse: 500,
            minSquadSize: 2,
            maxSquadSize: 3,
            roleQuotas: {
              BATTER: { min: 0, max: 3 },
              BOWLER: { min: 0, max: 3 },
              ALL_ROUNDER: { min: 0, max: 3 },
              WICKETKEEPER: { min: 0, max: 3 },
            },
            defaultBasePrice: 50,
            bidIncrementRules: { type: "FIXED", amount: 10 },
            minReservePerEmptySlot: 50,
            timerSeconds: 30,
            antiSnipeExtendSeconds: 10,
            antiSnipeWindowSeconds: 10,
            allowSpectators: true,
            preventInvalidRoleBids: false,
            enableBotBidders: false,
          },
          teams: [
            { name: "HostReauction XI", ownerUserId: host.userId, isBot: false, maxValuationMultiplier: 2 },
            { name: "ShortTeamGuest XI", ownerUserId: guest.userId, isBot: false, maxValuationMultiplier: 2 },
          ],
        });

        const started = await manager.controlAuction(auction.auctionId, host.userId, "START");
        const hostTeam = started.snapshot.teams.find((t) => t.ownerUserId === host.userId)!;
        const guestTeam = started.snapshot.teams.find((t) => t.ownerUserId === guest.userId)!;

        // Lot 1 -> sold to Host
        await manager.placeBid(host.userId, {
          auctionId: auction.auctionId,
          auctionPlayerId: started.snapshot.currentLot!.auctionPlayerId,
          teamId: hostTeam.teamId,
          amount: 50,
          clientRequestId: "reauc-1",
        });
        const afterLot1 = await manager.controlAuction(auction.auctionId, host.userId, "SETTLE_LOT");
        const hostAfterLot1 = afterLot1.snapshot.teams.find((t) => t.teamId === hostTeam.teamId);
        assert.equal(hostAfterLot1?.squad?.length, 1);
        assert.equal(hostAfterLot1?.squad?.[0]?.playerName, started.snapshot.currentLot?.playerName);
        assert.equal(hostAfterLot1?.squad?.[0]?.finalPrice, 50);

        // Lot 2 -> Unsold in Round 1
        const afterLot2 = await manager.controlAuction(auction.auctionId, host.userId, "MARK_UNSOLD");
        const unsoldLot2Id = afterLot1.snapshot.currentLot!.auctionPlayerId;

        // Lot 3 -> sold to Host (Host now reaches minSquadSize=2, Guest still at 0 < 2!)
        await manager.placeBid(host.userId, {
          auctionId: auction.auctionId,
          auctionPlayerId: afterLot2.snapshot.currentLot!.auctionPlayerId,
          teamId: hostTeam.teamId,
          amount: 50,
          clientRequestId: "reauc-3",
        });
        const reauctionStarted = await manager.controlAuction(auction.auctionId, host.userId, "SETTLE_LOT");

        assert.equal(reauctionStarted.snapshot.status, "LIVE");
        assert.equal(reauctionStarted.snapshot.currentLot?.auctionPlayerId, unsoldLot2Id);
        assert.equal(reauctionStarted.snapshot.currentLot?.isUnsoldReauction, true);

        // Host already hit minSquadSize=2 -> must NOT be allowed to bid in unsold batch
        const hostRejected = await manager.placeBid(host.userId, {
          auctionId: auction.auctionId,
          auctionPlayerId: unsoldLot2Id,
          teamId: hostTeam.teamId,
          amount: 50,
          clientRequestId: "reauc-host-deny",
        });
        assert.equal(hostRejected.accepted, false);
        if (!hostRejected.accepted) {
          assert.equal(hostRejected.reasonCode, "TEAM_MIN_SQUAD_ALREADY_MET");
        }

        // Short team (Guest, 0/2) CAN bid and win Lot 2!
        const guestBid = await manager.placeBid(guest.userId, {
          auctionId: auction.auctionId,
          auctionPlayerId: unsoldLot2Id,
          teamId: guestTeam.teamId,
          amount: 50,
          clientRequestId: "reauc-guest-buy",
        });
        assert.equal(guestBid.accepted, true);

        const finished = await manager.controlAuction(auction.auctionId, host.userId, "SETTLE_LOT");
        assert.equal(finished.snapshot.status, "COMPLETED");

        // Also verify END_AUCTION finishes an in-progress auction immediately
        const earlyRoomPool = await catalogue.createPool({
          ownerUserId: host.userId,
          name: "Early End 1-Player Pool",
          formatCode: "T20I",
          visibility: "PRIVATE",
          players: [{ playerId: players[0].playerId, basePrice: 50 }],
        });
        const earlyAuction = await manager.createAuctionFromPool({
          roomCode: host.roomCode,
          hostUserId: host.userId,
          name: "Early End Auction",
          formatCode: "T20I",
          mode: "HOST_CONTROLLED",
          poolId: earlyRoomPool.poolId,
          rules: {
            startingPurse: 500,
            minSquadSize: 1,
            maxSquadSize: 2,
            roleQuotas: {},
            defaultBasePrice: 50,
            bidIncrementRules: { type: "FIXED", amount: 10 },
            minReservePerEmptySlot: 50,
            timerSeconds: 30,
            antiSnipeExtendSeconds: 10,
            antiSnipeWindowSeconds: 10,
            allowSpectators: true,
            preventInvalidRoleBids: false,
            enableBotBidders: false,
          },
          teams: [
            { name: "HostReauction XI", ownerUserId: host.userId, isBot: false, maxValuationMultiplier: 2 },
            { name: "ShortTeamGuest XI", ownerUserId: guest.userId, isBot: false, maxValuationMultiplier: 2 },
          ],
        });
        await manager.controlAuction(earlyAuction.auctionId, host.userId, "START");
        const endedEarly = await manager.controlAuction(
          earlyAuction.auctionId,
          host.userId,
          "END_AUCTION"
        );
        assert.equal(endedEarly.snapshot.status, "COMPLETED");
        await prisma.playerPool.delete({ where: { id: earlyRoomPool.poolId } }).catch(() => undefined);
      } finally {
        if (createdRoomId) {
          await prisma.room.delete({ where: { id: createdRoomId } }).catch(() => undefined);
        }
        if (createdPoolId) {
          await prisma.playerPool.delete({ where: { id: createdPoolId } }).catch(() => undefined);
        }
        if (createdUserIds.length > 0) {
          await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => undefined);
        }
        await prisma.$disconnect();
      }
    }
  );
});
