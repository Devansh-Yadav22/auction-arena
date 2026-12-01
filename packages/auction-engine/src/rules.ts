import type {
  AuctionRuleConfig,
  AuthoritativeLotState,
  AuthoritativeTeamState,
  BidIncrementSchedule,
  BidRejectionCode,
  RoomMemberRole,
} from "@auction-arena/shared";

export interface BidValidationInput {
  actorRole: RoomMemberRole;
  actorUserId: string;
  team: AuthoritativeTeamState;
  lot: AuthoritativeLotState;
  rules: AuctionRuleConfig;
  amount: number;
  nowUtc: Date;
}

export type BidValidationResult =
  | {
      valid: true;
      minimumAcceptedBid: number;
      nextLotEndsAtUtc: Date | null;
      extendedByAntiSnipe: boolean;
    }
  | {
      valid: false;
      reasonCode: BidRejectionCode;
      message: string;
    };

/**
 * Determine required increment over the current highest bid.
 */
export function calculateRequiredIncrement(
  currentHighestBid: number,
  schedule: BidIncrementSchedule
): number {
  if (schedule.type === "FIXED") {
    return schedule.amount;
  }

  for (const tier of schedule.tiers) {
    if (tier.upTo === null || currentHighestBid < tier.upTo) {
      return tier.increment;
    }
  }

  return schedule.tiers[schedule.tiers.length - 1].increment;
}

/**
 * Compute the minimum valid next bid for a lot.
 */
export function getMinimumNextBid(
  lot: Pick<AuthoritativeLotState, "basePrice" | "currentHighestBid">,
  schedule: BidIncrementSchedule
): number {
  if (lot.currentHighestBid === null) {
    return lot.basePrice;
  }
  return (
    lot.currentHighestBid +
    calculateRequiredIncrement(lot.currentHighestBid, schedule)
  );
}

/**
 * Compute the maximum amount a team can bid on one player while preserving
 * the mandatory reserve for remaining slots needed to reach minSquadSize.
 */
export function computeMaxAffordableBid(
  team: Pick<AuthoritativeTeamState, "remainingPurse" | "squadCount">,
  rules: Pick<AuctionRuleConfig, "minSquadSize" | "minReservePerEmptySlot">
): number {
  const remainingMandatoryAfterThis = Math.max(
    0,
    rules.minSquadSize - (team.squadCount + 1)
  );
  const requiredReserve =
    remainingMandatoryAfterThis * rules.minReservePerEmptySlot;
  return Math.max(0, team.remainingPurse - requiredReserve);
}

function checkRoleQuotaFeasibility(
  team: AuthoritativeTeamState,
  incomingRole: string,
  rules: AuctionRuleConfig
): { ok: true } | { ok: false; reasonCode: BidRejectionCode; message: string } {
  const currentRoleCount = team.roleCounts[incomingRole] ?? 0;
  const quota = rules.roleQuotas[incomingRole];

  if (quota && currentRoleCount + 1 > quota.max) {
    return {
      ok: false,
      reasonCode: "ROLE_QUOTA_MAX_REACHED",
      message: `Team already has ${currentRoleCount} ${incomingRole} player(s), reaching max quota of ${quota.max}.`,
    };
  }

  if (!rules.preventInvalidRoleBids) {
    return { ok: true };
  }

  const remainingSlotsAfterThis = rules.maxSquadSize - (team.squadCount + 1);
  let remainingMinDeficit = 0;

  for (const [roleCode, roleRule] of Object.entries(rules.roleQuotas)) {
    const projectedCount =
      (team.roleCounts[roleCode] ?? 0) + (roleCode === incomingRole ? 1 : 0);
    if (projectedCount < roleRule.min) {
      remainingMinDeficit += roleRule.min - projectedCount;
    }
  }

  if (remainingMinDeficit > remainingSlotsAfterThis) {
    return {
      ok: false,
      reasonCode: "ROLE_QUOTA_MIN_IMPOSSIBLE",
      message: `Buying this ${incomingRole} leaves ${remainingSlotsAfterThis} squad slot(s), insufficient for ${remainingMinDeficit} remaining mandatory role slot(s).`,
    };
  }

  return { ok: true };
}

/**
 * Server-authoritative validation for a single incoming bid.
 */
export function validateBid(input: BidValidationInput): BidValidationResult {
  const { actorRole, actorUserId, team, lot, rules, amount, nowUtc } = input;

  if (actorRole === "SPECTATOR") {
    return {
      valid: false,
      reasonCode: "UNAUTHORIZED_ROLE",
      message: "Spectators are read-only and cannot place bids.",
    };
  }

  if (!team.isBot && team.ownerUserId !== actorUserId) {
    return {
      valid: false,
      reasonCode: "UNAUTHORIZED_ROLE",
      message: "You can only place bids for your own team.",
    };
  }

  if (lot.status !== "ACTIVE") {
    return {
      valid: false,
      reasonCode: "LOT_NOT_ACTIVE",
      message: `Lot is currently ${lot.status}, not ACTIVE.`,
    };
  }

  if (lot.lotEndsAtUtc !== null) {
    const deadlineMs = Date.parse(lot.lotEndsAtUtc);
    if (nowUtc.getTime() > deadlineMs) {
      return {
        valid: false,
        reasonCode: "LOT_EXPIRED",
        message: "The bidding timer for this lot has expired.",
      };
    }
  }

  if (lot.highestBidderTeamId === team.teamId) {
    return {
      valid: false,
      reasonCode: "ALREADY_HIGHEST_BIDDER",
      message: "Your team already holds the highest bid on this player.",
    };
  }

  const minimumAcceptedBid = getMinimumNextBid(lot, rules.bidIncrementRules);
  if (amount < minimumAcceptedBid) {
    return {
      valid: false,
      reasonCode: "BID_TOO_LOW",
      message: `Bid of ${amount} is below minimum required bid of ${minimumAcceptedBid}.`,
    };
  }

  if (lot.isUnsoldReauction && team.squadCount >= rules.minSquadSize) {
    return {
      valid: false,
      reasonCode: "TEAM_MIN_SQUAD_ALREADY_MET",
      message: `Only teams short of minimum squad size (${rules.minSquadSize}) may bid in the unsold re-auction round.`,
    };
  }

  if (team.squadCount >= rules.maxSquadSize) {
    return {
      valid: false,
      reasonCode: "SQUAD_FULL",
      message: `Team squad is full (${team.squadCount}/${rules.maxSquadSize}).`,
    };
  }

  if (amount > team.remainingPurse) {
    return {
      valid: false,
      reasonCode: "INSUFFICIENT_PURSE",
      message: `Bid of ${amount} exceeds remaining purse of ${team.remainingPurse}.`,
    };
  }

  const maxAffordable = computeMaxAffordableBid(team, rules);
  if (amount > maxAffordable) {
    return {
      valid: false,
      reasonCode: "INSUFFICIENT_RESERVE_FOR_MIN_SQUAD",
      message: `Bid of ${amount} violates mandatory squad reserve; max affordable bid is ${maxAffordable}.`,
    };
  }

  const quotaCheck = checkRoleQuotaFeasibility(team, lot.primaryRole, rules);
  if (!quotaCheck.ok) {
    return {
      valid: false,
      reasonCode: quotaCheck.reasonCode,
      message: quotaCheck.message,
    };
  }

  let nextLotEndsAtUtc: Date | null =
    lot.lotEndsAtUtc !== null ? new Date(lot.lotEndsAtUtc) : null;
  let extendedByAntiSnipe = false;

  if (
    nextLotEndsAtUtc !== null &&
    rules.antiSnipeWindowSeconds > 0 &&
    rules.antiSnipeExtendSeconds > 0
  ) {
    const remainingMs = nextLotEndsAtUtc.getTime() - nowUtc.getTime();
    if (remainingMs <= rules.antiSnipeWindowSeconds * 1000) {
      nextLotEndsAtUtc = new Date(
        nowUtc.getTime() + rules.antiSnipeExtendSeconds * 1000
      );
      extendedByAntiSnipe = true;
    }
  }

  return {
    valid: true,
    minimumAcceptedBid,
    nextLotEndsAtUtc,
    extendedByAntiSnipe,
  };
}

/**
 * Deterministic bot bidder decision helper: bids minimum next increment up to maxValuation
 * only when the bid passes every server-side rule invariant.
 */
export function decideBotBid(
  botTeam: AuthoritativeTeamState,
  lot: AuthoritativeLotState,
  rules: AuctionRuleConfig,
  maxValuation: number,
  nowUtc: Date
): number | null {
  if (!botTeam.isBot || !rules.enableBotBidders) {
    return null;
  }

  const nextBid = getMinimumNextBid(lot, rules.bidIncrementRules);
  if (nextBid > maxValuation) {
    return null;
  }

  const check = validateBid({
    actorRole: "PARTICIPANT",
    actorUserId: botTeam.ownerUserId ?? "bot",
    team: botTeam,
    lot,
    rules,
    amount: nextBid,
    nowUtc,
  });

  return check.valid ? nextBid : null;
}
