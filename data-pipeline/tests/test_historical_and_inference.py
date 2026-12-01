"""Unit tests for Cricsheet role/country inference and Wikipedia Infobox importer."""

from __future__ import annotations

import sys
import unittest
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

SRC_DIR = Path(__file__).resolve().parents[1] / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from auction_pipeline.db.historical_loader import WikipediaHistoricalLoader
from auction_pipeline.db.postgres_loader import CricsheetPostgresLoader
from auction_pipeline.sources.cricsheet.inference import (
    infer_country_code,
    infer_primary_role,
)
from auction_pipeline.sources.cricsheet.models import MatchContribution
from auction_pipeline.sources.historical.wikidata_enricher import (
    WikidataCricketerRecord,
    WikidataPostgresEnricher,
    _map_wikidata_country,
    _map_wikidata_role,
)
from auction_pipeline.sources.historical.wikipedia_infobox import (
    parse_wikipedia_cricketer_wikitext,
)

SAMPLE_BRADMAN_WIKITEXT = """
{{Short description|Australian cricketer (1908–2001)}}
{{Infobox cricketer
| name = Sir Donald Bradman
| fullname = Donald George Bradman
| country = Australia
| birth_date = {{birth date|1908|8|27|df=yes}}
| death_date = {{death date and age|2001|2|25|1908|8|27|df=yes}}
| batting = Right-handed
| bowling = Right-arm leg break
| role = Batsman
| testdebutyear = 1928
| lasttestyear = 1948
| column1 = Test
| matches1 = 52
| runs1 = 6,996
| bat avg1 = 99.94
| 100s/50s1 = 29/13
| top score1 = 334
| deliveries1 = 160
| wickets1 = 2
| bowl avg1 = 36.00
| fivefor1 = 0
| tenfor1 = 0
| catches/stumpings1 = 32/–
| date = 14 August
| year = 1948
}}
"""


class FakeWikiCursor:
    def __init__(self, db: FakeWikiConnection) -> None:
        self.db = db
        self._rows: list[tuple[Any, ...]] = []

    def execute(self, query: str, params: tuple[Any, ...] | list[Any] = ()) -> None:
        q = " ".join(query.split())
        self._rows = []

        if q.startswith("INSERT INTO sports"):
            self._rows = [(params[0],)]
        elif q.startswith("INSERT INTO formats"):
            self.db.formats[params[2]] = params[0]
            self._rows = [(params[0],)]
        elif q.startswith("INSERT INTO roles"):
            self.db.roles[params[2]] = params[0]
            self._rows = [(params[0],)]
        elif q.startswith("INSERT INTO countries"):
            self.db.countries[params[1]] = params[0]
            self._rows = [(params[0],)]
        elif q.startswith("INSERT INTO data_sources"):
            self._rows = [(params[0],)]
        elif q.startswith('SELECT id FROM source_records'):
            if (params[1], params[2]) in self.db.seen_sources:
                self._rows = [("existing-src",)]
        elif q.startswith("INSERT INTO source_records"):
            self.db.seen_sources.add((params[3], params[5]))
        elif q.startswith('SELECT "playerId" FROM player_external_ids'):
            pass
        elif q.startswith("SELECT DISTINCT p.id, c.code FROM player_aliases"):
            norm = params[0]
            self._rows = list(self.db.alias_matches.get(norm, []))
        elif q.startswith("INSERT INTO identity_review_queue"):
            self.db.review_queue.append(params[2])
        elif q.startswith("INSERT INTO players"):
            self.db.inserted_players.append(params[2])
        elif q.startswith("UPDATE player_stats SET"):
            pass
        elif q.startswith("INSERT INTO player_stats"):
            self.db.player_stats.append((params[1], params[2], params[6], params[26], params[23], params[24]))
        elif q.startswith('SELECT pe."externalPlayerId", pe."playerId" FROM player_external_ids'):
            self._rows = list(self.db.register_rows)
        elif q.startswith("UPDATE players SET"):
            self.db.updated_players.append(params)
            self._rows = [(None,)]

    def fetchone(self) -> tuple[Any, ...] | None:
        return self._rows[0] if self._rows else None

    def fetchall(self) -> list[tuple[Any, ...]]:
        return list(self._rows)


class FakeWikiConnection:
    def __init__(self) -> None:
        self.formats: dict[str, str] = {}
        self.roles: dict[str, str] = {}
        self.countries: dict[str, str] = {}
        self.seen_sources: set[tuple[str, str]] = set()
        self.alias_matches: dict[str, list[tuple[str, str | None]]] = {}
        self.review_queue: list[str] = []
        self.inserted_players: list[str] = []
        self.player_stats: list[tuple[Any, ...]] = []
        self.register_rows: list[tuple[str, str]] = []
        self.updated_players: list[tuple[Any, ...]] = []

    def cursor(self) -> FakeWikiCursor:
        return FakeWikiCursor(self)

    def commit(self) -> None:
        pass

    def rollback(self) -> None:
        pass


class TestHistoricalAndInference(unittest.TestCase):
    def test_country_and_role_inference_from_cricsheet_matches(self) -> None:
        base = dict(
            player_id="p1",
            player_display_name="Test",
            match_id="m1",
            match_date=date(2024, 1, 1),
            gender="MALE",
        )
        all_rounder_contribs = [
            MatchContribution(
                **base,
                format_code="ODI",
                competition_code=None,
                team_name="India",
                runs_scored=180,
                balls_faced=150,
                balls_bowled=120,
                wickets=4,
            ),
            MatchContribution(
                **base,
                format_code="FRANCHISE_T20",
                competition_code="IPL",
                team_name="CSK",
                runs_scored=40,
                balls_faced=30,
                balls_bowled=24,
                wickets=1,
            ),
        ]
        self.assertEqual(infer_country_code(all_rounder_contribs), "IND")
        self.assertEqual(infer_primary_role(all_rounder_contribs), "ALL_ROUNDER")

        wk_contribs = [
            MatchContribution(
                **base,
                format_code="T20I",
                competition_code=None,
                team_name="Australia",
                runs_scored=250,
                balls_faced=180,
                stumpings=2,
            )
        ]
        self.assertEqual(infer_country_code(wk_contribs), "AUS")
        self.assertEqual(infer_primary_role(wk_contribs), "WICKETKEEPER")

    def test_parses_wikipedia_infobox_cricketer_and_queues_ambiguous_merges(self) -> None:
        ts = datetime(2026, 11, 20, 12, 0, tzinfo=timezone.utc)
        profile = parse_wikipedia_cricketer_wikitext(
            page_id="8197",
            page_title="Don Bradman",
            wikitext=SAMPLE_BRADMAN_WIKITEXT,
            revision_timestamp=ts,
        )
        self.assertIsNotNone(profile)
        assert profile is not None
        self.assertEqual(profile.canonical_name, "Donald George Bradman")
        self.assertEqual(profile.country_code, "AUS")
        self.assertEqual(profile.date_of_birth, date(1908, 8, 27))
        self.assertEqual(profile.primary_role, "BATTER")
        self.assertEqual(profile.international_status, "RETIRED")
        self.assertEqual(len(profile.baselines), 1)
        test_b = profile.baselines[0]
        self.assertEqual(test_b.format_code, "TEST")
        self.assertEqual(test_b.matches, 52)
        self.assertEqual(test_b.runs_scored, 6996)
        self.assertEqual(test_b.highest_score, 334)
        self.assertEqual(test_b.hundreds, 29)
        self.assertEqual(test_b.fifties, 13)
        self.assertEqual(test_b.cutoff_date, date(1948, 8, 14))
        self.assertEqual(test_b.career_start_date, date(1928, 1, 1))
        self.assertEqual(test_b.career_end_date, date(1948, 12, 31))

        # Test clean insert vs ambiguous review routing.
        conn = FakeWikiConnection()
        cs_loader = CricsheetPostgresLoader(conn)
        refs = cs_loader.ensure_reference_data()
        wiki_loader = WikipediaHistoricalLoader(conn)

        report = wiki_loader.load_profiles([profile], refs)
        self.assertEqual(report.records_inserted, 1)
        self.assertEqual(conn.inserted_players, ["Donald George Bradman"])
        self.assertEqual(conn.player_stats[0][2], 6996)
        self.assertEqual(conn.player_stats[0][3], "COMPLETE")
        self.assertEqual(conn.player_stats[0][4], date(1928, 1, 1))
        self.assertEqual(conn.player_stats[0][5], date(1948, 12, 31))

        # Ambiguous match (2 existing players share same alias & country) must NOT auto-merge.
        conn2 = FakeWikiConnection()
        refs2 = CricsheetPostgresLoader(conn2).ensure_reference_data()
        conn2.alias_matches["donald george bradman"] = [("p-1", "AUS"), ("p-2", "AUS")]
        report2 = WikipediaHistoricalLoader(conn2).load_profiles([profile], refs2)
        self.assertEqual(report2.records_inserted, 0)
        self.assertEqual(conn2.review_queue, ["Donald George Bradman"])

    def test_wikidata_mapping_and_postgres_enrichment(self) -> None:
        self.assertEqual(_map_wikidata_role("wicket-keeper-batsman"), "WICKETKEEPER")
        self.assertEqual(_map_wikidata_role("all-rounder"), "ALL_ROUNDER")
        self.assertEqual(_map_wikidata_role("bowler"), "BOWLER")
        self.assertEqual(_map_wikidata_role("batsman"), "BATTER")
        self.assertEqual(_map_wikidata_country("IND", "India"), "IND")
        self.assertEqual(_map_wikidata_country("ZAF", None), "SA")

        conn = FakeWikiConnection()
        refs = CricsheetPostgresLoader(conn).ensure_reference_data()
        conn.register_rows = [("cs_kohli", "player-uuid-1")]

        enricher = WikidataPostgresEnricher(conn)
        cricinfo_map = enricher.collect_cricinfo_map({"cs_kohli": "253802"})
        self.assertEqual(cricinfo_map, {"253802": "player-uuid-1"})

        record = WikidataCricketerRecord(
            cricinfo_id="253802",
            wikidata_qid="Q213854",
            country_code="IND",
            date_of_birth=date(1988, 11, 5),
            is_deceased=False,
            role_code="BATTER",
            wikipedia_title="Virat Kohli",
        )
        updated, wiki_titles = enricher.apply_enrichments([record], cricinfo_map, refs)
        self.assertEqual(updated, 1)
        self.assertEqual(wiki_titles, ["Virat Kohli"])
        self.assertEqual(len(conn.updated_players), 1)
        self.assertEqual(conn.updated_players[0][1], date(1988, 11, 5))


if __name__ == "__main__":
    unittest.main()
