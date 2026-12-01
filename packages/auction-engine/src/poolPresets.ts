import type {
  CatalogueFormatCode,
  PoolPresetCode,
  PoolSelectionStrategy,
} from "@auction-arena/shared";

export type BowlingCategory = "PACE" | "SPIN" | "UNKNOWN";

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
    description: "Top-performing T20 International batters, pace/spin bowlers, all-rounders, and keepers.",
    formatCode: "T20I",
    playerStatusFilter: "ALL",
    selectionStrategy: "TOP_PERFORMERS",
    requireFormatStats: true,
    defaultCounts: { batters: 5, paceBowlers: 3, spinBowlers: 2, allRounders: 3, wicketkeepers: 2 },
  },
  {
    code: "BEST_TEST",
    label: "Best Test Players",
    description: "Top-ranked Test match performers across runs, wickets, and longevity.",
    formatCode: "TEST",
    playerStatusFilter: "ALL",
    selectionStrategy: "TOP_PERFORMERS",
    requireFormatStats: true,
    defaultCounts: { batters: 5, paceBowlers: 3, spinBowlers: 2, allRounders: 3, wicketkeepers: 2 },
  },
  {
    code: "BEST_ODI",
    label: "Best ODI Players",
    description: "Top-ranked One Day International stars based on career ODI numbers.",
    formatCode: "ODI",
    playerStatusFilter: "ALL",
    selectionStrategy: "TOP_PERFORMERS",
    requireFormatStats: true,
    defaultCounts: { batters: 5, paceBowlers: 3, spinBowlers: 2, allRounders: 3, wicketkeepers: 2 },
  },
  {
    code: "BEST_FRANCHISE_T20",
    label: "Best Franchise T20 (IPL)",
    description: "Top performers from Franchise T20 (IPL) match records.",
    formatCode: "FRANCHISE_T20",
    playerStatusFilter: "ALL",
    selectionStrategy: "TOP_PERFORMERS",
    requireFormatStats: true,
    defaultCounts: { batters: 5, paceBowlers: 3, spinBowlers: 2, allRounders: 3, wicketkeepers: 2 },
  },
  {
    code: "ALL_TIME_TEST_LEGENDS",
    label: "All-Time Test Legends",
    description: "Top retired Test legends ranked by verified historical Test statistics.",
    formatCode: "TEST",
    playerStatusFilter: "RETIRED",
    selectionStrategy: "TOP_PERFORMERS",
    requireFormatStats: true,
    defaultCounts: { batters: 5, paceBowlers: 3, spinBowlers: 2, allRounders: 3, wicketkeepers: 2 },
  },
  {
    code: "MODERN_T20I_STARS",
    label: "Modern Active T20I Stars",
    description: "Active and recently active T20I players ranked by T20I output.",
    formatCode: "T20I",
    playerStatusFilter: "ACTIVE",
    selectionStrategy: "TOP_PERFORMERS",
    requireFormatStats: true,
    defaultCounts: { batters: 4, paceBowlers: 2, spinBowlers: 1, allRounders: 2, wicketkeepers: 1 },
  },
  {
    code: "BALANCED_ALL_STARS",
    label: "Balanced All-Stars (Random)",
    description: "Seeded balanced draw across all eligible roles in the selected format.",
    formatCode: "ODI",
    playerStatusFilter: "ALL",
    selectionStrategy: "BALANCED_RANDOM",
    requireFormatStats: false,
    defaultCounts: { batters: 4, paceBowlers: 3, spinBowlers: 2, allRounders: 2, wicketkeepers: 2 },
  },
];

/**
 * Classify a player's bowling style string into PACE, SPIN, or UNKNOWN.
 */
export function classifyBowlingStyle(bowlingStyle: string | null | undefined): BowlingCategory {
  if (!bowlingStyle) return "UNKNOWN";
  const text = bowlingStyle.toLowerCase();

  // Check explicit spin terminology first ("slow left-arm orthodox", "leg break", "off-break", etc.).
  const isSpin =
    /\b(?:spin|off[- ]?break|leg[- ]?break|orthodox|googly|chinaman|wrist|unorthodox)\b/.test(
      text
    );
  const isPace = /\b(?:fast|medium|seam|swing)\b/.test(text);

  if (isSpin && !isPace) return "SPIN";
  if (isPace && !isSpin) return "PACE";
  if (isSpin && isPace) return "PACE"; // Primary listed style first on dual-tag players
  return "UNKNOWN";
}

export interface PlayerFormatPerformanceInput {
  matches: number;
  runs: number;
  wickets: number;
}

/**
 * Deterministic format-performance score used for "Best <Format> Players" pool ranking.
 */
export function scorePlayerForFormat(
  stats: PlayerFormatPerformanceInput | null | undefined,
  primaryRole: string
): number {
  if (!stats) return 0;
  const { matches, runs, wickets } = stats;

  if (primaryRole === "BOWLER") {
    return Number((wickets * 25 + matches * 3 + runs * 0.25).toFixed(2));
  }
  if (primaryRole === "ALL_ROUNDER") {
    return Number((runs * 1.0 + wickets * 22 + matches * 3).toFixed(2));
  }
  return Number((runs * 1.2 + matches * 3 + wickets * 5).toFixed(2));
}
