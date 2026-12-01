"""Idempotent PostgreSQL loader for Cricsheet People Register and Match JSON data."""

from __future__ import annotations

import json
import uuid
from dataclasses import dataclass
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Protocol

from auction_pipeline.sources.cricsheet.importer import (
    CRICSHEET_LICENCE,
    parse_match_json,
    sha256_file,
)
from auction_pipeline.sources.cricsheet.inference import (
    TEAM_NAME_TO_COUNTRY,
    infer_country_code,
    infer_primary_role,
)
from auction_pipeline.sources.cricsheet.models import (
    ImportReport,
    MatchContribution,
    RegisterPerson,
)
from auction_pipeline.statistics.aggregator import (
    CALCULATION_VERSION,
    CareerBaseline,
    CareerStatSummary,
    aggregate_career_stats,
)

CODE_VERSION = "0.2.0"

DEFAULT_FORMATS = (
    ("TEST", "Test Cricket", "INTERNATIONAL"),
    ("ODI", "One Day International", "INTERNATIONAL"),
    ("T20I", "Twenty20 International", "INTERNATIONAL"),
    ("FRANCHISE_T20", "Franchise T20", "FRANCHISE"),
    ("DOMESTIC_LA", "Domestic List A", "DOMESTIC"),
    ("DOMESTIC_FC", "Domestic First-Class", "DOMESTIC"),
)

DEFAULT_ROLES = (
    ("BATTER", "Batter", "Specialist batter"),
    ("BOWLER", "Bowler", "Specialist bowler"),
    ("ALL_ROUNDER", "All-rounder", "Dual batting & bowling contributor"),
    ("WICKETKEEPER", "Wicketkeeper", "Primary wicketkeeper"),
)


class DbCursor(Protocol):
    """Minimal DB-API 2.0 cursor contract for PostgreSQL loading and testing."""

    def execute(self, query: str, params: tuple[Any, ...] | list[Any] = ()) -> Any: ...
    def fetchone(self) -> tuple[Any, ...] | None: ...
    def fetchall(self) -> list[tuple[Any, ...]]: ...


class DbConnection(Protocol):
    """Minimal DB-API 2.0 connection contract (e.g. psycopg.Connection)."""

    def cursor(self) -> DbCursor: ...
    def commit(self) -> None: ...
    def rollback(self) -> None: ...


@dataclass
class LoaderReferenceIds:
    """Cached taxonomy and data-source UUIDs for a loader session."""

    sport_id: str
    default_role_id: str
    cricsheet_source_id: str
    register_source_id: str
    format_ids: dict[str, str]
    role_ids: dict[str, str]
    country_ids: dict[str, str]


class CricsheetPostgresLoader:
    """Loads Cricsheet register & match stats into PostgreSQL with full provenance."""

    def __init__(self, conn: DbConnection) -> None:
        self.conn = conn

    def ensure_reference_data(self) -> LoaderReferenceIds:
        """Upsert cricket taxonomy, countries, and Cricsheet data_sources rows idempotently."""
        cur = self.conn.cursor()

        cur.execute(
            """
            INSERT INTO sports (id, code, name, "createdAt")
            VALUES (%s, 'cricket', 'Cricket', NOW())
            ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
            RETURNING id
            """,
            (str(uuid.uuid4()),),
        )
        row = cur.fetchone()
        assert row is not None
        sport_id = str(row[0])

        format_ids: dict[str, str] = {}
        for code, name, category in DEFAULT_FORMATS:
            cur.execute(
                """
                INSERT INTO formats (id, "sportId", code, name, category)
                VALUES (%s, %s, %s, %s, %s)
                ON CONFLICT ("sportId", code) DO UPDATE
                  SET name = EXCLUDED.name, category = EXCLUDED.category
                RETURNING id
                """,
                (str(uuid.uuid4()), sport_id, code, name, category),
            )
            f_row = cur.fetchone()
            assert f_row is not None
            format_ids[code] = str(f_row[0])

        role_ids: dict[str, str] = {}
        for code, name, desc in DEFAULT_ROLES:
            cur.execute(
                """
                INSERT INTO roles (id, "sportId", code, name, description)
                VALUES (%s, %s, %s, %s, %s)
                ON CONFLICT ("sportId", code) DO UPDATE SET name = EXCLUDED.name
                RETURNING id
                """,
                (str(uuid.uuid4()), sport_id, code, name, desc),
            )
            r_row = cur.fetchone()
            assert r_row is not None
            role_ids[code] = str(r_row[0])

        country_ids: dict[str, str] = {}
        for code, cname in sorted(set(TEAM_NAME_TO_COUNTRY.values())):
            cur.execute(
                """
                INSERT INTO countries (id, code, name, "isActive", "createdAt")
                VALUES (%s, %s, %s, true, NOW())
                ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
                RETURNING id
                """,
                (str(uuid.uuid4()), code, cname),
            )
            c_row = cur.fetchone()
            if c_row is not None:
                country_ids[code] = str(c_row[0])

        cricsheet_source_id = self._upsert_source(
            cur,
            code="cricsheet",
            name="Cricsheet",
            base_url="https://cricsheet.org/",
            source_type="OPEN_MATCH_DATA",
            attribution="Data sourced from Cricsheet (https://cricsheet.org/) under ODC-BY 1.0.",
        )
        register_source_id = self._upsert_source(
            cur,
            code="cricsheet_register",
            name="Cricsheet People Register",
            base_url="https://cricsheet.org/register/",
            source_type="REGISTER",
            attribution="Identifier register sourced from Cricsheet under ODC-BY 1.0.",
        )

        self.conn.commit()
        return LoaderReferenceIds(
            sport_id=sport_id,
            default_role_id=role_ids["BATTER"],
            cricsheet_source_id=cricsheet_source_id,
            register_source_id=register_source_id,
            format_ids=format_ids,
            role_ids=role_ids,
            country_ids=country_ids,
        )

    def _upsert_source(
        self,
        cur: DbCursor,
        *,
        code: str,
        name: str,
        base_url: str,
        source_type: str,
        attribution: str,
    ) -> str:
        cur.execute(
            """
            INSERT INTO data_sources (
              id, code, name, "baseUrl", "sourceType", "licenceName",
              "attributionText", "redistributionAllowed", "commercialUseAllowed", "createdAt"
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, 'ALLOWED', 'CONDITIONAL', NOW())
            ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
            RETURNING id
            """,
            (str(uuid.uuid4()), code, name, base_url, source_type, CRICSHEET_LICENCE, attribution),
        )
        row = cur.fetchone()
        assert row is not None
        return str(row[0])

    def _start_import_job(self, cur: DbCursor, source_id: str) -> str:
        job_id = str(uuid.uuid4())
        cur.execute(
            """
            INSERT INTO import_jobs (id, "sourceId", "startedAt", status, "codeVersion")
            VALUES (%s, %s, NOW(), 'RUNNING', %s)
            """,
            (job_id, source_id, CODE_VERSION),
        )
        return job_id

    def _finish_import_job(
        self, cur: DbCursor, job_id: str, report: ImportReport, status: str = "SUCCEEDED"
    ) -> None:
        cur.execute(
            """
            UPDATE import_jobs
            SET "finishedAt" = NOW(),
                status = %s,
                "recordsSeen" = %s,
                "recordsInserted" = %s,
                "recordsRejected" = %s,
                "errorSummary" = %s
            WHERE id = %s
            """,
            (
                status,
                report.records_seen,
                report.records_inserted,
                report.records_rejected,
                "; ".join(report.warnings) if report.warnings else None,
                job_id,
            ),
        )

    def _resolve_or_create_player(
        self,
        cur: DbCursor,
        refs: LoaderReferenceIds,
        cricsheet_id: str,
        display_name: str,
        unique_name: str | None = None,
        normalized_names: set[str] | None = None,
    ) -> tuple[str, bool]:
        """Resolve canonical player UUID via Cricsheet external ID, creating if missing."""
        cur.execute(
            """
            SELECT "playerId" FROM player_external_ids
            WHERE "sourceId" = %s AND "externalPlayerId" = %s
            """,
            (refs.register_source_id, cricsheet_id),
        )
        existing = cur.fetchone()
        if existing is not None:
            return str(existing[0]), False

        player_id = str(uuid.uuid4())
        canonical = unique_name or display_name
        cur.execute(
            """
            INSERT INTO players (
              id, "sportId", "canonicalName", "displayName", "primaryRoleId",
              "genderCategory", "internationalStatus", "roleReviewStatus", "createdAt", "updatedAt"
            )
            VALUES (%s, %s, %s, %s, %s, 'MEN', 'UNKNOWN', 'UNVERIFIED', NOW(), NOW())
            """,
            (player_id, refs.sport_id, canonical, display_name, refs.default_role_id),
        )

        cur.execute(
            """
            INSERT INTO player_external_ids (
              id, "playerId", "sourceId", "externalPlayerId", "externalName", "createdAt"
            )
            VALUES (%s, %s, %s, %s, %s, NOW())
            ON CONFLICT ("sourceId", "externalPlayerId") DO NOTHING
            """,
            (str(uuid.uuid4()), player_id, refs.register_source_id, cricsheet_id, canonical),
        )

        for norm_alias in sorted(normalized_names or set()):
            cur.execute(
                """
                INSERT INTO player_aliases (
                  id, "playerId", alias, "normalizedAlias", "sourceId", "aliasType", "createdAt"
                )
                VALUES (%s, %s, %s, %s, %s, 'REGISTER_NAME', NOW())
                ON CONFLICT ("playerId", "normalizedAlias") DO NOTHING
                """,
                (str(uuid.uuid4()), player_id, canonical, norm_alias, refs.register_source_id),
            )

        return player_id, True

    def load_people_register(
        self, register: dict[str, RegisterPerson], refs: LoaderReferenceIds
    ) -> ImportReport:
        """Upsert Cricsheet People Register entries into canonical players + aliases."""
        cur = self.conn.cursor()
        job_id = self._start_import_job(cur, refs.register_source_id)
        report = ImportReport()

        for person in register.values():
            report.records_seen += 1
            _, inserted = self._resolve_or_create_player(
                cur,
                refs,
                person.cricsheet_id,
                person.name,
                person.unique_name,
                person.normalized_names,
            )
            if inserted:
                report.records_inserted += 1

        self._finish_import_job(cur, job_id, report)
        self.conn.commit()
        return report

    def _load_existing_baseline(
        self, cur: DbCursor, player_uuid: str, format_id: str, format_code: str
    ) -> CareerBaseline | None:
        cur.execute(
            """
            SELECT "baselineCutoffDate", "statsJson"
            FROM player_stat_observations
            WHERE "playerId" = %s AND "formatId" = %s AND "baselineCutoffDate" IS NOT NULL
            ORDER BY "observedAt" DESC
            LIMIT 1
            """,
            (player_uuid, format_id),
        )
        row = cur.fetchone()
        if not row or row[0] is None:
            return None

        cutoff = row[0] if isinstance(row[0], date) else date.fromisoformat(str(row[0]))
        stats = row[1] if isinstance(row[1], dict) else json.loads(str(row[1]))
        return CareerBaseline(
            player_id=player_uuid,
            format_code=format_code,
            cutoff_date=cutoff,
            source_name="wikipedia_infobox",
            matches=int(stats.get("matches", 0)),
            innings_batted=int(stats.get("innings_batted", 0)),
            not_outs=int(stats.get("not_outs", 0)),
            runs_scored=int(stats.get("runs_scored", 0)),
            highest_score=stats.get("highest_score"),
            highest_score_not_out=stats.get("highest_score_not_out"),
            hundreds=int(stats.get("hundreds", 0)),
            fifties=int(stats.get("fifties", 0)),
            ducks=int(stats.get("ducks", 0)),
            balls_faced=stats.get("balls_faced"),
            balls_bowled=stats.get("balls_bowled"),
            runs_conceded=stats.get("runs_conceded"),
            wickets=int(stats.get("wickets", 0)),
            five_wickets=int(stats.get("five_wickets", 0)),
            ten_wickets=int(stats.get("ten_wickets", 0)),
            catches=int(stats.get("catches", 0)),
            stumpings=int(stats.get("stumpings", 0)),
            is_complete_up_to_cutoff=True,
        )

    def _load_stored_match_contributions(
        self,
        cur: DbCursor,
        player_uuid: str,
        format_id: str,
        format_code: str,
        fallback: list[MatchContribution],
    ) -> list[MatchContribution]:
        cur.execute(
            """
            SELECT "externalMatchId", "matchDate", "battingStatsJson",
                   "bowlingStatsJson", "fieldingStatsJson"
            FROM player_match_stats
            WHERE "playerId" = %s AND "formatId" = %s
            ORDER BY "matchDate" ASC
            """,
            (player_uuid, format_id),
        )
        rows = cur.fetchall()
        if not rows:
            return fallback

        loaded: list[MatchContribution] = []
        for match_id, mdate, bat_raw, bowl_raw, field_raw in rows:
            bat = bat_raw if isinstance(bat_raw, dict) else json.loads(str(bat_raw or "{}"))
            bowl = bowl_raw if isinstance(bowl_raw, dict) else json.loads(str(bowl_raw or "{}"))
            fld = field_raw if isinstance(field_raw, dict) else json.loads(str(field_raw or "{}"))
            parsed_date = mdate if isinstance(mdate, date) else date.fromisoformat(str(mdate))
            loaded.append(
                MatchContribution(
                    player_id=player_uuid,
                    player_display_name="",
                    match_id=str(match_id),
                    match_date=parsed_date,
                    format_code=format_code,
                    competition_code=None,
                    gender="MALE",
                    team_name="",
                    innings_batted=int(bat.get("innings", 0)),
                    not_outs=int(bat.get("not_outs", 0)),
                    runs_scored=int(bat.get("runs", 0)),
                    balls_faced=int(bat.get("balls_faced", 0)),
                    fours=int(bat.get("fours", 0)),
                    sixes=int(bat.get("sixes", 0)),
                    highest_score=bat.get("highest_score"),
                    highest_score_not_out=bat.get("highest_score_not_out"),
                    hundreds=int(bat.get("hundreds", 0)),
                    fifties=int(bat.get("fifties", 0)),
                    ducks=int(bat.get("ducks", 0)),
                    balls_bowled=int(bowl.get("balls_bowled", 0)),
                    runs_conceded=int(bowl.get("runs_conceded", 0)),
                    wickets=int(bowl.get("wickets", 0)),
                    five_wickets=int(bowl.get("five_wickets", 0)),
                    ten_wickets=int(bowl.get("ten_wickets", 0)),
                    catches=int(fld.get("catches", 0)),
                    stumpings=int(fld.get("stumpings", 0)),
                    run_outs=int(fld.get("run_outs", 0)),
                )
            )
        return loaded

    def load_match_files(
        self,
        match_paths: list[Path],
        register: dict[str, RegisterPerson],
        refs: LoaderReferenceIds,
    ) -> ImportReport:
        """Idempotently load Cricsheet match JSON files, inferring country/role when unverified."""
        cur = self.conn.cursor()
        job_id = self._start_import_job(cur, refs.cricsheet_source_id)
        report = ImportReport()
        touched_pairs: set[tuple[str, str]] = set()
        batch_contribs_by_player: dict[str, list[MatchContribution]] = {}
        all_contribs: list[MatchContribution] = []

        for path in match_paths:
            report.records_seen += 1
            checksum = sha256_file(path)
            match_id = path.stem

            cur.execute(
                """
                SELECT id FROM source_records
                WHERE "sourceId" = %s AND "externalRecordId" = %s AND checksum = %s
                """,
                (refs.cricsheet_source_id, match_id, checksum),
            )
            if cur.fetchone() is not None:
                report.records_skipped_duplicate += 1
                continue

            try:
                contribs, unresolved, provenance = parse_match_json(path, register)
            except (ValueError, KeyError, json.JSONDecodeError) as exc:
                report.records_rejected += 1
                report.warnings.append(f"{path.name}: {exc}")
                continue

            source_record_id = str(uuid.uuid4())
            cur.execute(
                """
                INSERT INTO source_records (
                  id, "sourceId", "importJobId", "externalRecordId", "sourceRecordType",
                  "retrievedAt", "rawPayloadLocation", checksum, "verificationStatus"
                )
                VALUES (%s, %s, %s, %s, 'MATCH_JSON', %s, %s, %s, 'VERIFIED')
                """,
                (
                    source_record_id,
                    refs.cricsheet_source_id,
                    job_id,
                    match_id,
                    provenance.retrieved_at,
                    provenance.raw_path,
                    checksum,
                ),
            )

            for raw_name in unresolved:
                report.unresolved_names.append(raw_name)
                cur.execute(
                    """
                    INSERT INTO identity_review_queue (
                      id, "sourceRecordId", "rawName", "matchSignalsJson", status, "createdAt"
                    )
                    VALUES (%s, %s, %s, %s, 'PENDING', NOW())
                    """,
                    (
                        str(uuid.uuid4()),
                        source_record_id,
                        raw_name,
                        json.dumps({"match_id": match_id, "source": "cricsheet"}),
                    ),
                )

            for c in contribs:
                reg_person = register.get(c.player_id)
                player_uuid, _ = self._resolve_or_create_player(
                    cur,
                    refs,
                    c.player_id,
                    c.player_display_name,
                    reg_person.unique_name if reg_person else c.player_display_name,
                    reg_person.normalized_names if reg_person else None,
                )
                format_id = refs.format_ids.get(c.format_code)
                if not format_id:
                    continue

                cur.execute(
                    """
                    INSERT INTO player_match_stats (
                      id, "playerId", "externalMatchId", "matchDate", "formatId",
                      "sourceId", "battingStatsJson", "bowlingStatsJson",
                      "fieldingStatsJson", "coverageStatus", "createdAt"
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'COMPLETE', NOW())
                    ON CONFLICT ("playerId", "externalMatchId", "sourceId") DO NOTHING
                    """,
                    (
                        str(uuid.uuid4()),
                        player_uuid,
                        c.match_id,
                        c.match_date,
                        format_id,
                        refs.cricsheet_source_id,
                        json.dumps(
                            {
                                "innings": c.innings_batted,
                                "not_outs": c.not_outs,
                                "runs": c.runs_scored,
                                "balls_faced": c.balls_faced,
                                "fours": c.fours,
                                "sixes": c.sixes,
                                "highest_score": c.highest_score,
                                "highest_score_not_out": c.highest_score_not_out,
                                "hundreds": c.hundreds,
                                "fifties": c.fifties,
                                "ducks": c.ducks,
                            }
                        ),
                        json.dumps(
                            {
                                "balls_bowled": c.balls_bowled,
                                "runs_conceded": c.runs_conceded,
                                "wickets": c.wickets,
                                "five_wickets": c.five_wickets,
                                "ten_wickets": c.ten_wickets,
                            }
                        ),
                        json.dumps(
                            {
                                "catches": c.catches,
                                "stumpings": c.stumpings,
                                "run_outs": c.run_outs,
                            }
                        ),
                    ),
                )
                rebound = MatchContribution(**{**c.__dict__, "player_id": player_uuid})
                all_contribs.append(rebound)
                batch_contribs_by_player.setdefault(player_uuid, []).append(rebound)
                touched_pairs.add((player_uuid, c.format_code))
                report.records_inserted += 1

        # Infer country (when missing) and primary role (only when UNVERIFIED).
        for player_uuid, p_contribs in batch_contribs_by_player.items():
            inferred_country = infer_country_code(p_contribs)
            inferred_role = infer_primary_role(p_contribs)
            country_id = refs.country_ids.get(inferred_country) if inferred_country else None
            role_id = refs.role_ids.get(inferred_role)

            if country_id:
                cur.execute(
                    """
                    UPDATE players
                    SET "countryId" = COALESCE("countryId", %s), "updatedAt" = NOW()
                    WHERE id = %s
                    """,
                    (country_id, player_uuid),
                )
            if role_id:
                cur.execute(
                    """
                    UPDATE players
                    SET "primaryRoleId" = %s, "updatedAt" = NOW()
                    WHERE id = %s AND "roleReviewStatus" = 'UNVERIFIED'
                    """,
                    (role_id, player_uuid),
                )

        for player_uuid, format_code in sorted(touched_pairs):
            format_id = refs.format_ids.get(format_code)
            if not format_id:
                continue
            baseline = self._load_existing_baseline(cur, player_uuid, format_id, format_code)
            stored_contribs = self._load_stored_match_contributions(
                cur, player_uuid, format_id, format_code, all_contribs
            )
            summary = aggregate_career_stats(
                player_uuid, format_code, stored_contribs, baseline=baseline
            )
            cur.execute(
                """
                INSERT INTO player_stat_observations (
                  id, "playerId", "formatId", "sourceId", "importJobId",
                  "statsJson", "verificationStatus", "observedAt"
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    str(uuid.uuid4()),
                    player_uuid,
                    format_id,
                    refs.cricsheet_source_id,
                    job_id,
                    json.dumps(
                        {
                            "matches": summary.matches,
                            "runs": summary.runs_scored,
                            "wickets": summary.wickets,
                            "applied_match_ids": summary.applied_match_ids,
                        }
                    ),
                    summary.verification_status,
                    datetime.now(timezone.utc),
                ),
            )

            self.upsert_player_stat(
                cur,
                player_uuid=player_uuid,
                format_id=format_id,
                summary=summary,
                baseline_cutoff_date=baseline.cutoff_date if baseline else None,
            )

        self._finish_import_job(cur, job_id, report)
        self.conn.commit()
        return report

    def upsert_player_stat(
        self,
        cur: DbCursor,
        *,
        player_uuid: str,
        format_id: str,
        summary: CareerStatSummary,
        baseline_cutoff_date: date | None,
    ) -> None:
        """Upsert canonical player_stats row safely even when competitionId is NULL."""
        params_update = (
            summary.matches,
            summary.innings_batted,
            summary.not_outs,
            summary.runs_scored,
            summary.highest_score,
            summary.highest_score_not_out,
            summary.hundreds,
            summary.fifties,
            summary.ducks,
            summary.balls_faced,
            summary.fours,
            summary.sixes,
            summary.balls_bowled,
            summary.runs_conceded,
            summary.wickets,
            summary.five_wickets,
            summary.ten_wickets,
            summary.catches,
            summary.stumpings,
            summary.run_outs,
            summary.career_start_date,
            summary.career_end_date,
            baseline_cutoff_date,
            summary.career_total_completeness,
            summary.match_level_coverage,
            summary.verification_status,
            CALCULATION_VERSION,
            player_uuid,
            format_id,
        )
        cur.execute(
            """
            UPDATE player_stats SET
              matches = %s,
              innings = %s,
              "notOuts" = %s,
              runs = %s,
              "highestScore" = %s,
              "highestScoreNotOut" = %s,
              hundreds = %s,
              fifties = %s,
              ducks = %s,
              "ballsFaced" = %s,
              fours = %s,
              sixes = %s,
              "ballsBowled" = %s,
              "runsConceded" = %s,
              wickets = %s,
              "fiveWickets" = %s,
              "tenWickets" = %s,
              catches = %s,
              stumpings = %s,
              "runOuts" = %s,
              "careerStartDate" = %s,
              "careerEndDate" = %s,
              "baselineCutoffDate" = %s,
              "careerTotalCompleteness" = %s,
              "matchLevelCoverage" = %s,
              "verificationStatus" = %s,
              "calculationVersion" = %s,
              "lastCalculatedAt" = NOW()
            WHERE "playerId" = %s AND "formatId" = %s AND "competitionId" IS NULL
            RETURNING id
            """,
            params_update,
        )
        if cur.fetchone() is not None:
            return

        cur.execute(
            """
            INSERT INTO player_stats (
              id, "playerId", "formatId", matches, innings, "notOuts", runs,
              "highestScore", "highestScoreNotOut", hundreds, fifties, ducks,
              "ballsFaced", fours, sixes, "ballsBowled", "runsConceded", wickets,
              "fiveWickets", "tenWickets", catches, stumpings, "runOuts",
              "careerStartDate", "careerEndDate",
              "baselineCutoffDate", "careerTotalCompleteness", "matchLevelCoverage",
              "verificationStatus", "calculationVersion", "lastCalculatedAt"
            )
            VALUES (
              %s, %s, %s, %s, %s, %s, %s,
              %s, %s, %s, %s, %s,
              %s, %s, %s, %s, %s, %s,
              %s, %s, %s, %s, %s,
              %s, %s,
              %s, %s, %s,
              %s, %s, NOW()
            )
            """,
            (
                str(uuid.uuid4()),
                player_uuid,
                format_id,
                *params_update[:-2],
            ),
        )
