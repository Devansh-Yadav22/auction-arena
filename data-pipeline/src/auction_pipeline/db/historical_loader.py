"""PostgreSQL loader for Wikipedia Infobox historical baselines (CC BY-SA 4.0)."""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone

from auction_pipeline.db.postgres_loader import (
    CODE_VERSION,
    CricsheetPostgresLoader,
    DbConnection,
    DbCursor,
    LoaderReferenceIds,
)
from auction_pipeline.identity.normalizer import normalize_name
from auction_pipeline.sources.cricsheet.models import ImportReport
from auction_pipeline.sources.historical.wikipedia_infobox import (
    WIKIPEDIA_LICENCE,
    WikipediaPlayerProfile,
)
from auction_pipeline.statistics.aggregator import (
    CALCULATION_VERSION,
    CareerBaseline,
    aggregate_career_stats,
)


class WikipediaHistoricalLoader:
    """Loads verified Wikipedia Infobox cricketer baselines into PostgreSQL with provenance."""

    def __init__(self, conn: DbConnection) -> None:
        self.conn = conn
        self.cricsheet_helper = CricsheetPostgresLoader(conn)

    def ensure_source(self, cur: DbCursor) -> str:
        cur.execute(
            """
            INSERT INTO data_sources (
              id, code, name, "baseUrl", "sourceType", "licenceName",
              "licenceUrl", "attributionText", "redistributionAllowed",
              "commercialUseAllowed", "createdAt"
            )
            VALUES (
              %s, 'wikipedia_infobox', 'English Wikipedia Infobox cricketer',
              'https://en.wikipedia.org/', 'HISTORICAL_BASELINE', %s,
              'https://creativecommons.org/licenses/by-sa/4.0/',
              'Historical career baselines sourced from English Wikipedia under CC BY-SA 4.0.',
              'ALLOWED', 'CONDITIONAL', NOW()
            )
            ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
            RETURNING id
            """,
            (str(uuid.uuid4()), WIKIPEDIA_LICENCE),
        )
        row = cur.fetchone()
        assert row is not None
        return str(row[0])

    def _match_existing_player(
        self,
        cur: DbCursor,
        wiki_source_id: str,
        profile: WikipediaPlayerProfile,
        refs: LoaderReferenceIds,
    ) -> tuple[str | None, list[str]]:
        """Resolve player UUID via external Wikipedia page ID or unambiguous alias+country."""
        cur.execute(
            """
            SELECT "playerId" FROM player_external_ids
            WHERE "sourceId" = %s AND "externalPlayerId" = %s
            """,
            (wiki_source_id, profile.page_id),
        )
        ext = cur.fetchone()
        if ext is not None:
            return str(ext[0]), []

        norm_candidates = {normalize_name(profile.canonical_name)}
        clean_title = profile.page_title.replace("(cricketer)", "").strip()
        if clean_title:
            norm_candidates.add(normalize_name(clean_title))
        norm_candidates.discard("")
        if not norm_candidates:
            return None, []

        matched_ids: set[str] = set()
        for norm in sorted(norm_candidates):
            cur.execute(
                """
                SELECT DISTINCT p.id, c.code
                FROM player_aliases pa
                JOIN players p ON p.id = pa."playerId"
                LEFT JOIN countries c ON c.id = p."countryId"
                WHERE pa."normalizedAlias" = %s
                """,
                (norm,),
            )
            for pid, existing_country in cur.fetchall():
                if (
                    profile.country_code is None
                    or existing_country is None
                    or existing_country == profile.country_code
                ):
                    matched_ids.add(str(pid))

        if len(matched_ids) == 1:
            return next(iter(matched_ids)), []
        if len(matched_ids) > 1:
            return None, sorted(matched_ids)
        return None, []

    def load_profiles(
        self, profiles: list[WikipediaPlayerProfile], refs: LoaderReferenceIds
    ) -> ImportReport:
        """Persist Wikipedia Infobox profiles and historical baselines idempotently."""
        cur = self.conn.cursor()
        wiki_source_id = self.ensure_source(cur)
        job_id = str(uuid.uuid4())
        cur.execute(
            """
            INSERT INTO import_jobs (id, "sourceId", "startedAt", status, "codeVersion")
            VALUES (%s, %s, NOW(), 'RUNNING', %s)
            """,
            (job_id, wiki_source_id, CODE_VERSION),
        )

        report = ImportReport()
        for profile in profiles:
            report.records_seen += 1

            cur.execute(
                """
                SELECT id FROM source_records
                WHERE "sourceId" = %s AND "externalRecordId" = %s AND checksum = %s
                """,
                (wiki_source_id, profile.page_id, profile.checksum),
            )
            if cur.fetchone() is not None:
                report.records_skipped_duplicate += 1
                continue

            source_record_id = str(uuid.uuid4())
            cur.execute(
                """
                INSERT INTO source_records (
                  id, "sourceId", "importJobId", "externalRecordId", "sourceRecordType",
                  "sourceUpdatedAt", "retrievedAt", checksum, "verificationStatus"
                )
                VALUES (%s, %s, %s, %s, 'WIKIPEDIA_INFOBOX', %s, NOW(), %s, 'CROSS_CHECKED')
                """,
                (
                    source_record_id,
                    wiki_source_id,
                    job_id,
                    profile.page_id,
                    profile.revision_timestamp,
                    profile.checksum,
                ),
            )

            player_uuid, ambiguous_candidates = self._match_existing_player(
                cur, wiki_source_id, profile, refs
            )
            if ambiguous_candidates:
                cur.execute(
                    """
                    INSERT INTO identity_review_queue (
                      id, "sourceRecordId", "rawName", "candidatePlayerIds",
                      "matchSignalsJson", status, "createdAt"
                    )
                    VALUES (%s, %s, %s, %s, %s, 'PENDING', NOW())
                    """,
                    (
                        str(uuid.uuid4()),
                        source_record_id,
                        profile.canonical_name,
                        ambiguous_candidates,
                        json.dumps(
                            {
                                "source": "wikipedia_infobox",
                                "page_id": profile.page_id,
                                "country_code": profile.country_code,
                            }
                        ),
                    ),
                )
                report.unresolved_names.append(profile.canonical_name)
                continue

            role_id = refs.role_ids.get(profile.primary_role, refs.default_role_id)
            country_id = (
                refs.country_ids.get(profile.country_code)
                if profile.country_code
                else None
            )

            if player_uuid is None:
                player_uuid = str(uuid.uuid4())
                cur.execute(
                    """
                    INSERT INTO players (
                      id, "sportId", "canonicalName", "displayName", "dateOfBirth",
                      "countryId", "genderCategory", "primaryRoleId", "battingStyle",
                      "bowlingStyle", "internationalStatus", "roleReviewStatus",
                      "createdAt", "updatedAt"
                    )
                    VALUES (
                      %s, %s, %s, %s, %s,
                      %s, 'MEN', %s, %s,
                      %s, %s, 'CROSS_CHECKED',
                      NOW(), NOW()
                    )
                    """,
                    (
                        player_uuid,
                        refs.sport_id,
                        profile.canonical_name,
                        profile.canonical_name,
                        profile.date_of_birth,
                        country_id,
                        role_id,
                        profile.batting_style,
                        profile.bowling_style,
                        profile.international_status,
                    ),
                )
            else:
                cur.execute(
                    """
                    UPDATE players
                    SET "dateOfBirth" = COALESCE("dateOfBirth", %s),
                        "countryId" = COALESCE("countryId", %s),
                        "battingStyle" = COALESCE("battingStyle", %s),
                        "bowlingStyle" = COALESCE("bowlingStyle", %s),
                        "internationalStatus" = CASE
                          WHEN "internationalStatus" = 'UNKNOWN' THEN %s
                          ELSE "internationalStatus"
                        END,
                        "primaryRoleId" = CASE
                          WHEN "roleReviewStatus" = 'UNVERIFIED' THEN %s
                          ELSE "primaryRoleId"
                        END,
                        "updatedAt" = NOW()
                    WHERE id = %s
                    """,
                    (
                        profile.date_of_birth,
                        country_id,
                        profile.batting_style,
                        profile.bowling_style,
                        profile.international_status,
                        role_id,
                        player_uuid,
                    ),
                )

            cur.execute(
                """
                INSERT INTO player_external_ids (
                  id, "playerId", "sourceId", "externalPlayerId", "externalName", "createdAt"
                )
                VALUES (%s, %s, %s, %s, %s, NOW())
                ON CONFLICT ("sourceId", "externalPlayerId") DO NOTHING
                """,
                (
                    str(uuid.uuid4()),
                    player_uuid,
                    wiki_source_id,
                    profile.page_id,
                    profile.page_title,
                ),
            )

            norm_alias = normalize_name(profile.canonical_name)
            if norm_alias:
                cur.execute(
                    """
                    INSERT INTO player_aliases (
                      id, "playerId", alias, "normalizedAlias", "sourceId", "aliasType", "createdAt"
                    )
                    VALUES (%s, %s, %s, %s, %s, 'WIKIPEDIA_TITLE', NOW())
                    ON CONFLICT ("playerId", "normalizedAlias") DO NOTHING
                    """,
                    (
                        str(uuid.uuid4()),
                        player_uuid,
                        profile.canonical_name,
                        norm_alias,
                        wiki_source_id,
                    ),
                )

            for baseline in profile.baselines:
                format_id = refs.format_ids.get(baseline.format_code)
                if not format_id:
                    continue

                cur.execute(
                    """
                    INSERT INTO player_stat_observations (
                      id, "playerId", "formatId", "sourceId", "importJobId",
                      "baselineCutoffDate", "statsJson", "verificationStatus", "observedAt"
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, 'CROSS_CHECKED', %s)
                    """,
                    (
                        str(uuid.uuid4()),
                        player_uuid,
                        format_id,
                        wiki_source_id,
                        job_id,
                        baseline.cutoff_date,
                        json.dumps(
                            {
                                "matches": baseline.matches,
                                "innings_batted": baseline.innings_batted,
                                "not_outs": baseline.not_outs,
                                "runs_scored": baseline.runs_scored,
                                "highest_score": baseline.highest_score,
                                "highest_score_not_out": baseline.highest_score_not_out,
                                "hundreds": baseline.hundreds,
                                "fifties": baseline.fifties,
                                "ducks": baseline.ducks,
                                "balls_bowled": baseline.balls_bowled,
                                "runs_conceded": baseline.runs_conceded,
                                "wickets": baseline.wickets,
                                "five_wickets": baseline.five_wickets,
                                "ten_wickets": baseline.ten_wickets,
                                "catches": baseline.catches,
                                "stumpings": baseline.stumpings,
                            }
                        ),
                        datetime.now(timezone.utc),
                    ),
                )

                # Merge any existing post-cutoff Cricsheet match stats cleanly on top of the baseline.
                stored_contribs = self.cricsheet_helper._load_stored_match_contributions(
                    cur, player_uuid, format_id, baseline.format_code, []
                )
                rebound_baseline = CareerBaseline(
                    **{**baseline.__dict__, "player_id": player_uuid}
                )
                summary = aggregate_career_stats(
                    player_uuid,
                    baseline.format_code,
                    stored_contribs,
                    baseline=rebound_baseline,
                )

                self.cricsheet_helper.upsert_player_stat(
                    cur,
                    player_uuid=player_uuid,
                    format_id=format_id,
                    summary=summary,
                    baseline_cutoff_date=rebound_baseline.cutoff_date,
                )

            report.records_inserted += 1

        cur.execute(
            """
            UPDATE import_jobs
            SET "finishedAt" = NOW(),
                status = 'SUCCEEDED',
                "recordsSeen" = %s,
                "recordsInserted" = %s
            WHERE id = %s
            """,
            (report.records_seen, report.records_inserted, job_id),
        )
        self.conn.commit()
        return report
