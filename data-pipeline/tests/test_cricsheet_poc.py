"""Unit tests for the Cricsheet PoC importer and deterministic statistics aggregator."""

from __future__ import annotations

import sys
import unittest
from datetime import date
from pathlib import Path

SRC_DIR = Path(__file__).resolve().parents[1] / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from auction_pipeline.identity.normalizer import normalize_name
from auction_pipeline.sources.cricsheet.importer import (
    InMemoryCricsheetStore,
    classify_format,
    parse_match_json,
    parse_people_register,
)
from auction_pipeline.statistics.aggregator import CareerBaseline, aggregate_career_stats

FIXTURES = Path(__file__).resolve().parent / "fixtures"


class TestCricsheetPocImporter(unittest.TestCase):
    def setUp(self) -> None:
        self.register = parse_people_register(
            FIXTURES / "people.csv", FIXTURES / "names.csv"
        )

    def test_people_register_parses_external_ids_and_aliases(self) -> None:
        kohli = self.register["ba607b88"]
        self.assertEqual(kohli.unique_name, "Virat Kohli")
        self.assertEqual(kohli.external_ids["cricinfo"], "253802")
        self.assertIn("v kohli", kohli.normalized_names)
        self.assertIn("virat kohli", kohli.normalized_names)
        self.assertEqual(normalize_name("V.  Kóhlî!"), "v kohli")

    def test_format_classification_never_mixes_t20i_and_franchise(self) -> None:
        self.assertEqual(classify_format("T20", "international"), "T20I")
        self.assertEqual(classify_format("T20", "club"), "FRANCHISE_T20")
        self.assertEqual(classify_format("Test", "international"), "TEST")
        self.assertEqual(classify_format("MDM", "club"), "DOMESTIC_FC")

    def test_match_json_cricket_scoring_edge_cases(self) -> None:
        contribs, unresolved, provenance = parse_match_json(
            FIXTURES / "match_t20i.json", self.register
        )
        by_id = {c.player_id: c for c in contribs}

        # Unregistered player must be flagged, never auto-merged.
        self.assertEqual(unresolved, ["Unregistered Sub"])
        self.assertEqual(provenance.licence_name, "ODC-BY-1.0")

        # Kohli: 4 + 6 = 10 runs; 4 balls faced (wide excluded, noball/legbye/wicket ball included), not out.
        kohli = by_id["ba607b88"]
        self.assertEqual(kohli.runs_scored, 10)
        self.assertEqual(kohli.balls_faced, 4)
        self.assertEqual(kohli.fours, 1)
        self.assertEqual(kohli.sixes, 1)
        self.assertEqual(kohli.not_outs, 1)
        self.assertEqual(kohli.innings_batted, 1)

        # Dhoni: faced 0 balls at non-striker's end, run out for 0 (duck!), plus 1 stumping.
        dhoni = by_id["a1b2c3d4"]
        self.assertEqual(dhoni.innings_batted, 1)
        self.assertEqual(dhoni.not_outs, 0)
        self.assertEqual(dhoni.ducks, 1)
        self.assertEqual(dhoni.stumpings, 1)

        # Starc: 3 legal balls (wide & noball excluded from balls_bowled),
        # 4 + 1(wide) + 1(noball) + 6 = 12 runs conceded (2 legbyes excluded),
        # 0 wickets (run out does not credit bowler).
        starc = by_id["d5c4b3a2"]
        self.assertEqual(starc.balls_bowled, 3)
        self.assertEqual(starc.runs_conceded, 12)
        self.assertEqual(starc.wickets, 0)

        # Bumrah: 3 legal balls, 1 run conceded, 2 wickets (c&b + stumped), 1 catch (c&b).
        bumrah = by_id["c07d1d11"]
        self.assertEqual(bumrah.balls_bowled, 3)
        self.assertEqual(bumrah.runs_conceded, 1)
        self.assertEqual(bumrah.wickets, 2)
        self.assertEqual(bumrah.catches, 1)

        # Smith: 1 run, dismissed, 1 run out.
        smith = by_id["f9e8d7c6"]
        self.assertEqual(smith.run_outs, 1)

    def test_idempotent_store_prevents_double_counting(self) -> None:
        store = InMemoryCricsheetStore(self.register)
        first = store.import_matches([FIXTURES / "match_t20i.json"])
        second = store.import_matches([FIXTURES / "match_t20i.json"])

        self.assertEqual(first.records_inserted, 5)
        self.assertEqual(second.records_inserted, 0)
        self.assertEqual(second.records_skipped_duplicate, 1)
        self.assertEqual(len(store.contributions), 5)

    def test_aggregator_separates_formats_and_respects_baseline_cutoff(self) -> None:
        store = InMemoryCricsheetStore(self.register)
        store.import_matches(
            [FIXTURES / "match_t20i.json", FIXTURES / "match_franchise_t20.json"]
        )

        # Without baseline: T20I only includes match_t20i (10 runs), NOT franchise match (6 runs).
        t20i_only = aggregate_career_stats("ba607b88", "T20I", store.contributions)
        self.assertEqual(t20i_only.matches, 1)
        self.assertEqual(t20i_only.runs_scored, 10)
        self.assertIsNone(t20i_only.batting_average)  # 0 dismissals -> None
        self.assertEqual(t20i_only.career_total_completeness, "PARTIAL")

        franchise_only = aggregate_career_stats(
            "ba607b88", "FRANCHISE_T20", store.contributions
        )
        self.assertEqual(franchise_only.runs_scored, 6)

        # With baseline cutoff ON 2024-06-14: match_t20i (2024-06-14) must be skipped to prevent double-counting.
        baseline_covering_match = CareerBaseline(
            player_id="ba607b88",
            format_code="T20I",
            cutoff_date=date(2024, 6, 14),
            source_name="verified_historical_seed",
            matches=117,
            innings_batted=109,
            not_outs=31,
            runs_scored=4037,
            highest_score=122,
            highest_score_not_out=True,
            balls_faced=2925,
        )
        merged_skip = aggregate_career_stats(
            "ba607b88", "T20I", store.contributions, baseline=baseline_covering_match
        )
        self.assertEqual(merged_skip.runs_scored, 4037)
        self.assertEqual(merged_skip.skipped_overlapping_match_ids, ["match_t20i"])
        self.assertEqual(merged_skip.career_total_completeness, "COMPLETE")

        # With baseline cutoff BEFORE 2024-06-14: match_t20i IS added incrementally.
        earlier_baseline = CareerBaseline(
            player_id="ba607b88",
            format_code="T20I",
            cutoff_date=date(2024, 6, 1),
            source_name="verified_historical_seed",
            matches=116,
            innings_batted=108,
            not_outs=30,
            runs_scored=4027,
            highest_score=122,
            highest_score_not_out=True,
            balls_faced=2921,
        )
        merged_add = aggregate_career_stats(
            "ba607b88", "T20I", store.contributions, baseline=earlier_baseline
        )
        self.assertEqual(merged_add.matches, 117)
        self.assertEqual(merged_add.runs_scored, 4037)
        self.assertEqual(merged_add.balls_faced, 2925)
        self.assertEqual(merged_add.applied_match_ids, ["match_t20i"])
        self.assertAlmostEqual(merged_add.batting_average or 0.0, 51.76)


if __name__ == "__main__":
    unittest.main()
