import { z } from "zod";

export const PrimaryRoleCodeSchema = z.enum([
  "BATTER",
  "BOWLER",
  "ALL_ROUNDER",
  "WICKETKEEPER",
]);
export type PrimaryRoleCode = z.infer<typeof PrimaryRoleCodeSchema>;

export const PlayableFormatCodeSchema = z.enum(["TEST", "ODI", "T20I"]);
export type PlayableFormatCode = z.infer<typeof PlayableFormatCodeSchema>;

export const CatalogueFormatCodeSchema = z.enum([
  "TEST",
  "ODI",
  "T20I",
  "FRANCHISE_T20",
]);
export type CatalogueFormatCode = z.infer<typeof CatalogueFormatCodeSchema>;

export const AuctionModeSchema = z.enum(["HOST_CONTROLLED", "AUTOMATED"]);
export type AuctionMode = z.infer<typeof AuctionModeSchema>;

export const RoomMemberRoleSchema = z.enum([
  "HOST",
  "CO_HOST",
  "PARTICIPANT",
  "SPECTATOR",
]);
export type RoomMemberRole = z.infer<typeof RoomMemberRoleSchema>;

export const RoleQuotaRuleSchema = z.object({
  min: z.number().int().min(0),
  max: z.number().int().min(0),
});
export type RoleQuotaRule = z.infer<typeof RoleQuotaRuleSchema>;

export const BidIncrementScheduleSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("FIXED"),
    amount: z.number().int().positive(),
  }),
  z.object({
    type: z.literal("TIERED"),
    tiers: z
      .array(
        z.object({
          upTo: z.number().int().positive().nullable(),
          increment: z.number().int().positive(),
        })
      )
      .min(1),
  }),
]);
export type BidIncrementSchedule = z.infer<typeof BidIncrementScheduleSchema>;

export const AuctionRuleConfigSchema = z
  .object({
    startingPurse: z.number().int().positive(),
    minSquadSize: z.number().int().min(1),
    maxSquadSize: z.number().int().min(1),
    roleQuotas: z.record(z.string(), RoleQuotaRuleSchema),
    defaultBasePrice: z.number().int().nonnegative(),
    bidIncrementRules: BidIncrementScheduleSchema,
    minReservePerEmptySlot: z.number().int().nonnegative().default(0),
    timerSeconds: z.number().int().min(5).max(300).default(30),
    antiSnipeExtendSeconds: z.number().int().min(0).max(60).default(10),
    antiSnipeWindowSeconds: z.number().int().min(0).max(60).default(10),
    allowSpectators: z.boolean().default(true),
    preventInvalidRoleBids: z.boolean().default(true),
    enableBotBidders: z.boolean().default(false),
  })
  .refine((data) => data.maxSquadSize >= data.minSquadSize, {
    message: "maxSquadSize must be >= minSquadSize",
    path: ["maxSquadSize"],
  });
export type AuctionRuleConfig = z.infer<typeof AuctionRuleConfigSchema>;

export const CreateRoomRequestSchema = z.object({
  roomName: z.string().trim().min(2).max(80),
  hostDisplayName: z.string().trim().min(2).max(40),
});
export type CreateRoomRequest = z.infer<typeof CreateRoomRequestSchema>;

export const JoinRoomRequestSchema = z.object({
  roomCode: z.string().trim().min(4).max(16),
  displayName: z.string().trim().min(2).max(40),
  guestToken: z.string().trim().min(8).optional(),
  asSpectator: z.boolean().optional().default(false),
});
export type JoinRoomRequest = z.infer<typeof JoinRoomRequestSchema>;

export const PlaceBidPayloadSchema = z.object({
  auctionId: z.string().uuid(),
  auctionPlayerId: z.string().uuid(),
  teamId: z.string().uuid(),
  amount: z.number().int().positive(),
  clientRequestId: z.string().min(4).max(128),
});
export type PlaceBidPayload = z.infer<typeof PlaceBidPayloadSchema>;

export const PlayerSearchQuerySchema = z.object({
  query: z.string().trim().optional(),
  formatCode: CatalogueFormatCodeSchema.optional(),
  primaryRole: PrimaryRoleCodeSchema.optional(),
  countryCode: z.string().trim().optional(),
  internationalStatus: z.enum(["ACTIVE", "RETIRED"]).optional(),
  minMatches: z.coerce.number().int().min(0).optional(),
  minRuns: z.coerce.number().int().min(0).optional(),
  minWickets: z.coerce.number().int().min(0).optional(),
  eraStartYear: z.coerce.number().int().min(1877).max(2100).optional(),
  eraEndYear: z.coerce.number().int().min(1877).max(2100).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(150),
});
export type PlayerSearchQuery = z.infer<typeof PlayerSearchQuerySchema>;

export interface PlayerFormatStatView {
  formatCode: string;
  matches: number;
  innings: number;
  runs: number;
  highestScore: number | null;
  battingAverage: number | null;
  battingStrikeRate: number | null;
  wickets: number;
  bowlingAverage: number | null;
  economyRate: number | null;
  catches: number;
  stumpings: number;
  careerTotalCompleteness: string;
  matchLevelCoverage: string;
  verificationStatus: string;
}

export interface PlayerCatalogueItem {
  playerId: string;
  canonicalName: string;
  displayName: string;
  countryCode: string | null;
  primaryRole: string;
  secondaryTags: string[];
  battingStyle: string | null;
  bowlingStyle: string | null;
  internationalStatus: string;
  stats: PlayerFormatStatView[];
}

export const CreatePoolRequestSchema = z.object({
  ownerUserId: z.string().uuid(),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional(),
  formatCode: CatalogueFormatCodeSchema,
  visibility: z.enum(["PRIVATE", "SHARED"]).default("PRIVATE"),
  players: z
    .array(
      z.object({
        playerId: z.string().uuid(),
        basePrice: z.number().int().nonnegative(),
      })
    )
    .min(1),
});
export type CreatePoolRequest = z.infer<typeof CreatePoolRequestSchema>;

export const PoolPresetCodeSchema = z.enum([
  "CUSTOM",
  "BEST_TEST",
  "BEST_ODI",
  "BEST_T20I",
  "BEST_FRANCHISE_T20",
  "ALL_TIME_TEST_LEGENDS",
  "MODERN_T20I_STARS",
  "BALANCED_ALL_STARS",
]);
export type PoolPresetCode = z.infer<typeof PoolPresetCodeSchema>;

export const PoolSelectionStrategySchema = z.enum([
  "TOP_PERFORMERS",
  "BALANCED_RANDOM",
]);
export type PoolSelectionStrategy = z.infer<typeof PoolSelectionStrategySchema>;

export interface PoolPresetDefinition {
  code: PoolPresetCode;
  label: string;
  description: string;
  formatCode: CatalogueFormatCode;
  playerStatusFilter: "ALL" | "ACTIVE" | "RETIRED";
  selectionStrategy: PoolSelectionStrategy;
  requireFormatStats: boolean;
  defaultCounts: {
    batters: number;
    paceBowlers: number;
    spinBowlers: number;
    allRounders: number;
    wicketkeepers: number;
  };
}

export const POOL_PRESET_DEFINITIONS: PoolPresetDefinition[] = [
  {
    code: "BEST_T20I",
    label: "Best T20I Players",
    description: "100 top-ranked T20 International batters, pace/spin bowlers, all-rounders, and keepers.",
    formatCode: "T20I",
    playerStatusFilter: "ALL",
    selectionStrategy: "TOP_PERFORMERS",
    requireFormatStats: true,
    defaultCounts: { batters: 35, paceBowlers: 20, spinBowlers: 15, allRounders: 20, wicketkeepers: 10 },
  },
  {
    code: "BEST_TEST",
    label: "Best Test Players",
    description: "100 top-ranked Test match performers across runs, wickets, and longevity.",
    formatCode: "TEST",
    playerStatusFilter: "ALL",
    selectionStrategy: "TOP_PERFORMERS",
    requireFormatStats: true,
    defaultCounts: { batters: 35, paceBowlers: 20, spinBowlers: 15, allRounders: 20, wicketkeepers: 10 },
  },
  {
    code: "BEST_ODI",
    label: "Best ODI Players",
    description: "100 top-ranked One Day International stars based on career ODI numbers.",
    formatCode: "ODI",
    playerStatusFilter: "ALL",
    selectionStrategy: "TOP_PERFORMERS",
    requireFormatStats: true,
    defaultCounts: { batters: 35, paceBowlers: 20, spinBowlers: 15, allRounders: 20, wicketkeepers: 10 },
  },
  {
    code: "BEST_FRANCHISE_T20",
    label: "Best Franchise T20 (IPL)",
    description: "100 top performers from Franchise T20 (IPL) match records.",
    formatCode: "FRANCHISE_T20",
    playerStatusFilter: "ALL",
    selectionStrategy: "TOP_PERFORMERS",
    requireFormatStats: true,
    defaultCounts: { batters: 35, paceBowlers: 20, spinBowlers: 15, allRounders: 20, wicketkeepers: 10 },
  },
  {
    code: "ALL_TIME_TEST_LEGENDS",
    label: "All-Time Test Legends",
    description: "100 retired Test legends ranked by verified historical Test statistics.",
    formatCode: "TEST",
    playerStatusFilter: "RETIRED",
    selectionStrategy: "TOP_PERFORMERS",
    requireFormatStats: true,
    defaultCounts: { batters: 35, paceBowlers: 20, spinBowlers: 15, allRounders: 20, wicketkeepers: 10 },
  },
  {
    code: "MODERN_T20I_STARS",
    label: "Modern Active T20I Stars",
    description: "100 active and recently active T20I players ranked by T20I output.",
    formatCode: "T20I",
    playerStatusFilter: "ACTIVE",
    selectionStrategy: "TOP_PERFORMERS",
    requireFormatStats: true,
    defaultCounts: { batters: 35, paceBowlers: 20, spinBowlers: 15, allRounders: 20, wicketkeepers: 10 },
  },
  {
    code: "BALANCED_ALL_STARS",
    label: "Balanced All-Stars (Random)",
    description: "100-player seeded balanced draw across all eligible roles in the selected format.",
    formatCode: "ODI",
    playerStatusFilter: "ALL",
    selectionStrategy: "BALANCED_RANDOM",
    requireFormatStats: false,
    defaultCounts: { batters: 35, paceBowlers: 20, spinBowlers: 15, allRounders: 20, wicketkeepers: 10 },
  },
];

export const GeneratePoolRequestSchema = z.object({
  ownerUserId: z.string().uuid(),
  name: z.string().trim().min(2).max(80),
  formatCode: CatalogueFormatCodeSchema,
  visibility: z.enum(["PRIVATE", "SHARED"]).default("PRIVATE"),
  preset: PoolPresetCodeSchema.optional().default("CUSTOM"),
  selectionStrategy: PoolSelectionStrategySchema.optional().default("BALANCED_RANDOM"),
  roleCounts: z.record(PrimaryRoleCodeSchema, z.number().int().min(0)),
  paceBowlers: z.number().int().min(0).optional().default(0),
  spinBowlers: z.number().int().min(0).optional().default(0),
  playerStatusFilter: z.enum(["ALL", "ACTIVE", "RETIRED"]).optional().default("ALL"),
  countryCodes: z.array(z.string().trim()).optional(),
  minMatches: z.number().int().min(0).optional().default(0),
  minRuns: z.number().int().min(0).optional().default(0),
  minWickets: z.number().int().min(0).optional().default(0),
  eraStartYear: z.number().int().min(1877).max(2100).optional(),
  eraEndYear: z.number().int().min(1877).max(2100).optional(),
  requireFormatStats: z.boolean().optional().default(false),
  targetPoolSize: z.number().int().min(1).max(500).optional(),
  autoFillShortfall: z.boolean().optional().default(true),
  defaultBasePrice: z.number().int().nonnegative().default(50),
  seed: z.string().trim().min(1).max(64).optional(),
});
export type GeneratePoolRequest = z.infer<typeof GeneratePoolRequestSchema>;

export const TeamInputSchema = z.object({
  name: z.string().trim().min(2).max(50),
  ownerUserId: z.string().uuid().nullable().optional(),
  isBot: z.boolean().default(false),
  maxValuationMultiplier: z.number().min(1).max(10).optional().default(2.5),
});
export type TeamInput = z.infer<typeof TeamInputSchema>;

export const CreateAuctionRequestSchema = z.object({
  roomCode: z.string().trim().min(4).max(16),
  hostUserId: z.string().uuid(),
  name: z.string().trim().min(2).max(80),
  formatCode: CatalogueFormatCodeSchema,
  mode: AuctionModeSchema,
  poolId: z.string().uuid(),
  rules: AuctionRuleConfigSchema,
  teams: z.array(TeamInputSchema).min(2).max(16),
});
export type CreateAuctionRequest = z.infer<typeof CreateAuctionRequestSchema>;

export const CatalogueSyncRequestSchema = z.object({
  maxMatchesPerFormat: z.coerce.number().int().min(5).max(250).default(25),
  includeCricsheet: z.boolean().default(true),
  includeWikipediaLegends: z.boolean().default(true),
});
export type CatalogueSyncRequest = z.infer<typeof CatalogueSyncRequestSchema>;

export interface CatalogueStatsSummary {
  totalPlayers: number;
  activePlayers: number;
  retiredLegends: number;
  byFormat: Record<string, number>;
  syncInProgress: boolean;
}

export const HostControlActionSchema = z.enum([
  "START",
  "PAUSE",
  "RESUME",
  "SETTLE_LOT",
  "MARK_UNSOLD",
  "SKIP_LOT",
  "END_AUCTION",
]);
export type HostControlAction = z.infer<typeof HostControlActionSchema>;

export const HostControlRequestSchema = z.object({
  userId: z.string().uuid(),
  action: HostControlActionSchema,
});
export type HostControlRequest = z.infer<typeof HostControlRequestSchema>;

export type BidRejectionCode =
  | "UNAUTHORIZED_ROLE"
  | "LOT_NOT_ACTIVE"
  | "LOT_EXPIRED"
  | "ALREADY_HIGHEST_BIDDER"
  | "BID_TOO_LOW"
  | "SQUAD_FULL"
  | "TEAM_MIN_SQUAD_ALREADY_MET"
  | "INSUFFICIENT_PURSE"
  | "INSUFFICIENT_RESERVE_FOR_MIN_SQUAD"
  | "ROLE_QUOTA_MAX_REACHED"
  | "ROLE_QUOTA_MIN_IMPOSSIBLE";

export interface AuthoritativeLotState {
  auctionPlayerId: string;
  playerId: string;
  playerName: string;
  primaryRole: string;
  countryCode?: string | null;
  basePrice: number;
  status: "PENDING" | "ACTIVE" | "SOLD" | "UNSOLD" | "SKIPPED";
  currentHighestBid: number | null;
  highestBidderTeamId: string | null;
  lotEndsAtUtc: string | null;
  isUnsoldReauction?: boolean;
  statsSnapshot?: Record<string, unknown>;
}

export interface TeamSquadMemberView {
  auctionPlayerId: string;
  playerId: string;
  playerName: string;
  primaryRole: string;
  finalPrice: number;
}

export interface AuthoritativeTeamState {
  teamId: string;
  name: string;
  ownerUserId: string | null;
  isBot: boolean;
  remainingPurse: number;
  squadCount: number;
  roleCounts: Record<string, number>;
  squad?: TeamSquadMemberView[];
}

export interface AuthoritativeAuctionSnapshot {
  auctionId: string;
  roomCode: string;
  name: string;
  mode: AuctionMode;
  status: "DRAFT" | "LOBBY" | "LIVE" | "PAUSED" | "COMPLETED" | "CANCELLED";
  eventSequence: number;
  serverTimeUtc: string;
  rules: AuctionRuleConfig;
  currentLot: AuthoritativeLotState | null;
  teams: AuthoritativeTeamState[];
  totalLots?: number;
  completedLots?: number;
}

export const ScoringWeightsSchema = z.object({
  battingRunWeight: z.number().min(0).max(5).default(0.02),
  bowlingWicketWeight: z.number().min(0).max(20).default(2.5),
  quotaComplianceBonus: z.number().min(0).max(200).default(25),
  balanceBonusPerRole: z.number().min(0).max(50).default(10),
  purseEfficiencyWeight: z.number().min(0).max(2).default(0.02),
});
export type ScoringWeights = z.infer<typeof ScoringWeightsSchema>;

export interface SoldPlayerSummary {
  auctionPlayerId: string;
  playerId: string;
  playerName: string;
  primaryRole: string;
  countryCode: string | null;
  basePrice: number;
  finalPrice: number;
  teamId: string;
  teamName: string;
  statsSnapshot: Record<string, unknown>;
}

export interface UnsoldPlayerSummary {
  auctionPlayerId: string;
  playerId: string;
  playerName: string;
  primaryRole: string;
  countryCode: string | null;
  basePrice: number;
  reason: string;
}

export interface TeamScoreBreakdown {
  battingScore: number;
  bowlingScore: number;
  complianceBonus: number;
  balanceBonus: number;
  purseEfficiencyBonus: number;
  totalScore: number;
}

export interface TeamResultSummary {
  rank: number;
  teamId: string;
  name: string;
  isBot: boolean;
  startingPurse: number;
  remainingPurse: number;
  totalSpent: number;
  squadCount: number;
  roleDistribution: Record<string, number>;
  quotaCompliant: boolean;
  quotaViolations: string[];
  scoreBreakdown: TeamScoreBreakdown;
  squad: SoldPlayerSummary[];
}

export interface AuctionAward {
  awardKey:
    | "BEST_BARGAIN"
    | "TOP_SIGNING"
    | "STRONGEST_BATTING"
    | "BEST_BOWLING";
  title: string;
  winnerName: string;
  teamName: string;
  metricLabel: string;
  explanation: string;
}

export interface AuctionResultsSummary {
  auctionId: string;
  auctionName: string;
  roomCode: string;
  formatCode: string;
  status: string;
  completedAtUtc: string | null;
  scoringWeights: ScoringWeights;
  methodologyNote: string;
  teams: TeamResultSummary[];
  awards: AuctionAward[];
  soldPlayers: SoldPlayerSummary[];
  unsoldPlayers: UnsoldPlayerSummary[];
}

export const ResolveIdentityReviewRequestSchema = z.object({
  action: z.enum(["MERGED", "SPLIT_NEW_PLAYER", "REJECTED"]),
  targetPlayerId: z.string().uuid().optional(),
  primaryRole: PrimaryRoleCodeSchema.optional().default("BATTER"),
  countryCode: z.string().trim().optional(),
  reviewerNotes: z.string().trim().max(300).optional(),
});
export type ResolveIdentityReviewRequest = z.infer<
  typeof ResolveIdentityReviewRequestSchema
>;

export interface IdentityReviewQueueView {
  reviewId: string;
  rawName: string;
  status: string;
  sourceName: string;
  externalRecordId: string;
  matchSignals: Record<string, unknown>;
  candidates: Array<{
    playerId: string;
    canonicalName: string;
    primaryRole: string;
  }>;
  createdAtUtc: string;
}

export const NlPoolPromptRequestSchema = z.object({
  prompt: z.string().trim().min(3).max(300),
  defaultBasePrice: z.number().int().nonnegative().default(50),
});
export type NlPoolPromptRequest = z.infer<typeof NlPoolPromptRequestSchema>;

export interface NlPoolFilterTranslation {
  formatCode: CatalogueFormatCode;
  roleCounts: Partial<Record<PrimaryRoleCode, number>>;
  countryCodes: string[];
  explanation: string;
}

export const SOCKET_EVENTS = {
  ROOM_JOIN: "room:join",
  ROOM_STATE: "room:state",
  AUCTION_SYNC: "auction:sync",
  AUCTION_STATE: "auction:state",
  BID_PLACE: "bid:place",
  BID_ACCEPTED: "auction:bid_accepted",
  BID_REJECTED: "auction:bid_rejected",
  LOT_STARTED: "auction:lot_started",
  LOT_SOLD: "auction:lot_sold",
  LOT_UNSOLD: "auction:lot_unsold",
  AUCTION_PAUSED: "auction:paused",
  AUCTION_RESUMED: "auction:resumed",
  AUCTION_COMPLETED: "auction:completed",
} as const;
