# Auction Arena Data Pipeline (`data-pipeline`)

Python ETL, identity resolution, deterministic statistics engine, and data quality checks.

## Structure
- `src/sources/cricsheet/` — Cricsheet People Register & match JSON PoC importer (ODC-BY 1.0)
- `src/identity/` — Name normalization & candidate identity resolution helpers
- `src/statistics/` — Deterministic batting/bowling/fielding stats & baseline+delta merger
- `src/validation/` — Quality & completeness checks (to expand in Phase 2)
- `tests/` — Fixture-based unit tests

## Running Tests (from repo root)
```bash
python -m unittest discover -s data-pipeline/tests -p "test_*.py" -v
```
