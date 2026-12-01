"""CLI job to load Cricsheet People Register and Match JSON files into PostgreSQL."""

from __future__ import annotations

import argparse
import os
from pathlib import Path

from auction_pipeline.db.postgres_loader import CricsheetPostgresLoader
from auction_pipeline.sources.cricsheet.importer import parse_people_register


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Load Cricsheet People Register and match JSONs into PostgreSQL."
    )
    parser.add_argument("--people", required=True, type=Path, help="Path to Cricsheet people.csv")
    parser.add_argument("--names", type=Path, default=None, help="Optional path to names.csv")
    parser.add_argument(
        "--matches-dir",
        required=True,
        type=Path,
        help="Directory containing Cricsheet match *.json files",
    )
    parser.add_argument(
        "--dsn",
        default=os.environ.get("DATABASE_URL", ""),
        help="PostgreSQL connection string (defaults to DATABASE_URL)",
    )
    args = parser.parse_args(argv)

    if not args.dsn:
        raise SystemExit("DATABASE_URL or --dsn is required to connect to PostgreSQL.")

    try:
        import psycopg  # type: ignore[import-not-found]
    except ImportError as exc:
        raise SystemExit(
            "Install psycopg[binary] (e.g. `pip install psycopg[binary]`) to run the PostgreSQL loader."
        ) from exc

    register = parse_people_register(args.people, args.names)
    match_paths = sorted(args.matches_dir.glob("*.json"))

    with psycopg.connect(args.dsn) as conn:
        loader = CricsheetPostgresLoader(conn)
        refs = loader.ensure_reference_data()
        reg_report = loader.load_people_register(register, refs)
        match_report = loader.load_match_files(match_paths, register, refs)

    print(
        f"People register: seen={reg_report.records_seen}, inserted={reg_report.records_inserted}"
    )
    print(
        f"Matches: seen={match_report.records_seen}, inserted_rows={match_report.records_inserted}, "
        f"duplicates={match_report.records_skipped_duplicate}, unresolved={len(match_report.unresolved_names)}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
