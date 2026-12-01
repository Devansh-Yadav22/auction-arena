"""Reproducible Parquet snapshot exporter and build manifest generator."""

from __future__ import annotations

import json
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

from auction_pipeline.sources.cricsheet.models import SourceProvenance
from auction_pipeline.statistics.aggregator import CALCULATION_VERSION, CareerStatSummary
from auction_pipeline.validation.quality_checks import ValidationReport

IMPORTER_CODE_VERSION = "0.2.0"


def export_parquet_snapshot(
    output_dir: Path,
    summaries: list[CareerStatSummary],
    provenance_records: list[SourceProvenance],
    validation_report: ValidationReport,
) -> dict[str, Path]:
    """Write player_stats.parquet and build_manifest.json to output_dir."""
    output_dir.mkdir(parents=True, exist_ok=True)
    parquet_path = output_dir / "player_stats.parquet"
    manifest_path = output_dir / "build_manifest.json"

    rows = [
        {
            "player_id": s.player_id,
            "format_code": s.format_code,
            "competition_code": s.competition_code,
            "matches": s.matches,
            "innings_batted": s.innings_batted,
            "not_outs": s.not_outs,
            "runs_scored": s.runs_scored,
            "highest_score": s.highest_score,
            "highest_score_not_out": s.highest_score_not_out,
            "hundreds": s.hundreds,
            "fifties": s.fifties,
            "ducks": s.ducks,
            "balls_faced": s.balls_faced,
            "fours": s.fours,
            "sixes": s.sixes,
            "balls_bowled": s.balls_bowled,
            "runs_conceded": s.runs_conceded,
            "wickets": s.wickets,
            "catches": s.catches,
            "stumpings": s.stumpings,
            "run_outs": s.run_outs,
            "batting_average": s.batting_average,
            "batting_strike_rate": s.batting_strike_rate,
            "bowling_average": s.bowling_average,
            "economy_rate": s.economy_rate,
            "bowling_strike_rate": s.bowling_strike_rate,
            "career_total_completeness": s.career_total_completeness,
            "match_level_coverage": s.match_level_coverage,
            "verification_status": s.verification_status,
            "calculation_version": s.calculation_version,
        }
        for s in summaries
    ]

    frame = pd.DataFrame(rows)
    frame.to_parquet(parquet_path, index=False)

    manifest = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "importer_code_version": IMPORTER_CODE_VERSION,
        "calculation_version": CALCULATION_VERSION,
        "row_count": len(rows),
        "validation": {
            "passed": validation_report.passed,
            "records_checked": validation_report.records_checked,
            "issue_count": len(validation_report.issues),
            "issues": [asdict(i) for i in validation_report.issues],
        },
        "sources": [
            {
                "source_name": p.source_name,
                "licence_name": p.licence_name,
                "external_record_id": p.external_record_id,
                "checksum": p.checksum,
                "retrieved_at": p.retrieved_at.isoformat(),
            }
            for p in provenance_records
        ],
    }
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    return {"parquet": parquet_path, "manifest": manifest_path}
