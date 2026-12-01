# Auction Arena — Complete Project Documentation

> **Version:** 0.2.0  
> **Stack:** Next.js 15 (Turbopack) + React 19 + Tailwind CSS • Node.js + Express + Socket.IO • PostgreSQL 16 + Prisma • Python Data Pipeline (Cricsheet + Wikidata SPARQL + Wikipedia Infobox + Pandas/PyArrow)

---

## 1. Project Overview

**Auction Arena** is a responsive, full-stack web application enabling friends to run private, real-time cricket player auctions backed by a provenance-tracked player catalogue.

### Product Principles & Confirmed Scope
1. **Friends-first private rooms:** Hosts create private rooms and share a room code; friends join via **room-code guest access** (`guestToken`) as bidders (`PARTICIPANT`) or read-only spectators (`SPECTATOR`), with no mandatory account registration.
2. **Initial competition & gender scope:** **Men's International + Franchise** (`TEST`, `ODI`, `T20I`, `FRANCHISE_T20`), with schema support (`Sport`, `Format`, `Competition`, `GenderCategory`) kept extensible for women's cricket, domestic cricket, and future sports.
3. **Dual auction modes & instant host control:**
   - **Host-Controlled:** Host starts, pauses, resumes, settles lots, marks unsold, skips lots, or ends the auction early at any point (`END_AUCTION`).
   - **Automated:** Server runner settles expired lots automatically and optionally drives simulated AI bot teams (`Team.isBot`) under the exact same bid/budget/quota invariants as human participants.
4. **Full manual host configuration, criteria-based random pools, & presets:** Hosts configure starting purse, min/max squad sizes, primary-role minimums, bid increments (`FIXED` or `TIERED`), minimum reserve per empty slot, timer duration, anti-snipe rules, and **custom bid amounts** during live lots. Hosts can build customizable pools (`1–500` players, default `100`) using ranked presets, **Random (Matching Criteria)** filters (countries, career era years, minimum matches/runs/wickets, pace/spin & role counts), manual browsing, or natural-language filter preview.
5. **Unsold batch re-auction:** When a pool finishes its initial round and one or more teams are still short of `minSquadSize`, eligible unsold players are automatically re-auctioned once exclusively for teams below `minSquadSize`.
6. **Immutable auction snapshots:** Locking a pool copies player profile, primary role, base price, and format stats into `auction_player_snapshots` so future catalogue updates never alter active or historical auctions.
7. **Trustworthy, provenance-tracked data:** No paid cricket API dependency. Every statistic retains source provenance, licensing metadata (`ODC-BY-1.0` for Cricsheet, `CC0-1.0` for Wikidata, `CC-BY-SA-4.0` for Wikipedia), and honest completeness tracking (`COMPLETE`, `PARTIAL`, `UNAVAILABLE`). Neutral UI placeholders are used for player images initially.

---

## 2. System Architecture & Repository Layout

```mermaid
flowchart LR
    Web["apps/web\nNext.js 15 + Tailwind CSS"] <-->|REST + Socket.IO| Server["apps/server\nExpress + Socket.IO"]
    Web --> Shared["packages/shared\nZod Schemas + Types"]
    Server --> Shared
    Server --> Engine["packages/auction-engine\nRules, Presets, Results, NL Filter"]
    Server <-->|Prisma ORM| DB[(PostgreSQL 16)]
    Pipeline["data-pipeline (Python)\nCricsheet + Wikipedia ETL"] -->|psycopg / SQL| DB
    Pipeline -->|Columnar Export| Parquet["Parquet + Manifest"]
```

### Workspace Directory Structure

| Path | Purpose | Key Files |
|---|---|---|
| `apps/web/` | Responsive Next.js frontend (desktop & mobile) | [page.tsx](apps/web/src/app/page.tsx), [RoomWorkspace.tsx](apps/web/src/components/RoomWorkspace.tsx), [LiveAuctionRoom.tsx](apps/web/src/components/LiveAuctionRoom.tsx), [AuctionResultsView.tsx](apps/web/src/components/AuctionResultsView.tsx), [results/\[auctionId\]/page.tsx](apps/web/src/app/results/[auctionId]/page.tsx) |
| `apps/server/` | Express REST API, Socket.IO real-time server, & automated runner | [index.ts](apps/server/src/index.ts), [server.ts](apps/server/src/server.ts), [config.ts](apps/server/src/config.ts), [AuctionManager.ts](apps/server/src/auction/AuctionManager.ts), [PrismaAuctionStore.ts](apps/server/src/auction/PrismaAuctionStore.ts), [AutomatedRunner.ts](apps/server/src/auction/AutomatedRunner.ts), [CatalogueService.ts](apps/server/src/catalogue/CatalogueService.ts), [CatalogueSyncService.ts](apps/server/src/catalogue/CatalogueSyncService.ts) |
| `packages/shared/` | Shared Zod schemas, TypeScript contracts, socket events, & preset definitions | [index.ts](packages/shared/src/index.ts) |
| `packages/auction-engine/` | Pure deterministic business logic (rules, presets, results, NL translation) | [rules.ts](packages/auction-engine/src/rules.ts), [poolPresets.ts](packages/auction-engine/src/poolPresets.ts), [results.ts](packages/auction-engine/src/results.ts), [nlPoolFilter.ts](packages/auction-engine/src/nlPoolFilter.ts) |
| `data-pipeline/` | Python ETL, identity resolution, stats engine, validation, & Parquet export | [importer.py](data-pipeline/src/auction_pipeline/sources/cricsheet/importer.py), [downloader.py](data-pipeline/src/auction_pipeline/sources/cricsheet/downloader.py), [inference.py](data-pipeline/src/auction_pipeline/sources/cricsheet/inference.py), [wikidata_enricher.py](data-pipeline/src/auction_pipeline/sources/historical/wikidata_enricher.py), [wikipedia_infobox.py](data-pipeline/src/auction_pipeline/sources/historical/wikipedia_infobox.py), [aggregator.py](data-pipeline/src/auction_pipeline/statistics/aggregator.py), [postgres_loader.py](data-pipeline/src/auction_pipeline/db/postgres_loader.py), [historical_loader.py](data-pipeline/src/auction_pipeline/db/historical_loader.py), [quality_checks.py](data-pipeline/src/auction_pipeline/validation/quality_checks.py), [export_parquet.py](data-pipeline/src/auction_pipeline/jobs/export_parquet.py), [sync_catalogue.py](data-pipeline/src/auction_pipeline/jobs/sync_catalogue.py), [load_cricsheet.py](data-pipeline/src/auction_pipeline/jobs/load_cricsheet.py) |
| `prisma/` | Canonical PostgreSQL schema, initial SQL migration, & taxonomy seed | [schema.prisma](prisma/schema.prisma), [migration.sql](prisma/migrations/202611260001_init/migration.sql), [seed.ts](prisma/seed.ts) |
| `.github/workflows/` | Automated CI and scheduled data pipeline validation | [ci.yml](.github/workflows/ci.yml), [data-refresh.yml](.github/workflows/data-refresh.yml) |
| `docs/` | Product requirements, architecture, data dictionary, licensing, & rules specs | [product-requirements.md](docs/product-requirements.md), [architecture.md](docs/architecture.md), [data-dictionary.md](docs/data-dictionary.md), [data-sources-and-licensing.md](docs/data-sources-and-licensing.md), [auction-rules.md](docs/auction-rules.md) |

---

## 3. Database Schema (PostgreSQL + Prisma)

Defined in [prisma/schema.prisma](prisma/schema.prisma) and applied via [migration.sql](prisma/migrations/202611260001_init/migration.sql):

### Taxonomy & Multi-Sport Layer
- `sports` (`cricket`), `countries` (`IND`, `AUS`, `ENG`, etc.), `formats` (`TEST`, `ODI`, `T20I`, `FRANCHISE_T20`, `DOMESTIC_LA`, `DOMESTIC_FC`), `competitions`, `roles` (`BATTER`, `BOWLER`, `ALL_ROUNDER`, `WICKETKEEPER`).

### Canonical Player Identity & Provenance
- `players` (UUID PK, `canonicalName`, `displayName`, `dateOfBirth`, `countryId`, `genderCategory`, `primaryRoleId`, `secondaryTags`, `battingStyle`, `bowlingStyle`, `internationalStatus` [`ACTIVE | RETIRED | PARTIAL_RETIRED | UNKNOWN`], `playingStatusJson`, `roleReviewStatus`)
- `player_aliases` (normalized candidate matching via `normalizedAlias`)
- `player_external_ids` (unique `(sourceId, externalPlayerId)` mapping to `cricsheet_register` and `wikipedia_infobox`)
- `player_roles`, `player_images` (image rights tracked separately via `ImagePermissionStatus`)
- `data_sources`, `import_jobs`, `source_records` (raw file references + SHA-256 checksums), `identity_review_queue` (`PENDING`, `MERGED`, `SPLIT_NEW_PLAYER`, `REJECTED`)

### Format-Separated Statistics
- `player_stat_observations` (raw source observations with `baselineCutoffDate`, `statsJson`, `verificationStatus`)
- `player_stats` (canonical aggregates per `(playerId, formatId, competitionId)` with `careerTotalCompleteness`, `matchLevelCoverage`, `verificationStatus`, `calculationVersion`)
- `player_match_stats` (per-match batting, bowling, fielding JSON derived from Cricsheet ball-by-ball records)

### Pools, Snapshots & Live Auction Domain
- `player_pools`, `player_pool_players` (reusable saved pools)
- `auction_player_snapshots` (immutable frozen player data created when locking a pool)
- `users` (guest token persistence via `guestToken`), `rooms`, `room_members` (`HOST`, `CO_HOST`, `PARTICIPANT`, `SPECTATOR`)
- `auctions`, `auction_rules`, `teams` (`isBot`, `botConfigJson`, `remainingPurse`), `auction_players` (optimistic `version` field), `bids` (unique `(auctionPlayerId, clientRequestId)` idempotency), `sales`, `unsold_players`, `team_squads`, `auction_events` (monotonic `sequenceNumber` per auction for reconnect replay).

---

## 4. Data Pipeline & Catalogue Sync

### Sources & Licensing
- **Cricsheet (`ODC-BY-1.0`):** People Register (`people.csv`, `names.csv`) + ball-by-ball JSON archives (`tests_male_json.zip`, `odis_male_json.zip`, `t20s_male_json.zip`, `ipl_male_json.zip`).
- **Wikidata SPARQL (`CC0-1.0`):** Cross-referenced via ESPNcricinfo ID (`P2697`) in [wikidata_enricher.py](data-pipeline/src/auction_pipeline/sources/historical/wikidata_enricher.py) to enrich country (`P1532`), primary role (`P413`), date of birth (`P569`), active/retired status (`P570`), and English Wikipedia article titles.
- **English Wikipedia `Infobox cricketer` (`CC-BY-SA-4.0`):** Official MediaWiki API JSON (batched with rate-limit backoff) for bowling styles (Pace vs. Spin), historical baselines, and career year spans across Cricsheet-linked and classic legend profiles.

### Key Data Guardrails Implemented
- **No name-based primary keys:** Canonical players are resolved via Cricsheet registry IDs, Wikidata QIDs, or Wikipedia page IDs, and ambiguous alias matches are routed to `identity_review_queue` rather than auto-merged.
- **Career span & no double-counting:** `aggregate_career_stats` populates `careerStartDate` and `careerEndDate`, applies `CareerBaseline` totals up to `baselineCutoffDate`, and only adds Cricsheet `player_match_stats` with `match_date > baseline.cutoff_date`.
- **Cricket scoring accuracy:** Wides excluded from `balls_faced`, wides/no-balls excluded from legal `balls_bowled`, byes/leg-byes excluded from bowler `runs_conceded`, run-outs/retired dismissals excluded from bowler `wickets`, and non-striker ducks handled properly.
- **Safe `NULL`-competition upserts:** `CricsheetPostgresLoader.upsert_player_stat` updates existing `competitionId IS NULL` rows cleanly without creating duplicate PostgreSQL rows.
- **Quality & Parquet export:** `validate_contributions`, `detect_stat_conflicts`, and `export_parquet_snapshot` produce `player_stats.parquet` and `build_manifest.json`.

### Current Seeded & Synced Catalogue Snapshot
Verified in PostgreSQL (`localhost:5433`):
- **864** canonical players (**159** active/partial-retired, **350** retired legends) enriched across Cricsheet + Wikidata + Wikipedia
- Format-specific `player_stats` coverage: `TEST: 354`, `ODI: 376`, `T20I: 464`, `FRANCHISE_T20: 230` (`150` matches per Cricsheet format + Wikidata + Wikipedia Infobox profiles)

---

## 5. Auction Engine, Pool Presets & Real-Time Flow

### Server-Authoritative Real-Time Correctness & Multi-Window Sync
- **Serialized per-auction locks:** `AuctionManager.withAuctionLock` serializes concurrent bid and settlement mutations for the same `auctionId`.
- **Live room & auction broadcast:** Joining a room (`POST /api/rooms/join` / `room:join`) and launching an auction (`POST /api/auctions`) broadcast `room:state` and `auction:state` over Socket.IO so all connected windows/tabs stay in sync and enter the live stage together.
- **Complete participant attachment & team name deduplication:** `PrismaAuctionStore.createAuctionFromPool` automatically attaches every non-spectator room member as a bidding team and disambiguates colliding display names (`<Name> XI #2`).
- **Optimistic DB concurrency & idempotency:** `PrismaAuctionStore` guards `AuctionPlayer` updates with `version` and `status = 'ACTIVE'` inside `$transaction`, and deduplicates retries via `(auctionPlayerId, clientRequestId)`.
- **Bid validation invariants (`validateBid`):**
  1. Rejects `SPECTATOR` bids (`UNAUTHORIZED_ROLE`) and non-owner team bids.
  2. Requires `auction.status === 'LIVE'`, `lot.status === 'ACTIVE'`, and `nowUtc <= lotEndsAtUtc`.
  3. During **Unsold Re-Auction** lots (`isUnsoldReauction`), rejects bids from teams that already reached `minSquadSize` (`TEAM_MIN_SQUAD_ALREADY_MET`).
  4. Enforces `basePrice` opening bid and `FIXED` / `TIERED` increments (supporting both `- / +` steppers and custom bid amounts).
  5. Enforces `squadCount < maxSquadSize` and `remainingPurse - amount >= remainingMandatorySlots * minReservePerEmptySlot`.
  6. Enforces primary-role max quota and checks remaining open slots can still satisfy all unfulfilled primary-role minimums (`ROLE_QUOTA_MIN_IMPOSSIBLE`).
  7. Extends `lotEndsAtUtc` when bids arrive within `antiSnipeWindowSeconds`.
- **Host End Auction Anytime (`END_AUCTION`) & Unsold Re-Auction:**
  - Host can click **End Auction** from Lobby, Live, or Paused state to finalize results immediately.
  - When all Round 1 lots complete and one or more teams remain below `minSquadSize`, `activateUnsoldReauctionIfNeeded` automatically re-queues eligible `UNSOLD` players once exclusively for teams short of `minSquadSize`.
- **Reconnect sync:** Clients render countdowns from server `lotEndsAtUtc` (adjusted by `serverTimeUtc` clock offset) and replay missed `auction_events` via `auction:sync` or `GET /api/auctions/:auctionId/state?lastSequence=...`.

### Host Game Configuration, Criteria Filters & Pool Presets
Hosts can configure pools and game rules directly in [RoomWorkspace.tsx](apps/web/src/components/RoomWorkspace.tsx):
- **Pool Presets (`POOL_PRESET_DEFINITIONS`):**
  - *Best T20I Players* (`BEST_T20I`)
  - *Best Test Players* (`BEST_TEST`)
  - *Best ODI Players* (`BEST_ODI`)
  - *Best Franchise T20 (IPL)* (`BEST_FRANCHISE_T20`)
  - *All-Time Test Legends* (`ALL_TIME_TEST_LEGENDS`)
  - *Modern Active T20I Stars* (`MODERN_T20I_STARS`)
  - *Balanced All-Stars (Random)* (`BALANCED_ALL_STARS`)
  - *Custom* (`CUSTOM`)
- **Customizable Pool Size (`1–500`, default `100`):** Quick size buttons (`15`, `25`, `50`, `100`, `150`), freeform target count (`1–500`), explicit **Batters / Pace / Spin / All-Round / Keepers** counts, and `autoFillShortfall` top-up when narrow filters leave fewer candidates in a single role.
- **Random-by-Criteria Filters & Ranking Mode:** Toggle **Random (Matching Criteria)** (`BALANCED_RANDOM`) vs **Best / Top Ranked** (`TOP_PERFORMERS`), multi-select **Countries** (`IND`, `AUS`, `ENG`, `PAK`, `SA`, `NZ`, `WI`, `SL`, `BAN`, `AFG`), filter by **Era / Career Years** (`eraStartYear`, `eraEndYear`, quick decade presets), **Player Status** (`All`, `Active Only`, `Retired Legends Only`), and **Minimum Career Stats** (`minMatches`, `minRuns`, `minWickets`).
- **Guardrailed NL Filter Preview:** `translateNaturalLanguagePoolPrompt` parses natural-language requests into structured DB filters (`formatCode`, `roleCounts`, `countryCodes`) without fabricating players or stats.

### Post-Auction Summaries, Rankings & Awards
Implemented in [results.ts](packages/auction-engine/src/results.ts) and [AuctionResultsView.tsx](apps/web/src/components/AuctionResultsView.tsx):
- Final squads per team, remaining purse, total spent, primary-role distribution, and explicit quota compliance checks.
- Transparent, configurable `ScoringWeightsSchema` (`battingRunWeight`, `bowlingWicketWeight`, `quotaComplianceBonus`, `balanceBonusPerRole`, `purseEfficiencyWeight`) with a live **"Tune Scoring Weights"** UI and explicit `methodologyNote`.
- Awards: **Top Signing**, **Best Bargain**, **Strongest Batting Lineup**, and **Best Bowling Attack**.
- Shareable summary page at `/results/[auctionId]`.

---

## 6. REST API & Socket.IO Contract Summary

### REST Endpoints ([apps/server/src/server.ts](apps/server/src/server.ts))
- `GET /health` — Server health and active storage mode (`postgresql` or `in-memory`).
- `POST /api/rooms` — Create a private room and issue Host guest session.
- `POST /api/rooms/join` — Join via room code as `PARTICIPANT` or `SPECTATOR` (broadcasts `room:state`).
- `GET /api/rooms/:roomCode` — Fetch room members and room auctions.
- `GET /api/players` — Search catalogue (`query`, `formatCode`, `primaryRole`, `countryCode`, `internationalStatus`, `minMatches`, `minRuns`, `minWickets`, `eraStartYear`, `eraEndYear`, `limit` up to `500`).
- `GET /api/pools`, `POST /api/pools`, `POST /api/pools/generate`, `POST /api/pools/nl-preview` — List, manually save, automatically generate/rank (`targetPoolSize` `1–500`, `autoFillShortfall`, country/era/stat filters), and NL-preview player pools.
- `POST /api/auctions` — Create auction, configure rules & teams (auto-attaching all non-spectator room members), lock `AuctionPlayerSnapshot` rows, and broadcast `auction:state` + `room:state`.
- `GET /api/auctions/:auctionId/state` — Fetch authoritative snapshot + missed events since `lastSequence`.
- `POST /api/auctions/:auctionId/control` — Host actions (`START`, `PAUSE`, `RESUME`, `SETTLE_LOT`, `MARK_UNSOLD`, `SKIP_LOT`, `END_AUCTION`).
- `GET /api/auctions/:auctionId/results` & `POST /api/auctions/:auctionId/results` — Compute team summaries, rankings, and awards (with optional custom weights).
- `GET /api/admin/identity-reviews` & `POST /api/admin/identity-reviews/:reviewId/resolve` — Inspect and resolve ambiguous player matches (`MERGED`, `SPLIT_NEW_PLAYER`, `REJECTED`).
- `GET /api/admin/catalogue-stats` & `POST /api/admin/catalogue-sync` — View catalogue coverage and trigger on-demand Cricsheet + Wikidata + Wikipedia sync.

### Socket.IO Events
- **Client → Server:** `room:join`, `auction:sync`, `bid:place`
- **Server → Client:** `room:state`, `auction:state`, `auction:bid_accepted`, `auction:bid_rejected`, `auction:lot_started`, `auction:lot_sold`, `auction:lot_unsold`, `auction:paused`, `auction:resumed`, `auction:completed`

---

## 7. Local Setup, Running & Testing

### Environment & Services
- **PostgreSQL 16 (Docker Compose):** Runs on host port `5433` via [docker-compose.yml](docker-compose.yml) (chosen to avoid colliding with `5432`).
- **Environment files:**
  - Root [.env](.env) (see [.env.example](.env.example)): `DATABASE_URL` (`localhost:5433`), `PORT=4001`, `CORS_ORIGIN=http://localhost:3000`.
  - Frontend [apps/web/.env.local](apps/web/.env.local): `NEXT_PUBLIC_API_URL=http://localhost:4001`, `NEXT_PUBLIC_SOCKET_URL=http://localhost:4001`.

### Setup & Run Commands
```bash
# 1. Start PostgreSQL
docker compose up -d --wait

# 2. Install Node dependencies, generate Prisma client, migrate & seed
npm install
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed

# 3. (Optional) Sync real Cricsheet matches + Wikidata + Wikipedia profiles into PostgreSQL
pip install "psycopg[binary]>=3.2.0" pandas pyarrow
python -u data-pipeline/src/auction_pipeline/jobs/sync_catalogue.py --max-matches-per-format 150 --enrich-limit 300 --dsn postgresql://postgres:postgres@localhost:5433/auction_arena
# Add --use-cached if Cricsheet archives are already downloaded in data-pipeline/raw/cricsheet/

# 4. Run backend (:4001) and frontend (:3000)
npm --workspace @auction-arena/server run dev
npm --workspace @auction-arena/web run dev
```

### Verification Commands & Coverage
- `npm run build:packages` — Compiles `@auction-arena/shared` and `@auction-arena/auction-engine`.
- `npm run typecheck` — Typechecks `shared`, `auction-engine`, and `server`.
- `npm run test:engine` — Runs **12** unit tests across `engine.test.ts`, `nlPoolFilter.test.ts`, `poolPresets.test.ts`, and `results.test.ts`.
- `npm run test:server` — Runs **10** tests across `server.test.ts`, `prisma-store.test.ts`, `automated-runner.test.ts`, `catalogue-sync.test.ts`, and `results.test.ts` (including live PostgreSQL E2E tests when `DATABASE_URL` is set).
- `npm --workspace @auction-arena/web run typecheck && npm --workspace @auction-arena/web run build` — Typechecks and builds Next.js routes `/` and `/results/[auctionId]`.
- `python -m unittest discover -s data-pipeline/tests -p "test_*.py" -v` — Runs **11** Python tests across `test_cricsheet_poc.py`, `test_postgres_loader.py`, `test_quality_and_parquet.py`, and `test_historical_and_inference.py`.

---

## 8. Free Cloud Deployment Architecture

- **PostgreSQL Database (Neon / Supabase Free Tier):** Apply migrations (`npm run prisma:migrate`), run `npm run prisma:seed`, and run `sync_catalogue.py --use-cached ... --dsn "<CLOUD_DATABASE_URL>"` once from your machine.
- **Backend API & Socket.IO (Render Free Web Service):** Root directory `.`, build command `npm install && npm run prisma:generate && npm run build:packages && npm --workspace @auction-arena/server run build`, start command `node apps/server/dist/src/index.js`, with `DATABASE_URL`, `PORT`, and `CORS_ORIGIN` configured.
- **Frontend Web App (Vercel Free Hobby Tier):** Root directory `.`, build command `npm run build:packages && npm --workspace @auction-arena/web run build`, output directory `apps/web/.next`, with `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_SOCKET_URL` pointing to the backend URL.
