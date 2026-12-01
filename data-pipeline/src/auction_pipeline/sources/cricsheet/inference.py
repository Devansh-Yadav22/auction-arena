"""Deterministic country and primary-role inference from Cricsheet match contributions."""

from __future__ import annotations

from collections import Counter

from auction_pipeline.sources.cricsheet.models import MatchContribution

TEAM_NAME_TO_COUNTRY: dict[str, tuple[str, str]] = {
    "India": ("IND", "India"),
    "Australia": ("AUS", "Australia"),
    "England": ("ENG", "England"),
    "South Africa": ("SA", "South Africa"),
    "New Zealand": ("NZ", "New Zealand"),
    "Pakistan": ("PAK", "Pakistan"),
    "Sri Lanka": ("SL", "Sri Lanka"),
    "West Indies": ("WI", "West Indies"),
    "Bangladesh": ("BAN", "Bangladesh"),
    "Afghanistan": ("AFG", "Afghanistan"),
    "Zimbabwe": ("ZIM", "Zimbabwe"),
    "Ireland": ("IRE", "Ireland"),
    "Scotland": ("SCO", "Scotland"),
    "Netherlands": ("NED", "Netherlands"),
    "Nepal": ("NEP", "Nepal"),
    "United Arab Emirates": ("UAE", "United Arab Emirates"),
    "Namibia": ("NAM", "Namibia"),
    "Oman": ("OMA", "Oman"),
    "United States of America": ("USA", "United States of America"),
    "Papua New Guinea": ("PNG", "Papua New Guinea"),
}

INTERNATIONAL_FORMATS = frozenset({"TEST", "ODI", "T20I"})


def infer_country_code(contributions: list[MatchContribution]) -> str | None:
    """Infer primary national country code from international match appearances."""
    counts: Counter[str] = Counter()
    for c in contributions:
        if c.format_code in INTERNATIONAL_FORMATS and c.team_name in TEAM_NAME_TO_COUNTRY:
            code, _ = TEAM_NAME_TO_COUNTRY[c.team_name]
            counts[code] += 1
    if not counts:
        return None
    return counts.most_common(1)[0][0]


def infer_primary_role(contributions: list[MatchContribution]) -> str:
    """Heuristically infer one primary role from match contributions (marked UNVERIFIED)."""
    total_runs = sum(c.runs_scored for c in contributions)
    total_balls_faced = sum(c.balls_faced for c in contributions)
    total_balls_bowled = sum(c.balls_bowled for c in contributions)
    total_wickets = sum(c.wickets for c in contributions)
    total_stumpings = sum(c.stumpings for c in contributions)

    if total_stumpings > 0:
        return "WICKETKEEPER"

    if (
        (total_wickets >= 3 or total_balls_bowled >= 60)
        and total_runs >= 100
        and total_balls_bowled >= 0.35 * max(1, total_balls_faced)
    ):
        return "ALL_ROUNDER"

    if total_balls_bowled > total_balls_faced or (
        total_wickets >= 2 and total_runs < 80
    ):
        return "BOWLER"

    return "BATTER"
