import {
  ScoringWeightsSchema,
  type AuctionAward,
  type AuctionResultsSummary,
  type AuctionRuleConfig,
  type ScoringWeights,
  type SoldPlayerSummary,
  type TeamResultSummary,
  type UnsoldPlayerSummary,
} from "@auction-arena/shared";

export interface ResultsComputationTeamInput {
  teamId: string;
  name: string;
  isBot: boolean;
  remainingPurse: number;
}

export interface ResultsComputationInput {
  auctionId: string;
  auctionName: string;
  roomCode: string;
  formatCode: string;
  status: string;
  completedAtUtc: string | null;
  rules: AuctionRuleConfig;
  teams: ResultsComputationTeamInput[];
  soldPlayers: SoldPlayerSummary[];
  unsoldPlayers: UnsoldPlayerSummary[];
  weights?: Partial<ScoringWeights>;
}

function numStat(stats: Record<string, unknown>, key: string): number {
  const value = stats[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function evaluateQuotaCompliance(
  squadCount: number,
  roleDistribution: Record<string, number>,
  rules: AuctionRuleConfig
): { compliant: boolean; violations: string[] } {
  const violations: string[] = [];

  if (squadCount < rules.minSquadSize) {
    violations.push(`Squad has ${squadCount} player(s), below minimum ${rules.minSquadSize}.`);
  }
  if (squadCount > rules.maxSquadSize) {
    violations.push(`Squad has ${squadCount} player(s), above maximum ${rules.maxSquadSize}.`);
  }

  for (const [roleCode, quota] of Object.entries(rules.roleQuotas)) {
    const count = roleDistribution[roleCode] ?? 0;
    if (count < quota.min) {
      violations.push(`${roleCode} count (${count}) is below minimum (${quota.min}).`);
    }
    if (count > quota.max) {
      violations.push(`${roleCode} count (${count}) exceeds maximum (${quota.max}).`);
    }
  }

  return { compliant: violations.length === 0, violations };
}

/**
 * Compute transparent, configurable post-auction team summaries, rankings, and awards.
 */
export function computeAuctionResults(
  input: ResultsComputationInput
): AuctionResultsSummary {
  const weights = ScoringWeightsSchema.parse(input.weights ?? {});

  const teamSummaries: TeamResultSummary[] = input.teams.map((team) => {
    const squad = input.soldPlayers.filter((p) => p.teamId === team.teamId);
    const roleDistribution: Record<string, number> = {};
    let totalSpent = 0;
    let totalRuns = 0;
    let totalWickets = 0;

    for (const player of squad) {
      totalSpent += player.finalPrice;
      roleDistribution[player.primaryRole] =
        (roleDistribution[player.primaryRole] ?? 0) + 1;
      totalRuns += numStat(player.statsSnapshot, "runs");
      totalWickets += numStat(player.statsSnapshot, "wickets");
    }

    const { compliant, violations } = evaluateQuotaCompliance(
      squad.length,
      roleDistribution,
      input.rules
    );

    const distinctRolesCovered = Object.keys(roleDistribution).length;
    const battingScore = round2(totalRuns * weights.battingRunWeight);
    const bowlingScore = round2(totalWickets * weights.bowlingWicketWeight);
    const complianceBonus = compliant ? weights.quotaComplianceBonus : 0;
    const balanceBonus = round2(distinctRolesCovered * weights.balanceBonusPerRole);
    const purseEfficiencyBonus = round2(
      team.remainingPurse * weights.purseEfficiencyWeight
    );
    const totalScore = round2(
      battingScore +
        bowlingScore +
        complianceBonus +
        balanceBonus +
        purseEfficiencyBonus
    );

    return {
      rank: 0,
      teamId: team.teamId,
      name: team.name,
      isBot: team.isBot,
      startingPurse: input.rules.startingPurse,
      remainingPurse: team.remainingPurse,
      totalSpent,
      squadCount: squad.length,
      roleDistribution,
      quotaCompliant: compliant,
      quotaViolations: violations,
      scoreBreakdown: {
        battingScore,
        bowlingScore,
        complianceBonus,
        balanceBonus,
        purseEfficiencyBonus,
        totalScore,
      },
      squad,
    };
  });

  teamSummaries.sort((a, b) => {
    if (b.scoreBreakdown.totalScore !== a.scoreBreakdown.totalScore) {
      return b.scoreBreakdown.totalScore - a.scoreBreakdown.totalScore;
    }
    return b.remainingPurse - a.remainingPurse;
  });

  teamSummaries.forEach((team, idx) => {
    team.rank = idx + 1;
  });

  const awards: AuctionAward[] = [];

  if (input.soldPlayers.length > 0) {
    const topSigning = [...input.soldPlayers].sort(
      (a, b) => b.finalPrice - a.finalPrice
    )[0];
    awards.push({
      awardKey: "TOP_SIGNING",
      title: "Top Signing",
      winnerName: topSigning.playerName,
      teamName: topSigning.teamName,
      metricLabel: `Price: ${topSigning.finalPrice}`,
      explanation: `Highest winning bid (${topSigning.finalPrice} vs base price ${topSigning.basePrice}).`,
    });

    const bestBargain = [...input.soldPlayers].sort((a, b) => {
      const valueA =
        (numStat(a.statsSnapshot, "runs") * weights.battingRunWeight +
          numStat(a.statsSnapshot, "wickets") * weights.bowlingWicketWeight +
          10) /
        Math.max(1, a.finalPrice);
      const valueB =
        (numStat(b.statsSnapshot, "runs") * weights.battingRunWeight +
          numStat(b.statsSnapshot, "wickets") * weights.bowlingWicketWeight +
          10) /
        Math.max(1, b.finalPrice);
      return valueB - valueA;
    })[0];

    awards.push({
      awardKey: "BEST_BARGAIN",
      title: "Best Bargain",
      winnerName: bestBargain.playerName,
      teamName: bestBargain.teamName,
      metricLabel: `Signed for ${bestBargain.finalPrice}`,
      explanation:
        "Highest weighted snapshot output (plus baseline roster value) per unit of final auction price.",
    });
  }

  const bestBattingTeam = [...teamSummaries]
    .filter((t) => t.scoreBreakdown.battingScore > 0)
    .sort((a, b) => b.scoreBreakdown.battingScore - a.scoreBreakdown.battingScore)[0];
  if (bestBattingTeam) {
    awards.push({
      awardKey: "STRONGEST_BATTING",
      title: "Strongest Batting Lineup",
      winnerName: bestBattingTeam.name,
      teamName: bestBattingTeam.name,
      metricLabel: `Batting Score: ${bestBattingTeam.scoreBreakdown.battingScore}`,
      explanation: `Highest weighted snapshot runs total (${weights.battingRunWeight} pts/run).`,
    });
  }

  const bestBowlingTeam = [...teamSummaries]
    .filter((t) => t.scoreBreakdown.bowlingScore > 0)
    .sort((a, b) => b.scoreBreakdown.bowlingScore - a.scoreBreakdown.bowlingScore)[0];
  if (bestBowlingTeam) {
    awards.push({
      awardKey: "BEST_BOWLING",
      title: "Best Bowling Attack",
      winnerName: bestBowlingTeam.name,
      teamName: bestBowlingTeam.name,
      metricLabel: `Bowling Score: ${bestBowlingTeam.scoreBreakdown.bowlingScore}`,
      explanation: `Highest weighted snapshot wickets total (${weights.bowlingWicketWeight} pts/wicket).`,
    });
  }

  const methodologyNote =
    `Subjective team rating computed transparently from locked auction snapshots: ` +
    `(${weights.battingRunWeight} × total runs) + (${weights.bowlingWicketWeight} × total wickets) + ` +
    `(${weights.quotaComplianceBonus} if squad & role quotas compliant) + ` +
    `(${weights.balanceBonusPerRole} × distinct primary roles covered) + ` +
    `(${weights.purseEfficiencyWeight} × remaining purse). Ratings reflect available snapshot coverage and configurable weights, not objective truth.`;

  return {
    auctionId: input.auctionId,
    auctionName: input.auctionName,
    roomCode: input.roomCode,
    formatCode: input.formatCode,
    status: input.status,
    completedAtUtc: input.completedAtUtc,
    scoringWeights: weights,
    methodologyNote,
    teams: teamSummaries,
    awards,
    soldPlayers: input.soldPlayers,
    unsoldPlayers: input.unsoldPlayers,
  };
}
