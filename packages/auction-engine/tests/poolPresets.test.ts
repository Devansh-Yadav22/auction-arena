import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { classifyBowlingStyle, scorePlayerForFormat } from "../src/poolPresets.js";

describe("Pool presets, bowling classification, and performance ranking", () => {
  it("classifies pace and spin bowling styles accurately", () => {
    assert.equal(classifyBowlingStyle("Right-arm fast"), "PACE");
    assert.equal(classifyBowlingStyle("Left-arm fast-medium"), "PACE");
    assert.equal(classifyBowlingStyle("Right-arm off-break"), "SPIN");
    assert.equal(classifyBowlingStyle("Slow left-arm orthodox"), "SPIN");
    assert.equal(classifyBowlingStyle("Leg break googly"), "SPIN");
    assert.equal(classifyBowlingStyle(null), "UNKNOWN");
  });

  it("ranks players deterministically by role-relevant format performance", () => {
    const highBatter = scorePlayerForFormat({ matches: 100, runs: 8000, wickets: 2 }, "BATTER");
    const lowBatter = scorePlayerForFormat({ matches: 20, runs: 400, wickets: 0 }, "BATTER");
    assert.ok(highBatter > lowBatter);

    const topBowler = scorePlayerForFormat({ matches: 80, runs: 300, wickets: 250 }, "BOWLER");
    const backupBowler = scorePlayerForFormat({ matches: 10, runs: 50, wickets: 12 }, "BOWLER");
    assert.ok(topBowler > backupBowler);
  });
});
