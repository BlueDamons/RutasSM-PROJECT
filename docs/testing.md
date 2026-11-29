# Testing and verification

## Automated commands

Run from the repository root:

```bash
python -m pytest backend/tests -v
node --check assets/data.js
node --check assets/router.js
node --check assets/app.js
node --check assets/api.js
node --check assets/campus-snapshot.js
node --check admin/app.js
node --check scripts/export_dataset.mjs
node --test tests/router.test.js
node --test tests/api.test.js
```

CI runs these commands on push and pull request through `.github/workflows/ci.yml`. Python dependencies are installed from `requirements-dev.txt`.

## Current automated coverage

### Python (`backend/tests`)

The Python suite covers:

- Configuration and environment loading behavior.
- SQLAlchemy models and schema constraints.
- Additive seed behavior.
- SQL-backed search, accent folding, aliases, category filtering and ranking.
- A* routing, Dijkstra reference agreement, closures, accessibility constraints, multi-stop ordering, and Spanish step generation.
- Snapshot export shape and determinism.
- FastAPI endpoints, auth/JWKS verification behavior, admin allowlist/trust-on-first-use behavior, and admin CRUD/report flows.

### Node (`tests/*.test.js`)

- `tests/router.test.js` validates the browser routing engine, graph invariants, A*/Dijkstra optimality comparisons, accessibility/closure constraints, turn-by-turn output, multi-stop ordering, and search/map-matching helpers.
- `tests/api.test.js` validates the browser API client contract, including live API calls, timeout/fallback behavior, HTTP error handling, and offline snapshot routing/search behavior.

## Manual browser check

Automated browser E2E is not included in CI. Before release or demo, run a manual check:

1. Copy `.env.example` to `.env` and fill local development values.
2. Run `python -m alembic upgrade head` and `python -m backend.seed`.
3. Start the API: `python -m uvicorn backend.app:app --port 8001`.
4. Start the static app: `python -m http.server 8000`.
5. Open <http://127.0.0.1:8000> and verify search, place detail, route comparison, multi-stop routing, closure what-if behavior, and shareable URL behavior.
6. Stop the API and confirm the UI reports offline snapshot fallback while search/route still work for seeded places.
7. Open <http://127.0.0.1:8001/admin>, sign in through Supabase Auth, and verify admin CRUD flows only with an authorized account.

## Historical verification

`docs/verification-report.txt` preserves an earlier exhaustive verification report for the original Leaflet prototype. It is historical evidence, not a guarantee for the current FastAPI/Supabase stack or for future data edits. Current claims should be backed by the commands and suites listed above.