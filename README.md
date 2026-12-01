# Auction Arena

Responsive web application for friends to run private, real-time cricket player auctions backed by a provenance-tracked PostgreSQL player catalogue (`864+` players synced from Cricsheet, Wikidata SPARQL, and English Wikipedia).

## Highlights
- **Private Rooms & Real-Time Bidding:** Invite friends with a room code, live Socket.IO room & lot sync, custom bid inputs + `- / +` steppers, anti-snipe extensions, AI bot mode, and host **End Auction** control anytime.
- **Customizable Random-by-Criteria Pools (`1–500` players, default `100`):** Filter by format (`TEST`, `ODI`, `T20I`, `FRANCHISE_T20`), countries, career era years, minimum matches/runs/wickets, pace vs. spin bowlers, and role counts — plus manual pool curation and NL filter preview.
- **Unsold Batch Re-Auction & Transparent Results:** Unsold players automatically re-enter once exclusively for teams below `minSquadSize`, followed by tunable team scores, awards, and printable summaries at `/results/[auctionId]`.

## Documentation
- **Complete Project Guide:** [PROJECT_DOCUMENTATION.md](PROJECT_DOCUMENTATION.md)
- **Specs & Architecture:** [Product Requirements](docs/product-requirements.md) • [Architecture](docs/architecture.md) • [Data Dictionary](docs/data-dictionary.md) • [Data Sources & Licensing](docs/data-sources-and-licensing.md) • [Auction Rules](docs/auction-rules.md)

## Quick Start

```bash
# 1. Start PostgreSQL (port 5433) and apply migrations + seed
docker compose up -d --wait
npm install
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed

# 2. (Optional) Sync real players from Cricsheet + Wikidata + Wikipedia
python -u data-pipeline/src/auction_pipeline/jobs/sync_catalogue.py --max-matches-per-format 150 --enrich-limit 300 --dsn postgresql://postgres:postgres@localhost:5433/auction_arena

# 3. Start Backend API + Socket.IO (:4001) and Next.js Frontend (:3000)
npm --workspace @auction-arena/server run dev
npm --workspace @auction-arena/web run dev
```

## Test Suites

```bash
npm run build:packages
npm run typecheck
npm run test:engine
npm run test:server
npm --workspace @auction-arena/web run typecheck
npm --workspace @auction-arena/web run build
python -m unittest discover -s data-pipeline/tests -p "test_*.py" -v
```
