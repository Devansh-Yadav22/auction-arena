import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { translateNaturalLanguagePoolPrompt } from "../src/nlPoolFilter.js";

describe("translateNaturalLanguagePoolPrompt", () => {
  it("extracts format, primary role counts, and countries without inventing players", () => {
    const res = translateNaturalLanguagePoolPrompt(
      "Give me a Test pool with 2 batters, 2 bowlers and 1 wicketkeeper from India and Australia"
    );
    assert.equal(res.formatCode, "TEST");
    assert.deepEqual(res.roleCounts, {
      BATTER: 2,
      BOWLER: 2,
      WICKETKEEPER: 1,
    });
    assert.deepEqual(res.countryCodes, ["IND", "AUS"]);
    assert.match(res.explanation, /verified players from PostgreSQL/i);
  });

  it("maps franchise/IPL prompts to FRANCHISE_T20", () => {
    const res = translateNaturalLanguagePoolPrompt("IPL pool with 3 all-rounders");
    assert.equal(res.formatCode, "FRANCHISE_T20");
    assert.deepEqual(res.roleCounts, { ALL_ROUNDER: 3 });
  });
});
