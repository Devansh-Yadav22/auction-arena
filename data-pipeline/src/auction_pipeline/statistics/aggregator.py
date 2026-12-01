"""Deterministic, versioned cricket career statistics aggregator."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date

from auction_pipeline.sources.cricsheet.models import MatchContribution

CALCULATION_VERSION = "cricsheet-poc-0.1.0"


@dataclass(frozen=True)
class CareerBaseline:
    """Historical baseline totals up to an explicit per-player/format cutoff date."""

    player_id: str
    format_code: str
    cutoff_date: date
    source_name: str
    competition_code: str | None = None
    matches: int = 0
    innings_batted: int = 0
    not_outs: int = 0
    runs_scored: int = 0
    highest_score: int | None = None
    highest_score_not_out: bool | None = None
    hundreds: int = 0
    fifties: int = 0
    ducks: int = 0
    balls_faced: int | None = None
    fours: int | None = None
    sixes: int | None = None
    balls_bowled: int | None = None
    runs_conceded: int | None = None
    wickets: int = 0
    five_wickets: int = 0
    ten_wickets: int = 0
    catches: int = 0
    stumpings: int = 0
    run_outs: int | None = None
    career_start_date: date | None = None
    career_end_date: date | None = None
    is_complete_up_to_cutoff: bool = True


@dataclass
class CareerStatSummary:
    """Canonical aggregated career statistics with explicit completeness and provenance."""

    player_id: str
    format_code: str
    competition_code: str | None
    matches: int = 0
    innings_batted: int = 0
    not_outs: int = 0
    runs_scored: int = 0
    highest_score: int | None = None
    highest_score_not_out: bool | None = None
    hundreds: int = 0
    fifties: int = 0
    ducks: int = 0
    balls_faced: int | None = None
    fours: int | None = None
    sixes: int | None = None
    balls_bowled: int | None = None
    runs_conceded: int | None = None
    wickets: int = 0
    five_wickets: int = 0
    ten_wickets: int = 0
    catches: int = 0
    stumpings: int = 0
    run_outs: int = 0
    career_start_date: date | None = None
    career_end_date: date | None = None
    batting_average: float | None = None
    batting_strike_rate: float | None = None
    bowling_average: float | None = None
    economy_rate: float | None = None
    bowling_strike_rate: float | None = None
    career_total_completeness: str = "PARTIAL"
    match_level_coverage: str = "PARTIAL"
    verification_status: str = "UNVERIFIED"
    calculation_version: str = CALCULATION_VERSION
    applied_match_ids: list[str] = field(default_factory=list)
    skipped_overlapping_match_ids: list[str] = field(default_factory=list)


def _sum_optional(a: int | None, b: int) -> int | None:
    return b if a is None else a + b


def _pick_highest(
    cur_score: int | None,
    cur_no: bool | None,
    cand_score: int | None,
    cand_no: bool | None,
) -> tuple[int | None, bool | None]:
    if cand_score is None:
        return cur_score, cur_no
    if cur_score is None or cand_score > cur_score:
        return cand_score, cand_no
    if cand_score == cur_score and cand_no and not cur_no:
        return cand_score, cand_no
    return cur_score, cur_no


def aggregate_career_stats(
    player_id: str,
    format_code: str,
    contributions: list[MatchContribution],
    competition_code: str | None = None,
    baseline: CareerBaseline | None = None,
) -> CareerStatSummary:
    """Aggregate match contributions (optionally atop a cutoff baseline) without mixing formats."""
    summary = CareerStatSummary(
        player_id=player_id,
        format_code=format_code,
        competition_code=competition_code,
    )

    if baseline is not None:
        if baseline.player_id != player_id or baseline.format_code != format_code:
            raise ValueError("Baseline player_id/format_code must match target aggregation.")
        summary.matches = baseline.matches
        summary.innings_batted = baseline.innings_batted
        summary.not_outs = baseline.not_outs
        summary.runs_scored = baseline.runs_scored
        summary.highest_score = baseline.highest_score
        summary.highest_score_not_out = baseline.highest_score_not_out
        summary.hundreds = baseline.hundreds
        summary.fifties = baseline.fifties
        summary.ducks = baseline.ducks
        summary.balls_faced = baseline.balls_faced
        summary.fours = baseline.fours
        summary.sixes = baseline.sixes
        summary.balls_bowled = baseline.balls_bowled
        summary.runs_conceded = baseline.runs_conceded
        summary.wickets = baseline.wickets
        summary.five_wickets = baseline.five_wickets
        summary.ten_wickets = baseline.ten_wickets
        summary.catches = baseline.catches
        summary.stumpings = baseline.stumpings
        summary.run_outs = baseline.run_outs or 0
        summary.career_start_date = baseline.career_start_date
        summary.career_end_date = baseline.career_end_date

    for item in contributions:
        if item.player_id != player_id or item.format_code != format_code:
            continue
        if competition_code is not None and item.competition_code != competition_code:
            continue

        if baseline is not None and item.match_date <= baseline.cutoff_date:
            summary.skipped_overlapping_match_ids.append(item.match_id)
            continue

        summary.applied_match_ids.append(item.match_id)
        if (
            summary.career_start_date is None
            or item.match_date < summary.career_start_date
        ):
            summary.career_start_date = item.match_date
        if (
            summary.career_end_date is None
            or item.match_date > summary.career_end_date
        ):
            summary.career_end_date = item.match_date
        summary.matches += item.matches
        summary.innings_batted += item.innings_batted
        summary.not_outs += item.not_outs
        summary.runs_scored += item.runs_scored
        summary.highest_score, summary.highest_score_not_out = _pick_highest(
            summary.highest_score,
            summary.highest_score_not_out,
            item.highest_score,
            item.highest_score_not_out,
        )
        summary.hundreds += item.hundreds
        summary.fifties += item.fifties
        summary.ducks += item.ducks
        summary.balls_faced = _sum_optional(summary.balls_faced, item.balls_faced)
        summary.fours = _sum_optional(summary.fours, item.fours)
        summary.sixes = _sum_optional(summary.sixes, item.sixes)
        summary.balls_bowled = _sum_optional(summary.balls_bowled, item.balls_bowled)
        summary.runs_conceded = _sum_optional(summary.runs_conceded, item.runs_conceded)
        summary.wickets += item.wickets
        summary.five_wickets += item.five_wickets
        summary.ten_wickets += item.ten_wickets
        summary.catches += item.catches
        summary.stumpings += item.stumpings
        summary.run_outs += item.run_outs

    dismissals = summary.innings_batted - summary.not_outs
    if dismissals > 0:
        summary.batting_average = round(summary.runs_scored / dismissals, 2)
    if summary.balls_faced and summary.balls_faced > 0:
        summary.batting_strike_rate = round(
            (summary.runs_scored / summary.balls_faced) * 100, 2
        )
    if summary.wickets > 0 and summary.runs_conceded is not None:
        summary.bowling_average = round(summary.runs_conceded / summary.wickets, 2)
    if summary.balls_bowled and summary.balls_bowled > 0:
        if summary.runs_conceded is not None:
            overs = summary.balls_bowled / 6.0
            summary.economy_rate = round(summary.runs_conceded / overs, 2)
        if summary.wickets > 0:
            summary.bowling_strike_rate = round(summary.balls_bowled / summary.wickets, 2)

    if baseline is not None:
        summary.career_total_completeness = (
            "COMPLETE" if baseline.is_complete_up_to_cutoff else "PARTIAL"
        )
        summary.match_level_coverage = "PARTIAL"
        summary.verification_status = "CROSS_CHECKED"
    else:
        summary.career_total_completeness = "PARTIAL"
        summary.match_level_coverage = "COMPLETE" if summary.applied_match_ids else "UNAVAILABLE"
        summary.verification_status = "VERIFIED" if summary.applied_match_ids else "UNAVAILABLE"

    return summary
