import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { CatalogueSyncService } from "../src/catalogue/CatalogueSyncService.js";
import { CatalogueService } from "../src/catalogue/CatalogueService.js";

const DATABASE_URL = process.env.DATABASE_URL;

describe("CatalogueSyncService", () => {
  it("validates sync source selection and reports stats via Prisma", async () => {
    const fakePrisma = {
      player: {
        count: async (args?: { where?: { internationalStatus?: unknown } }) => {
          const status = args?.where?.internationalStatus;
          if (status === "RETIRED") return 15;
          if (status !== undefined) return 20;
          return 35;
        },
      },
      format: {
        findMany: async () => [
          { code: "TEST", _count: { stats: 18 } },
          { code: "ODI", _count: { stats: 12 } },
        ],
      },
    } as unknown as PrismaClient;

    const svc = new CatalogueSyncService(fakePrisma, "postgresql://localhost/test");
    const stats = await svc.getStats();
    assert.equal(stats.totalPlayers, 35);
    assert.equal(stats.activePlayers, 20);
    assert.equal(stats.retiredLegends, 15);
    assert.equal(stats.byFormat.TEST, 18);

    await assert.rejects(
      () =>
        svc.runSync({
          maxMatchesPerFormat: 15,
          includeCricsheet: false,
          includeWikipediaLegends: false,
        }),
      /at least one data source/i
    );
  });

  it(
    "filters retired legends and reads live catalogue stats from PostgreSQL",
    { skip: !DATABASE_URL },
    async () => {
      const prisma = new PrismaClient();
      try {
        const syncSvc = new CatalogueSyncService(prisma, DATABASE_URL!);
        const stats = await syncSvc.getStats();
        assert.ok(stats.totalPlayers >= 30);
        assert.ok(stats.retiredLegends >= 5);

        const catalogue = new CatalogueService(prisma);
        const legends = await catalogue.searchPlayers({
          internationalStatus: "RETIRED",
          formatCode: "TEST",
          limit: 10,
        });
        assert.ok(legends.length >= 1);

        const tempUser = await prisma.user.create({
          data: { displayName: "PresetTester", isGuest: true },
        });
        try {
          const generated = await catalogue.generatePool({
            ownerUserId: tempUser.id,
            name: "Best Test Preset Smoke",
            formatCode: "TEST",
            visibility: "PRIVATE",
            preset: "BEST_TEST",
            selectionStrategy: "TOP_PERFORMERS",
            playerStatusFilter: "ALL",
            minMatches: 0,
            minRuns: 0,
            minWickets: 0,
            autoFillShortfall: false,
            requireFormatStats: true,
            paceBowlers: 2,
            spinBowlers: 1,
            roleCounts: {
              BATTER: 3,
              BOWLER: 3,
              ALL_ROUNDER: 2,
              WICKETKEEPER: 1,
            },
            defaultBasePrice: 50,
          });
          assert.equal(generated.players.length, 9);
          assert.equal(generated.players[0].primaryRole, "BOWLER");
          await prisma.playerPool.delete({ where: { id: generated.poolId } });
        } finally {
          await prisma.user.delete({ where: { id: tempUser.id } });
        }
      } finally {
        await prisma.$disconnect();
      }
    }
  );

  it(
    "filters random-by-criteria pools by countryCodes, era, and minMatches",
    { skip: !DATABASE_URL },
    async () => {
      const prisma = new PrismaClient();
      try {
        const catalogue = new CatalogueService(prisma);

        await assert.rejects(
          () =>
            catalogue.searchPlayers({
              formatCode: "T20I",
              eraStartYear: 2025,
              eraEndYear: 2010,
              limit: 5,
            }),
          /eraStartYear cannot be greater than eraEndYear/i
        );

        const matched = await catalogue.searchPlayers({
          formatCode: "T20I",
          minMatches: 1,
          eraStartYear: 2010,
          eraEndYear: 2026,
          limit: 15,
        });
        assert.ok(matched.length >= 1);

        const tempUser = await prisma.user.create({
          data: { displayName: "CriteriaTester", isGuest: true },
        });
        try {
          const pool = await catalogue.generatePool({
            ownerUserId: tempUser.id,
            name: "Random IND AUS Era Test",
            formatCode: "T20I",
            visibility: "PRIVATE",
            preset: "CUSTOM",
            selectionStrategy: "BALANCED_RANDOM",
            playerStatusFilter: "ALL",
            countryCodes: ["IND", "AUS"],
            minMatches: 1,
            minRuns: 0,
            minWickets: 0,
            eraStartYear: 2010,
            eraEndYear: 2026,
            autoFillShortfall: true,
            requireFormatStats: true,
            paceBowlers: 1,
            spinBowlers: 0,
            roleCounts: {
              BATTER: 2,
              BOWLER: 1,
              ALL_ROUNDER: 1,
              WICKETKEEPER: 1,
            },
            defaultBasePrice: 50,
          });
          assert.equal(pool.players.length, 5);
          const pickedPlayers = await prisma.player.findMany({
            where: { id: { in: pool.players.map((p) => p.playerId) } },
            include: { country: { select: { code: true } } },
          });
          for (const p of pickedPlayers) {
            assert.ok(
              p.country?.code === "IND" || p.country?.code === "AUS",
              `Expected IND or AUS for ${p.canonicalName}, got ${p.country?.code}`
            );
          }
          await prisma.playerPool.delete({ where: { id: pool.poolId } });
        } finally {
          await prisma.user.delete({ where: { id: tempUser.id } });
        }
      } finally {
        await prisma.$disconnect();
      }
    }
  );

  it(
    "builds customizable 100-player pools cleanly with autoFillShortfall",
    { skip: !DATABASE_URL },
    async () => {
      const prisma = new PrismaClient();
      try {
        const catalogue = new CatalogueService(prisma);
        const tempUser = await prisma.user.create({
          data: { displayName: "HundredPoolTester", isGuest: true },
        });
        try {
          const pool = await catalogue.generatePool({
            ownerUserId: tempUser.id,
            name: "100 Player Custom T20I Pool",
            formatCode: "T20I",
            visibility: "PRIVATE",
            preset: "CUSTOM",
            selectionStrategy: "BALANCED_RANDOM",
            playerStatusFilter: "ALL",
            minMatches: 0,
            minRuns: 0,
            minWickets: 0,
            targetPoolSize: 100,
            autoFillShortfall: true,
            requireFormatStats: true,
            paceBowlers: 20,
            spinBowlers: 15,
            roleCounts: {
              BATTER: 35,
              BOWLER: 35,
              ALL_ROUNDER: 20,
              WICKETKEEPER: 10,
            },
            defaultBasePrice: 50,
          });
          assert.equal(pool.players.length, 100);
          await prisma.playerPool.delete({ where: { id: pool.poolId } });
        } finally {
          await prisma.user.delete({ where: { id: tempUser.id } });
        }
      } finally {
        await prisma.$disconnect();
      }
    }
  );
});
