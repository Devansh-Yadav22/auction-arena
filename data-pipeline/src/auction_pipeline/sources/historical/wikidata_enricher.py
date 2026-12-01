"""Wikidata SPARQL cricketer enrichment (CC0 1.0) via ESPNcricinfo ID cross-reference."""

from __future__ import annotations

import json
import urllib.parse
import urllib.request
import uuid
from dataclasses import dataclass
from datetime import date
from typing import Any

from auction_pipeline.db.postgres_loader import DbConnection, DbCursor, LoaderReferenceIds
from auction_pipeline.sources.historical.wikipedia_infobox import COUNTRY_NAME_TO_CODE

WIKIDATA_SPARQL_URL = "https://query.wikidata.org/sparql"


@dataclass
class WikidataCricketerRecord:
    """Structured metadata resolved from Wikidata for one ESPNcricinfo player ID."""

    cricinfo_id: str
    wikidata_qid: str
    country_code: str | None
    date_of_birth: date | None
    is_deceased: bool
    role_code: str | None
    wikipedia_title: str | None


def _parse_iso_date(raw: str | None) -> date | None:
    if not raw or len(raw) < 10:
        return None
    try:
        return date.fromisoformat(raw[:10])
    except ValueError:
        return None


def _map_wikidata_role(label: str | None) -> str | None:
    if not label:
        return None
    text = label.lower()
    if "wicket" in text or "keeper" in text:
        return "WICKETKEEPER"
    if "all-round" in text or "all round" in text:
        return "ALL_ROUNDER"
    if "bowl" in text:
        return "BOWLER"
    if "bat" in text:
        return "BATTER"
    return None


def _map_wikidata_country(country_code: str | None, country_label: str | None) -> str | None:
    if country_label:
        lower = country_label.lower()
        for name, code in COUNTRY_NAME_TO_CODE.items():
            if name in lower:
                return code
    if country_code:
        upper = country_code.upper()
        iso_overrides = {"ZAF": "SA", "BGD": "BAN", "NLD": "NED", "GBR": "ENG", "LKA": "SL", "ARE": "UAE"}
        return iso_overrides.get(upper, upper)
    return None


def fetch_wikidata_by_cricinfo_ids(
    cricinfo_ids: list[str], batch_size: int = 120, timeout_seconds: int = 30
) -> list[WikidataCricketerRecord]:
    """Query Wikidata SPARQL for cricketers matching ESPNcricinfo P2697 IDs."""
    records_by_cricinfo: dict[str, WikidataCricketerRecord] = {}

    for start in range(0, len(cricinfo_ids), batch_size):
        batch = [cid for cid in cricinfo_ids[start : start + batch_size] if cid.isdigit()]
        if not batch:
            continue
        values_clause = " ".join(f'"{cid}"' for cid in batch)
        sparql = f"""
        SELECT ?item ?cricinfoId ?countryLabel ?countryCode ?roleLabel ?dob ?dod ?wikiTitle WHERE {{
          VALUES ?cricinfoId {{ {values_clause} }}
          ?item wdt:P2697 ?cricinfoId .
          OPTIONAL {{ ?item wdt:P1532 ?country . OPTIONAL {{ ?country wdt:P298 ?countryCode . }} }}
          OPTIONAL {{ ?item wdt:P413 ?role . }}
          OPTIONAL {{ ?item wdt:P569 ?dob . }}
          OPTIONAL {{ ?item wdt:P570 ?dod . }}
          OPTIONAL {{
            ?article schema:about ?item ;
                     schema:isPartOf <https://en.wikipedia.org/> ;
                     schema:name ?wikiTitle .
          }}
          SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en". }}
        }}
        """
        req = urllib.request.Request(
            f"{WIKIDATA_SPARQL_URL}?{urllib.parse.urlencode({'query': sparql, 'format': 'json'})}",
            headers={"User-Agent": "AuctionArenaPipeline/0.3 (educational cricket project)"},
        )
        with urllib.request.urlopen(req, timeout=timeout_seconds) as resp:
            payload: dict[str, Any] = json.loads(resp.read().decode("utf-8"))

        for row in (payload.get("results") or {}).get("bindings") or []:
            cid = (row.get("cricinfoId") or {}).get("value")
            item_uri = (row.get("item") or {}).get("value", "")
            if not cid or not item_uri:
                continue
            qid = item_uri.rsplit("/", 1)[-1]
            country = _map_wikidata_country(
                (row.get("countryCode") or {}).get("value"),
                (row.get("countryLabel") or {}).get("value"),
            )
            dob = _parse_iso_date((row.get("dob") or {}).get("value"))
            is_deceased = bool((row.get("dod") or {}).get("value"))
            role_code = _map_wikidata_role((row.get("roleLabel") or {}).get("value"))
            wiki_title = (row.get("wikiTitle") or {}).get("value")

            existing = records_by_cricinfo.get(cid)
            if existing is None:
                records_by_cricinfo[cid] = WikidataCricketerRecord(
                    cricinfo_id=cid,
                    wikidata_qid=qid,
                    country_code=country,
                    date_of_birth=dob,
                    is_deceased=is_deceased,
                    role_code=role_code,
                    wikipedia_title=wiki_title,
                )
            else:
                if existing.country_code is None and country is not None:
                    existing.country_code = country
                if existing.role_code is None and role_code is not None:
                    existing.role_code = role_code
                if existing.wikipedia_title is None and wiki_title is not None:
                    existing.wikipedia_title = wiki_title

    return list(records_by_cricinfo.values())


class WikidataPostgresEnricher:
    """Enriches PostgreSQL players with Wikidata country, DOB, role, and Wikipedia titles."""

    def __init__(self, conn: DbConnection) -> None:
        self.conn = conn

    def _ensure_source(self, cur: DbCursor) -> str:
        cur.execute(
            """
            INSERT INTO data_sources (
              id, code, name, "baseUrl", "sourceType", "licenceName",
              "licenceUrl", "attributionText", "redistributionAllowed",
              "commercialUseAllowed", "createdAt"
            )
            VALUES (
              %s, 'wikidata', 'Wikidata Cricketer Knowledge Graph',
              'https://www.wikidata.org/', 'METADATA_REGISTER', 'CC0-1.0',
              'https://creativecommons.org/publicdomain/zero/1.0/',
              'Player metadata enriched from Wikidata (CC0 1.0).',
              'ALLOWED', 'ALLOWED', NOW()
            )
            ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
            RETURNING id
            """,
            (str(uuid.uuid4()),),
        )
        row = cur.fetchone()
        assert row is not None
        return str(row[0])

    def collect_cricinfo_map(self, register_cricinfo_by_cid: dict[str, str]) -> dict[str, str]:
        """Map cricinfo_id -> canonical player UUID for players currently in PostgreSQL."""
        cur = self.conn.cursor()
        cur.execute(
            """
            SELECT pe."externalPlayerId", pe."playerId"
            FROM player_external_ids pe
            JOIN data_sources ds ON ds.id = pe."sourceId"
            WHERE ds.code = 'cricsheet_register'
            """
        )
        cricinfo_to_player_uuid: dict[str, str] = {}
        for cricsheet_id, player_uuid in cur.fetchall():
            cricinfo_id = register_cricinfo_by_cid.get(str(cricsheet_id))
            if cricinfo_id:
                cricinfo_to_player_uuid[cricinfo_id] = str(player_uuid)
        return cricinfo_to_player_uuid

    def apply_enrichments(
        self,
        records: list[WikidataCricketerRecord],
        cricinfo_to_player_uuid: dict[str, str],
        refs: LoaderReferenceIds,
    ) -> tuple[int, list[str]]:
        """Persist Wikidata enrichments and return Wikipedia titles missing bowlingStyle."""
        cur = self.conn.cursor()
        wikidata_source_id = self._ensure_source(cur)
        updated = 0
        wiki_titles_for_style: list[str] = []

        for rec in records:
            player_uuid = cricinfo_to_player_uuid.get(rec.cricinfo_id)
            if not player_uuid:
                continue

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
                    wikidata_source_id,
                    rec.wikidata_qid,
                    rec.wikipedia_title,
                ),
            )

            country_id = (
                refs.country_ids.get(rec.country_code) if rec.country_code else None
            )
            role_id = refs.role_ids.get(rec.role_code) if rec.role_code else None
            intl_status = "RETIRED" if rec.is_deceased else "UNKNOWN"

            cur.execute(
                """
                UPDATE players
                SET "countryId" = COALESCE("countryId", %s),
                    "dateOfBirth" = COALESCE("dateOfBirth", %s),
                    "internationalStatus" = CASE
                      WHEN "internationalStatus" = 'UNKNOWN' AND %s = 'RETIRED' THEN 'RETIRED'::"InternationalStatus"
                      ELSE "internationalStatus"
                    END,
                    "primaryRoleId" = CASE
                      WHEN "roleReviewStatus" = 'UNVERIFIED' AND %s::uuid IS NOT NULL THEN %s::uuid
                      ELSE "primaryRoleId"
                    END,
                    "updatedAt" = NOW()
                WHERE id = %s
                RETURNING "bowlingStyle"
                """,
                (
                    country_id,
                    rec.date_of_birth,
                    intl_status,
                    role_id,
                    role_id,
                    player_uuid,
                ),
            )
            row = cur.fetchone()
            updated += 1
            if row is not None and row[0] is None and rec.wikipedia_title:
                wiki_titles_for_style.append(rec.wikipedia_title)

        self.conn.commit()
        return updated, wiki_titles_for_style
