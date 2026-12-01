"""Unified CLI to fetch & load Cricsheet matches, Wikidata metadata, and Wikipedia baselines."""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

SRC_DIR = Path(__file__).resolve().parents[2]
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from auction_pipeline.db.historical_loader import WikipediaHistoricalLoader
from auction_pipeline.db.postgres_loader import CricsheetPostgresLoader
from auction_pipeline.sources.cricsheet.downloader import (
    CRICSHEET_MENS_FORMAT_ZIPS,
    CRICSHEET_NAMES_CSV_URL,
    CRICSHEET_PEOPLE_CSV_URL,
    download_file,
    extract_limited_matches,
)
from auction_pipeline.sources.cricsheet.importer import parse_people_register
from auction_pipeline.sources.historical.wikidata_enricher import (
    WikidataPostgresEnricher,
    fetch_wikidata_by_cricinfo_ids,
)
from auction_pipeline.sources.historical.wikipedia_infobox import (
    DEFAULT_LEGENDS_TITLES,
    fetch_wikipedia_profiles,
)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Sync Cricsheet matches (ODC-BY 1.0), Wikidata (CC0), and Wikipedia Infobox profiles (CC BY-SA 4.0)."
    )
    parser.add_argument(
        "--workdir",
        type=Path,
        default=Path("data-pipeline/raw"),
        help="Directory for storing raw downloaded files",
    )
    parser.add_argument(
        "--max-matches-per-format",
        type=int,
        default=25,
        help="Cap extracted matches per Cricsheet format zip",
    )
    parser.add_argument(
        "--enrich-limit",
        type=int,
        default=120,
        help="Max Wikidata-linked players to fetch Wikipedia Infobox styles/baselines for",
    )
    parser.add_argument(
        "--skip-cricsheet",
        action="store_true",
        help="Skip downloading/loading Cricsheet matches",
    )
    parser.add_argument(
        "--skip-wikidata",
        action="store_true",
        help="Skip Wikidata SPARQL enrichment",
    )
    parser.add_argument(
        "--skip-wikipedia",
        action="store_true",
        help="Skip fetching/loading Wikipedia legends & infoboxes",
    )
    parser.add_argument(
        "--use-cached",
        action="store_true",
        help="Reuse existing local Cricsheet CSV/ZIP downloads when already present",
    )
    parser.add_argument(
        "--dsn",
        default=os.environ.get("DATABASE_URL", ""),
        help="PostgreSQL connection string",
    )
    args = parser.parse_args(argv)

    if not args.dsn:
        raise SystemExit("--dsn or DATABASE_URL is required.")

    import psycopg  # type: ignore[import-not-found]

    raw_dir: Path = args.workdir
    cricsheet_dir = raw_dir / "cricsheet"
    extracted_dir = cricsheet_dir / "matches"

    match_paths: list[Path] = []
    people_csv = cricsheet_dir / "people.csv"
    names_csv = cricsheet_dir / "names.csv"

    if not args.skip_cricsheet:
        if not (args.use_cached and people_csv.exists() and names_csv.exists()):
            print("Downloading Cricsheet People Register (ODC-BY 1.0)...")
            download_file(CRICSHEET_PEOPLE_CSV_URL, people_csv)
            download_file(CRICSHEET_NAMES_CSV_URL, names_csv)
        else:
            print("Using cached Cricsheet People Register (ODC-BY 1.0)...")
        register = parse_people_register(people_csv, names_csv)
        print(f"Loaded {len(register)} people from Cricsheet register.")

        for fmt, zip_url in CRICSHEET_MENS_FORMAT_ZIPS.items():
            zip_path = cricsheet_dir / f"{fmt.lower()}.zip"
            if not (args.use_cached and zip_path.exists()):
                print(f"Downloading Cricsheet {fmt} archive...")
                download_file(zip_url, zip_path)
            else:
                print(f"Using cached Cricsheet {fmt} archive...")
            extracted = extract_limited_matches(
                zip_path, extracted_dir / fmt.lower(), max_files=args.max_matches_per_format
            )
            print(f"Extracted {len(extracted)} {fmt} match JSON files.")
            match_paths.extend(extracted)
    elif people_csv.exists():
        register = parse_people_register(people_csv, names_csv if names_csv.exists() else None)
    else:
        register = {}

    extra_wiki_titles: list[str] = []

    with psycopg.connect(args.dsn) as conn:
        cs_loader = CricsheetPostgresLoader(conn)
        refs = cs_loader.ensure_reference_data()

        if not args.skip_cricsheet and match_paths:
            match_report = cs_loader.load_match_files(match_paths, register, refs)
            print(
                f"Cricsheet matches loaded: seen={match_report.records_seen}, "
                f"player_match_rows={match_report.records_inserted}, "
                f"duplicates={match_report.records_skipped_duplicate}, "
                f"unresolved={len(match_report.unresolved_names)}"
            )

        if not args.skip_wikidata and register:
            cricinfo_by_cid = {
                cid: person.external_ids["cricinfo"]
                for cid, person in register.items()
                if "cricinfo" in person.external_ids
            }
            enricher = WikidataPostgresEnricher(conn)
            cricinfo_to_uuid = enricher.collect_cricinfo_map(cricinfo_by_cid)
            if cricinfo_to_uuid:
                print(
                    f"Querying Wikidata SPARQL (CC0) for {len(cricinfo_to_uuid)} Cricsheet players..."
                )
                wd_records = fetch_wikidata_by_cricinfo_ids(list(cricinfo_to_uuid.keys()))
                updated_count, extra_wiki_titles = enricher.apply_enrichments(
                    wd_records, cricinfo_to_uuid, refs
                )
                print(
                    f"Wikidata enriched {updated_count} players; "
                    f"{len(extra_wiki_titles)} Wikipedia pages discovered for style/baseline sync."
                )

        if not args.skip_wikipedia:
            seen_titles = set(DEFAULT_LEGENDS_TITLES)
            combined_titles = list(DEFAULT_LEGENDS_TITLES)
            for title in extra_wiki_titles[: max(0, args.enrich_limit)]:
                if title not in seen_titles:
                    seen_titles.add(title)
                    combined_titles.append(title)

            print(
                f"Fetching {len(combined_titles)} cricketer profiles from English Wikipedia API..."
            )
            wiki_profiles = fetch_wikipedia_profiles(combined_titles)
            print(f"Parsed {len(wiki_profiles)} Wikipedia Infobox profiles.")
            wiki_loader = WikipediaHistoricalLoader(conn)
            wiki_report = wiki_loader.load_profiles(wiki_profiles, refs)
            print(
                f"Wikipedia profiles loaded: seen={wiki_report.records_seen}, "
                f"processed={wiki_report.records_inserted}, "
                f"duplicates={wiki_report.records_skipped_duplicate}, "
                f"ambiguous={len(wiki_report.unresolved_names)}"
            )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
