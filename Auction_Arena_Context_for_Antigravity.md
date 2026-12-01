# Auction Arena — Project Context & Implementation Handoff

> **Purpose:** This document gives Antigravity the product, technical, data, and architectural context needed to begin planning and implementing Auction Arena.
>
> **Status:** Product direction and high-level architecture are established. Remaining decisions are listed in Section 18. Do not silently assume unresolved choices.

---

## 1. Project overview

**Auction Arena** is a responsive web application for friends to run private cricket player auctions.

The idea comes from a cricket auction game played among friends. Users create private rooms, invite friends, configure teams and budgets, select a player pool, and conduct a live auction. The app validates bids and squad rules in real time and produces final team summaries, comparisons, rankings, and awards.

Cricket is the first sport. The architecture should avoid hard-coding cricket-specific assumptions into every layer so other sports (for example football and basketball) can be added later.

### Product principles

1. Friends-first: the initial experience is private rooms, not a public competitive marketplace.
2. Flexible auction formats: support both host-controlled and automated modes.
3. Configurable player pools: hosts can select players manually, generate a pool automatically, and eventually use AI-assisted natural-language selection.
4. Trustworthy data: player identity and statistics must be traceable to sources, with data quality and coverage represented honestly.
5. Real-time correctness: the server, not the browser, is authoritative for bids, timers, budgets, squad limits, and player sale status.
6. Responsive UX: desktop and mobile browsers must both be supported.
7. Reusable custom pools: hosts can save their own player pools and reuse them in future auctions.
8. Historical continuity: the player catalogue must include legends and retired players as well as current players. It must not be designed only for currently active cricketers.

---

## 2. Product decisions already established

| Area | Decision |
|---|---|
| Initial sport | Cricket |
| Future expansion | Keep architecture extensible for other sports |
| Audience | Friends playing in private rooms |
| Auction control | Both host-controlled and automated modes |
| Platform | Responsive web application for desktop and mobile |
| Custom player pools | Hosts can save and reuse custom player pools |
| Player catalogue | Must include all-time legends and current players, not only active players |
| Player selection | Manual and automatic selection are part of the intended product |
| AI-assisted selection | Planned as a later enhancement; AI must not invent players or statistics |
| Data approach | CricStats-inspired, automated, multi-source pipeline rather than relying on one paid API |
| Paid cricket API | Do not make a paid API a dependency; the user cannot use the paid option |

### Important unresolved scope decision

The user has said “all players,” including legends, because their game uses different parameters and can include historical players. However, the exact initial competition scope is **not yet confirmed**:

- International players only; or
- International + franchise leagues; or
- International + franchise + domestic cricket.

Likewise, the user has not yet confirmed whether men's and women's cricket must both be included in the first release or whether domestic cricket should be deferred.

**Do not block all development on this decision.** Design the data model to support all three scopes, and make the initial import scope configurable. Ask the user to confirm the initial import scope before making irreversible scope-specific assumptions.

---

## 3. Core user journey

### 3.1 Room creation

1. A host creates a private auction room.
2. The host receives a room code and/or invite link.
3. Friends join the room.
4. The host can assign participant roles, including optional spectators.
5. The host configures the auction.

### 3.2 Auction configuration

The host should be able to configure at least:

- Auction name.
- Cricket format/category (initially Test, ODI, T20I; future franchise/domestic categories).
- Auction mode: host-controlled or automated.
- Number of teams/participants.
- Team names and, where appropriate, team owners.
- Starting budget/purse per team.
- Squad size limits.
- Minimum/maximum squad size.
- Role requirements and quotas.
- Base price for players and bid increment rules.
- Auction timer and extension/anti-snipe rules, if desired.
- Player pool source and selection rules.
- Whether spectators are allowed.

Exact auction rules should be configurable rather than embedded as constants.

### 3.3 Player-pool creation

The host should be able to create a player pool in three ways:

1. **Automatic generation**
   - Host chooses format, player count, role quotas, countries, eras, active/retired preferences, and other filters.
   - The system selects eligible players from the catalogue.
   - Role quotas are validated before the pool is accepted.

2. **Manual selection**
   - Host searches and filters the player catalogue.
   - Host adds/removes individual players.
   - The system warns about duplicate selections and invalid quota combinations.

3. **AI-assisted selection (later enhancement)**
   - Host enters a natural-language request, e.g. “Create a pool of top active Test players” or “Give me a balanced all-time Test pool with legendary fast bowlers.”
   - AI translates the request into structured filters and selection criteria.
   - AI may help rank or explain choices, but **must not invent players, identities, career statistics, or eligibility**.
   - The actual player list and statistics must come from the verified database.
   - Host reviews, replaces, and locks the generated pool.

For the MVP, prioritize automatic and manual selection. AI-assisted selection can follow once the catalogue and filters are reliable.

### 3.4 Pool review and locking

- Show the full selected player list before the auction.
- Allow the host to replace individual players.
- Validate duplicate players and role quotas.
- Once the host locks the pool, create an immutable snapshot of the selected player data needed for that auction.
- Subsequent changes to the master player catalogue must not alter an active or completed auction's historical records.

### 3.5 Live auction

The live auction should support:

- Current player card and relevant statistics.
- Current highest bid and bidder.
- Bid controls.
- Auction timer.
- Sold/unsold state.
- Team purse/budget remaining.
- Squad count and role composition.
- Real-time updates for every participant.
- Host controls to start, pause, resume, skip, mark unsold, or resolve exceptional situations, subject to the selected mode.
- Reconnection handling for users who temporarily lose network connectivity.

The two modes:

**Host-controlled mode**
- Host controls player progression and auction flow.
- Participants submit bids.
- Host can pause or intervene according to configured rules.

**Automated mode**
- System advances players and manages timers according to auction rules.
- The implementation must still define how automated bidding works. Do not assume that AI bots are required; clarify whether “automated” initially means automated auction flow/timer or simulated bidder behavior.

### 3.6 Auction completion

At the end, show:

- Final squad for each team.
- Remaining budget.
- Role distribution and quota compliance.
- Team comparisons.
- Team rankings or ratings (clearly explain the scoring method).
- Awards (e.g. best bargain, strongest batting lineup, best bowling attack).
- Sold and unsold players.
- Shareable results/summary.

Do not present subjective team rankings as objective facts. Make scoring criteria transparent and ideally configurable.

---

## 4. Player catalogue: scope and data model requirements

The player catalogue must be suitable for all-time cricket auctions. It should include historical legends and modern players.

### 4.1 Player identity/profile fields

Recommended fields:

- Internal canonical player ID (stable UUID or equivalent).
- Full canonical name.
- Display name.
- Alternate names/aliases and spelling variations.
- Country/team association(s), with historical context where necessary.
- Date of birth, if verified and legally usable.
- Gender/category, if relevant to the product's competition scope.
- Primary role.
- Secondary roles/capabilities/tags.
- Batting style.
- Bowling style.
- Career start and end dates by format where possible.
- International retirement status.
- Overall playing status with nuance (e.g. retired from international cricket but active in domestic/franchise cricket).
- Player image reference and image licensing/attribution information.
- Data source and verification metadata.

Do not model active/retired as a single simplistic boolean. A player can be retired from international cricket but still active in a domestic or franchise competition. Store status at the relevant level (format/competition) where possible.

### 4.2 Primary and secondary roles

Each player must have exactly one **primary role** for quota counting, plus optional secondary capabilities/tags.

Possible primary roles:

- Batter
- Bowler
- All-rounder
- Wicketkeeper

Examples from the discussion:
- Jacques Kallis: primary all-rounder.
- Adam Gilchrist: primary wicketkeeper.
- Imran Khan: primary all-rounder.

Role quotas count **primary roles only**. Secondary skills can be used for search, player descriptions, comparisons, and analysis, but must not cause a player to count toward multiple quota buckets.

Roles should be manually reviewable because role classification can vary across sources and eras.

### 4.3 Career statistics

Store statistics separately by player and format. At minimum, plan for:

**Batting**
- Matches
- Innings
- Not outs
- Runs
- Highest score
- Batting average
- Strike rate (where applicable/available)
- 100s
- 50s
- Ducks
- Fours and sixes, where reliably available

**Bowling**
- Matches/innings
- Balls bowled
- Runs conceded
- Wickets
- Bowling average
- Economy rate
- Bowling strike rate
- Best bowling innings/match
- Five-wicket hauls
- Ten-wicket match hauls (where applicable)

**Fielding**
- Catches
- Stumpings
- Run-outs, where reliably available

**Metadata**
- Format (Test, ODI, T20I, franchise T20, domestic competition, etc.).
- Competition/level.
- Gender/category, where applicable.
- Career date range.
- Source and coverage range.
- Last updated time.
- Verification/completeness status.

Keep formats and competition types distinct. Do not mix Test figures with first-class figures, or T20I figures with franchise T20 figures.

### 4.4 Statistics completeness is not the same as career-total completeness

A player may have a reliable career total but incomplete match-by-match records. Represent these separately.

For example:
- Career total completeness: complete / partial / unknown.
- Match-level coverage: complete / partial / unavailable.
- Source confidence/verification: verified / cross-checked / unverified / disputed.

Do not silently label incomplete data as complete.

---

## 5. Dataset research and source findings

The following sources were researched during the project discussion. Treat this as the current research baseline, not a guarantee that every source's current terms, counts, URLs, or pricing remain unchanged. Re-check before implementation or redistribution.

### 5.1 Cricsheet — open match-data foundation and identity matching

Website:
- https://cricsheet.org/
- Downloads: https://cricsheet.org/downloads/
- People Register: https://cricsheet.org/register/

What it offers:
- Ball-by-ball data for supported competitions and matches.
- A People Register with two CSV files.
- At the time researched, the register contained 18,698 people and 28,603 identifiers from 12 sites, including 8,818 name variations.
- External identifiers include sources such as ESPNcricinfo, CricketArchive, BCCI and Cricbuzz, where available.
- Useful for player identity resolution and deriving match-level statistics for covered matches.

Limitations:
- It is not a complete all-time player career-statistics database.
- It only includes people appearing in Cricsheet data, CSAP data, and some additional entries.
- Not every external source ID is present for every player.
- Historical coverage has gaps; some competitions/teams are excluded or unavailable.
- Afghanistan men's team and Afghanistan Premier League matches have been withheld from Cricsheet coverage, according to the research at the time.
- It cannot be the only source for all-time Test career totals.

Licensing:
- Cricsheet data is made available under Open Data Commons Attribution License 1.0 (ODC-BY). Follow attribution and licence obligations.
- Review the current licence and terms before redistribution or commercial use.

Recommended use:
- Primary source for available ball-by-ball data.
- Player ID cross-reference/identity resolution.
- Recalculating statistics for covered matches.
- Not the sole source for historical career totals.

### 5.2 CricStats GitHub project — preferred architectural inspiration

Repository:
- https://github.com/patilamay/cricstats

Concept:
- Daily-refresh project.
- Combines Cricsheet match data with historical career totals sourced from Wikipedia infoboxes.
- Adds Cricsheet matches after the relevant historical totals' cutoff dates.
- Publishes developer-friendly data such as JSON and downloadable DuckDB/Parquet formats.
- Covers international formats including Test, ODI and T20I, as described in the researched project.

Why it is interesting:
- Demonstrates a low-cost, automated data pipeline.
- Combines historical baselines with newer match data.
- Produces formats that are easy to consume or analyze.
- Is a useful reference for ingestion, scheduled refreshes, and data publication.

Cautions:
- Do not blindly trust it as canonical.
- Its sources are mixed; historical totals and newer match data may have different coverage and quality.
- Career-total cutoff dates may differ between players.
- Validate that matches added after a baseline are not already included in that baseline.
- Check the repository's software licence and the rights/terms of underlying source data separately. An open-source repository licence does not automatically grant redistribution rights to Wikipedia or other third-party data.
- Treat it as an implementation reference, not automatically as a production data source.

### 5.3 Rob Hyndman Test batting dataset — historical Test batting seed

Documentation:
- https://pkg.robjhyndman.com/weird/reference/cricket_batting.html

Research findings:
- 3,968 rows.
- International Test players (men and women) up to 6 October 2025.
- 15 fields, including player name (initials + surname), country, career start/end, matches, innings, not outs, runs, highest score, not-out high score indicator, batting average, hundreds, fifties, ducks, and gender.
- Source described as ESPNcricinfo.

Recommended use:
- Useful historical Test batting seed/reference.
- Can help ensure legends are represented.
- Not a complete player master database.
- Does not provide the full bowling/fielding/role dataset.
- Does not include post-6 October 2025 updates in the researched version.

Caution:
- The R package may be open source, but that does not automatically mean the underlying ESPNcricinfo data can be redistributed. Review the underlying data rights before using it in a public/commercial product.

### 5.4 `cricketdata` R package — possible extraction helper

Documentation:
- https://pkg.robjhyndman.com/cricketdata/

Capabilities researched:
- `fetch_cricinfo()` and `fetch_player_data()` can retrieve international Test, ODI and T20 data from ESPNcricinfo Statsguru.
- Supports batting, bowling and fielding data, career or innings-level data, and player metadata such as IDs, DOB, batting/bowling styles, country and role.
- Also supports Cricsheet via `fetch_cricsheet()`.

Recommended use:
- Study it as a data ingestion/extraction reference.
- It is a helper/package, not a complete ready-made all-time master database.

Caution:
- ESPNcricinfo data rights remain separate from the package's open-source software licence. Do not assume unrestricted scraping, storage, display, or redistribution rights.

### 5.5 Cricket Database API — not a dependency for this project

Website:
- https://cricketdatabase.com/

Research findings at the time:
- Advertised 21,169 player profiles and 10.6 million listed matches, with historical coverage dating to 1877.
- REST API returning JSON.
- Free tier advertised 50 calls/day, limited recent results/scorecards, and historical summaries.
- Paid plans advertised larger call quotas and deeper archive access.
- Ball-by-ball coverage was described as starting in December 2001, with coverage limitations before then.

Decision:
- The user cannot use the paid plan.
- Do not make this API a required dependency.
- A free tier may be evaluated only if its current terms and limitations are useful, but the pipeline must work without it.
- Do not build the architecture around a paid API.

### 5.6 Crickrida — research/validation reference

Website:
- https://crickrida.com/

Research findings at the time:
- Advertised 12,552 player profiles and 17,209 matches.
- Men's and women's Test, ODI and T20I statistics.
- Historical coverage back to 1877.
- Appeared current through November 2026 in the research snapshot.

Recommended use:
- Research and cross-checking.
- Not confirmed as an unrestricted bulk-download source or public developer API.
- Do not scrape or redistribute without permission.

### 5.7 ESPNcricinfo Statsguru — reference source

Website:
- https://stats.cricinfo.com/ci/engine/stats/index.html

Use:
- Reference and cross-checking for international statistics and records.
- Covers Test, ODI, T20I, batting, bowling, fielding, all-round and other statistical categories.

Caution:
- No unrestricted bulk-download/redistribution rights were confirmed in the research.
- Public accessibility does not imply permission to scrape and redistribute.

### 5.8 TIGZIG — possible convenience layer for Cricsheet data

Website:
- https://www.tigzig.com/downloads

Research findings:
- Offers Cricsheet-derived data in formats including CSV/Parquet/SQLite/DuckDB, with frequent refreshes described in its materials.

Recommended use:
- Evaluate whether its packaged data saves initial processing work.
- Check data lineage, current coverage, licence/attribution, and whether its transformations meet the project's requirements.
- It inherits Cricsheet coverage gaps and licensing obligations.
- Do not treat it as an independent complete historical source.

### 5.9 Mendeley ODI/T20 dataset — not a primary source for initial Test-first work

Research found a detailed 2026 dataset covering ODI and T20 from 2005 to April 2026, with batting, partnership, bowling and fielding data, under CC BY 4.0. It excludes Test cricket, so it is not a primary foundation for a Test-first build. It may be revisited if the product later needs those specific datasets.

---

## 6. Recommended data pipeline

Build a **CricStats-inspired hybrid pipeline with stronger provenance, identity resolution, validation, and licensing controls**.

Do not make one external dataset the permanent source of truth. The project's own canonical database should be the source of truth for the app, while every imported fact retains source provenance.

### 6.1 High-level pipeline

```text
             DATA SOURCES
  ┌───────────────────────────────────────┐
  │ Cricsheet match data + People Register│
  │ Historical career totals / scorecards │
  │ Historical Test batting seed          │
  │ Permitted reference/metadata sources  │
  └───────────────────────────────────────┘
                     |
                     v
             INGESTION LAYER
  ┌───────────────────────────────────────┐
  │ Download / import                     │
  │ Parse JSON, CSV, Parquet, etc.         │
  │ Preserve raw source files             │
  │ Record source version and timestamps  │
  └───────────────────────────────────────┘
                     |
                     v
          IDENTITY RESOLUTION LAYER
  ┌───────────────────────────────────────┐
  │ Canonical player IDs                  │
  │ External source IDs                   │
  │ Aliases and name variants             │
  │ Duplicate detection / manual review   │
  └───────────────────────────────────────┘
                     |
                     v
            STATISTICS ENGINE
  ┌───────────────────────────────────────┐
  │ Parse available match records         │
  │ Calculate batting/bowling/fielding    │
  │ Apply historical baselines            │
  │ Add only non-overlapping new matches  │
  │ Maintain format/competition separation│
  └───────────────────────────────────────┘
                     |
                     v
          VALIDATION & QUALITY CONTROL
  ┌───────────────────────────────────────┐
  │ Compare source totals                 │
  │ Detect duplicates and anomalies       │
  │ Track coverage/completeness           │
  │ Flag conflicts for manual review      │
  └───────────────────────────────────────┘
                     |
                     v
          CANONICAL APPLICATION DATA
  ┌───────────────────────────────────────┐
  │ PostgreSQL player catalogue           │
  │ Format-specific career statistics     │
  │ Roles, aliases, sources, images       │
  │ Saved pools and auction snapshots     │
  └───────────────────────────────────────┘
                     |
                     v
               AUCTION ARENA
  ┌───────────────────────────────────────┐
  │ Search / filter / compare players     │
  │ Generate and save pools               │
  │ Run auctions                          │
  │ Display team results and awards       │
  └───────────────────────────────────────┘
```

### 6.2 Ingestion layer

Use separate source-specific importers/adapters. Examples:

- `cricsheet_importer`
- `historical_career_importer`
- `test_batting_seed_importer`
- `player_metadata_importer`

Each importer should:
1. Fetch or read a source file.
2. Save the original raw file (or a stable reference/checksum if storage is constrained).
3. Record source name, URL/reference, retrieval time, source version, licence/attribution, and file checksum.
4. Parse into staging tables or normalized intermediate files.
5. Log rows imported, rejected, updated, and unresolved.
6. Be idempotent: running the same import twice must not create duplicate records.

Keep raw source data separate from canonical application records. Never overwrite the only copy of a raw source record with a normalized version.

### 6.3 Identity resolution layer

This is critical because the same player may appear under different names or identifiers.

Example:
- `Virat Kohli`
- `V Kohli`
- a minor misspelling or alternate transliteration

These should resolve to one canonical player only when evidence supports the match.

Recommended approach:
1. Prefer exact external IDs from a trusted register.
2. Normalize names (case, punctuation, whitespace, accents) for candidate matching.
3. Use additional evidence such as DOB, country/team, career dates, and role.
4. Never auto-merge solely because two names look similar.
5. Store aliases and every external identifier separately.
6. Maintain a manual review queue for ambiguous matches.
7. Record merge decisions and allow correction/audit.

Do not use player names as primary keys.

### 6.4 Historical baseline + incremental update strategy

A useful strategy inspired by CricStats:

```text
Historical baseline as of cutoff date
                 +
Verified matches after that cutoff
                 =
Updated career totals
```

However:
- Store the baseline cutoff date per player, format, and source record.
- Do not assume all players share one cutoff date.
- Add only matches that are definitely outside the baseline coverage.
- Prevent double-counting.
- Keep the baseline values and calculated deltas separately so the total is auditable.
- If match-level coverage is incomplete, do not claim the resulting career total is complete.
- When a source corrects a historical baseline, rebuild the affected player's derived totals.

For old matches where ball-by-ball data does not exist, use scorecard-level totals only where a permitted and sufficiently reliable source is available. Do not pretend those matches have ball-by-ball coverage.

### 6.5 Statistics calculation

Create deterministic, testable calculation functions for:
- Batting totals and averages.
- Bowling totals, average, economy and strike rate.
- Fielding totals.
- Format- and competition-specific aggregates.

Be careful with cricket-specific edge cases:
- Not outs and batting average denominator.
- Extras and bowler-charged runs.
- Wides/no-balls and legal deliveries for economy/strike rate.
- Run-outs and attribution of wickets.
- Super overs and special match cases.
- Abandoned/no-result matches.
- Innings and match-level distinctions.
- Historical scorecard conventions and missing data.

Do not implement formulas from assumptions alone. Document each formula and test it against trusted examples.

### 6.6 Validation and quality control

Every imported or calculated statistic should be traceable.

Recommended metadata:
- Source ID/name.
- Source URL/reference.
- Source retrieval timestamp.
- Source publication/update timestamp, if available.
- Coverage start/end dates.
- Format and competition.
- Licence/attribution metadata.
- Verification status.
- Confidence or quality indicator.
- Import job ID.
- Whether value is directly sourced or derived.
- Calculation version.

Possible verification statuses:
- `verified`
- `cross_checked`
- `unverified`
- `conflicting`
- `partial`
- `unavailable`

Possible completeness dimensions:
- Career totals: complete / partial / unknown.
- Match-level data: complete / partial / unavailable.
- Metadata: complete / partial / unknown.

Build automated checks for:
- Duplicate matches.
- Duplicate players.
- Impossible/negative values.
- Batting/bowling totals outside plausible ranges.
- Conflicts between calculated totals and source totals.
- Missing source cutoff dates.
- Overlapping baseline and incremental match coverage.
- Inconsistent format labels.
- Unresolved identity matches.

Do not silently select one conflicting value. Preserve both source observations and mark the canonical value for review.

---

## 7. Suggested database schema

This is a starting logical schema, not a final migration. Refine it after confirming the initial competition scope.

### 7.1 Core player tables

#### `players`
Canonical identity/profile:
- `id` (UUID, primary key)
- `canonical_name`
- `display_name`
- `date_of_birth` (nullable)
- `country_of_origin_id` or appropriate country relation
- `gender_category` (if required by product scope)
- `primary_role_id`
- `batting_style_id` (nullable)
- `bowling_style_id` (nullable)
- `international_status` (or normalized status relation)
- `profile_notes` (nullable)
- `created_at`
- `updated_at`

Avoid putting every statistic directly into this table.

#### `player_aliases`
- `id`
- `player_id`
- `alias`
- `normalized_alias`
- `source_id` (nullable)
- `alias_type`
- `created_at`

#### `player_external_ids`
- `id`
- `player_id`
- `source_id`
- `external_player_id`
- `external_name`
- `created_at`

Unique constraint should generally apply to `(source_id, external_player_id)`.

#### `player_roles`
If role history or multiple classifications are needed:
- `id`
- `player_id`
- `role_id`
- `is_primary`
- `source_id` (nullable)
- `verified_status`
- `valid_from` / `valid_to` (nullable)

Enforce one primary role per player for the relevant classification context. If role can vary by format or era, model that explicitly.

#### `roles`
- `id`
- `code`
- `name`
- `description`

Initial roles: batter, bowler, all-rounder, wicketkeeper.

### 7.2 Statistics tables

#### `player_stats`
One record per player, format, and competition/category context (or a versioned observation model if multiple sources must be stored).

Possible columns:
- `id`
- `player_id`
- `format_id`
- `competition_id` (nullable for international aggregate)
- `matches`
- `innings`
- `not_outs`
- `runs`
- `highest_score`
- `hundreds`
- `fifties`
- `ducks`
- `balls_faced` (nullable)
- `fours` (nullable)
- `sixes` (nullable)
- `balls_bowled` (nullable)
- `runs_conceded` (nullable)
- `wickets`
- `catches`
- `stumpings`
- `run_outs`
- `career_start_date`
- `career_end_date`
- `coverage_status`
- `last_calculated_at`
- `calculation_version`

Derived metrics such as batting average, strike rate, bowling average, economy and bowling strike rate can be calculated at query time or stored as cached derived fields. If stored, retain enough raw components to recompute them.

A stronger provenance design may use:
- `player_stat_observations` for source-specific raw observations.
- `player_stats` for selected canonical/derived values.

This prevents source observations from being overwritten.

#### `player_match_stats`
Optional initially, but useful where match-level records are available:
- `id`
- `player_id`
- `match_id`
- `format_id`
- batting fields
- bowling fields
- fielding fields
- `source_id`
- `coverage_status`

Do not require match-level data for every historical player.

### 7.3 Source/provenance tables

#### `data_sources`
- `id`
- `name`
- `base_url`
- `source_type`
- `licence_name`
- `licence_url`
- `attribution_text`
- `usage_notes`
- `redistribution_allowed` (nullable/enum; do not infer without review)
- `commercial_use_allowed` (nullable/enum; do not infer without review)
- `last_reviewed_at`

#### `source_records` or `player_source_records`
- `id`
- `source_id`
- `player_id` (nullable until resolved)
- `external_record_id`
- `source_record_type`
- `source_updated_at`
- `retrieved_at`
- `coverage_start`
- `coverage_end`
- `raw_payload_location` or raw data reference
- `checksum`
- `verification_status`
- `notes`

#### `stat_observations`
- `id`
- `player_id`
- `format_id`
- `source_id`
- `stat_name`
- `stat_value`
- `coverage_start`
- `coverage_end`
- `baseline_cutoff_date`
- `observed_at`
- `verification_status`
- `import_job_id`

This observation model is particularly useful when sources disagree.

#### `import_jobs`
- `id`
- `source_id`
- `started_at`
- `finished_at`
- `status`
- `records_seen`
- `records_inserted`
- `records_updated`
- `records_rejected`
- `error_summary`
- `code_version`

### 7.4 Player image table

#### `player_images`
- `id`
- `player_id`
- `image_url` or storage reference
- `source_id`
- `licence_name`
- `attribution_text`
- `usage_permission_status`
- `is_primary`
- `created_at`

Do not assume player images are free to reuse just because statistics are publicly visible. Image rights need separate review. Use placeholders where permissions are unclear.

### 7.5 Player pools and auction snapshots

#### `player_pools`
- `id`
- `owner_user_id`
- `name`
- `description`
- `format_id`
- `visibility` (private/shared)
- `selection_method` (manual/automatic/AI-assisted)
- `rules_json`
- `created_at`
- `updated_at`

#### `player_pool_players`
- `id`
- `pool_id`
- `player_id`
- `display_order`
- `base_price`
- `notes`
- `added_at`

#### `auction_player_snapshots`
- `id`
- `auction_id`
- `player_id`
- `player_name_snapshot`
- `role_snapshot`
- `country_snapshot`
- `stats_snapshot_json`
- `base_price_snapshot`
- `source_snapshot_json`
- `created_at`

When an auction pool is locked, snapshot all data necessary to preserve the auction's historical meaning. Do not rely on live joins to mutable master records for past auction results.

### 7.6 Other auction tables (to design during implementation)

Likely entities:
- `users`
- `rooms`
- `room_members`
- `teams`
- `auctions`
- `auction_rules`
- `auction_players`
- `bids`
- `sales`
- `unsold_players`
- `team_squads`
- `auction_events`
- `spectator_sessions` (if needed)

Keep the data catalogue domain reasonably separate from the live auction domain.

---

## 8. Recommended technology stack

| Layer | Recommended technology | Notes |
|---|---|---|
| Frontend | Next.js + React | Responsive web app |
| Styling | Tailwind CSS | Consistent responsive UI |
| Backend | Node.js | API and auction business logic |
| Real-time | Socket.IO | Room-based live updates |
| Database | PostgreSQL | Canonical application data |
| ORM | Prisma | Schema/migrations and data access |
| Data ingestion | Python | Source adapters and ETL |
| Data processing | Pandas or Polars | CSV/JSON/Parquet transformations |
| Analytical storage | Parquet + DuckDB | Intermediate analysis and reproducible data snapshots |
| Automation | GitHub Actions | Scheduled imports and tests |
| Hosting | Vercel for frontend; persistent backend hosting separately | WebSocket server needs suitable persistent hosting |

The user is an engineering student and this is also a portfolio-worthy full-stack project. Prefer understandable, maintainable architecture over unnecessary enterprise complexity.

Do not introduce microservices, queues, Kubernetes, or a complex data platform unless actual scale or requirements justify them. A modular monolith for the app backend plus a separate Python data pipeline is a sensible starting point.

### Hosting note

Vercel can host the Next.js frontend. The Socket.IO server should run on a platform that supports persistent processes and WebSocket connections. Do not assume a serverless function is an appropriate long-lived Socket.IO host.

---

## 9. Real-time auction correctness and security

This is a high-priority engineering area.

### Server-authoritative state

The server must be the single authority for:
- Current player being auctioned.
- Current highest bid.
- Bidder identity.
- Timer deadline.
- Team budget/purse.
- Squad size.
- Role quota validation.
- Sold/unsold state.
- Auction progression.

Never trust client-side calculations for these values.

### Timer implementation

- Store a server-side deadline timestamp.
- Clients render countdown based on the deadline.
- Do not decrement a client-side counter as the source of truth.
- On reconnect, the client fetches or receives the current authoritative state.
- Define what happens if the host disconnects or the backend restarts.

### Bid processing

- Validate every bid on the server.
- Validate user membership and permissions.
- Validate bid increment and current highest bid.
- Validate team has sufficient budget and can still complete minimum squad requirements.
- Prevent two simultaneous bids from both being accepted incorrectly.
- Use database transactions/atomic operations or a serialized auction event mechanism.
- Ensure a player cannot be sold twice.
- Make bid requests idempotent where practical, using request IDs or equivalent.
- Emit a successful bid event only after the authoritative update commits.

### Reconnection and event history

- Persist important auction events.
- On reconnect, provide a current state snapshot and/or events since the last acknowledged sequence.
- Avoid relying exclusively on ephemeral socket messages.
- Define behavior for host disconnect, participant disconnect, and network interruptions.

### Permissions

- Only room members can access private room state.
- Only authorized participants can bid.
- Only the host (or explicitly authorized co-host) can control host-only actions.
- Spectators must be read-only.
- Validate all actions on the server, not just by hiding UI controls.

---

## 10. Auction rules and team validation

The auction engine should support configurable rules rather than hard-coded cricket assumptions.

Examples:
- Starting purse per team.
- Maximum squad size.
- Minimum squad size.
- Role quotas.
- Minimum remaining purse needed to fill empty squad slots.
- Base price.
- Bid increment.
- Timer duration.
- Timer extension rules.
- Whether teams can bid on players when they cannot satisfy remaining squad requirements.

Role quotas should use each player's primary role only. Secondary capabilities may contribute to team analysis but not quota counting.

The rules engine should expose clear validation results to the UI, e.g. why a bid is rejected.

---

## 11. Player search and pool generation

The player catalogue should support filters such as:
- Name and aliases.
- Country.
- Format.
- Primary role.
- Batting style.
- Bowling style.
- Active/retired/international status.
- Era or career dates.
- Men's/women's category, if in scope.
- Career-stat thresholds.
- Source verification/completeness.

Automatic pool generation should:
1. Apply eligibility filters.
2. Enforce primary-role quotas.
3. Avoid duplicate player IDs.
4. Avoid players already selected.
5. Use a reproducible selection/ranking method.
6. Return an explanation of the selection criteria.
7. Allow host review and replacement.
8. Validate the final pool before locking.

If randomization is offered, allow a seed or save the generated selection so that it can be reproduced.

AI-assisted pool generation should output structured filters and selection instructions. It should not create player records or fill missing statistics.

---

## 12. Data formats and update strategy

### Intermediate formats

- JSON for raw Cricsheet records and API-like data.
- CSV for simple registers and tabular source files.
- Parquet for compact, columnar processed datasets.
- DuckDB for local analytical queries and data validation.
- PostgreSQL for the production application catalogue and transactional auction state.

### Update strategy

Start with manual or on-demand imports while the pipeline is being validated. Then automate.

Suggested process:
1. Scheduled GitHub Action checks for new source data.
2. Download only new/changed files where possible.
3. Verify checksums and source metadata.
4. Run parsers and identity matching.
5. Calculate affected player statistics.
6. Run validation tests.
7. Publish an import report.
8. Apply accepted updates to PostgreSQL.
9. Keep a rollback/rebuild path.

Do not automatically publish questionable/conflicting values. Route them to review.

### Reproducibility

Every data build should record:
- Source versions/checksums.
- Importer code version.
- Calculation version.
- Build timestamp.
- Validation report.

It should be possible to explain how a displayed career statistic was produced.

---

## 13. Licensing, attribution, and responsible data use

This is important because Auction Arena may eventually be public or commercial.

1. **Cricsheet:** ODC-BY 1.0. Follow attribution and licence conditions.
2. **ESPNcricinfo/Statsguru:** Public visibility and availability through an R package do not automatically grant unrestricted scraping, storage, display, or redistribution rights.
3. **Wikipedia:** Check the relevant content/data licence and attribution requirements. Also verify whether a source-derived dataset can be used in the intended way.
4. **CricStats:** Its repository licence and the licences/rights of underlying data are separate matters.
5. **Crickrida:** Do not bulk scrape or redistribute without permission.
6. **Cricket Database API:** API access does not automatically mean unrestricted storage or redistribution. Check current terms if evaluating its free tier.
7. **TIGZIG:** Check its data lineage and terms; derived Cricsheet data still carries relevant upstream obligations.
8. **Player photos and team logos:** Treat as separately licensed assets. Do not assume statistics licensing covers images or logos.

Add source/licence/attribution metadata to the data model from day one. If redistribution rights are unclear, use the source only for internal validation or do not ingest it into a publicly distributed dataset until permission is confirmed.

---

## 14. MVP scope and development sequence

The earlier planning estimate was approximately **5–7 weeks for a solo developer**, depending on available time and scope. Treat this as a rough estimate, not a commitment. The data pipeline and full historical catalogue can expand the timeline substantially.

### MVP application features

- User accounts/authentication.
- Private room creation and joining via code/link.
- Host and participant roles.
- Auction configuration.
- Manual player selection.
- Automatic player-pool generation.
- Save and reuse custom player pools.
- Host-controlled auction.
- Automated auction progression/timer mode.
- Real-time bidding.
- Server-side bid validation.
- Budget and squad validation.
- Sold/unsold tracking.
- Auction completion summary.
- Team comparisons and transparent awards.
- Responsive desktop/mobile UI.
- Reconnection handling.

Spectator role can be included if it does not delay core flows.

### Data MVP

Do not try to ingest every competition and every player statistic before the app works.

Suggested incremental data milestones:
1. Establish canonical player identity schema.
2. Import Cricsheet People Register and covered match data.
3. Add a historical Test batting seed/reference dataset, subject to rights review.
4. Create an initial verified all-time Test player catalogue (the earlier discussion suggested starting with around 100–200 well-verified players as a prototype, not as the final scope).
5. Add role classification and source metadata.
6. Add reliable bowling and fielding coverage.
7. Expand formats and competitions after the initial pipeline is stable.

The 100–200-player prototype is a validation milestone, not a limit on the final product. The final intended catalogue includes legends and current players, with scope for more competitions.

### Suggested work breakdown

**Phase 0 — Confirm requirements**
- Confirm international/franchise/domestic scope.
- Confirm men's and women's scope.
- Define what “automated auction” means (automatic progression only vs simulated bidder behavior).
- Define initial auction rules and role quotas.
- Confirm whether users need accounts or room-code guest access for MVP.

**Phase 1 — Project foundation**
- Create repository structure.
- Set up Next.js frontend.
- Set up Node backend and Socket.IO.
- Set up PostgreSQL and Prisma.
- Add environment configuration, validation, logging, and basic tests.
- Define API and socket event contracts.

**Phase 2 — Data foundation**
- Design canonical player schema.
- Build Cricsheet importer.
- Build identity/alias matching.
- Add source/provenance tables.
- Add a small verified player seed.
- Build data quality checks.

**Phase 3 — Core room and auction**
- Authentication/guest identity as decided.
- Create/join private rooms.
- Configure teams and auction.
- Implement player pool selection.
- Lock player snapshots.
- Implement server-authoritative bidding and timer.

**Phase 4 — Auction UX**
- Real-time player and bid updates.
- Budget/squad dashboards.
- Sold/unsold flow.
- Host controls.
- Reconnection handling.
- Error and edge-case handling.

**Phase 5 — Results**
- Team summaries.
- Role composition.
- Comparison/ranking logic.
- Awards.
- Shareable results.

**Phase 6 — Expand data and automation**
- Add additional formats and competition scopes.
- Add automated data refresh.
- Add manual review/admin tools for conflicting records.
- Add AI-assisted player pool generation after data quality is adequate.

---

## 15. Suggested repository organization

A possible monorepo layout:

```text
auction-arena/
├── apps/
│   ├── web/                 # Next.js frontend
│   └── server/              # Node.js API + Socket.IO
├── packages/
│   ├── shared/              # Shared types, schemas, validation
│   └── auction-engine/      # Auction rules and calculations
├── data-pipeline/
│   ├── src/
│   │   ├── sources/
│   │   │   ├── cricsheet/
│   │   │   ├── historical/
│   │   │   └── reference/
│   │   ├── identity/
│   │   ├── statistics/
│   │   ├── validation/
│   │   └── jobs/
│   ├── tests/
│   └── README.md
├── prisma/
│   ├── schema.prisma
│   └── migrations/
├── docs/
│   ├── product-requirements.md
│   ├── architecture.md
│   ├── data-dictionary.md
│   ├── data-sources-and-licensing.md
│   └── auction-rules.md
├── .github/
│   └── workflows/
├── .env.example
├── README.md
└── ...
```

This is a suggested structure, not a mandate. Antigravity should inspect the existing repository first and adapt rather than overwrite existing work.

---

## 16. Engineering standards and implementation guardrails

Antigravity should follow these principles:

### General
- Inspect the existing project and repository before changing files.
- Do not overwrite existing work without understanding it.
- Prefer small, testable increments.
- Use TypeScript for the web app/backend where practical.
- Use Python for data ingestion and statistical processing.
- Keep shared validation schemas and types consistent.
- Add tests for core business rules.
- Document non-obvious decisions.

### Data
- Never use player names as canonical IDs.
- Never silently merge ambiguous identities.
- Never mix statistics across formats or competition types.
- Never double-count a match already included in a historical baseline.
- Never present partial data as complete.
- Preserve raw source records and provenance.
- Keep role quota counting based on primary role only.
- Keep player image rights separate from statistics rights.
- Never fabricate missing player records or statistics.

### Auction
- Server is authoritative.
- Use atomic/transactional bid processing.
- Derive timers from server deadlines.
- Persist important auction events.
- Snapshot player data when a pool is locked.
- Validate permissions server-side.
- Handle reconnects and duplicate requests.
- Make rejection reasons understandable to users.

### Scope discipline
- Build the core cricket auction loop first.
- Do not build multi-sport support now, but avoid architecture that prevents it.
- Do not add AI player generation before the underlying catalogue is trustworthy.
- Do not add paid API dependencies.
- Avoid premature microservices and infrastructure complexity.

---

## 17. What Antigravity should do first

Do not immediately generate the entire application in one pass.

Start by:

1. Inspecting the existing repository (if any), current files, package setup, and project state.
2. Producing a concise implementation plan and identifying assumptions.
3. Listing the unresolved product decisions.
4. Proposing the initial database schema and architecture.
5. Creating a phased task list with dependencies.
6. Implementing the foundation in small, reviewable increments.
7. Running tests and reporting what works, what is incomplete, and what assumptions were made.

### First deliverables requested from Antigravity

- `docs/product-requirements.md`
- `docs/architecture.md`
- `docs/data-dictionary.md`
- `docs/data-sources-and-licensing.md`
- Initial Prisma schema proposal.
- Initial repository skeleton (only after inspecting existing files).
- A small proof-of-concept Cricsheet importer and tests, before building a large ingestion system.

Do not import a large third-party dataset or publish derived data until its licence and redistribution permissions have been checked.

---

## 18. Open questions to confirm with the product owner

These are the remaining decisions. The architecture should be flexible enough to accommodate them.

1. **Initial player/competition scope**
   - International players only?
   - International + franchise?
   - International + franchise + domestic?

2. **Gender coverage**
   - Men's and women's cricket from the beginning?
   - Men's first, women's later?

3. **Domestic cricket timing**
   - Include in the first release?
   - Add in a later phase?

4. **Automated auction meaning**
   - Automated timer/player progression, with real participants bidding?
   - Or simulated computer-controlled bidders as well?

5. **Room participation**
   - Account-based users only?
   - Guest participants joining through a room code?
   - Hybrid?

6. **Initial auction format**
   - Test-first, as discussed for the data prototype?
   - Or Test, ODI and T20I available from the first playable version?

7. **Auction rules**
   - Should hosts define all squad quotas and purse settings?
   - Are there default templates for common formats?

8. **Player images**
   - Use licensed images, user-provided images, or neutral placeholders initially?

---

## 19. Final product direction

Auction Arena should become a flexible, data-driven cricket auction platform where friends can create their own auction formats and player pools.

The strongest technical direction discussed so far is:

- A responsive Next.js application.
- Node.js + Socket.IO for the real-time auction.
- PostgreSQL + Prisma for application data.
- A separate Python data pipeline.
- Cricsheet as the main open ball-by-ball foundation where coverage exists.
- Historical data sources to include legends and older careers.
- A CricStats-inspired baseline-plus-incremental update model, with stricter identity resolution, provenance, validation, and licensing controls.
- Parquet/DuckDB for data processing and analysis.
- GitHub Actions for scheduled refreshes.
- No dependency on a paid cricket API.
- Immutable player snapshots for locked pools and historical auctions.

**The most important design principle:** Build a trustworthy canonical player catalogue and an authoritative auction engine. A large dataset is not useful if player identities are duplicated, statistics are double-counted, formats are mixed, or incomplete figures are presented as complete.

The immediate goal is not to collect every cricket statistic in existence. It is to establish a clean, extensible foundation that can grow into the all-time, multi-format player catalogue Auction Arena needs.
