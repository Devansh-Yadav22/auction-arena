# Auction Arena — Data Dictionary

> **Status:** Foundation / Draft v1  
> **Corresponding Schema:** [prisma/schema.prisma](../prisma/schema.prisma)

This dictionary documents the canonical entities across the **Player Catalogue & Provenance Domain**, **Player Pool & Snapshot Domain**, and **Live Auction Domain**.

---

## 1. Taxonomy & Reference Tables

| Table | Purpose | Key Rules / Notes |
|---|---|---|
| `sports` | Supported sports (initially `cricket`) | Enables multi-sport extensibility without hard-coding cricket everywhere |
| `countries` | Cricket nations / teams (`IND`, `AUS`, etc., plus historical entities) | Supports historical team associations |
| `formats` | Playing formats (`TEST`, `ODI`, `T20I`, `FRANCHISE_T20`, `DOMESTIC_FC`, etc.) | Strictly separates formats; never merge Test and First-Class or T20I and Franchise T20 |
| `competitions` | Specific leagues or tournaments (e.g., IPL, BBL, Ranji Trophy) | Optional on international aggregates; required for league/domestic differentiation |
| `roles` | Canonical primary roles (`BATTER`, `BOWLER`, `ALL_ROUNDER`, `WICKETKEEPER`) | **Role quotas count primary role only** |

---

## 2. Player Identity & Profile Domain

### `players`
Canonical player identity record. **Player names are never primary keys.**
- `id` (UUID, PK): Stable internal canonical ID.
- `sport_id`: Foreign key to `sports`.
- `canonical_name`: Primary standardized full name.
- `display_name`: UI-friendly name.
- `date_of_birth` (nullable): Stored only when verified.
- `country_id` (nullable): Primary country/association.
- `gender_category` (`MEN`, `WOMEN`, `MIXED`, `UNKNOWN`): Accommodates gender scope decision cleanly.
- `primary_role_id`: Required FK to `roles` for auction quota counting.
- `secondary_tags`: Array/JSON of secondary skills (e.g., `part-time spin`, `opening batter`) — **never counted for quotas**.
- `batting_style`, `bowling_style` (nullable).
- `playing_status_json`: Nuanced format/competition-level status (e.g., retired from Tests, active in Franchise T20), avoiding a simplistic single active/retired boolean.
- `international_status`: High-level international status (`ACTIVE`, `RETIRED`, `PARTIAL_RETIRED`, `UNKNOWN`).
- `role_review_status`: Tracks whether primary role has been manually reviewed.

### `player_aliases`
- Stores alternate spellings, initials (e.g., `V Kohli`), and transliterations linked to `player_id` and optional `source_id`, plus `normalized_alias` for deterministic candidate matching.

### `player_external_ids`
- Maps `player_id` to external registers (`cricsheet_people`, `espncricinfo`, `cricketarchive`, `cricbuzz`, `bcci`, etc.).
- Unique constraint on `(source_id, external_player_id)`.

### `player_roles`
- Optional historical/contextual role records (`player_id`, `role_id`, `format_id`, `is_primary`, `source_id`, `verified_status`) supporting manual review and format-specific role nuances.

### `player_images`
- Keeps image URLs/storage keys, `source_id`, `licence_name`, `attribution_text`, and `usage_permission_status` (`APPROVED`, `PLACEHOLDER_ONLY`, `RESTRICTED`, `UNREVIEWED`) strictly separated from statistical data rights.

---

## 3. Statistics & Provenance Domain

### `data_sources`
- Registry of external datasets (`name`, `base_url`, `source_type`, `licence_name`, `licence_url`, `attribution_text`, `redistribution_allowed`, `commercial_use_allowed`, `last_reviewed_at`).

### `import_jobs`
- Execution audit log for pipeline runs (`source_id`, `started_at`, `finished_at`, `status`, `records_seen`, `records_inserted`, `records_updated`, `records_rejected`, `code_version`, `error_summary`).

### `source_records`
- Tracks every raw ingested file/record (`source_id`, `import_job_id`, `player_id` nullable until resolved, `external_record_id`, `source_record_type`, `raw_payload_location`, `checksum`, `retrieved_at`, `coverage_start`, `coverage_end`, `verification_status`).

### `identity_review_queue`
- Holds ambiguous player matches (`source_record_id`, `candidate_player_ids`, `raw_name`, `match_signals_json`, `status`, `resolved_player_id`, `reviewer_notes`) so uncertain identities are never silently merged.

### `player_stat_observations`
- Source-specific raw statistical observations per `(player_id, format_id, competition_id, source_id)` with `baseline_cutoff_date`, `coverage_start`, `coverage_end`, `stats_json`, `verification_status`, and `import_job_id`.
- Preserves conflicting source observations without overwriting raw truth.

### `player_stats`
- Canonical, query-optimized career aggregates per `(player_id, format_id, competition_id)` containing raw batting, bowling, and fielding counters (`matches`, `innings`, `not_outs`, `runs`, `highest_score`, `highest_score_not_out`, `balls_faced`, `hundreds`, `fifties`, `ducks`, `fours`, `sixes`, `balls_bowled`, `runs_conceded`, `wickets`, `best_bowling_wickets`, `best_bowling_runs`, `five_wickets`, `ten_wickets`, `catches`, `stumpings`, `run_outs`) plus cached derived rates.
- Explicitly separates completeness dimensions:
  - `career_total_completeness`: `COMPLETE | PARTIAL | UNKNOWN`
  - `match_level_coverage`: `COMPLETE | PARTIAL | UNAVAILABLE`
  - `verification_status`: `VERIFIED | CROSS_CHECKED | UNVERIFIED | CONFLICTING | PARTIAL | UNAVAILABLE`
  - `calculation_version` & `baseline_cutoff_date`

### `player_match_stats`
- Optional match-level batting, bowling, and fielding rows derived from ball-by-ball sources (e.g., Cricsheet) where available; never required for pre-ball-by-ball historical legends.

---

## 4. Player Pools & Immutable Snapshots

### `player_pools` & `player_pool_players`
- Reusable host-saved pools (`owner_user_id`, `name`, `format_id`, `visibility`, `selection_method` = `MANUAL | AUTOMATIC | AI_ASSISTED`, `rules_json`) and ordered member players with configurable `base_price`.

### `auction_player_snapshots`
- **Immutable snapshot** created when an auction pool is locked (`auction_id`, `player_id`, `player_name_snapshot`, `primary_role_snapshot`, `country_snapshot`, `stats_snapshot_json`, `base_price_snapshot`, `source_snapshot_json`, `display_order`).
- Guarantees historical auctions remain untouched if master `players` or `player_stats` records are later updated.

---

## 5. Live Auction Domain

- `users`: Registered or guest-backed user identities (exact auth mode confirmed in Phase 0).
- `rooms` & `room_members`: Private rooms identified by unique `room_code`, with member roles (`HOST`, `CO_HOST`, `PARTICIPANT`, `SPECTATOR`).
- `auctions`: Auction instance linked to a room, sport, format, mode (`HOST_CONTROLLED | AUTOMATED`), status (`DRAFT | LOBBY | LIVE | PAUSED | COMPLETED | CANCELLED`), current lot pointer, `lot_ends_at_utc`, and monotonic `event_sequence`.
- `auction_rules`: Configurable purses, min/max squad sizes, primary-role quota map, base prices, bid increment tiers, timer duration, anti-snipe extension seconds, and minimum reserve per empty slot.
- `teams` & `team_squads`: Participating teams, remaining purse, and acquired player snapshots.
- `bids`: Authoritative bid ledger with `client_request_id` for idempotency.
- `sales` / `unsold_players`: Final lot outcomes.
- `auction_events`: Append-only event stream (`sequence_number`, `event_type`, `payload_json`, `created_at`) for auditability and reconnect synchronization.
