"""Automated data quality, plausibility, and cross-source conflict validation checks."""

from __future__ import annotations

from dataclasses import dataclass, field

from auction_pipeline.sources.cricsheet.models import MatchContribution
from auction_pipeline.statistics.aggregator import CareerBaseline, CareerStatSummary


@dataclass
class ValidationIssue:
    """Single validation anomaly or conflict detected in pipeline records."""

    severity: str  # "ERROR" | "WARNING"
    code: str
    message: string
    player_id: str | None = None
    match_id: str | None = None


@dataclass
class ValidationReport:
    """Aggregated validation outcome recorded with every pipeline build."""

    passed: bool
    records_checked: int
    issues: list[ValidationIssue] = field(default_factory=list)


def validate_contributions(
    contributions: list[MatchContribution],
    baseline: CareerBaseline | None = None,
) -> ValidationReport:
    """Run duplicate, range/impossibility, and baseline-overlap checks on match rows."""
    issues: list[ValidationIssue] = []
    seen_player_matches: set[tuple[str, str, str]] = set()

    for c in contributions:
        key = (c.player_id, c.match_id, c.format_code)
        if key in seen_player_matches:
            issues.append(
                ValidationIssue(
                    severity="ERROR",
                    code="DUPLICATE_PLAYER_MATCH",
                    message=f"Duplicate contribution for player={c.player_id}, match={c.match_id}, format={c.format_code}.",
                    player_id=c.player_id,
                    match_id=c.match_id,
                )
            )
        seen_player_matches.add(key)

        numeric_fields = (
            ("runs_scored", c.runs_scored),
            ("balls_faced", c.balls_faced),
            ("fours", c.fours),
            ("sixes", c.sixes),
            ("balls_bowled", c.balls_bowled),
            ("runs_conceded", c.runs_conceded),
            ("wickets", c.wickets),
            ("catches", c.catches),
            ("stumpings", c.stumpings),
            ("run_outs", c.run_outs),
        )
        for field_name, val in numeric_fields:
            if val < 0:
                issues.append(
                    ValidationIssue(
                        severity="ERROR",
                        code="NEGATIVE_STAT_VALUE",
                        message=f"Negative value {val} for {field_name}.",
                        player_id=c.player_id,
                        match_id=c.match_id,
                    )
                )

        if c.fours * 4 + c.sixes * 6 > c.runs_scored:
            issues.append(
                ValidationIssue(
                    severity="ERROR",
                    code="BOUNDARY_EXCEEDS_RUNS",
                    message=f"Boundary runs ({c.fours * 4 + c.sixes * 6}) exceed total runs ({c.runs_scored}).",
                    player_id=c.player_id,
                    match_id=c.match_id,
                )
            )

        if c.wickets > 20:
            issues.append(
                ValidationIssue(
                    severity="ERROR",
                    code="IMPLAUSIBLE_MATCH_WICKETS",
                    message=f"Match wickets ({c.wickets}) exceed physical maximum of 20.",
                    player_id=c.player_id,
                    match_id=c.match_id,
                )
            )

        if (
            baseline is not None
            and c.player_id == baseline.player_id
            and c.format_code == baseline.format_code
            and c.match_date <= baseline.cutoff_date
        ):
            issues.append(
                ValidationIssue(
                    severity="WARNING",
                    code="BASELINE_OVERLAP_DETECTED",
                    message=(
                        f"Match {c.match_id} ({c.match_date}) is on or before baseline cutoff "
                        f"{baseline.cutoff_date}; aggregator must exclude it."
                    ),
                    player_id=c.player_id,
                    match_id=c.match_id,
                )
            )

    has_error = any(issue.severity == "ERROR" for issue in issues)
    return ValidationReport(
        passed=not has_error,
        records_checked=len(contributions),
        issues=issues,
    )


def detect_stat_conflicts(
    primary: CareerStatSummary,
    secondary: CareerStatSummary,
    tolerance_runs: int = 0,
) -> list[ValidationIssue]:
    """Compare two source summaries for the same player+format and flag conflicts rather than overwriting."""
    if primary.player_id != secondary.player_id or primary.format_code != secondary.format_code:
        raise ValueError("Cannot compare summaries across different players or formats.")

    issues: list[ValidationIssue] = []
    if abs(primary.runs_scored - secondary.runs_scored) > tolerance_runs:
        issues.append(
            ValidationIssue(
                severity="WARNING",
                code="SOURCE_RUNS_CONFLICT",
                message=(
                    f"Conflicting {primary.format_code} runs for {primary.player_id}: "
                    f"{primary.runs_scored} vs {secondary.runs_scored}. Route to manual review."
                ),
                player_id=primary.player_id,
            )
        )
    if primary.wickets != secondary.wickets:
        issues.append(
            ValidationIssue(
                severity="WARNING",
                code="SOURCE_WICKETS_CONFLICT",
                message=(
                    f"Conflicting {primary.format_code} wickets for {primary.player_id}: "
                    f"{primary.wickets} vs {secondary.wickets}. Route to manual review."
                ),
                player_id=primary.player_id,
            )
        )
    return issues
