import crypto from "node:crypto";
import { PrismaClient, Prisma } from "@prisma/client";
import type {
  CreatePoolRequest,
  GeneratePoolRequest,
  IdentityReviewQueueView,
  NlPoolPromptRequest,
  PlayerCatalogueItem,
  PlayerFormatStatView,
  PlayerSearchQuery,
  ResolveIdentityReviewRequest,
} from "@auction-arena/shared";
import {
  classifyBowlingStyle,
  scorePlayerForFormat,
  translateNaturalLanguagePoolPrompt,
} from "@auction-arena/auction-engine";

function computeBattingAverage(runs: number, innings: number, notOuts: number): number | null {
  const dismissals = innings - notOuts;
  if (dismissals <= 0) return null;
  return Number((runs / dismissals).toFixed(2));
}

function computeBattingStrikeRate(runs: number, ballsFaced: number | null): number | null {
  if (!ballsFaced || ballsFaced <= 0) return null;
  return Number(((runs / ballsFaced) * 100).toFixed(2));
}

function computeBowlingAverage(runsConceded: number | null, wickets: number): number | null {
  if (runsConceded === null || wickets <= 0) return null;
  return Number((runsConceded / wickets).toFixed(2));
}

function computeEconomy(runsConceded: number | null, ballsBowled: number | null): number | null {
  if (runsConceded === null || !ballsBowled || ballsBowled <= 0) return null;
  return Number((runsConceded / (ballsBowled / 6)).toFixed(2));
}

function seededShuffle<T>(items: T[], seedText: string): T[] {
  const result = [...items];
  let hash = crypto.createHash("sha256").update(seedText).digest();
  for (let i = result.length - 1; i > 0; i -= 1) {
    hash = crypto.createHash("sha256").update(hash).digest();
    const rand = hash.readUInt32BE(0);
    const j = rand % (i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function buildPlayerStatCriteriaFilter(opts: {
  formatId?: string;
  formatCode?: string;
  requireFormatStats?: boolean;
  minMatches?: number;
  minRuns?: number;
  minWickets?: number;
  eraStartYear?: number;
  eraEndYear?: number;
}): Prisma.PlayerStatWhereInput | undefined {
  if (
    opts.eraStartYear !== undefined &&
    opts.eraEndYear !== undefined &&
    opts.eraStartYear > opts.eraEndYear
  ) {
    throw new Error("eraStartYear cannot be greater than eraEndYear.");
  }

  const hasCriteria =
    Boolean(opts.requireFormatStats) ||
    Boolean(opts.formatCode) ||
    (opts.minMatches ?? 0) > 0 ||
    (opts.minRuns ?? 0) > 0 ||
    (opts.minWickets ?? 0) > 0 ||
    opts.eraStartYear !== undefined ||
    opts.eraEndYear !== undefined;

  if (!hasCriteria) {
    return undefined;
  }

  const statWhere: Prisma.PlayerStatWhereInput = {};
  if (opts.formatId) {
    statWhere.formatId = opts.formatId;
  } else if (opts.formatCode) {
    statWhere.format = { code: opts.formatCode };
  }
  if (opts.minMatches && opts.minMatches > 0) {
    statWhere.matches = { gte: opts.minMatches };
  }
  if (opts.minRuns && opts.minRuns > 0) {
    statWhere.runs = { gte: opts.minRuns };
  }
  if (opts.minWickets && opts.minWickets > 0) {
    statWhere.wickets = { gte: opts.minWickets };
  }
  if (opts.eraStartYear !== undefined) {
    statWhere.careerEndDate = {
      gte: new Date(Date.UTC(opts.eraStartYear, 0, 1)),
    };
  }
  if (opts.eraEndYear !== undefined) {
    statWhere.careerStartDate = {
      lte: new Date(Date.UTC(opts.eraEndYear, 11, 31)),
    };
  }
  return statWhere;
}

export class CatalogueService {
  constructor(private readonly prisma: PrismaClient) {}

  async searchPlayers(query: PlayerSearchQuery): Promise<PlayerCatalogueItem[]> {
    const where: Prisma.PlayerWhereInput = {};

    if (query.query) {
      where.OR = [
        { canonicalName: { contains: query.query, mode: "insensitive" } },
        { displayName: { contains: query.query, mode: "insensitive" } },
        {
          aliases: {
            some: {
              alias: { contains: query.query, mode: "insensitive" },
            },
          },
        },
      ];
    }

    if (query.primaryRole) {
      where.primaryRole = { code: query.primaryRole };
    }

    if (query.countryCode) {
      where.country = { code: query.countryCode.toUpperCase() };
    }

    const statFilter = buildPlayerStatCriteriaFilter({
      formatCode: query.formatCode,
      minMatches: query.minMatches,
      minRuns: query.minRuns,
      minWickets: query.minWickets,
      eraStartYear: query.eraStartYear,
      eraEndYear: query.eraEndYear,
    });
    if (statFilter) {
      where.stats = { some: statFilter };
    }

    if (query.internationalStatus) {
      where.internationalStatus =
        query.internationalStatus === "ACTIVE"
          ? { in: ["ACTIVE", "PARTIAL_RETIRED"] }
          : query.internationalStatus;
    }

    const rows = await this.prisma.player.findMany({
      where,
      take: query.limit,
      orderBy: { canonicalName: "asc" },
      include: {
        country: { select: { code: true } },
        primaryRole: { select: { code: true } },
        stats: {
          include: { format: { select: { code: true } } },
        },
      },
    });

    return rows.map((p) => {
      const stats: PlayerFormatStatView[] = p.stats.map((s) => ({
        formatCode: s.format.code,
        matches: s.matches,
        innings: s.innings,
        runs: s.runs,
        highestScore: s.highestScore,
        battingAverage: computeBattingAverage(s.runs, s.innings, s.notOuts),
        battingStrikeRate: computeBattingStrikeRate(s.runs, s.ballsFaced),
        wickets: s.wickets,
        bowlingAverage: computeBowlingAverage(s.runsConceded, s.wickets),
        economyRate: computeEconomy(s.runsConceded, s.ballsBowled),
        catches: s.catches,
        stumpings: s.stumpings,
        careerTotalCompleteness: s.careerTotalCompleteness,
        matchLevelCoverage: s.matchLevelCoverage,
        verificationStatus: s.verificationStatus,
      }));

      return {
        playerId: p.id,
        canonicalName: p.canonicalName,
        displayName: p.displayName,
        countryCode: p.country?.code ?? null,
        primaryRole: p.primaryRole.code,
        secondaryTags: p.secondaryTags,
        battingStyle: p.battingStyle,
        bowlingStyle: p.bowlingStyle,
        internationalStatus: p.internationalStatus,
        stats,
      };
    });
  }

  async createPool(req: CreatePoolRequest) {
    const seen = new Set<string>();
    for (const entry of req.players) {
      if (seen.has(entry.playerId)) {
        throw new Error(`Duplicate player '${entry.playerId}' in pool selection.`);
      }
      seen.add(entry.playerId);
    }

    const format = await this.prisma.format.findFirstOrThrow({
      where: { code: req.formatCode },
    });

    const pool = await this.prisma.playerPool.create({
      data: {
        ownerUserId: req.ownerUserId,
        name: req.name,
        description: req.description,
        formatId: format.id,
        visibility: req.visibility,
        selectionMethod: "MANUAL",
        players: {
          create: req.players.map((entry, idx) => ({
            playerId: entry.playerId,
            displayOrder: idx + 1,
            basePrice: BigInt(entry.basePrice),
          })),
        },
      },
      include: {
        format: { select: { code: true } },
        players: {
          orderBy: { displayOrder: "asc" },
          include: {
            player: {
              include: { primaryRole: { select: { code: true } } },
            },
          },
        },
      },
    });

    return {
      poolId: pool.id,
      name: pool.name,
      formatCode: pool.format.code,
      selectionMethod: pool.selectionMethod,
      playerCount: pool.players.length,
      players: pool.players.map((p) => ({
        playerId: p.playerId,
        canonicalName: p.player.canonicalName,
        primaryRole: p.player.primaryRole.code,
        basePrice: Number(p.basePrice),
        displayOrder: p.displayOrder,
      })),
    };
  }

  async generatePool(req: GeneratePoolRequest) {
    const format = await this.prisma.format.findFirstOrThrow({
      where: { code: req.formatCode },
    });
    const seed = req.seed ?? crypto.randomBytes(6).toString("hex");

    const where: Prisma.PlayerWhereInput = {};
    if (req.playerStatusFilter === "ACTIVE") {
      where.internationalStatus = { in: ["ACTIVE", "PARTIAL_RETIRED"] };
    } else if (req.playerStatusFilter === "RETIRED") {
      where.internationalStatus = "RETIRED";
    }
    if (req.countryCodes && req.countryCodes.length > 0) {
      where.country = {
        code: { in: req.countryCodes.map((c) => c.toUpperCase()) },
      };
    }
    const statFilter = buildPlayerStatCriteriaFilter({
      formatId: format.id,
      requireFormatStats: req.requireFormatStats,
      minMatches: req.minMatches,
      minRuns: req.minRuns,
      minWickets: req.minWickets,
      eraStartYear: req.eraStartYear,
      eraEndYear: req.eraEndYear,
    });
    if (statFilter) {
      where.stats = { some: statFilter };
    }

    const candidates = await this.prisma.player.findMany({
      where,
      include: {
        primaryRole: { select: { code: true } },
        stats: { where: { formatId: format.id } },
      },
      orderBy: { canonicalName: "asc" },
    });

    const rankCandidates = <T extends (typeof candidates)[number]>(
      items: T[],
      salt: string
    ): T[] => {
      if (req.selectionStrategy === "TOP_PERFORMERS") {
        // Deterministic descending score, using seeded shuffle only to break ties.
        const tieBroken = seededShuffle(items, `${seed}:${salt}`);
        return tieBroken.sort((a, b) => {
          const scoreA = scorePlayerForFormat(a.stats[0], a.primaryRole.code);
          const scoreB = scorePlayerForFormat(b.stats[0], b.primaryRole.code);
          return scoreB - scoreA;
        });
      }
      return seededShuffle(items, `${seed}:${salt}`);
    };

    if (candidates.length === 0) {
      throw new Error(
        `No players in the database match format '${req.formatCode}' with your current filters.`
      );
    }

    const autoFill = req.autoFillShortfall ?? true;
    const selected: Array<{
      playerId: string;
      canonicalName: string;
      primaryRole: string;
      bowlingCategory: string;
      performanceScore: number;
    }> = [];
    const usedIds = new Set<string>();
    const warnings: string[] = [];

    const addPicked = (picked: (typeof candidates)[number]) => {
      usedIds.add(picked.id);
      selected.push({
        playerId: picked.id,
        canonicalName: picked.canonicalName,
        primaryRole: picked.primaryRole.code,
        bowlingCategory: classifyBowlingStyle(picked.bowlingStyle),
        performanceScore: scorePlayerForFormat(picked.stats[0], picked.primaryRole.code),
      });
    };

    // Handle explicit pace & spin bowler targets first when requested.
    const paceTarget = req.paceBowlers ?? 0;
    const spinTarget = req.spinBowlers ?? 0;
    if (paceTarget > 0 || spinTarget > 0) {
      const allBowlers = rankCandidates(
        candidates.filter((c) => c.primaryRole.code === "BOWLER"),
        "BOWLER_ALL"
      );

      const pickTypedBowlers = (targetType: "PACE" | "SPIN", count: number) => {
        if (count <= 0) return;
        const exact = allBowlers.filter(
          (b) => !usedIds.has(b.id) && classifyBowlingStyle(b.bowlingStyle) === targetType
        );
        for (const b of exact.slice(0, count)) {
          addPicked(b);
        }
        const remainingNeeded = count - Math.min(count, exact.length);
        if (remainingNeeded > 0) {
          const fallback = allBowlers.filter(
            (b) => !usedIds.has(b.id) && classifyBowlingStyle(b.bowlingStyle) === "UNKNOWN"
          );
          const extra = allBowlers.filter((b) => !usedIds.has(b.id));
          const pool = [...fallback, ...extra.filter((b) => !fallback.includes(b))];
          if (pool.length < remainingNeeded && !autoFill) {
            throw new Error(
              `Not enough BOWLER players for ${targetType}: requested ${count}, only ${exact.length + pool.length} available.`
            );
          }
          const pickedFallback = pool.slice(0, remainingNeeded);
          for (const b of pickedFallback) {
            addPicked(b);
          }
          if (pickedFallback.length < remainingNeeded) {
            warnings.push(
              `Found ${exact.length + pickedFallback.length} ${targetType}/fallback bowlers (requested ${count}); topping up remaining slots from other roles.`
            );
          } else {
            warnings.push(
              `Found ${exact.length} bowler(s) with verified ${targetType} style; filled ${remainingNeeded} remaining ${targetType} slot(s) from unclassified bowlers.`
            );
          }
        }
      };

      pickTypedBowlers("PACE", paceTarget);
      pickTypedBowlers("SPIN", spinTarget);
    }

    for (const [roleCode, targetCount] of Object.entries(req.roleCounts)) {
      if (!targetCount || targetCount <= 0) continue;
      // For BOWLER, roleCounts.BOWLER represents total bowlers if pace+spin were also set.
      const alreadyPickedForRole = selected.filter((s) => s.primaryRole === roleCode).length;
      const needed = Math.max(0, targetCount - alreadyPickedForRole);
      if (needed === 0) continue;

      const rolePool = rankCandidates(
        candidates.filter((c) => c.primaryRole.code === roleCode && !usedIds.has(c.id)),
        roleCode
      );
      if (rolePool.length < needed && !autoFill) {
        throw new Error(
          `Not enough players for primary role '${roleCode}': requested ${targetCount}, found ${alreadyPickedForRole + rolePool.length}.`
        );
      }
      const pickedForRole = rolePool.slice(0, needed);
      for (const picked of pickedForRole) {
        addPicked(picked);
      }
      if (pickedForRole.length < needed) {
        warnings.push(
          `Found ${alreadyPickedForRole + pickedForRole.length} ${roleCode} players matching criteria (requested ${targetCount}); filling shortfall from other eligible players.`
        );
      }
    }

    const requestedRoleTotal = Math.max(
      paceTarget + spinTarget,
      Object.values(req.roleCounts).reduce((sum, count) => sum + (count || 0), 0)
    );
    const desiredTotal = Math.max(req.targetPoolSize ?? 0, requestedRoleTotal);
    if (desiredTotal > selected.length) {
      const remainingPool = rankCandidates(
        candidates.filter((c) => !usedIds.has(c.id)),
        "AUTO_FILL"
      );
      const fillCount = desiredTotal - selected.length;
      for (const picked of remainingPool.slice(0, fillCount)) {
        addPicked(picked);
      }
      if (selected.length < desiredTotal) {
        warnings.push(
          `Criteria matched ${selected.length} total players in the database (requested ${desiredTotal}). Loosen filters or sync more matches to reach ${desiredTotal}.`
        );
      }
    }

    const ordered =
      req.selectionStrategy === "TOP_PERFORMERS"
        ? selected
        : seededShuffle(selected, `${seed}:order`);
    const explanation = {
      seed,
      preset: req.preset,
      selectionStrategy: req.selectionStrategy,
      formatCode: req.formatCode,
      playerStatusFilter: req.playerStatusFilter,
      countryCodes: req.countryCodes ?? [],
      minMatches: req.minMatches ?? 0,
      minRuns: req.minRuns ?? 0,
      minWickets: req.minWickets ?? 0,
      eraStartYear: req.eraStartYear ?? null,
      eraEndYear: req.eraEndYear ?? null,
      targetPoolSize: desiredTotal,
      autoFillShortfall: autoFill,
      requireFormatStats: req.requireFormatStats,
      paceBowlers: paceTarget,
      spinBowlers: spinTarget,
      roleCounts: req.roleCounts,
      totalSelected: ordered.length,
      warnings,
    };

    const pool = await this.prisma.playerPool.create({
      data: {
        ownerUserId: req.ownerUserId,
        name: req.name,
        formatId: format.id,
        visibility: req.visibility,
        selectionMethod: "AUTOMATIC",
        rulesJson: explanation,
        players: {
          create: ordered.map((entry, idx) => ({
            playerId: entry.playerId,
            displayOrder: idx + 1,
            basePrice: BigInt(req.defaultBasePrice),
          })),
        },
      },
    });

    return {
      poolId: pool.id,
      name: pool.name,
      formatCode: req.formatCode,
      selectionMethod: pool.selectionMethod,
      explanation,
      warnings,
      players: ordered.map((entry, idx) => ({
        ...entry,
        basePrice: req.defaultBasePrice,
        displayOrder: idx + 1,
      })),
    };
  }

  async listPools(ownerUserId?: string) {
    const pools = await this.prisma.playerPool.findMany({
      where: ownerUserId
        ? { OR: [{ ownerUserId }, { visibility: "SHARED" }] }
        : { visibility: "SHARED" },
      orderBy: { createdAt: "desc" },
      include: {
        format: { select: { code: true } },
        players: {
          orderBy: { displayOrder: "asc" },
          include: {
            player: {
              include: { primaryRole: { select: { code: true } } },
            },
          },
        },
      },
    });

    return pools.map((pool) => ({
      poolId: pool.id,
      name: pool.name,
      formatCode: pool.format.code,
      selectionMethod: pool.selectionMethod,
      playerCount: pool.players.length,
      players: pool.players.map((p) => ({
        playerId: p.playerId,
        canonicalName: p.player.canonicalName,
        primaryRole: p.player.primaryRole.code,
        basePrice: Number(p.basePrice),
        displayOrder: p.displayOrder,
      })),
    }));
  }

  async previewNlPool(req: NlPoolPromptRequest) {
    const translation = translateNaturalLanguagePoolPrompt(req.prompt);
    const allPlayers = await this.searchPlayers({ limit: 200 });
    const countrySet = new Set(translation.countryCodes);

    const eligible = allPlayers.filter(
      (p) =>
        countrySet.size === 0 || (p.countryCode !== null && countrySet.has(p.countryCode))
    );

    const picked: Array<{
      playerId: string;
      canonicalName: string;
      primaryRole: string;
      countryCode: string | null;
      basePrice: number;
    }> = [];
    const used = new Set<string>();
    const warnings: string[] = [];

    for (const [roleCode, target] of Object.entries(translation.roleCounts)) {
      if (!target || target <= 0) continue;
      const matches = eligible.filter(
        (p) => p.primaryRole === roleCode && !used.has(p.playerId)
      );
      if (matches.length < target) {
        warnings.push(
          `Requested ${target} ${roleCode}(s), but only ${matches.length} verified match(es) exist in the catalogue.`
        );
      }
      for (const m of matches.slice(0, target)) {
        used.add(m.playerId);
        picked.push({
          playerId: m.playerId,
          canonicalName: m.canonicalName,
          primaryRole: m.primaryRole,
          countryCode: m.countryCode,
          basePrice: req.defaultBasePrice,
        });
      }
    }

    return {
      translation,
      warnings,
      players: picked,
    };
  }

  async listIdentityReviews(
    status: "PENDING" | "MERGED" | "SPLIT_NEW_PLAYER" | "REJECTED" = "PENDING"
  ): Promise<IdentityReviewQueueView[]> {
    const items = await this.prisma.identityReviewItem.findMany({
      where: { status },
      orderBy: { createdAt: "asc" },
      include: {
        sourceRecord: {
          include: { source: { select: { name: true } } },
        },
      },
    });

    const allCandidateIds = Array.from(
      new Set(items.flatMap((i) => i.candidatePlayerIds))
    );

    const players = await this.prisma.player.findMany({
      where: allCandidateIds.length > 0 ? { id: { in: allCandidateIds } } : undefined,
      take: allCandidateIds.length > 0 ? undefined : 50,
      orderBy: { canonicalName: "asc" },
      include: { primaryRole: { select: { code: true } } },
    });
    const playerById = new Map(players.map((p) => [p.id, p]));

    return items.map((item) => {
      const specificCandidates = item.candidatePlayerIds
        .map((id) => playerById.get(id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p));
      const pool = specificCandidates.length > 0 ? specificCandidates : players;

      return {
        reviewId: item.id,
        rawName: item.rawName,
        status: item.status,
        sourceName: item.sourceRecord.source.name,
        externalRecordId: item.sourceRecord.externalRecordId,
        matchSignals: item.matchSignalsJson as Record<string, unknown>,
        candidates: pool.map((p) => ({
          playerId: p.id,
          canonicalName: p.canonicalName,
          primaryRole: p.primaryRole.code,
        })),
        createdAtUtc: item.createdAt.toISOString(),
      };
    });
  }

  async resolveIdentityReview(
    reviewId: string,
    req: ResolveIdentityReviewRequest
  ) {
    const item = await this.prisma.identityReviewItem.findUnique({
      where: { id: reviewId },
      include: { sourceRecord: true },
    });
    if (!item) {
      throw new Error("Identity review item not found.");
    }
    if (item.status !== "PENDING") {
      throw new Error(`Review item is already resolved (${item.status}).`);
    }

    const normalizedAlias = item.rawName
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    return this.prisma.$transaction(async (tx) => {
      let resolvedPlayerId: string | null = null;

      if (req.action === "MERGED") {
        if (!req.targetPlayerId) {
          throw new Error("targetPlayerId is required when merging.");
        }
        resolvedPlayerId = req.targetPlayerId;
        if (normalizedAlias) {
          await tx.playerAlias.upsert({
            where: {
              playerId_normalizedAlias: {
                playerId: resolvedPlayerId,
                normalizedAlias,
              },
            },
            update: {},
            create: {
              playerId: resolvedPlayerId,
              alias: item.rawName,
              normalizedAlias,
              sourceId: item.sourceRecord.sourceId,
              aliasType: "MANUAL_REVIEW_MERGE",
            },
          });
        }
      } else if (req.action === "SPLIT_NEW_PLAYER") {
        const sport = await tx.sport.findUniqueOrThrow({ where: { code: "cricket" } });
        const role = await tx.role.findUniqueOrThrow({
          where: { sportId_code: { sportId: sport.id, code: req.primaryRole } },
        });
        const country = req.countryCode
          ? await tx.country.findUnique({
              where: { code: req.countryCode.toUpperCase() },
            })
          : null;

        const createdPlayer = await tx.player.create({
          data: {
            sportId: sport.id,
            canonicalName: item.rawName,
            displayName: item.rawName,
            primaryRoleId: role.id,
            countryId: country?.id ?? null,
            genderCategory: "MEN",
            roleReviewStatus: "VERIFIED",
          },
        });
        resolvedPlayerId = createdPlayer.id;

        if (normalizedAlias) {
          await tx.playerAlias.create({
            data: {
              playerId: createdPlayer.id,
              alias: item.rawName,
              normalizedAlias,
              sourceId: item.sourceRecord.sourceId,
              aliasType: "MANUAL_REVIEW_SPLIT",
            },
          });
        }
      }

      const updated = await tx.identityReviewItem.update({
        where: { id: reviewId },
        data: {
          status: req.action,
          resolvedPlayerId,
          reviewerNotes: req.reviewerNotes,
          resolvedAt: new Date(),
        },
      });

      return {
        reviewId: updated.id,
        status: updated.status,
        resolvedPlayerId: updated.resolvedPlayerId,
      };
    });
  }
}
