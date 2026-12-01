# Auction Arena

Responsive web application for friends to run private, real-time cricket player auctions backed by a provenance-tracked PostgreSQL player catalogue.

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

# 2. Start Backend API + Socket.IO (:4001) and Next.js Frontend (:3000)
npm --workspace @auction-arena/server run dev
npm --workspace @auction-arena/web run dev
```

## Test Suites

```bash
npm run build:packages
npm run typecheck
npm run test:engine
npm run test:server
npm --workspace @auction-arena/web run build
python -m unittest discover -s data-pipeline/tests -p "test_*.py" -v
```
