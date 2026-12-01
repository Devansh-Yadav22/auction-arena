"""Tests for pipeline validation checks, archive extraction, and Parquet snapshot export."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
import zipfile
from datetime import date
from pathlib import Path

import pandas as pd

SRC_DIR = Path(__file__).resolve().parents[1] / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from auction_pipeline.jobs.export_parquet import export_parquet_snapshot
from auction_pipeline.sources.cricsheet.downloader import extract_limited_matches
from auction_pipeline.sources.cricsheet.importer import (
    InMemoryCricsheetStore,
    parse_people_register,
)
from auction_pipeline.statistics.aggregator import CareerBaseline, aggregate_career_stats
from auction_pipeline.validation.quality_checks import (
    detect_stat_conflicts,
    validate_contributions,
)

FIXTURES = Path(__file__).resolve().parent / "fixtures"


class TestQualityAndParquet(unittest.TestCase):
    def test_validation_checks_and_conflict_detection(self) -> None:
        reg = parse_people_register(FIXTURES / "people.csv", FIXTURES / "names.csv")
        store = InMemoryCricsheetStore(reg)
        store.import_matches(
            [FIXTURES / "match_t20i.json", FIXTURES / "match_franchise_t20.json"]
        )

        clean_report = validate_contributions(store.contributions)
        self.assertTrue(clean_report.passed)
        self.assertEqual(clean_report.issues, [])

        # Baseline overlap warning should trigger if baseline cutoff covers match_t20i (2024-06-14).
        baseline = CareerBaseline(
            player_id="ba607b88",
            format_code="T20I",
            cutoff_date=date(2024, 6, 14),
            source_name="seed",
        )
        overlap_report = validate_contributions(store.contributions, baseline=baseline)
        self.assertTrue(overlap_report.passed)  # WARNING, not ERROR
        self.assertEqual(overlap_report.issues[0].code, "BASELINE_OVERLAP_DETECTED")

        # Negative / impossible stats should fail validation.
        broken = store.contributions[0]
        original_runs = broken.runs_scored
        broken.runs_scored = -5
        bad_report = validate_contributions([broken])
        self.assertFalse(bad_report.passed)
        broken.runs_scored = original_runs

        # Conflict detection preserves differences rather than silently picking one.
        s1 = aggregate_career_stats("ba607b88", "T20I", store.contributions)
        s2 = aggregate_career_stats("ba607b88", "T20I", store.contributions)
        s2.runs_scored += 50
        conflicts = detect_stat_conflicts(s1, s2)
        self.assertEqual(len(conflicts), 1)
        self.assertEqual(conflicts[0].code, "SOURCE_RUNS_CONFLICT")

    def test_parquet_snapshot_and_archive_extraction(self) -> None:
        reg = parse_people_register(FIXTURES / "people.csv", FIXTURES / "names.csv")
        store = InMemoryCricsheetStore(reg)
        store.import_matches([FIXTURES / "match_t20i.json"])

        report = validate_contributions(store.contributions)
        summaries = [
            aggregate_career_stats(pid, fmt, store.contributions)
            for pid, fmt in sorted({(c.player_id, c.format_code) for c in store.contributions})
        ]

        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            artifacts = export_parquet_snapshot(
                tmp_dir / "processed", summaries, store.provenance_records, report
            )
            self.assertTrue(artifacts["parquet"].exists())
            self.assertTrue(artifacts["manifest"].exists())

            df = pd.read_parquet(artifacts["parquet"])
            self.assertEqual(len(df), len(summaries))
            manifest = json.loads(artifacts["manifest"].read_text(encoding="utf-8"))
            self.assertTrue(manifest["validation"]["passed"])
            self.assertEqual(manifest["sources"][0]["licence_name"], "ODC-BY-1.0")

            # Test capped safe extraction of Cricsheet zip archive.
            zip_path = tmp_dir / "sample.zip"
            with zipfile.ZipFile(zip_path, "w") as zf:
                zf.write(FIXTURES / "match_t20i.json", arcname="1001.json")
                zf.write(FIXTURES / "match_franchise_t20.json", arcname="1002.json")

            extracted = extract_limited_matches(zip_path, tmp_dir / "out", max_files=1)
            self.assertEqual(len(extracted), 1)
            self.assertEqual(extracted[0].name, "1001.json")


if __name__ == "__main__":
    unittest.main()
