-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "GenderCategory" AS ENUM ('MEN', 'WOMEN', 'MIXED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "InternationalStatus" AS ENUM ('ACTIVE', 'RETIRED', 'PARTIAL_RETIRED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('VERIFIED', 'CROSS_CHECKED', 'UNVERIFIED', 'CONFLICTING', 'PARTIAL', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "CompletenessStatus" AS ENUM ('COMPLETE', 'PARTIAL', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "MatchCoverageStatus" AS ENUM ('COMPLETE', 'PARTIAL', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "PermissionDecision" AS ENUM ('ALLOWED', 'DENIED', 'CONDITIONAL', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "ImagePermissionStatus" AS ENUM ('APPROVED', 'PLACEHOLDER_ONLY', 'RESTRICTED', 'UNREVIEWED');

-- CreateEnum
CREATE TYPE "IdentityReviewStatus" AS ENUM ('PENDING', 'MERGED', 'SPLIT_NEW_PLAYER', 'REJECTED');

-- CreateEnum
CREATE TYPE "ImportJobStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED');

-- CreateEnum
CREATE TYPE "PoolVisibility" AS ENUM ('PRIVATE', 'SHARED');

-- CreateEnum
CREATE TYPE "PoolSelectionMethod" AS ENUM ('MANUAL', 'AUTOMATIC', 'AI_ASSISTED');

-- CreateEnum
CREATE TYPE "RoomMemberRole" AS ENUM ('HOST', 'CO_HOST', 'PARTICIPANT', 'SPECTATOR');

-- CreateEnum
CREATE TYPE "AuctionMode" AS ENUM ('HOST_CONTROLLED', 'AUTOMATED');

-- CreateEnum
CREATE TYPE "AuctionStatus" AS ENUM ('DRAFT', 'LOBBY', 'LIVE', 'PAUSED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LotStatus" AS ENUM ('PENDING', 'ACTIVE', 'SOLD', 'UNSOLD', 'SKIPPED');

-- CreateTable
CREATE TABLE "sports" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "countries" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "countries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "formats" (
    "id" UUID NOT NULL,
    "sportId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,

    CONSTRAINT "formats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "competitions" (
    "id" UUID NOT NULL,
    "sportId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "level" TEXT NOT NULL,

    CONSTRAINT "competitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "sportId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "players" (
    "id" UUID NOT NULL,
    "sportId" UUID NOT NULL,
    "canonicalName" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "dateOfBirth" DATE,
    "countryId" UUID,
    "genderCategory" "GenderCategory" NOT NULL DEFAULT 'UNKNOWN',
    "primaryRoleId" UUID NOT NULL,
    "secondaryTags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "battingStyle" TEXT,
    "bowlingStyle" TEXT,
    "internationalStatus" "InternationalStatus" NOT NULL DEFAULT 'UNKNOWN',
    "playingStatusJson" JSONB,
    "roleReviewStatus" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "profileNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "player_aliases" (
    "id" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "alias" TEXT NOT NULL,
    "normalizedAlias" TEXT NOT NULL,
    "sourceId" UUID,
    "aliasType" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "player_aliases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "player_external_ids" (
    "id" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "externalPlayerId" TEXT NOT NULL,
    "externalName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "player_external_ids_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "player_roles" (
    "id" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "roleId" UUID NOT NULL,
    "formatId" UUID,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "sourceId" UUID,
    "verifiedStatus" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "validFrom" DATE,
    "validTo" DATE,

    CONSTRAINT "player_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "player_images" (
    "id" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "sourceId" UUID,
    "licenceName" TEXT,
    "attributionText" TEXT,
    "usagePermissionStatus" "ImagePermissionStatus" NOT NULL DEFAULT 'UNREVIEWED',
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "player_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_sources" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "baseUrl" TEXT,
    "sourceType" TEXT NOT NULL,
    "licenceName" TEXT,
    "licenceUrl" TEXT,
    "attributionText" TEXT,
    "usageNotes" TEXT,
    "redistributionAllowed" "PermissionDecision" NOT NULL DEFAULT 'UNKNOWN',
    "commercialUseAllowed" "PermissionDecision" NOT NULL DEFAULT 'UNKNOWN',
    "lastReviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "data_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_jobs" (
    "id" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "status" "ImportJobStatus" NOT NULL DEFAULT 'RUNNING',
    "recordsSeen" INTEGER NOT NULL DEFAULT 0,
    "recordsInserted" INTEGER NOT NULL DEFAULT 0,
    "recordsUpdated" INTEGER NOT NULL DEFAULT 0,
    "recordsRejected" INTEGER NOT NULL DEFAULT 0,
    "errorSummary" TEXT,
    "codeVersion" TEXT NOT NULL,

    CONSTRAINT "import_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_records" (
    "id" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "importJobId" UUID,
    "playerId" UUID,
    "externalRecordId" TEXT NOT NULL,
    "sourceRecordType" TEXT NOT NULL,
    "sourceUpdatedAt" TIMESTAMP(3),
    "retrievedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "coverageStart" DATE,
    "coverageEnd" DATE,
    "rawPayloadLocation" TEXT,
    "checksum" TEXT NOT NULL,
    "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "notes" TEXT,

    CONSTRAINT "source_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identity_review_queue" (
    "id" UUID NOT NULL,
    "sourceRecordId" UUID NOT NULL,
    "rawName" TEXT NOT NULL,
    "candidatePlayerIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "matchSignalsJson" JSONB NOT NULL,
    "status" "IdentityReviewStatus" NOT NULL DEFAULT 'PENDING',
    "resolvedPlayerId" UUID,
    "reviewerNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "identity_review_queue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "player_stat_observations" (
    "id" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "formatId" UUID NOT NULL,
    "competitionId" UUID,
    "sourceId" UUID NOT NULL,
    "importJobId" UUID,
    "baselineCutoffDate" DATE,
    "coverageStart" DATE,
    "coverageEnd" DATE,
    "statsJson" JSONB NOT NULL,
    "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "player_stat_observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "player_stats" (
    "id" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "formatId" UUID NOT NULL,
    "competitionId" UUID,
    "matches" INTEGER NOT NULL DEFAULT 0,
    "innings" INTEGER NOT NULL DEFAULT 0,
    "notOuts" INTEGER NOT NULL DEFAULT 0,
    "runs" INTEGER NOT NULL DEFAULT 0,
    "highestScore" INTEGER,
    "highestScoreNotOut" BOOLEAN,
    "hundreds" INTEGER NOT NULL DEFAULT 0,
    "fifties" INTEGER NOT NULL DEFAULT 0,
    "ducks" INTEGER NOT NULL DEFAULT 0,
    "ballsFaced" INTEGER,
    "fours" INTEGER,
    "sixes" INTEGER,
    "ballsBowled" INTEGER,
    "runsConceded" INTEGER,
    "wickets" INTEGER NOT NULL DEFAULT 0,
    "bestBowlingWickets" INTEGER,
    "bestBowlingRuns" INTEGER,
    "fiveWickets" INTEGER NOT NULL DEFAULT 0,
    "tenWickets" INTEGER NOT NULL DEFAULT 0,
    "catches" INTEGER NOT NULL DEFAULT 0,
    "stumpings" INTEGER NOT NULL DEFAULT 0,
    "runOuts" INTEGER,
    "careerStartDate" DATE,
    "careerEndDate" DATE,
    "baselineCutoffDate" DATE,
    "careerTotalCompleteness" "CompletenessStatus" NOT NULL DEFAULT 'UNKNOWN',
    "matchLevelCoverage" "MatchCoverageStatus" NOT NULL DEFAULT 'UNAVAILABLE',
    "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "calculationVersion" TEXT NOT NULL,
    "lastCalculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "player_stats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "player_match_stats" (
    "id" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "externalMatchId" TEXT NOT NULL,
    "matchDate" DATE,
    "formatId" UUID NOT NULL,
    "competitionId" UUID,
    "sourceId" UUID NOT NULL,
    "battingStatsJson" JSONB,
    "bowlingStatsJson" JSONB,
    "fieldingStatsJson" JSONB,
    "coverageStatus" "MatchCoverageStatus" NOT NULL DEFAULT 'COMPLETE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "player_match_stats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "player_pools" (
    "id" UUID NOT NULL,
    "ownerUserId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "formatId" UUID NOT NULL,
    "visibility" "PoolVisibility" NOT NULL DEFAULT 'PRIVATE',
    "selectionMethod" "PoolSelectionMethod" NOT NULL DEFAULT 'MANUAL',
    "rulesJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "player_pools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "player_pool_players" (
    "id" UUID NOT NULL,
    "poolId" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "displayOrder" INTEGER NOT NULL,
    "basePrice" BIGINT NOT NULL,
    "notes" TEXT,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "player_pool_players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auction_player_snapshots" (
    "id" UUID NOT NULL,
    "auctionId" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "playerNameSnapshot" TEXT NOT NULL,
    "primaryRoleSnapshot" TEXT NOT NULL,
    "countrySnapshot" TEXT,
    "statsSnapshotJson" JSONB NOT NULL,
    "basePriceSnapshot" BIGINT NOT NULL,
    "sourceSnapshotJson" JSONB NOT NULL,
    "displayOrder" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auction_player_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "displayName" TEXT NOT NULL,
    "email" TEXT,
    "guestToken" TEXT,
    "isGuest" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rooms" (
    "id" UUID NOT NULL,
    "roomCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hostUserId" UUID NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room_members" (
    "id" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "RoomMemberRole" NOT NULL DEFAULT 'PARTICIPANT',
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "room_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auctions" (
    "id" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "sportId" UUID NOT NULL,
    "formatId" UUID NOT NULL,
    "poolId" UUID,
    "name" TEXT NOT NULL,
    "mode" "AuctionMode" NOT NULL DEFAULT 'HOST_CONTROLLED',
    "status" "AuctionStatus" NOT NULL DEFAULT 'DRAFT',
    "currentLotId" UUID,
    "lotEndsAtUtc" TIMESTAMP(3),
    "eventSequence" INTEGER NOT NULL DEFAULT 0,
    "poolLockedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "auctions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auction_rules" (
    "id" UUID NOT NULL,
    "auctionId" UUID NOT NULL,
    "startingPurse" BIGINT NOT NULL,
    "minSquadSize" INTEGER NOT NULL,
    "maxSquadSize" INTEGER NOT NULL,
    "roleQuotasJson" JSONB NOT NULL,
    "defaultBasePrice" BIGINT NOT NULL,
    "bidIncrementRulesJson" JSONB NOT NULL,
    "minReservePerEmptySlot" BIGINT NOT NULL DEFAULT 0,
    "timerSeconds" INTEGER NOT NULL DEFAULT 30,
    "antiSnipeExtendSeconds" INTEGER NOT NULL DEFAULT 10,
    "antiSnipeWindowSeconds" INTEGER NOT NULL DEFAULT 10,
    "allowSpectators" BOOLEAN NOT NULL DEFAULT true,
    "preventInvalidRoleBids" BOOLEAN NOT NULL DEFAULT true,
    "enableBotBidders" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "auction_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teams" (
    "id" UUID NOT NULL,
    "auctionId" UUID NOT NULL,
    "ownerUserId" UUID,
    "name" TEXT NOT NULL,
    "isBot" BOOLEAN NOT NULL DEFAULT false,
    "botConfigJson" JSONB,
    "remainingPurse" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auction_players" (
    "id" UUID NOT NULL,
    "auctionId" UUID NOT NULL,
    "snapshotId" UUID NOT NULL,
    "lotOrder" INTEGER NOT NULL,
    "status" "LotStatus" NOT NULL DEFAULT 'PENDING',
    "currentHighestBid" BIGINT,
    "highestBidderTeamId" UUID,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "auction_players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bids" (
    "id" UUID NOT NULL,
    "auctionPlayerId" UUID NOT NULL,
    "teamId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "clientRequestId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bids_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales" (
    "id" UUID NOT NULL,
    "auctionPlayerId" UUID NOT NULL,
    "teamId" UUID NOT NULL,
    "finalPrice" BIGINT NOT NULL,
    "soldAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unsold_players" (
    "id" UUID NOT NULL,
    "auctionPlayerId" UUID NOT NULL,
    "reason" TEXT,
    "markedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "unsold_players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_squads" (
    "id" UUID NOT NULL,
    "teamId" UUID NOT NULL,
    "saleId" UUID NOT NULL,
    "acquiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_squads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auction_events" (
    "id" UUID NOT NULL,
    "auctionId" UUID NOT NULL,
    "sequenceNumber" INTEGER NOT NULL,
    "eventType" TEXT NOT NULL,
    "payloadJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auction_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sports_code_key" ON "sports"("code");

-- CreateIndex
CREATE UNIQUE INDEX "countries_code_key" ON "countries"("code");

-- CreateIndex
CREATE UNIQUE INDEX "formats_sportId_code_key" ON "formats"("sportId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "competitions_sportId_code_key" ON "competitions"("sportId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "roles_sportId_code_key" ON "roles"("sportId", "code");

-- CreateIndex
CREATE INDEX "players_canonicalName_idx" ON "players"("canonicalName");

-- CreateIndex
CREATE INDEX "players_primaryRoleId_idx" ON "players"("primaryRoleId");

-- CreateIndex
CREATE INDEX "player_aliases_normalizedAlias_idx" ON "player_aliases"("normalizedAlias");

-- CreateIndex
CREATE UNIQUE INDEX "player_aliases_playerId_normalizedAlias_key" ON "player_aliases"("playerId", "normalizedAlias");

-- CreateIndex
CREATE INDEX "player_external_ids_playerId_idx" ON "player_external_ids"("playerId");

-- CreateIndex
CREATE UNIQUE INDEX "player_external_ids_sourceId_externalPlayerId_key" ON "player_external_ids"("sourceId", "externalPlayerId");

-- CreateIndex
CREATE INDEX "player_roles_playerId_isPrimary_idx" ON "player_roles"("playerId", "isPrimary");

-- CreateIndex
CREATE INDEX "player_images_playerId_idx" ON "player_images"("playerId");

-- CreateIndex
CREATE UNIQUE INDEX "data_sources_code_key" ON "data_sources"("code");

-- CreateIndex
CREATE INDEX "import_jobs_sourceId_startedAt_idx" ON "import_jobs"("sourceId", "startedAt");

-- CreateIndex
CREATE INDEX "source_records_playerId_idx" ON "source_records"("playerId");

-- CreateIndex
CREATE UNIQUE INDEX "source_records_sourceId_externalRecordId_checksum_key" ON "source_records"("sourceId", "externalRecordId", "checksum");

-- CreateIndex
CREATE INDEX "identity_review_queue_status_idx" ON "identity_review_queue"("status");

-- CreateIndex
CREATE INDEX "player_stat_observations_playerId_formatId_competitionId_idx" ON "player_stat_observations"("playerId", "formatId", "competitionId");

-- CreateIndex
CREATE UNIQUE INDEX "player_stats_playerId_formatId_competitionId_key" ON "player_stats"("playerId", "formatId", "competitionId");

-- CreateIndex
CREATE INDEX "player_match_stats_externalMatchId_idx" ON "player_match_stats"("externalMatchId");

-- CreateIndex
CREATE UNIQUE INDEX "player_match_stats_playerId_externalMatchId_sourceId_key" ON "player_match_stats"("playerId", "externalMatchId", "sourceId");

-- CreateIndex
CREATE INDEX "player_pools_ownerUserId_idx" ON "player_pools"("ownerUserId");

-- CreateIndex
CREATE UNIQUE INDEX "player_pool_players_poolId_playerId_key" ON "player_pool_players"("poolId", "playerId");

-- CreateIndex
CREATE INDEX "auction_player_snapshots_auctionId_displayOrder_idx" ON "auction_player_snapshots"("auctionId", "displayOrder");

-- CreateIndex
CREATE UNIQUE INDEX "auction_player_snapshots_auctionId_playerId_key" ON "auction_player_snapshots"("auctionId", "playerId");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_guestToken_key" ON "users"("guestToken");

-- CreateIndex
CREATE UNIQUE INDEX "rooms_roomCode_key" ON "rooms"("roomCode");

-- CreateIndex
CREATE UNIQUE INDEX "room_members_roomId_userId_key" ON "room_members"("roomId", "userId");

-- CreateIndex
CREATE INDEX "auctions_roomId_status_idx" ON "auctions"("roomId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "auction_rules_auctionId_key" ON "auction_rules"("auctionId");

-- CreateIndex
CREATE UNIQUE INDEX "teams_auctionId_name_key" ON "teams"("auctionId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "auction_players_snapshotId_key" ON "auction_players"("snapshotId");

-- CreateIndex
CREATE INDEX "auction_players_auctionId_lotOrder_idx" ON "auction_players"("auctionId", "lotOrder");

-- CreateIndex
CREATE INDEX "bids_auctionPlayerId_amount_idx" ON "bids"("auctionPlayerId", "amount");

-- CreateIndex
CREATE UNIQUE INDEX "bids_auctionPlayerId_clientRequestId_key" ON "bids"("auctionPlayerId", "clientRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_auctionPlayerId_key" ON "sales"("auctionPlayerId");

-- CreateIndex
CREATE UNIQUE INDEX "unsold_players_auctionPlayerId_key" ON "unsold_players"("auctionPlayerId");

-- CreateIndex
CREATE UNIQUE INDEX "team_squads_saleId_key" ON "team_squads"("saleId");

-- CreateIndex
CREATE INDEX "team_squads_teamId_idx" ON "team_squads"("teamId");

-- CreateIndex
CREATE UNIQUE INDEX "auction_events_auctionId_sequenceNumber_key" ON "auction_events"("auctionId", "sequenceNumber");

-- AddForeignKey
ALTER TABLE "formats" ADD CONSTRAINT "formats_sportId_fkey" FOREIGN KEY ("sportId") REFERENCES "sports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitions" ADD CONSTRAINT "competitions_sportId_fkey" FOREIGN KEY ("sportId") REFERENCES "sports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roles" ADD CONSTRAINT "roles_sportId_fkey" FOREIGN KEY ("sportId") REFERENCES "sports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "players" ADD CONSTRAINT "players_sportId_fkey" FOREIGN KEY ("sportId") REFERENCES "sports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "players" ADD CONSTRAINT "players_countryId_fkey" FOREIGN KEY ("countryId") REFERENCES "countries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "players" ADD CONSTRAINT "players_primaryRoleId_fkey" FOREIGN KEY ("primaryRoleId") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_aliases" ADD CONSTRAINT "player_aliases_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_aliases" ADD CONSTRAINT "player_aliases_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "data_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_external_ids" ADD CONSTRAINT "player_external_ids_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_external_ids" ADD CONSTRAINT "player_external_ids_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "data_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_roles" ADD CONSTRAINT "player_roles_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_roles" ADD CONSTRAINT "player_roles_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_roles" ADD CONSTRAINT "player_roles_formatId_fkey" FOREIGN KEY ("formatId") REFERENCES "formats"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_roles" ADD CONSTRAINT "player_roles_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "data_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_images" ADD CONSTRAINT "player_images_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_images" ADD CONSTRAINT "player_images_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "data_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "data_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_records" ADD CONSTRAINT "source_records_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "data_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_records" ADD CONSTRAINT "source_records_importJobId_fkey" FOREIGN KEY ("importJobId") REFERENCES "import_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_records" ADD CONSTRAINT "source_records_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identity_review_queue" ADD CONSTRAINT "identity_review_queue_sourceRecordId_fkey" FOREIGN KEY ("sourceRecordId") REFERENCES "source_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_stat_observations" ADD CONSTRAINT "player_stat_observations_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_stat_observations" ADD CONSTRAINT "player_stat_observations_formatId_fkey" FOREIGN KEY ("formatId") REFERENCES "formats"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_stat_observations" ADD CONSTRAINT "player_stat_observations_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "competitions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_stat_observations" ADD CONSTRAINT "player_stat_observations_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "data_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_stat_observations" ADD CONSTRAINT "player_stat_observations_importJobId_fkey" FOREIGN KEY ("importJobId") REFERENCES "import_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_stats" ADD CONSTRAINT "player_stats_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_stats" ADD CONSTRAINT "player_stats_formatId_fkey" FOREIGN KEY ("formatId") REFERENCES "formats"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_stats" ADD CONSTRAINT "player_stats_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "competitions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_match_stats" ADD CONSTRAINT "player_match_stats_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_match_stats" ADD CONSTRAINT "player_match_stats_formatId_fkey" FOREIGN KEY ("formatId") REFERENCES "formats"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_match_stats" ADD CONSTRAINT "player_match_stats_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "competitions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_match_stats" ADD CONSTRAINT "player_match_stats_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "data_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_pools" ADD CONSTRAINT "player_pools_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_pools" ADD CONSTRAINT "player_pools_formatId_fkey" FOREIGN KEY ("formatId") REFERENCES "formats"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_pool_players" ADD CONSTRAINT "player_pool_players_poolId_fkey" FOREIGN KEY ("poolId") REFERENCES "player_pools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_pool_players" ADD CONSTRAINT "player_pool_players_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auction_player_snapshots" ADD CONSTRAINT "auction_player_snapshots_auctionId_fkey" FOREIGN KEY ("auctionId") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auction_player_snapshots" ADD CONSTRAINT "auction_player_snapshots_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_hostUserId_fkey" FOREIGN KEY ("hostUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_members" ADD CONSTRAINT "room_members_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_members" ADD CONSTRAINT "room_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_sportId_fkey" FOREIGN KEY ("sportId") REFERENCES "sports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_formatId_fkey" FOREIGN KEY ("formatId") REFERENCES "formats"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_poolId_fkey" FOREIGN KEY ("poolId") REFERENCES "player_pools"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auction_rules" ADD CONSTRAINT "auction_rules_auctionId_fkey" FOREIGN KEY ("auctionId") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_auctionId_fkey" FOREIGN KEY ("auctionId") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auction_players" ADD CONSTRAINT "auction_players_auctionId_fkey" FOREIGN KEY ("auctionId") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auction_players" ADD CONSTRAINT "auction_players_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "auction_player_snapshots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auction_players" ADD CONSTRAINT "auction_players_highestBidderTeamId_fkey" FOREIGN KEY ("highestBidderTeamId") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bids" ADD CONSTRAINT "bids_auctionPlayerId_fkey" FOREIGN KEY ("auctionPlayerId") REFERENCES "auction_players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bids" ADD CONSTRAINT "bids_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bids" ADD CONSTRAINT "bids_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_auctionPlayerId_fkey" FOREIGN KEY ("auctionPlayerId") REFERENCES "auction_players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unsold_players" ADD CONSTRAINT "unsold_players_auctionPlayerId_fkey" FOREIGN KEY ("auctionPlayerId") REFERENCES "auction_players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_squads" ADD CONSTRAINT "team_squads_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_squads" ADD CONSTRAINT "team_squads_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "sales"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auction_events" ADD CONSTRAINT "auction_events_auctionId_fkey" FOREIGN KEY ("auctionId") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

