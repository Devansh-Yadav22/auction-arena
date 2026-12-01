import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculateRequiredIncrement,
  computeMaxAffordableBid,
  decideBotBid,
  validateBid,
} from "../src/rules.js";
import type {
  AuctionRuleConfig,
  AuthoritativeLotState,
  AuthoritativeTeamState,
} from "@auction-arena/shared";

const baseRules: AuctionRuleConfig = {
  startingPurse: 1000,
  minSquadSize: 4,
  maxSquadSize: 6,
  roleQuotas: {
    BATTER: { min: 1, max: 3 },
    BOWLER: { min: 1, max: 3 },
    ALL_ROUNDER: { min: 1, max: 2 },
    WICKETKEEPER: { min: 1, max: 2 },
  },
  defaultBasePrice: 50,
  bidIncrementRules: {
    type: "TIERED",
    tiers: [
      { upTo: 200, increment: 10 },
      { upTo: 500, increment: 25 },
      { upTo: null, increment: 50 },
    ],
  },
  minReservePerEmptySlot: 50,
  timerSeconds: 30,
  antiSnipeExtendSeconds: 10,
  antiSnipeWindowSeconds: 10,
  allowSpectators: true,
  preventInvalidRoleBids: true,
  enableBotBidders: true,
};

function makeTeam(overrides: Partial<AuthoritativeTeamState> = {}): AuthoritativeTeamState {
  return {
    teamId: "team-1",
    name: "Royal Challengers",
    ownerUserId: "user-1",
    isBot: false,
    remainingPurse: 500,
    squadCount: 1,
    roleCounts: { BATTER: 1 },
    ...overrides,
  };
}

function makeLot(overrides: Partial<AuthoritativeLotState> = {}): AuthoritativeLotState {
  return {
    auctionPlayerId: "lot-1",
    playerId: "player-1",
    playerName: "Jasprit Bumrah",
    primaryRole: "BOWLER",
    basePrice: 100,
    status: "ACTIVE",
    currentHighestBid: null,
    highestBidderTeamId: null,
    lotEndsAtUtc: "2026-11-26T12:00:30.000Z",
    ...overrides,
  };
}

describe("Auction Engine", () => {
  it("computes tiered bid increments accurately", () => {
    assert.equal(calculateRequiredIncrement(150, baseRules.bidIncrementRules), 10);
    assert.equal(calculateRequiredIncrement(200, baseRules.bidIncrementRules), 25);
    assert.equal(calculateRequiredIncrement(600, baseRules.bidIncrementRules), 50);
  });

  it("enforces spectator read-only and owner checks", () => {
    const res = validateBid({
      actorRole: "SPECTATOR",
      actorUserId: "user-1",
      team: makeTeam(),
      lot: makeLot(),
      rules: baseRules,
      amount: 100,
      nowUtc: new Date("2026-11-26T12:00:10.000Z"),
    });
    assert.equal(res.valid, false);
    if (!res.valid) assert.equal(res.reasonCode, "UNAUTHORIZED_ROLE");
  });

  it("enforces minimum squad reserve when bidding", () => {
    // squadCount=1, minSquadSize=4 => 2 mandatory slots remain after this bid => reserve=100
    const team = makeTeam({ remainingPurse: 300, squadCount: 1 });
    assert.equal(computeMaxAffordableBid(team, baseRules), 200);

    const rejected = validateBid({
      actorRole: "PARTICIPANT",
      actorUserId: "user-1",
      team,
      lot: makeLot(),
      rules: baseRules,
      amount: 210,
      nowUtc: new Date("2026-11-26T12:00:10.000Z"),
    });
    assert.equal(rejected.valid, false);
    if (!rejected.valid) {
      assert.equal(rejected.reasonCode, "INSUFFICIENT_RESERVE_FOR_MIN_SQUAD");
    }
  });

  it("prevents bids that make remaining mandatory role minimums impossible", () => {
    // maxSquadSize=6. Team already has 4 players (3 BATTER, 1 BOWLER), missing ALL_ROUNDER(1) and WICKETKEEPER(1).
    // Only 2 slots left -> buying a 2nd BOWLER leaves 1 slot for 2 mandatory roles!
    const team = makeTeam({
      squadCount: 4,
      remainingPurse: 500,
      roleCounts: { BATTER: 3, BOWLER: 1 },
    });

    const rejected = validateBid({
      actorRole: "PARTICIPANT",
      actorUserId: "user-1",
      team,
      lot: makeLot({ primaryRole: "BOWLER" }),
      rules: baseRules,
      amount: 100,
      nowUtc: new Date("2026-11-26T12:00:10.000Z"),
    });
    assert.equal(rejected.valid, false);
    if (!rejected.valid) {
      assert.equal(rejected.reasonCode, "ROLE_QUOTA_MIN_IMPOSSIBLE");
    }
  });

  it("extends deadline via anti-snipe when bid arrives inside window", () => {
    const res = validateBid({
      actorRole: "PARTICIPANT",
      actorUserId: "user-1",
      team: makeTeam(),
      lot: makeLot({ lotEndsAtUtc: "2026-11-26T12:00:30.000Z" }),
      rules: baseRules,
      amount: 100,
      nowUtc: new Date("2026-11-26T12:00:25.000Z"),
    });
    assert.equal(res.valid, true);
    if (res.valid) {
      assert.equal(res.extendedByAntiSnipe, true);
      assert.equal(res.nextLotEndsAtUtc?.toISOString(), "2026-11-26T12:00:35.000Z");
    }
  });

  it("evaluates simulated bot bids under the exact same invariants", () => {
    const botTeam = makeTeam({ teamId: "bot-1", isBot: true, ownerUserId: null });
    const lot = makeLot({ currentHighestBid: 150, highestBidderTeamId: "team-2" });

    assert.equal(
      decideBotBid(botTeam, lot, baseRules, 200, new Date("2026-11-26T12:00:10.000Z")),
      160
    );
    assert.equal(
      decideBotBid(botTeam, lot, baseRules, 155, new Date("2026-11-26T12:00:10.000Z")),
      null
    );
  });

  it("restricts unsold re-auction bids to teams below minimum squad size", () => {
    const completedMinTeam = makeTeam({ squadCount: 4 });
    const shortTeam = makeTeam({ teamId: "team-2", ownerUserId: "user-2", squadCount: 1 });
    const reauctionLot = makeLot({ isUnsoldReauction: true });

    const rejected = validateBid({
      actorRole: "PARTICIPANT",
      actorUserId: "user-1",
      team: completedMinTeam,
      lot: reauctionLot,
      rules: baseRules,
      amount: 100,
      nowUtc: new Date("2026-11-26T12:00:10.000Z"),
    });
    assert.equal(rejected.valid, false);
    if (!rejected.valid) {
      assert.equal(rejected.reasonCode, "TEAM_MIN_SQUAD_ALREADY_MET");
    }

    const allowed = validateBid({
      actorRole: "PARTICIPANT",
      actorUserId: "user-2",
      team: shortTeam,
      lot: reauctionLot,
      rules: baseRules,
      amount: 100,
      nowUtc: new Date("2026-11-26T12:00:10.000Z"),
    });
    assert.equal(allowed.valid, true);
  });
});
