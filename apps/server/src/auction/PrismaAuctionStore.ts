import crypto from "node:crypto";
import { PrismaClient, Prisma } from "@prisma/client";
import {
  AuctionRuleConfigSchema,
  type AuctionRuleConfig,
  type AuthoritativeAuctionSnapshot,
  type AuthoritativeLotState,
  type AuthoritativeTeamState,
  type CreateAuctionRequest,
  type CreateRoomRequest,
  type JoinRoomRequest,
  type RoomMemberRole,
  type SoldPlayerSummary,
  type UnsoldPlayerSummary,
} from "@auction-arena/shared";
import type { ResultsComputationInput } from "@auction-arena/auction-engine";
import type {
  AuctionStore,
  BotTeamValuationConfig,
  GuestRoomSession,
  LotSettlementRecord,
  PersistedEventRecord,
  RoomDetailsView,
} from "./AuctionManager.js";

function toSafeNumber(value: bigint | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return typeof value === "bigint" ? Number(value) : value;
}

function generateRoomCode(): string {
  return crypto.randomBytes(3).toString("hex").toUpperCase();
}

export class PrismaAuctionStore implements AuctionStore {
  constructor(private readonly prisma: PrismaClient) {}

  async createRoom(req: CreateRoomRequest): Promise<GuestRoomSession> {
    const roomCode = generateRoomCode();
    const guestToken = crypto.randomUUID();

    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          displayName: req.hostDisplayName,
          guestToken,
          isGuest: true,
        },
      });

      const room = await tx.room.create({
        data: {
          roomCode,
          name: req.roomName,
          hostUserId: user.id,
          members: {
            create: {
              userId: user.id,
              role: "HOST",
            },
          },
        },
      });

      return { user, room };
    });

    return {
      roomId: created.room.id,
      roomCode: created.room.roomCode,
      roomName: created.room.name,
      userId: created.user.id,
      displayName: created.user.displayName,
      guestToken,
      role: "HOST",
    };
  }

  async joinRoom(req: JoinRoomRequest): Promise<GuestRoomSession> {
    const normalizedCode = req.roomCode.toUpperCase();
    const room = await this.prisma.room.findUnique({
      where: { roomCode: normalizedCode },
    });

    if (!room) {
      throw new Error(`Room '${normalizedCode}' not found.`);
    }

    if (req.guestToken) {
      const existingUser = await this.prisma.user.findUnique({
        where: { guestToken: req.guestToken },
      });
      if (existingUser) {
        const membership = await this.prisma.roomMember.findUnique({
          where: {
            roomId_userId: { roomId: room.id, userId: existingUser.id },
          },
        });
        if (membership) {
          return {
            roomId: room.id,
            roomCode: room.roomCode,
            roomName: room.name,
            userId: existingUser.id,
            displayName: existingUser.displayName,
            guestToken: req.guestToken,
            role: membership.role,
          };
        }
      }
    }

    const guestToken = req.guestToken ?? crypto.randomUUID();
    const role: RoomMemberRole = req.asSpectator ? "SPECTATOR" : "PARTICIPANT";

    const joined = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.upsert({
        where: { guestToken },
        update: { displayName: req.displayName },
        create: {
          displayName: req.displayName,
          guestToken,
          isGuest: true,
        },
      });

      await tx.roomMember.upsert({
        where: { roomId_userId: { roomId: room.id, userId: user.id } },
        update: {},
        create: {
          roomId: room.id,
          userId: user.id,
          role,
        },
      });

      return user;
    });

    return {
      roomId: room.id,
      roomCode: room.roomCode,
      roomName: room.name,
      userId: joined.id,
      displayName: joined.displayName,
      guestToken,
      role,
    };
  }

  async getRoomDetails(roomCode: string): Promise<RoomDetailsView | null> {
    const room = await this.prisma.room.findUnique({
      where: { roomCode: roomCode.toUpperCase() },
      include: {
        members: {
          include: { user: { select: { id: true, displayName: true } } },
          orderBy: { joinedAt: "asc" },
        },
        auctions: {
          include: { format: { select: { code: true } } },
          orderBy: { createdAt: "desc" },
        },
      },
    });
    if (!room) return null;

    return {
      roomId: room.id,
      roomCode: room.roomCode,
      roomName: room.name,
      members: room.members.map((m) => ({
        userId: m.user.id,
        displayName: m.user.displayName,
        role: m.role,
      })),
      auctions: room.auctions.map((a) => ({
        auctionId: a.id,
        name: a.name,
        mode: a.mode,
        status: a.status,
        formatCode: a.format.code,
      })),
    };
  }

  async getMemberRole(roomCode: string, userId: string): Promise<RoomMemberRole | null> {
    const member = await this.prisma.roomMember.findFirst({
      where: {
        userId,
        room: { roomCode: roomCode.toUpperCase() },
      },
      select: { role: true },
    });
    return member?.role ?? null;
  }

  async createAuctionFromPool(
    req: CreateAuctionRequest
  ): Promise<AuthoritativeAuctionSnapshot> {
    const normalizedCode = req.roomCode.toUpperCase();
    const room = await this.prisma.room.findUnique({
      where: { roomCode: normalizedCode },
      include: {
        members: {
          include: { user: { select: { id: true, displayName: true } } },
          orderBy: { joinedAt: "asc" },
        },
      },
    });
    if (!room) {
      throw new Error(`Room '${normalizedCode}' not found.`);
    }

    const hostMember = room.members.find((m) => m.userId === req.hostUserId);
    if (!hostMember || (hostMember.role !== "HOST" && hostMember.role !== "CO_HOST")) {
      throw new Error("Only the room host or co-host can configure an auction.");
    }

    // Ensure every active (non-spectator) member currently in the room has a bidding team,
    // even if the host browser had stale member state when launching.
    const teamsToCreate = [...req.teams];
    for (const member of room.members) {
      if (member.role === "SPECTATOR") continue;
      const alreadyHasTeam = teamsToCreate.some(
        (t) => !t.isBot && t.ownerUserId === member.userId
      );
      if (!alreadyHasTeam) {
        teamsToCreate.push({
          name: `${member.user.displayName} XI`,
          ownerUserId: member.userId,
          isBot: false,
          maxValuationMultiplier: 2.5,
        });
      }
    }
    const humanTeamsCount = teamsToCreate.filter((t) => !t.isBot).length;
    const filteredTeams =
      !req.rules.enableBotBidders && humanTeamsCount >= 2
        ? teamsToCreate.filter((t) => !t.isBot)
        : teamsToCreate;

    // Ensure every team has a unique name within the auction (even if guests share display names).
    const usedTeamNames = new Set<string>();
    const finalTeams = filteredTeams.map((team) => {
      const baseName = team.name.trim() || "Squad XI";
      let candidate = baseName;
      let suffix = 2;
      while (usedTeamNames.has(candidate.toLowerCase())) {
        candidate = `${baseName} #${suffix}`;
        suffix += 1;
      }
      usedTeamNames.add(candidate.toLowerCase());
      return { ...team, name: candidate };
    });

    const format = await this.prisma.format.findFirstOrThrow({
      where: { code: req.formatCode },
    });

    const pool = await this.prisma.playerPool.findUnique({
      where: { id: req.poolId },
      include: {
        players: {
          orderBy: { displayOrder: "asc" },
          include: {
            player: {
              include: {
                country: { select: { code: true } },
                primaryRole: { select: { code: true } },
                stats: {
                  where: { formatId: format.id },
                },
              },
            },
          },
        },
      },
    });

    if (!pool || pool.players.length === 0) {
      throw new Error("Selected player pool was not found or is empty.");
    }

    const auctionId = await this.prisma.$transaction(async (tx) => {
      const auction = await tx.auction.create({
        data: {
          roomId: room.id,
          sportId: format.sportId,
          formatId: format.id,
          poolId: pool.id,
          name: req.name,
          mode: req.mode,
          status: "LOBBY",
          poolLockedAt: new Date(),
        },
      });

      await tx.auctionRule.create({
        data: {
          auctionId: auction.id,
          startingPurse: BigInt(req.rules.startingPurse),
          minSquadSize: req.rules.minSquadSize,
          maxSquadSize: req.rules.maxSquadSize,
          roleQuotasJson: req.rules.roleQuotas as Prisma.InputJsonValue,
          defaultBasePrice: BigInt(req.rules.defaultBasePrice),
          bidIncrementRulesJson: req.rules.bidIncrementRules as Prisma.InputJsonValue,
          minReservePerEmptySlot: BigInt(req.rules.minReservePerEmptySlot),
          timerSeconds: req.rules.timerSeconds,
          antiSnipeExtendSeconds: req.rules.antiSnipeExtendSeconds,
          antiSnipeWindowSeconds: req.rules.antiSnipeWindowSeconds,
          allowSpectators: req.rules.allowSpectators,
          preventInvalidRoleBids: req.rules.preventInvalidRoleBids,
          enableBotBidders: req.rules.enableBotBidders,
        },
      });

      for (const team of finalTeams) {
        await tx.team.create({
          data: {
            auctionId: auction.id,
            name: team.name,
            ownerUserId: team.isBot ? null : (team.ownerUserId ?? null),
            isBot: team.isBot,
            botConfigJson: team.isBot
              ? ({ maxValuationMultiplier: team.maxValuationMultiplier } as Prisma.InputJsonValue)
              : Prisma.JsonNull,
            remainingPurse: BigInt(req.rules.startingPurse),
          },
        });
      }

      // Lock immutable player snapshots & create PENDING lots.
      for (const entry of pool.players) {
        const formatStat = entry.player.stats[0] ?? null;
        const snapshot = await tx.auctionPlayerSnapshot.create({
          data: {
            auctionId: auction.id,
            playerId: entry.playerId,
            playerNameSnapshot: entry.player.canonicalName,
            primaryRoleSnapshot: entry.player.primaryRole.code,
            countrySnapshot: entry.player.country?.code ?? null,
            statsSnapshotJson: (formatStat
              ? {
                  formatCode: req.formatCode,
                  matches: formatStat.matches,
                  innings: formatStat.innings,
                  runs: formatStat.runs,
                  wickets: formatStat.wickets,
                  completeness: formatStat.careerTotalCompleteness,
                  verificationStatus: formatStat.verificationStatus,
                }
              : {
                  formatCode: req.formatCode,
                  completeness: "UNAVAILABLE",
                }) as Prisma.InputJsonValue,
            basePriceSnapshot: entry.basePrice,
            sourceSnapshotJson: {
              lockedAt: new Date().toISOString(),
              poolId: pool.id,
            } as Prisma.InputJsonValue,
            displayOrder: entry.displayOrder,
          },
        });

        await tx.auctionPlayer.create({
          data: {
            auctionId: auction.id,
            snapshotId: snapshot.id,
            lotOrder: entry.displayOrder,
            status: "PENDING",
          },
        });
      }

      return auction.id;
    });

    const createdSnapshot = await this.getAuctionSnapshot(auctionId);
    if (!createdSnapshot) {
      throw new Error("Created auction could not be loaded.");
    }
    return createdSnapshot;
  }

  async getAuctionSnapshot(auctionId: string): Promise<AuthoritativeAuctionSnapshot | null> {
    const auction = await this.prisma.auction.findUnique({
      where: { id: auctionId },
      include: {
        room: { select: { roomCode: true } },
        rules: true,
        teams: {
          include: {
            squadEntries: {
              orderBy: { acquiredAt: "asc" },
              include: {
                sale: {
                  include: {
                    auctionPlayer: {
                      include: {
                        snapshot: {
                          select: {
                            playerId: true,
                            playerNameSnapshot: true,
                            primaryRoleSnapshot: true,
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          orderBy: { name: "asc" },
        },
        lots: {
          include: { snapshot: true },
          orderBy: { lotOrder: "asc" },
        },
      },
    });

    if (!auction || !auction.rules) {
      return null;
    }

    const rules: AuctionRuleConfig = AuctionRuleConfigSchema.parse({
      startingPurse: toSafeNumber(auction.rules.startingPurse),
      minSquadSize: auction.rules.minSquadSize,
      maxSquadSize: auction.rules.maxSquadSize,
      roleQuotas: auction.rules.roleQuotasJson,
      defaultBasePrice: toSafeNumber(auction.rules.defaultBasePrice),
      bidIncrementRules: auction.rules.bidIncrementRulesJson,
      minReservePerEmptySlot: toSafeNumber(auction.rules.minReservePerEmptySlot),
      timerSeconds: auction.rules.timerSeconds,
      antiSnipeExtendSeconds: auction.rules.antiSnipeExtendSeconds,
      antiSnipeWindowSeconds: auction.rules.antiSnipeWindowSeconds,
      allowSpectators: auction.rules.allowSpectators,
      preventInvalidRoleBids: auction.rules.preventInvalidRoleBids,
      enableBotBidders: auction.rules.enableBotBidders,
    });

    const teams: AuthoritativeTeamState[] = auction.teams.map((team) => {
      const roleCounts: Record<string, number> = {};
      const squad = team.squadEntries.map((entry) => {
        const snap = entry.sale.auctionPlayer.snapshot;
        const role = snap.primaryRoleSnapshot;
        roleCounts[role] = (roleCounts[role] ?? 0) + 1;
        return {
          auctionPlayerId: entry.sale.auctionPlayerId,
          playerId: snap.playerId,
          playerName: snap.playerNameSnapshot,
          primaryRole: role,
          finalPrice: toSafeNumber(entry.sale.finalPrice),
        };
      });
      return {
        teamId: team.id,
        name: team.name,
        ownerUserId: team.ownerUserId,
        isBot: team.isBot,
        remainingPurse: toSafeNumber(team.remainingPurse),
        squadCount: team.squadEntries.length,
        roleCounts,
        squad,
      };
    });

    const activeLot =
      auction.lots.find((l) => l.id === auction.currentLotId) ??
      auction.lots.find((l) => l.status === "ACTIVE") ??
      null;

    const activeSourceMeta = activeLot
      ? (activeLot.snapshot.sourceSnapshotJson as { isUnsoldReauction?: boolean } | null)
      : null;

    const currentLot: AuthoritativeLotState | null = activeLot
      ? {
          auctionPlayerId: activeLot.id,
          playerId: activeLot.snapshot.playerId,
          playerName: activeLot.snapshot.playerNameSnapshot,
          primaryRole: activeLot.snapshot.primaryRoleSnapshot,
          countryCode: activeLot.snapshot.countrySnapshot ?? null,
          basePrice: toSafeNumber(activeLot.snapshot.basePriceSnapshot),
          status: activeLot.status,
          currentHighestBid:
            activeLot.currentHighestBid !== null
              ? toSafeNumber(activeLot.currentHighestBid)
              : null,
          highestBidderTeamId: activeLot.highestBidderTeamId,
          lotEndsAtUtc: auction.lotEndsAtUtc
            ? auction.lotEndsAtUtc.toISOString()
            : null,
          isUnsoldReauction: Boolean(activeSourceMeta?.isUnsoldReauction),
          statsSnapshot: activeLot.snapshot.statsSnapshotJson as Record<string, unknown>,
        }
      : null;

    const completedLots = auction.lots.filter(
      (l) => l.status === "SOLD" || l.status === "UNSOLD" || l.status === "SKIPPED"
    ).length;

    return {
      auctionId: auction.id,
      roomCode: auction.room.roomCode,
      name: auction.name,
      mode: auction.mode,
      status: auction.status,
      eventSequence: auction.eventSequence,
      serverTimeUtc: new Date().toISOString(),
      rules,
      currentLot,
      teams,
      totalLots: auction.lots.length,
      completedLots,
    };
  }

  async getNextPendingLot(auctionId: string): Promise<{ lotId: string } | null> {
    const nextLot = await this.prisma.auctionPlayer.findFirst({
      where: { auctionId, status: "PENDING" },
      orderBy: { lotOrder: "asc" },
      select: { id: true },
    });
    return nextLot ? { lotId: nextLot.id } : null;
  }

  async activateFirstLot(
    auctionId: string,
    lotEndsAtUtc: Date,
    event: PersistedEventRecord
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const firstLot = await tx.auctionPlayer.findFirstOrThrow({
        where: { auctionId, status: "PENDING" },
        orderBy: { lotOrder: "asc" },
      });

      await tx.auctionPlayer.update({
        where: { id: firstLot.id },
        data: { status: "ACTIVE" },
      });

      await tx.auction.update({
        where: { id: auctionId },
        data: {
          status: "LIVE",
          currentLotId: firstLot.id,
          lotEndsAtUtc,
          startedAt: new Date(),
          eventSequence: event.sequenceNumber,
        },
      });

      await tx.auctionEvent.create({
        data: {
          auctionId,
          sequenceNumber: event.sequenceNumber,
          eventType: event.eventType,
          payloadJson: {
            ...event.payload,
            auctionPlayerId: firstLot.id,
          } as Prisma.InputJsonValue,
        },
      });
    });
  }

  async updateAuctionStatus(
    auctionId: string,
    status: "LIVE" | "PAUSED",
    lotEndsAtUtc: Date | null,
    event: PersistedEventRecord
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.auction.update({
        where: { id: auctionId },
        data: {
          status,
          lotEndsAtUtc,
          eventSequence: event.sequenceNumber,
        },
      });

      await tx.auctionEvent.create({
        data: {
          auctionId,
          sequenceNumber: event.sequenceNumber,
          eventType: event.eventType,
          payloadJson: event.payload as Prisma.InputJsonValue,
        },
      });
    });
  }

  async getEventsSince(
    auctionId: string,
    afterSequence: number
  ): Promise<PersistedEventRecord[]> {
    const rows = await this.prisma.auctionEvent.findMany({
      where: {
        auctionId,
        sequenceNumber: { gt: afterSequence },
      },
      orderBy: { sequenceNumber: "asc" },
    });

    return rows.map((row) => ({
      sequenceNumber: row.sequenceNumber,
      eventType: row.eventType,
      payload: row.payloadJson as Record<string, unknown>,
      createdAtUtc: row.createdAt.toISOString(),
    }));
  }

  async saveAuctionSnapshot(_snapshot: AuthoritativeAuctionSnapshot): Promise<void> {
    // Snapshot state is created through domain mutations in PostgreSQL.
  }

  async hasBidRequest(
    auctionPlayerId: string,
    clientRequestId: string
  ): Promise<PersistedEventRecord | null> {
    const existingBid = await this.prisma.bid.findUnique({
      where: {
        auctionPlayerId_clientRequestId: { auctionPlayerId, clientRequestId },
      },
      include: {
        auctionPlayer: {
          select: { auctionId: true },
        },
      },
    });
    if (!existingBid) return null;

    const matchingEvent = await this.prisma.auctionEvent.findFirst({
      where: {
        auctionId: existingBid.auctionPlayer.auctionId,
        eventType: "BID_ACCEPTED",
      },
      orderBy: { sequenceNumber: "desc" },
    });

    if (!matchingEvent) {
      return {
        sequenceNumber: 0,
        eventType: "BID_ACCEPTED",
        payload: {
          auctionPlayerId,
          teamId: existingBid.teamId,
          amount: toSafeNumber(existingBid.amount),
        },
        createdAtUtc: existingBid.createdAt.toISOString(),
      };
    }

    return {
      sequenceNumber: matchingEvent.sequenceNumber,
      eventType: matchingEvent.eventType,
      payload: matchingEvent.payloadJson as Record<string, unknown>,
      createdAtUtc: matchingEvent.createdAt.toISOString(),
    };
  }

  async recordBidAccepted(
    auctionPlayerId: string,
    clientRequestId: string,
    event: PersistedEventRecord,
    snapshot: AuthoritativeAuctionSnapshot,
    meta?: { teamId: string; userId: string; amount: number }
  ): Promise<void> {
    if (!snapshot.currentLot) {
      throw new Error("Cannot record bid without an active lot.");
    }
    const teamId = meta?.teamId ?? snapshot.currentLot.highestBidderTeamId;
    const amount = meta?.amount ?? snapshot.currentLot.currentHighestBid;
    const team = snapshot.teams.find((t) => t.teamId === teamId);
    const userId = meta?.userId ?? team?.ownerUserId;

    if (!teamId || amount === null) {
      throw new Error("Missing teamId or amount for Prisma bid persistence.");
    }

    await this.prisma.$transaction(async (tx) => {
      // Bot bids attribute to the room host user record when bot team has no human owner.
      let effectiveUserId = userId;
      if (!effectiveUserId) {
        const auctionRow = await tx.auction.findUniqueOrThrow({
          where: { id: snapshot.auctionId },
          include: { room: { select: { hostUserId: true } } },
        });
        effectiveUserId = auctionRow.room.hostUserId;
      }

      const lot = await tx.auctionPlayer.findUniqueOrThrow({
        where: { id: auctionPlayerId },
        select: { version: true, status: true },
      });

      if (lot.status !== "ACTIVE") {
        throw new Error("Lot is no longer ACTIVE.");
      }

      const updated = await tx.auctionPlayer.updateMany({
        where: { id: auctionPlayerId, version: lot.version, status: "ACTIVE" },
        data: {
          currentHighestBid: BigInt(amount),
          highestBidderTeamId: teamId,
          version: { increment: 1 },
        },
      });

      if (updated.count !== 1) {
        throw new Error("Concurrent lot modification detected; retry bid.");
      }

      await tx.bid.create({
        data: {
          auctionPlayerId,
          teamId,
          userId: effectiveUserId,
          amount: BigInt(amount),
          clientRequestId,
        },
      });

      await tx.auction.update({
        where: { id: snapshot.auctionId },
        data: {
          eventSequence: event.sequenceNumber,
          lotEndsAtUtc: snapshot.currentLot?.lotEndsAtUtc
            ? new Date(snapshot.currentLot.lotEndsAtUtc)
            : null,
        },
      });

      await tx.auctionEvent.create({
        data: {
          auctionId: snapshot.auctionId,
          sequenceNumber: event.sequenceNumber,
          eventType: event.eventType,
          payloadJson: event.payload as Prisma.InputJsonValue,
        },
      });
    });
  }

  async settleLotAtomically(input: LotSettlementRecord): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const lot = await tx.auctionPlayer.findUniqueOrThrow({
        where: { id: input.auctionPlayerId },
        select: { version: true, status: true },
      });

      if (lot.status !== "ACTIVE") {
        throw new Error("Lot has already been settled.");
      }

      const newLotStatus = input.soldToTeamId ? "SOLD" : "UNSOLD";
      const updatedLot = await tx.auctionPlayer.updateMany({
        where: { id: input.auctionPlayerId, version: lot.version, status: "ACTIVE" },
        data: {
          status: newLotStatus,
          version: { increment: 1 },
        },
      });

      if (updatedLot.count !== 1) {
        throw new Error("Concurrent lot settlement detected.");
      }

      if (input.soldToTeamId && input.finalPrice !== null) {
        const sale = await tx.sale.create({
          data: {
            auctionPlayerId: input.auctionPlayerId,
            teamId: input.soldToTeamId,
            finalPrice: BigInt(input.finalPrice),
          },
        });

        await tx.teamSquadEntry.create({
          data: {
            teamId: input.soldToTeamId,
            saleId: sale.id,
          },
        });

        await tx.team.update({
          where: { id: input.soldToTeamId },
          data: {
            remainingPurse: { decrement: BigInt(input.finalPrice) },
          },
        });
      } else {
        await tx.unsoldPlayer.create({
          data: {
            auctionPlayerId: input.auctionPlayerId,
            reason: input.reason ?? "NO_BIDS",
          },
        });
      }

      if (input.nextLotId) {
        await tx.auctionPlayer.update({
          where: { id: input.nextLotId },
          data: { status: "ACTIVE" },
        });
      }

      await tx.auction.update({
        where: { id: input.auctionId },
        data: {
          status: input.nextAuctionStatus,
          currentLotId: input.nextLotId,
          lotEndsAtUtc: input.nextLotEndsAtUtc,
          eventSequence: input.event.sequenceNumber,
          completedAt: input.nextAuctionStatus === "COMPLETED" ? new Date() : null,
        },
      });

      await tx.auctionEvent.create({
        data: {
          auctionId: input.auctionId,
          sequenceNumber: input.event.sequenceNumber,
          eventType: input.event.eventType,
          payloadJson: input.event.payload as Prisma.InputJsonValue,
        },
      });
    });
  }

  async endAuctionAtomically(
    auctionId: string,
    activeLotId: string | null,
    event: PersistedEventRecord
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      if (activeLotId) {
        const res = await tx.auctionPlayer.updateMany({
          where: { id: activeLotId, status: "ACTIVE" },
          data: { status: "UNSOLD", version: { increment: 1 } },
        });
        if (res.count === 1) {
          await tx.unsoldPlayer.upsert({
            where: { auctionPlayerId: activeLotId },
            update: { reason: "HOST_ENDED_AUCTION" },
            create: {
              auctionPlayerId: activeLotId,
              reason: "HOST_ENDED_AUCTION",
            },
          });
        }
      }

      await tx.auction.update({
        where: { id: auctionId },
        data: {
          status: "COMPLETED",
          currentLotId: null,
          lotEndsAtUtc: null,
          completedAt: new Date(),
          eventSequence: event.sequenceNumber,
        },
      });

      await tx.auctionEvent.create({
        data: {
          auctionId,
          sequenceNumber: event.sequenceNumber,
          eventType: event.eventType,
          payloadJson: event.payload as Prisma.InputJsonValue,
        },
      });
    });
  }

  async activateUnsoldReauctionIfNeeded(
    auctionId: string,
    timerSeconds: number,
    nowUtc: Date
  ): Promise<{ event: PersistedEventRecord; count: number } | null> {
    return this.prisma.$transaction(async (tx) => {
      const auction = await tx.auction.findUnique({
        where: { id: auctionId },
        include: {
          rules: true,
          teams: {
            include: {
              squadEntries: { select: { id: true } },
            },
          },
          lots: {
            include: { snapshot: true },
            orderBy: { lotOrder: "asc" },
          },
        },
      });

      if (!auction || !auction.rules) return null;

      const minSquadSize = auction.rules.minSquadSize;
      const shortTeams = auction.teams.filter(
        (t) => t.squadEntries.length < minSquadSize
      );
      if (shortTeams.length === 0) return null;

      const eligibleUnsold = auction.lots.filter((l) => {
        if (l.status !== "UNSOLD") return false;
        const meta = l.snapshot.sourceSnapshotJson as {
          reauctionedOnce?: boolean;
        } | null;
        return !meta?.reauctionedOnce;
      });

      if (eligibleUnsold.length === 0) return null;

      await tx.unsoldPlayer.deleteMany({
        where: { auctionPlayerId: { in: eligibleUnsold.map((l) => l.id) } },
      });

      const maxOrder = auction.lots.reduce(
        (max, l) => Math.max(max, l.lotOrder),
        0
      );

      for (let idx = 0; idx < eligibleUnsold.length; idx += 1) {
        const lot = eligibleUnsold[idx];
        const prevMeta = (lot.snapshot.sourceSnapshotJson ?? {}) as Record<
          string,
          unknown
        >;
        await tx.auctionPlayerSnapshot.update({
          where: { id: lot.snapshot.id },
          data: {
            sourceSnapshotJson: {
              ...prevMeta,
              reauctionedOnce: true,
              isUnsoldReauction: true,
            } as Prisma.InputJsonValue,
          },
        });
        await tx.auctionPlayer.update({
          where: { id: lot.id },
          data: {
            lotOrder: maxOrder + 1 + idx,
            status: idx === 0 ? "ACTIVE" : "PENDING",
            currentHighestBid: null,
            highestBidderTeamId: null,
            version: { increment: 1 },
          },
        });
      }

      const lotEndsAtUtc = new Date(nowUtc.getTime() + timerSeconds * 1000);
      const nextSequence = auction.eventSequence + 1;
      const firstUnsold = eligibleUnsold[0];

      await tx.auction.update({
        where: { id: auctionId },
        data: {
          status: "LIVE",
          currentLotId: firstUnsold.id,
          lotEndsAtUtc,
          completedAt: null,
          eventSequence: nextSequence,
        },
      });

      const event: PersistedEventRecord = {
        sequenceNumber: nextSequence,
        eventType: "LOT_STARTED",
        payload: {
          auctionPlayerId: firstUnsold.id,
          unsoldReauctionBatch: true,
          count: eligibleUnsold.length,
          shortTeamsCount: shortTeams.length,
          lotEndsAtUtc: lotEndsAtUtc.toISOString(),
        },
        createdAtUtc: nowUtc.toISOString(),
      };

      await tx.auctionEvent.create({
        data: {
          auctionId,
          sequenceNumber: event.sequenceNumber,
          eventType: event.eventType,
          payloadJson: event.payload as Prisma.InputJsonValue,
        },
      });

      return { event, count: eligibleUnsold.length };
    });
  }

  async getBotConfigs(auctionId: string): Promise<BotTeamValuationConfig[]> {
    const bots = await this.prisma.team.findMany({
      where: { auctionId, isBot: true },
      select: { id: true, botConfigJson: true },
    });

    return bots.map((b) => {
      const cfg = (b.botConfigJson ?? {}) as { maxValuationMultiplier?: number };
      return {
        teamId: b.id,
        maxValuationMultiplier: cfg.maxValuationMultiplier ?? 2.5,
      };
    });
  }

  async listActiveAutomatedAuctionIds(): Promise<string[]> {
    const rows = await this.prisma.auction.findMany({
      where: { mode: "AUTOMATED", status: "LIVE" },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async getAuctionResultsInput(
    auctionId: string
  ): Promise<ResultsComputationInput | null> {
    const auction = await this.prisma.auction.findUnique({
      where: { id: auctionId },
      include: {
        room: { select: { roomCode: true } },
        format: { select: { code: true } },
        rules: true,
        teams: { orderBy: { name: "asc" } },
        lots: {
          orderBy: { lotOrder: "asc" },
          include: {
            snapshot: true,
            sale: true,
            unsoldRecord: true,
          },
        },
      },
    });

    if (!auction || !auction.rules) {
      return null;
    }

    const rules = AuctionRuleConfigSchema.parse({
      startingPurse: toSafeNumber(auction.rules.startingPurse),
      minSquadSize: auction.rules.minSquadSize,
      maxSquadSize: auction.rules.maxSquadSize,
      roleQuotas: auction.rules.roleQuotasJson,
      defaultBasePrice: toSafeNumber(auction.rules.defaultBasePrice),
      bidIncrementRules: auction.rules.bidIncrementRulesJson,
      minReservePerEmptySlot: toSafeNumber(auction.rules.minReservePerEmptySlot),
      timerSeconds: auction.rules.timerSeconds,
      antiSnipeExtendSeconds: auction.rules.antiSnipeExtendSeconds,
      antiSnipeWindowSeconds: auction.rules.antiSnipeWindowSeconds,
      allowSpectators: auction.rules.allowSpectators,
      preventInvalidRoleBids: auction.rules.preventInvalidRoleBids,
      enableBotBidders: auction.rules.enableBotBidders,
    });

    const teamNameById = new Map(auction.teams.map((t) => [t.id, t.name]));
    const soldPlayers: SoldPlayerSummary[] = [];
    const unsoldPlayers: UnsoldPlayerSummary[] = [];

    for (const lot of auction.lots) {
      if (lot.sale) {
        soldPlayers.push({
          auctionPlayerId: lot.id,
          playerId: lot.snapshot.playerId,
          playerName: lot.snapshot.playerNameSnapshot,
          primaryRole: lot.snapshot.primaryRoleSnapshot,
          countryCode: lot.snapshot.countrySnapshot,
          basePrice: toSafeNumber(lot.snapshot.basePriceSnapshot),
          finalPrice: toSafeNumber(lot.sale.finalPrice),
          teamId: lot.sale.teamId,
          teamName: teamNameById.get(lot.sale.teamId) ?? "Team",
          statsSnapshot: lot.snapshot.statsSnapshotJson as Record<string, unknown>,
        });
      } else if (lot.unsoldRecord || lot.status === "UNSOLD" || lot.status === "SKIPPED") {
        unsoldPlayers.push({
          auctionPlayerId: lot.id,
          playerId: lot.snapshot.playerId,
          playerName: lot.snapshot.playerNameSnapshot,
          primaryRole: lot.snapshot.primaryRoleSnapshot,
          countryCode: lot.snapshot.countrySnapshot,
          basePrice: toSafeNumber(lot.snapshot.basePriceSnapshot),
          reason: lot.unsoldRecord?.reason ?? lot.status,
        });
      }
    }

    return {
      auctionId: auction.id,
      auctionName: auction.name,
      roomCode: auction.room.roomCode,
      formatCode: auction.format.code,
      status: auction.status,
      completedAtUtc: auction.completedAt ? auction.completedAt.toISOString() : null,
      rules,
      teams: auction.teams.map((t) => ({
        teamId: t.id,
        name: t.name,
        isBot: t.isBot,
        remainingPurse: toSafeNumber(t.remainingPurse),
      })),
      soldPlayers,
      unsoldPlayers,
    };
  }
}
