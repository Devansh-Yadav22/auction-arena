# Auction Arena — Data Sources & Licensing Policy

> **Status:** Foundation / Draft v1  
> **Guiding Rule:** Never import large third-party datasets or publish derived data until licence and redistribution terms are verified. Keep provenance, attribution, and image rights explicit from day one.

---

## 1. Source Inventory & Usage Decisions

| Source | Type & Coverage | Licence / Terms (from research baseline) | Approved Role in Auction Arena | Restrictions & Guardrails |
|---|---|---|---|---|
| **Cricsheet** (`cricsheet.org`) | Ball-by-ball JSON/CSV matches + People Register (18,698+ people, 28,603+ external IDs) | **ODC-BY 1.0** (Open Data Commons Attribution) | **Primary open foundation** for ball-by-ball match parsing, ID cross-referencing, and post-baseline incremental stats | Must follow ODC-BY attribution requirements; not a complete all-time historical database; historical & certain team gaps (e.g. Afghanistan men's / APL withheld at research time) |
| **CricStats** (`github.com/patilamay/cricstats`) | Daily-refresh pipeline combining Cricsheet + Wikipedia baselines (Test/ODI/T20I) | Open-source repo licence separate from underlying data licences | **Architectural reference only** (baseline + delta design) | Do not treat blindly as canonical; verify underlying Wikipedia/third-party data rights separately; watch per-player cutoff dates |
| **Rob Hyndman Test Batting (`weird`)** | ~3,968 international Test batting rows (men & women) up to 6 Oct 2025 | R package is open source; underlying data sourced from ESPNcricinfo | **Historical reference / validation seed** (pending rights review) | Package licence does not grant ESPNcricinfo redistribution rights; verify rights before public/commercial exposure |
| **`cricketdata` R package** | Extraction helper for ESPNcricinfo Statsguru & Cricsheet | Open-source package; Statsguru data subject to ESPNcricinfo terms | **Extraction reference / study only** | Do not assume unrestricted scraping, storage, or redistribution of ESPNcricinfo data |
| **Cricket Database API** (`cricketdatabase.com`) | REST API (50 free calls/day; paid deeper archives) | Proprietary API terms | **Not a dependency** | User cannot use paid plans; pipeline must function completely without it |
| **Crickrida** (`crickrida.com`) | Web stats covering Test/ODI/T20I back to 1877 | No bulk download / public developer API confirmed | **Manual cross-checking only** | Do not scrape or redistribute without explicit permission |
| **ESPNcricinfo Statsguru** | Comprehensive international records | Proprietary website | **Manual cross-checking only** | Public visibility does not grant bulk scraping or redistribution rights |
| **TIGZIG** (`tigzig.com/downloads`) | Pre-packaged Cricsheet CSV/Parquet/DuckDB/SQLite | Inherits Cricsheet ODC-BY + TIGZIG terms | **Optional convenience evaluator** | Must verify lineage, completeness, and upstream attribution before relying on it |
| **Mendeley ODI/T20 Dataset (2026)** | ODI & T20 match data (2005–Apr 2026), excludes Test | **CC BY 4.0** | **Deferred candidate** for ODI/T20 expansion | Excludes Test cricket; verify attribution if adopted later |

---

## 2. Licensing & Provenance Rules

1. **Source Registry First:** Every ingested dataset must be registered in `data_sources` with explicit `licence_name`, `attribution_text`, `redistribution_allowed`, and `commercial_use_allowed` flags (defaulting to `UNKNOWN` until reviewed).
2. **Raw Preservation:** Keep raw source payloads or immutable references + SHA-256 checksums alongside `retrieved_at` timestamps in `source_records`.
3. **No Silent Mixing:** Never merge statistics across formats, competitions, or unverified sources. Keep conflicting observations in `player_stat_observations` and flag them for review.
4. **Separate Image & Logo Rights:** Statistics licences (like ODC-BY 1.0) do **not** cover player portraits or team logos. `player_images` tracks image permissions independently; default to neutral/generated UI placeholders until licensed assets are confirmed.
5. **No Paid API Lock-in:** All core features must operate on open/permitted data pipelines without paid API subscriptions.

---

## 3. Initial Data Milestone Strategy

1. Start with a **Proof-of-Concept Cricsheet Importer** (`data-pipeline/src/sources/cricsheet/`) operating on local/sample Cricsheet People Register CSVs and Cricsheet match JSON files.
2. Verify deterministic batting, bowling, and fielding calculations against known match scorecards.
3. Build identity resolution and quality checks on small verified batches (e.g., 100–200 players) before scaling ingestion or configuring scheduled GitHub Actions refreshes.
