"""Typed models for the Cricsheet proof-of-concept importer."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime


@dataclass(frozen=True)
class SourceProvenance:
    """Traceability metadata recorded for every imported raw source artifact."""

    source_name: str
    licence_name: str
    raw_path: str
    checksum: str
    retrieved_at: datetime
    external_record_id: str


@dataclass
class RegisterPerson:
    """Normalized entry from Cricsheet's People Register (people.csv + names.csv)."""

    cricsheet_id: str
    name: str
    unique_name: str
    normalized_names: set[str] = field(default_factory=set)
    external_ids: dict[str, str] = field(default_factory=dict)


@dataclass
class MatchContribution:
    """Single-player statistical contribution derived from one Cricsheet match."""

    player_id: str
    player_display_name: str
    match_id: str
    match_date: date
    format_code: str
    competition_code: str | None
    gender: str
    team_name: str
    matches: int = 1
    innings_batted: int = 0
    not_outs: int = 0
    runs_scored: int = 0
    balls_faced: int = 0
    fours: int = 0
    sixes: int = 0
    dismissed: bool = False
    highest_score: int | None = None
    highest_score_not_out: bool | None = None
    hundreds: int = 0
    fifties: int = 0
    ducks: int = 0
    balls_bowled: int = 0
    runs_conceded: int = 0
    wickets: int = 0
    five_wickets: int = 0
    ten_wickets: int = 0
    catches: int = 0
    stumpings: int = 0
    run_outs: int = 0
    is_no_result: bool = False
    provenance: SourceProvenance | None = None


@dataclass
class ImportReport:
    """Execution summary for an idempotent Cricsheet import batch."""

    records_seen: int = 0
    records_inserted: int = 0
    records_skipped_duplicate: int = 0
    records_rejected: int = 0
    unresolved_names: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
