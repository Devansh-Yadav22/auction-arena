"""Unit tests for CricsheetPostgresLoader using an in-memory DB-API 2.0 fake."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path
from typing import Any

SRC_DIR = Path(__file__).resolve().parents[1] / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from auction_pipeline.db.postgres_loader import CricsheetPostgresLoader
from auction_pipeline.sources.cricsheet.importer import parse_people_register

FIXTURES = Path(__file__).resolve().parent / "fixtures"


class FakeCursor:
    def __init__(self, db: FakeConnection) -> None:
        self.db = db
        self._rows: list[tuple[Any, ...]] = []

    def execute(self, query: str, params: tuple[Any, ...] | list[Any] = ()) -> None:
        normalized = " ".join(query.split())
        self.db.queries.append((normalized, tuple(params)))
        self._rows = []

        if normalized.startswith("INSERT INTO sports"):
            self._rows = [(params[0],)]
        elif normalized.startswith("INSERT INTO formats"):
            code = params[2]
            self.db.formats[code] = params[0]
            self._rows = [(params[0],)]
        elif normalized.startswith("INSERT INTO roles"):
            code = params[2]
            self.db.roles[code] = params[0]
            self._rows = [(params[0],)]
        elif normalized.startswith("INSERT INTO countries"):
            self._rows = [(params[0],)]
        elif normalized.startswith("INSERT INTO data_sources"):
            code = params[1]
            self.db.sources[code] = params[0]
            self._rows = [(params[0],)]
        elif normalized.startswith('SELECT "playerId" FROM player_external_ids'):
            key = (params[0], params[1])
            if key in self.db.external_ids:
                self._rows = [(self.db.external_ids[key],)]
        elif normalized.startswith("INSERT INTO player_external_ids"):
            self.db.external_ids[(params[2], params[3])] = params[1]
        elif normalized.startswith("INSERT INTO players"):
            self.db.players[params[0]] = params[2]
        elif normalized.startswith("SELECT id FROM source_records"):
            key = (params[0], params[1], params[2])
            if key in self.db.source_records:
                self._rows = [(self.db.source_records[key],)]
        elif normalized.startswith("INSERT INTO source_records"):
            self.db.source_records[(params[1], params[3], params[6])] = params[0]
        elif normalized.startswith("INSERT INTO identity_review_queue"):
            self.db.review_queue.append(params[2])
        elif normalized.startswith("INSERT INTO player_match_stats"):
            self.db.match_stats.append((params[1], params[2], params[4]))
        elif normalized.startswith("UPDATE player_stats SET"):
            pass
        elif normalized.startswith("INSERT INTO player_stats"):
            self.db.player_stats[(params[1], params[2])] = {
                "matches": params[3],
                "runs": params[6],
                "career_start": params[23],
                "career_end": params[24],
                "completeness": params[26],
                "coverage": params[27],
            }

    def fetchone(self) -> tuple[Any, ...] | None:
        return self._rows[0] if self._rows else None

    def fetchall(self) -> list[tuple[Any, ...]]:
        return list(self._rows)


class FakeConnection:
    def __init__(self) -> None:
        self.queries: list[tuple[str, tuple[Any, ...]]] = []
        self.formats: dict[str, str] = {}
        self.roles: dict[str, str] = {}
        self.sources: dict[str, str] = {}
        self.players: dict[str, str] = {}
        self.external_ids: dict[tuple[str, str], str] = {}
        self.source_records: dict[tuple[str, str, str], str] = {}
        self.review_queue: list[str] = []
        self.match_stats: list[tuple[str, str, str]] = []
        self.player_stats: dict[tuple[str, str], dict[str, Any]] = {}
        self.commits = 0

    def cursor(self) -> FakeCursor:
        return FakeCursor(self)

    def commit(self) -> None:
        self.commits += 1

    def rollback(self) -> None:
        pass


class TestCricsheetPostgresLoader(unittest.TestCase):
    def test_idempotent_register_and_match_loading_with_provenance(self) -> None:
        conn = FakeConnection()
        loader = CricsheetPostgresLoader(conn)
        refs = loader.ensure_reference_data()

        self.assertIn("TEST", refs.format_ids)
        self.assertIn("ODI", refs.format_ids)
        self.assertIn("T20I", refs.format_ids)
        self.assertIn("FRANCHISE_T20", refs.format_ids)

        register = parse_people_register(FIXTURES / "people.csv", FIXTURES / "names.csv")
        reg_report_1 = loader.load_people_register(register, refs)
        reg_report_2 = loader.load_people_register(register, refs)

        self.assertEqual(reg_report_1.records_inserted, 5)
        self.assertEqual(reg_report_2.records_inserted, 0)

        matches = [FIXTURES / "match_t20i.json", FIXTURES / "match_franchise_t20.json"]
        match_report_1 = loader.load_match_files(matches, register, refs)
        match_report_2 = loader.load_match_files(matches, register, refs)

        self.assertEqual(match_report_1.records_seen, 2)
        self.assertEqual(match_report_1.records_inserted, 8)  # 5 from T20I + 3 from IPL
        self.assertEqual(match_report_1.unresolved_names, ["Unregistered Sub"])
        self.assertEqual(conn.review_queue, ["Unregistered Sub"])

        # Re-running the exact same match files skips duplicates via source_records checksum.
        self.assertEqual(match_report_2.records_skipped_duplicate, 2)
        self.assertEqual(match_report_2.records_inserted, 0)

        # Verify Kohli's T20I and FRANCHISE_T20 stats are kept strictly separate.
        kohli_uuid = conn.external_ids[(refs.register_source_id, "ba607b88")]
        t20i_stat = conn.player_stats[(kohli_uuid, refs.format_ids["T20I"])]
        ipl_stat = conn.player_stats[(kohli_uuid, refs.format_ids["FRANCHISE_T20"])]
        self.assertEqual(t20i_stat["runs"], 10)
        self.assertEqual(ipl_stat["runs"], 6)
        self.assertEqual(t20i_stat["completeness"], "PARTIAL")


if __name__ == "__main__":
    unittest.main()
