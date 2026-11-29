# RutaSM

[![CI](https://github.com/BlueDamons/RutasSM-PROJECT/actions/workflows/ci.yml/badge.svg)](https://github.com/BlueDamons/RutasSM-PROJECT/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-gold.svg)](LICENSE)

**Pedestrian navigation prototype for the UNMSM University City campus (Lima, Peru).**

RutaSM helps students, applicants and visitors find campus places and plan walking routes. The current repository contains a static browser client, a FastAPI backend, a Supabase PostgreSQL/PostGIS data layer, an offline snapshot fallback, and a Supabase-authenticated admin panel.

> **Status:** research prototype. The current seed contains 48 places derived from the original 37 POIs plus informal places and faculty decanatos. New locations are approximate until verified in the field. Charter targets such as 54 buildings, 600 POIs, sub-2-second routing, and WCAG 2.1 AA are goals, not claims of surveyed accuracy.

The application UI and place names remain in Spanish because the end users are the UNMSM community. Repository documentation and code comments are in English.

## What the current stack includes

- **FastAPI backend** with OpenAPI docs at `/docs` and health/config endpoints.
- **Supabase PostgreSQL/PostGIS** storage for categories, places, aliases, graph nodes/edges, closures, reports, analytics events and admin users.
- **SQL search** with accent folding, category filtering, aliases, and exact-match-first ranking.
- **Python routing engine** using A* with an admissible straight-line heuristic, Dijkstra reference tests, and exact Held–Karp ordering for up to six intermediate stops.
- **Static browser client** served separately from the API. It calls the API first and falls back to the checked-in offline snapshot when the API is unavailable.
- **Supabase Auth admin panel** at `/admin` for places, aliases, categories, closures and place photo URLs.

## Quick start

### 1. Configure environment variables

```bash
cp .env.example .env
# Fill in the placeholder values in .env
```

`.env.example` lists every supported variable name with empty values: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWKS_URL`, `DATABASE_URL`, `ADMIN_USER_IDS`, `SUPABASE_STORAGE_BUCKET`. Never commit real credentials. The browser receives only public bootstrap values from `GET /api/config`; secret keys and database passwords stay on the backend.

### 2. Install Python dependencies

```bash
pip install -r requirements-dev.txt
```

### 3. Apply migrations and seed data

```bash
python -m alembic upgrade head
python -m backend.seed
```

The seed is additive: it inserts missing catalogue/alias/graph rows and does not overwrite existing rows, so admin edits are preserved.

### 4. Run the API

```bash
python -m uvicorn backend.app:app --port 8001
```

- OpenAPI docs: <http://127.0.0.1:8001/docs>
- Admin panel: <http://127.0.0.1:8001/admin>
- Health: <http://127.0.0.1:8001/api/health>

### 5. Run the static frontend

In a separate terminal:

```bash
python -m http.server 8000
```

Open <http://127.0.0.1:8000>. The frontend defaults to `window.RUTASM_API_BASE = "http://127.0.0.1:8001"` when no override is set. If the API is unavailable, the client falls back to the offline snapshot in `assets/campus-snapshot.js`.

## API examples

### Public catalogue and routing (`tubos`)

Search for the informal place alias `tubos`:

```bash
curl "http://127.0.0.1:8001/api/places?q=tubos"
```

Get place detail:

```bash
curl "http://127.0.0.1:8001/api/places/tubos"
```

Compute a route:

```bash
curl -X POST "http://127.0.0.1:8001/api/routes" \
  -H "Content-Type: application/json" \
  -d '{"from":"g1","to":"tubos","mode":"fast","profile":"standard","via":[],"closures":[]}'
```

The route endpoint accepts optional `via` stops and request-scoped `closures`. Request closures are what-if inputs and are never persisted to the database.

### Local admin auth flow

1. Create or identify a Supabase Auth user in your Supabase project.
2. Obtain an access token through Supabase Auth (for local/manual testing, the password grant can be used against your project's Auth endpoint with the publishable key). Do not store tokens in browser storage; the admin UI keeps the token in memory only.
3. Call a protected admin endpoint with `Authorization: Bearer <access-token>`.

Example:

```bash
curl "http://127.0.0.1:8001/api/admin/places" \
  -H "Authorization: Bearer <SUPABASE_ACCESS_TOKEN>"
```

Admin authorization requires a verified Supabase JWT whose `sub` is in `ADMIN_USER_IDS` or an active `admin_users` row. If both allowlist sources are empty, the first authenticated user is provisioned as the initial admin (trust-on-first-use). This bootstrap behavior is intended for controlled local/setup use; configure `ADMIN_USER_IDS` for shared environments.

## Architecture

```mermaid
flowchart LR
    Browser[Browser client\nindex.html + assets/*] -->|GET /api/config, /api/places, POST /api/routes| API[FastAPI\nbackend/app.py]
    Browser -->|offline fallback| Snapshot[assets/campus-snapshot.js]
    Browser -->|Supabase Auth session token| AdminUI[/admin\nadmin/index.html + admin/app.js/]
    AdminUI -->|Bearer JWT| API
    API -->|SQLAlchemy| DB[(Supabase PostgreSQL + PostGIS)]
    API -->|JWT verification via JWKS| Auth[Supabase Auth]
    AdminUI -->|authenticated upload| Storage[Supabase Storage]
    API -->|public config only| Browser
```

The backend reads the graph from SQL on public routing calls so admin edits and authoritative closures take effect immediately. The browser keeps the same response shapes when using the offline snapshot.

## Repository layout

| Path | Responsibility |
| --- | --- |
| `backend/` | FastAPI app, config, DB session, models, schemas, routers, services, seed, snapshot export |
| `migrations/` | Alembic migrations, including PostGIS/catalogue bootstrap |
| `assets/` | Browser client, API client, offline snapshot, router/data modules, styles |
| `admin/` | Supabase-authenticated admin UI served by FastAPI |
| `tests/` | Node tests for browser router and API client fallback behavior |
| `backend/tests/` | Python tests for config, models, seed, search, router, snapshot, API/auth |
| `docs/` | Architecture, cartography, testing, roadmap, and historical product design notes |

## Data and scope notes

- **Seed size:** 48 places, 59 aliases, 4 categories, 91 graph nodes, 101 graph edges (derived from `backend/data/campus_seed.json`).
- **Provenance:** original 37 POIs plus informal places and faculty decanatos. New locations are approximate until verified.
- **Additive seed:** `python -m backend.seed` does not overwrite existing rows.
- **Snapshot:** regenerate `assets/campus-snapshot.js` after graph/catalogue edits that should be available offline with `python -m backend.export_snapshot`.
- **Photos:** configure `SUPABASE_STORAGE_BUCKET` and create the bucket in Supabase Storage with an authenticated upload policy for admin users. The admin UI uploads the file and stores the resulting URL in the place record.
- **Privacy:** public routes do not require accounts. Analytics/report records are anonymous and should not include personal data.

## Testing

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

See [docs/testing.md](docs/testing.md) for the current automated suite and manual browser checks.

## Documentation

- [Architecture](docs/architecture.md)
- [Cartography and data quality](docs/cartography.md)
- [Testing and verification](docs/testing.md)
- [Roadmap](docs/roadmap.md)
- [Product design history](docs/product-design.md)

## License

Released under the [MIT License](LICENSE). Map/data providers retain their own terms.
