import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeAuctionResults } from "../src/results.js";
import type { AuctionRuleConfig } from "@auction-arena/shared";

const rules: AuctionRuleConfig = {
  startingPurse: 1000,
  minSquadSize: 2,
  maxSquadSize: 4,
  roleQuotas: {
    BATTER: { min: 1, max: 3 },
    BOWLER: { min: 1, max: 3 },
  },
  defaultBasePrice: 50,
  bidIncrementRules: { type: "FIXED", amount: 10 },
  minReservePerEmptySlot: 50,
  timerSeconds: 30,
  antiSnipeExtendSeconds: 10,
  antiSnipeWindowSeconds: 10,
  allowSpectators: true,
  preventInvalidRoleBids: true,
  enableBotBidders: false,
};

describe("computeAuctionResults", () => {
  it("computes quota compliance, transparent breakdowns, configurable weights, and awards", () => {
    const baseInput = {
      auctionId: "auc-1",
      auctionName: "Test Championship",
      roomCode: "TST123",
      formatCode: "T20I",
      status: "COMPLETED",
      completedAtUtc: "2026-11-26T12:10:00.000Z",
      rules,
      teams: [
        { teamId: "t1", name: "Batting XI", isBot: false, remainingPurse: 600 },
        { teamId: "t2", name: "Bowling XI", isBot: true, remainingPurse: 750 },
      ],
      soldPlayers: [
        {
          auctionPlayerId: "l1",
          playerId: "p1",
          playerName: "Virat Kohli",
          primaryRole: "BATTER",
          countryCode: "IND",
          basePrice: 100,
          finalPrice: 300,
          teamId: "t1",
          teamName: "Batting XI",
          statsSnapshot: { runs: 4000, wickets: 0 },
        },
        {
          auctionPlayerId: "l2",
          playerId: "p2",
          playerName: "Mitchell Starc",
          primaryRole: "BOWLER",
          countryCode: "AUS",
          basePrice: 100,
          finalPrice: 100,
          teamId: "t1",
          teamName: "Batting XI",
          statsSnapshot: { runs: 200, wickets: 80 },
        },
        {
          auctionPlayerId: "l3",
          playerId: "p3",
          playerName: "Jasprit Bumrah",
          primaryRole: "BOWLER",
          countryCode: "IND",
          basePrice: 100,
          finalPrice: 250,
          teamId: "t2",
          teamName: "Bowling XI",
          statsSnapshot: { runs: 50, wickets: 90 },
        },
      ],
      unsoldPlayers: [
        {
          auctionPlayerId: "l4",
          playerId: "p4",
          playerName: "Unbought Player",
          primaryRole: "BATTER",
          countryCode: "ENG",
          basePrice: 50,
          reason: "NO_BIDS",
        },
      ],
    };

    const res = computeAuctionResults(baseInput);
    const t1 = res.teams.find((t) => t.teamId === "t1");
    const t2 = res.teams.find((t) => t.teamId === "t2");

    assert.ok(t1 && t2);
    assert.equal(t1.quotaCompliant, true);
    assert.equal(t1.rank, 1);
    assert.equal(t2.quotaCompliant, false);
    assert.ok(t2.quotaViolations.length >= 1);
    assert.equal(res.unsoldPlayers.length, 1);

    const topSigning = res.awards.find((a) => a.awardKey === "TOP_SIGNING");
    const bestBargain = res.awards.find((a) => a.awardKey === "BEST_BARGAIN");
    const bestBat = res.awards.find((a) => a.awardKey === "STRONGEST_BATTING");
    const bestBowl = res.awards.find((a) => a.awardKey === "BEST_BOWLING");

    assert.equal(topSigning?.winnerName, "Virat Kohli");
    assert.equal(bestBargain?.winnerName, "Mitchell Starc");
    assert.equal(bestBat?.winnerName, "Batting XI");
    assert.equal(bestBowl?.winnerName, "Bowling XI");

    // Weight sensitivity: dramatically reward bowling wickets & zero out compliance/batting.
    const bowlingHeavy = computeAuctionResults({
      ...baseInput,
      weights: {
        battingRunWeight: 0,
        bowlingWicketWeight: 10,
        quotaComplianceBonus: 0,
        balanceBonusPerRole: 0,
        purseEfficiencyWeight: 0,
      },
    });
    assert.equal(bowlingHeavy.teams[0].teamId, "t2");
  });
});
