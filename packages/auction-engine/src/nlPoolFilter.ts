import type {
  CatalogueFormatCode,
  NlPoolFilterTranslation,
  PrimaryRoleCode,
} from "@auction-arena/shared";

const ROLE_PATTERNS: Array<{ role: PrimaryRoleCode; regex: RegExp }> = [
  { role: "BATTER", regex: /(\d+)\s*(?:batters?|batsmen|batsman)/i },
  { role: "BOWLER", regex: /(\d+)\s*(?:bowlers?)/i },
  { role: "ALL_ROUNDER", regex: /(\d+)\s*(?:all[- ]?rounders?)/i },
  { role: "WICKETKEEPER", regex: /(\d+)\s*(?:wicket[- ]?keepers?|keepers?|wks?)/i },
];

const COUNTRY_ALIASES: Array<{ code: string; regex: RegExp }> = [
  { code: "IND", regex: /\b(?:india|indian|ind)\b/i },
  { code: "AUS", regex: /\b(?:australia|australian|aus)\b/i },
  { code: "ENG", regex: /\b(?:england|english|eng)\b/i },
  { code: "SA", regex: /\b(?:south africa|proteas|sa)\b/i },
  { code: "NZ", regex: /\b(?:new zealand|kiwis|nz)\b/i },
  { code: "PAK", regex: /\b(?:pakistan|pak)\b/i },
  { code: "SL", regex: /\b(?:sri lanka|sl)\b/i },
  { code: "WI", regex: /\b(?:west indies|windies|wi)\b/i },
];

/**
 * Guardrailed NL-to-filter translator: converts natural language into
 * structured database query parameters. Never fabricates players or statistics.
 */
export function translateNaturalLanguagePoolPrompt(
  prompt: string
): NlPoolFilterTranslation {
  const lower = prompt.toLowerCase();

  let formatCode: CatalogueFormatCode = "T20I";
  if (/\b(?:ipl|franchise)\b/i.test(lower)) {
    formatCode = "FRANCHISE_T20";
  } else if (/\btest\b/i.test(lower)) {
    formatCode = "TEST";
  } else if (/\bodi\b/i.test(lower)) {
    formatCode = "ODI";
  } else if (/\bt20i?\b/i.test(lower)) {
    formatCode = "T20I";
  }

  const roleCounts: Partial<Record<PrimaryRoleCode, number>> = {};
  for (const { role, regex } of ROLE_PATTERNS) {
    const match = prompt.match(regex);
    if (match) {
      const count = Number.parseInt(match[1], 10);
      if (Number.isFinite(count) && count > 0) {
        roleCounts[role] = count;
      }
    }
  }

  // If no explicit role counts were mentioned, default to a balanced 1-per-available-role query.
  if (Object.keys(roleCounts).length === 0) {
    if (/\bfast bowler|pace|spin|bowler/i.test(lower)) {
      roleCounts.BOWLER = 2;
    } else if (/\bbatter|batsman|batting/i.test(lower)) {
      roleCounts.BATTER = 2;
    } else {
      roleCounts.BATTER = 2;
      roleCounts.BOWLER = 2;
      roleCounts.WICKETKEEPER = 1;
    }
  }

  const countryCodes = COUNTRY_ALIASES.filter((c) => c.regex.test(prompt)).map(
    (c) => c.code
  );

  const roleSummary = Object.entries(roleCounts)
    .map(([r, n]) => `${n} ${r}`)
    .join(", ");
  const countrySummary =
    countryCodes.length > 0 ? `countries [${countryCodes.join(", ")}]` : "all countries";

  return {
    formatCode,
    roleCounts,
    countryCodes,
    explanation:
      `Translated prompt into structured DB filter: format=${formatCode}, quotas=(${roleSummary}), ${countrySummary}. ` +
      `Only verified players from PostgreSQL are eligible.`,
  };
}
