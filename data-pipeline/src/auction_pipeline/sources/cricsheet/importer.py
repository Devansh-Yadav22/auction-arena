"""Proof-of-concept Cricsheet People Register and Match JSON importer (ODC-BY 1.0)."""

from __future__ import annotations

import csv
import hashlib
import json
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

from auction_pipeline.identity.normalizer import normalize_name
from auction_pipeline.sources.cricsheet.models import (
    ImportReport,
    MatchContribution,
    RegisterPerson,
    SourceProvenance,
)

CRICSHEET_LICENCE = "ODC-BY-1.0"

# Wickets that do NOT count toward the bowler's wicket tally in official cricket scoring.
NON_BOWLER_WICKET_KINDS = frozenset(
    {"run out", "retired hurt", "retired out", "obstructing the field"}
)

EXTERNAL_ID_COLUMNS = (
    "key_bcci",
    "key_cricbuzz",
    "key_cricinfo",
    "key_cricketarchive",
    "key_nvplay",
    "key_opta",
    "key_pulse",
)


def sha256_file(path: Path) -> str:
    """Compute SHA-256 hex checksum for raw file provenance and idempotency."""
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def classify_format(match_type: str, team_type: str | None) -> str:
    """Map Cricsheet match_type + team_type into strictly separated format codes."""
    mt = match_type.strip().upper()
    tt = (team_type or "").strip().lower()

    if tt == "international":
        if mt == "TEST":
            return "TEST"
        if mt == "ODI":
            return "ODI"
        if mt in {"T20", "IT20"}:
            return "T20I"
        return f"INTL_{mt}"

    if mt == "T20":
        return "FRANCHISE_T20"
    if mt in {"ODM", "LISTA"}:
        return "DOMESTIC_LA"
    if mt in {"MDM", "FC"}:
        return "DOMESTIC_FC"
    return f"CLUB_{mt}"


def parse_people_register(
    people_csv: Path, names_csv: Path | None = None
) -> dict[str, RegisterPerson]:
    """Load Cricsheet people.csv (and optional names.csv aliases) keyed by cricsheet_id."""
    register: dict[str, RegisterPerson] = {}

    with people_csv.open("r", encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        for row in reader:
            identifier = (row.get("identifier") or "").strip()
            name = (row.get("name") or "").strip()
            unique_name = (row.get("unique_name") or name).strip()
            if not identifier or not name:
                continue

            external_ids = {
                col.removeprefix("key_"): (row.get(col) or "").strip()
                for col in EXTERNAL_ID_COLUMNS
                if (row.get(col) or "").strip()
            }
            norm_names = {normalize_name(name), normalize_name(unique_name)}
            norm_names.discard("")

            register[identifier] = RegisterPerson(
                cricsheet_id=identifier,
                name=name,
                unique_name=unique_name,
                normalized_names=norm_names,
                external_ids=external_ids,
            )

    if names_csv is not None and names_csv.exists():
        with names_csv.open("r", encoding="utf-8", newline="") as handle:
            reader = csv.DictReader(handle)
            for row in reader:
                identifier = (row.get("identifier") or "").strip()
                alias = (row.get("name") or "").strip()
                if identifier in register and alias:
                    norm = normalize_name(alias)
                    if norm:
                        register[identifier].normalized_names.add(norm)

    return register


def _credit_fielder_actions(
    wicket: dict[str, Any],
    bowler_name: str,
    resolve_id: Any,
    ensure_contrib: Any,
) -> None:
    """Credit catches, stumpings, and run-outs to resolved fielders."""
    kind = (wicket.get("kind") or "").strip().lower()
    fielders = wicket.get("fielders") or []

    if kind == "caught and bowled":
        bowler_id = resolve_id(bowler_name)
        if bowler_id:
            ensure_contrib(bowler_id, bowler_name).catches += 1
        return

    for fielder in fielders:
        fielder_name = (fielder.get("name") or "").strip()
        if not fielder_name or fielder.get("substitute"):
            continue
        fielder_id = resolve_id(fielder_name)
        if not fielder_id:
            continue
        contrib = ensure_contrib(fielder_id, fielder_name)
        if kind == "caught":
            contrib.catches += 1
        elif kind == "stumped":
            contrib.stumpings += 1
        elif kind == "run out":
            contrib.run_outs += 1


def parse_match_json(
    match_path: Path,
    register: dict[str, RegisterPerson] | None = None,
) -> tuple[list[MatchContribution], list[str], SourceProvenance]:
    """Parse one Cricsheet match JSON into per-player match contributions and unresolved names."""
    checksum = sha256_file(match_path)
    raw = json.loads(match_path.read_text(encoding="utf-8"))
    info = raw.get("info") or {}

    match_id = match_path.stem
    dates = info.get("dates") or []
    if not dates:
        raise ValueError(f"Match {match_path} is missing info.dates")
    match_date = date.fromisoformat(dates[0])

    format_code = classify_format(
        str(info.get("match_type") or ""),
        info.get("team_type"),
    )
    event_info = info.get("event") or {}
    competition_code = event_info.get("name")
    gender = str(info.get("gender") or "unknown").upper()
    outcome = info.get("outcome") or {}
    is_no_result = str(outcome.get("result") or "").lower() in {
        "no result",
        "abandoned",
    }

    registry_people: dict[str, str] = (info.get("registry") or {}).get("people") or {}
    provenance = SourceProvenance(
        source_name="cricsheet",
        licence_name=CRICSHEET_LICENCE,
        raw_path=str(match_path),
        checksum=checksum,
        retrieved_at=datetime.now(timezone.utc),
        external_record_id=match_id,
    )

    unresolved: list[str] = []
    unresolved_seen: set[str] = set()
    player_team_map: dict[str, str] = {}
    for team_name, roster in (info.get("players") or {}).items():
        for player_name in roster:
            player_team_map[player_name] = team_name

    def resolve_player_id(display_name: str) -> str | None:
        cid = registry_people.get(display_name)
        if cid:
            if register is not None and cid not in register:
                # Registry ID exists in match JSON even if absent from local register subset.
                pass
            return cid
        if display_name not in unresolved_seen:
            unresolved_seen.add(display_name)
            unresolved.append(display_name)
        return None

    contributions: dict[str, MatchContribution] = {}

    def ensure_contrib(player_id: str, display_name: str) -> MatchContribution:
        if player_id not in contributions:
            contributions[player_id] = MatchContribution(
                player_id=player_id,
                player_display_name=display_name,
                match_id=match_id,
                match_date=match_date,
                format_code=format_code,
                competition_code=competition_code,
                gender=gender,
                team_name=player_team_map.get(display_name, ""),
                is_no_result=is_no_result,
                provenance=provenance,
            )
        return contributions[player_id]

    for display_name in player_team_map:
        pid = resolve_player_id(display_name)
        if pid:
            ensure_contrib(pid, display_name)

    innings_wickets_by_bowler: dict[tuple[int, str], int] = {}

    for innings_idx, innings in enumerate(raw.get("innings") or []):
        batted_in_innings: set[str] = set()
        dismissed_in_innings: set[str] = set()
        innings_runs_by_batter: dict[str, int] = {}

        for over in innings.get("overs") or []:
            for delivery in over.get("deliveries") or []:
                batter_name = delivery["batter"]
                non_striker_name = delivery["non_striker"]
                bowler_name = delivery["bowler"]
                runs = delivery.get("runs") or {}
                extras = delivery.get("extras") or {}

                batter_runs = int(runs.get("batter", 0))
                wides = int(extras.get("wides", 0))
                noballs = int(extras.get("noballs", 0))

                batter_id = resolve_player_id(batter_name)
                if batter_id:
                    batted_in_innings.add(batter_id)
                    b_contrib = ensure_contrib(batter_id, batter_name)
                    b_contrib.runs_scored += batter_runs
                    innings_runs_by_batter[batter_id] = (
                        innings_runs_by_batter.get(batter_id, 0) + batter_runs
                    )
                    if wides == 0:
                        b_contrib.balls_faced += 1
                    if batter_runs == 4 and not delivery.get("non_boundary"):
                        b_contrib.fours += 1
                    elif batter_runs == 6 and not delivery.get("non_boundary"):
                        b_contrib.sixes += 1

                non_striker_id = resolve_player_id(non_striker_name)
                if non_striker_id:
                    batted_in_innings.add(non_striker_id)
                    ensure_contrib(non_striker_id, non_striker_name)

                bowler_id = resolve_player_id(bowler_name)
                if bowler_id:
                    bowl_contrib = ensure_contrib(bowler_id, bowler_name)
                    if wides == 0 and noballs == 0:
                        bowl_contrib.balls_bowled += 1
                    bowl_contrib.runs_conceded += batter_runs + wides + noballs

                for wicket in delivery.get("wickets") or []:
                    out_name = (wicket.get("player_out") or "").strip()
                    kind = (wicket.get("kind") or "").strip().lower()
                    out_id = resolve_player_id(out_name) if out_name else None
                    if out_id:
                        batted_in_innings.add(out_id)
                        dismissed_in_innings.add(out_id)
                        ensure_contrib(out_id, out_name).dismissed = True

                    if bowler_id and kind not in NON_BOWLER_WICKET_KINDS:
                        ensure_contrib(bowler_id, bowler_name).wickets += 1
                        key = (innings_idx, bowler_id)
                        innings_wickets_by_bowler[key] = (
                            innings_wickets_by_bowler.get(key, 0) + 1
                        )

                    _credit_fielder_actions(
                        wicket, bowler_name, resolve_player_id, ensure_contrib
                    )

        for pid in batted_in_innings:
            contrib = contributions[pid]
            contrib.innings_batted += 1
            innings_score = innings_runs_by_batter.get(pid, 0)
            is_not_out = pid not in dismissed_in_innings
            if is_not_out:
                contrib.not_outs += 1
            elif innings_score == 0:
                contrib.ducks += 1

            if innings_score >= 100:
                contrib.hundreds += 1
            elif innings_score >= 50:
                contrib.fifties += 1

            if (
                contrib.highest_score is None
                or innings_score > contrib.highest_score
                or (
                    innings_score == contrib.highest_score
                    and is_not_out
                    and not contrib.highest_score_not_out
                )
            ):
                contrib.highest_score = innings_score
                contrib.highest_score_not_out = is_not_out

    for (_, bowler_id), wkts in innings_wickets_by_bowler.items():
        if wkts >= 5:
            contributions[bowler_id].five_wickets += 1

    for contrib in contributions.values():
        if contrib.wickets >= 10:
            contrib.ten_wickets += 1

    return list(contributions.values()), unresolved, provenance


class InMemoryCricsheetStore:
    """Idempotent PoC staging store verifying duplicate-safe ingestion."""

    def __init__(self, register: dict[str, RegisterPerson] | None = None) -> None:
        self.register = register
        self._seen_match_checksums: set[tuple[str, str]] = set()
        self.provenance_records: list[SourceProvenance] = []
        self.contributions: list[MatchContribution] = []

    def import_matches(self, match_paths: list[Path]) -> ImportReport:
        """Import one or more Cricsheet match JSON files idempotently."""
        report = ImportReport()
        for path in match_paths:
            report.records_seen += 1
            checksum = sha256_file(path)
            key = (path.stem, checksum)
            if key in self._seen_match_checksums:
                report.records_skipped_duplicate += 1
                continue

            try:
                contribs, unresolved, provenance = parse_match_json(path, self.register)
            except (ValueError, KeyError, json.JSONDecodeError) as exc:
                report.records_rejected += 1
                report.warnings.append(f"{path.name}: {exc}")
                continue

            self._seen_match_checksums.add(key)
            self.provenance_records.append(provenance)
            self.contributions.extend(contribs)
            report.records_inserted += len(contribs)
            report.unresolved_names.extend(unresolved)

        return report
