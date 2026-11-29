# Architecture

## Overview

RutaSM v2 is a split-stack prototype:

- **Browser client** (`index.html`, `assets/*`) for directory search, place sheets, route comparison, simulated navigation, and offline fallback.
- **FastAPI backend** (`backend/*`) for public catalogue/routing/report endpoints and admin CRUD.
- **Supabase PostgreSQL/PostGIS** for persistent catalogue, graph, closures, reports, analytics and admin allowlist data.
- **Supabase Auth/Storage** for admin authentication and optional place photo uploads.

```mermaid
flowchart TD
    subgraph Browser
        UI[index.html + assets/app.js]
        APIClient[assets/api.js]
        RouterJS[assets/router.js]
        Snapshot[assets/campus-snapshot.js]
        AdminUI[admin/index.html + admin/app.js]
    end

    subgraph Backend
        FastAPI[FastAPI app\nbackend/app.py]
        Routers[Routers\nplaces/routes/reports/admin]
        Services[Services\nsearch/router]
        DBLayer[SQLAlchemy + Alembic]
    end

    subgraph Supabase
        PG[(PostgreSQL + PostGIS)]
        Auth[Supabase Auth / JWKS]
        Storage[Supabase Storage]
    end

    UI --> APIClient
    APIClient -->|live API| FastAPI
    APIClient -->|offline fallback| Snapshot
    Snapshot --> RouterJS
    UI --> RouterJS
    AdminUI -->|GET /api/config| FastAPI
    AdminUI -->|Bearer JWT admin requests| FastAPI
    AdminUI -->|authenticated upload| Storage
    FastAPI --> Routers
    Routers --> Services
    Routers --> DBLayer
    Services --> DBLayer
    DBLayer --> PG
    FastAPI -->|verify JWT| Auth
```

## Backend

### Application entrypoint

`backend/app.py` creates the FastAPI app, enables CORS, mounts routers, serves OpenAPI at `/docs`, and serves the admin UI at `/admin` and `/admin/app.js`.

### Configuration

`backend/config.py` reads environment variables and can load a local `.env` file outside pytest. Supported variables are listed in `.env.example`. `GET /api/config` exposes only public browser bootstrap values (`supabase_url`, `publishable_key`, `storage_bucket`).

### Data model

`backend/models.py` defines SQLAlchemy models for categories, places, aliases, graph nodes/edges, closures, reports, analytics events and admin users. Alembic migrations own the PostGIS-aware schema.

### Public API

- `GET /api/health` - service/database health.
- `GET /api/config` - public browser bootstrap config.
- `GET /api/categories` - category tree with active place counts.
- `GET /api/places?q=&category=&limit=` - SQL search over names, buildings and aliases.
- `GET /api/places/{place_id}` - place detail with aliases and approximation notice.
- `GET /api/recent` - anonymous recent/popular searches.
- `POST /api/routes` - route computation with mode/profile/via/closures.
- `POST /api/reports` - anonymous issue report.

### Admin API

`/api/admin/*` endpoints require a verified Supabase bearer token. `backend/auth.py` validates JWT signature/audience/expiry through JWKS, then enforces an allowlist from `ADMIN_USER_IDS` or active `AdminUser` rows. If both are empty, it provisions the first authenticated user as admin (trust-on-first-use).

Admin CRUD covers places, aliases, categories, closures and report status updates. Place create/update keeps the graph routable by creating/updating a node and access edge when coordinates are available.

## Routing

`backend/services/router.py` is the authoritative routing engine for live API requests. It loads the graph from SQL on every public call so admin edits and active authoritative closures take effect immediately. It implements:

- A* for optimal path search with an admissible straight-line heuristic.
- Dijkstra as a zero-heuristic reference used by tests.
- Cost model: time-based modes use `distance_m / speed + 20s` for stairs; `short` uses metres. `accessible` and reduced-mobility/wheelchair profiles exclude stairs.
- Exact Held–Karp ordering for up to six intermediate stops.
- Spanish turn-by-turn instructions.

`assets/router.js` mirrors the routing behavior for browser/offline use. `assets/api.js` tries the FastAPI endpoint first with a short timeout, then falls back to `assets/campus-snapshot.js` when the API cannot answer.

## Search

`backend/services/search.py` performs SQL candidate selection with accent folding and `LIKE` matching, then ranks exact normalized matches before partial matches, verified before unverified, and name as a final tie-breaker.

## Offline snapshot

`backend/export_snapshot.py` writes `assets/campus-snapshot.js` as an ES module containing places, aliases, categories, nodes and edges in the same shapes the browser client expects. Regenerate it after catalogue or graph edits that should be available offline.

## Privacy and security boundaries

- No secret keys or database passwords are exposed to the browser.
- `/api/config` returns only public Supabase bootstrap values.
- Admin tokens are verified server-side; the admin UI keeps access tokens in memory only.
- Public report submission accepts no personal fields.
- Request-scoped route closures are not persisted; authoritative closures are managed through admin endpoints.