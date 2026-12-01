# Auction Arena — System Architecture

> **Status:** Foundation / Draft v1  
> **Guiding Principle:** Understandable, maintainable modular monolith for the web application + separate Python data pipeline, avoiding premature microservices, queues, or paid API dependencies.

---

## 1. High-Level System Overview

Auction Arena consists of two primary subsystems sharing a canonical PostgreSQL database:

1. **Web Application & Real-Time Auction Server (TypeScript / Node.js)**
   - **Frontend (`apps/web`):** Next.js + React + Tailwind CSS responsive web app for desktop and mobile.
   - **Backend (`apps/server`):** Node.js REST/RPC API + Socket.IO real-time server.
   - **Shared Packages (`packages/shared`, `packages/auction-engine`):** Shared TypeScript types, Zod schemas, socket event contracts, and pure deterministic auction rule/validation logic.
   - **Database Layer (`prisma/`):** PostgreSQL accessed via Prisma ORM.

2. **Data Ingestion & Verification Pipeline (Python)**
   - **Pipeline (`data-pipeline/`):** Source adapters (starting with Cricsheet), identity resolution, deterministic stats computation, quality/completeness checks, and Parquet/DuckDB analytical staging before controlled loads into PostgreSQL.
   - **Automation (`.github/workflows/`):** Scheduled and on-demand validation/refresh workflows (enabled after manual validation stabilizes).

---

## 2. Technology Stack

| Layer | Choice | Rationale |
|---|---|---|
| Frontend | Next.js + React + Tailwind CSS | Fast, responsive desktop/mobile UI; deployable to Vercel |
| Backend API & Real-time | Node.js (TypeScript) + Socket.IO | Persistent WebSocket support for authoritative live rooms |
| Shared Validation | TypeScript + Zod | Consistent request/socket validation across client and server |
| Database & ORM | PostgreSQL + Prisma | Relational integrity, atomic transactions for bids, clear migrations |
| Data Pipeline | Python 3.13+, Polars/Pandas, DuckDB, Parquet | Reproducible ETL, columnar intermediate artifacts, strong testability |
| CI / Scheduled Refresh | GitHub Actions | Automated tests and scheduled data checks |
| Hosting | Vercel (frontend) + Persistent Node host (backend) | Socket.IO requires long-lived processes, not serverless functions |

---

## 3. Monorepo Layout

```text
auction-arena/
├── apps/
│   ├── web/                  # Next.js responsive UI
│   └── server/               # Node.js API + Socket.IO authoritative server
├── packages/
│   ├── shared/               # Shared types, validation schemas, event contracts
│   └── auction-engine/       # Pure, testable auction rule & validation engine
├── data-pipeline/
│   ├── src/
│   │   ├── sources/          # Source-specific adapters (cricsheet, historical, reference)
│   │   ├── identity/         # Canonical ID matching, alias normalization, review queue
│   │   ├── statistics/       # Deterministic batting/bowling/fielding calculators
│   │   ├── validation/       # Anomaly detection, completeness & conflict checks
│   │   └── jobs/             # Orchestrated CLI import & export jobs
│   └── tests/                # Unit & fixture-based pipeline tests
├── prisma/
│   ├── schema.prisma         # Canonical PostgreSQL schema
│   └── migrations/
├── docs/                     # PRD, architecture, data dictionary, licensing
└── .github/workflows/        # CI and scheduled data refresh pipelines
```

---

## 4. Data Pipeline Architecture

```text
[External Sources]
  - Cricsheet JSON / People Register (ODC-BY 1.0)
  - Future permitted historical baselines & metadata
         |
         v
[1. Ingestion Layer]
  - Source-specific idempotent adapters
  - Store raw payloads / checksums / retrieval timestamps
  - Record import_jobs & source_records
         |
         v
[2. Identity Resolution Layer]
  - Match via trusted external IDs first (e.g., Cricsheet register)
  - Normalize aliases; corroborate with DOB, country, career span
  - Route ambiguous matches to manual review queue (never auto-merge on name alone)
         |
         v
[3. Statistics Engine]
  - Deterministic, versioned calculation functions
  - Baseline + non-overlapping post-cutoff incremental match delta
  - Strict separation by format (Test/ODI/T20I/Franchise/Domestic) & competition
         |
         v
[4. Validation & Quality Control]
  - Cross-source conflict detection (preserve stat_observations, flag conflicts)
  - Separate completeness tracking: career totals vs. match-level coverage
  - Range/duplicate/anomaly checks
         |
         v
[5. Canonical PostgreSQL Catalogue]
  - players, player_aliases, player_external_ids, player_stats, player_images
```

---

## 5. Real-Time Auction Architecture & Correctness

### 5.1 Server-Authoritative State
The Node.js backend is the sole authority for:
- Current player on the block and lot order.
- Highest bid amount and highest bidding team.
- Authoritative server deadline timestamp (`lotEndsAtUtc`).
- Team purse remaining, squad count, and primary-role quota compliance.
- Sold / unsold transitions and event sequencing.

Clients compute countdown displays from `lotEndsAtUtc` and server clock offset; clients never decide bid validity or sale completion.

### 5.2 Atomic & Idempotent Bid Processing
1. Client sends a `bid:place` request with `(auctionId, auctionPlayerId, amount, clientRequestId)`.
2. Server verifies room membership, participant bidding authorization, and non-spectator status.
3. Bid validation and write execute inside a serialized per-auction lock + PostgreSQL transaction (`SELECT ... FOR UPDATE` or optimistic version check on auction lot state):
   - Check `clientRequestId` for idempotency.
   - Confirm lot is `ACTIVE` and server time `<= lotEndsAtUtc`.
   - Validate `amount` against base price / minimum increment over current highest bid.
   - Run `auction-engine` validation: sufficient purse, minimum reserve kept for remaining mandatory squad slots, max squad size not exceeded, primary-role quota not breached.
   - Commit `bids` row, update lot highest bid, and apply anti-snipe timer extension if configured.
   - Persist an `auction_events` record with monotonic `sequence_number`.
4. Only **after** the DB transaction commits does Socket.IO broadcast `auction:bid_accepted` to the room.

### 5.3 Reconnection & Fault Tolerance
- Every state mutation emits a sequentially numbered `auction_events` entry.
- On socket reconnect, the client fetches `GET /auctions/:id/state` (or emits `auction:sync` with `lastSequence`) to receive the authoritative snapshot and any missed events.
- Timers are persisted as UTC deadlines in PostgreSQL so a server restart can recover active lots cleanly.

### 5.4 Multi-Sport Extensibility Boundary
- `sports` table and `sportCode` parameterize formats, positions/roles, and rule presets.
- `auction-engine` evaluates generic constraints (`purse`, `minSquadSize`, `maxSquadSize`, `roleQuotas`, `minReservePerRemainingSlot`, `bidIncrementRules`) against player role IDs and snapshot metadata, keeping cricket-specific display stats inside structured JSON/format tables.

---

## 6. Phased Task Dependencies

1. **Foundation (Current):** Docs, Prisma schema proposal, monorepo skeleton, Cricsheet PoC importer + tests.
2. **Backend & Shared Engine:** `packages/shared` schemas, `packages/auction-engine` unit-tested rule validator, `apps/server` Express/Fastify + Socket.IO + Prisma setup.
3. **Catalogue & Pool Services:** Apply Prisma migrations, load verified player seed + Cricsheet PoC stats, implement player search API and manual/automatic pool generator + snapshot locking.
4. **Frontend Core:** Next.js room creation/joining, auction setup, pool builder UI, live auction room UI with reconnect sync.
5. **Results & Hardening:** Post-auction summaries, transparent team ratings/awards, end-to-end integration tests, deployment configuration.
