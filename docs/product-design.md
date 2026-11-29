# Product design history

> **Status: historical prototype design note.** This document describes the earlier static Leaflet prototype direction. It is preserved for context, but it is **not** the current system design. For the implemented stack, see [Architecture](architecture.md).

## Original intent (historical)

Turn an early map demo into a professional, genuinely useful pedestrian-navigation prototype for the UNMSM community while keeping the repository easy to run and review.

## Historical goals

- A first-time user reaches a route in a few taps on a phone.
- Route criteria and mobility constraints are explicit and mathematically correct.
- The interface explains data uncertainty instead of hiding it.
- The routing engine is independently testable.
- Repository documentation is professional, current and in English.

## Historical non-goals

The original prototype intentionally deferred native apps, PostGIS/FastAPI backend, admin panel, QR indoor positioning, downloadable offline tiles, and server analytics.

## Why this document is superseded

The repository has since moved beyond that prototype boundary. The current implementation includes:

- FastAPI backend and OpenAPI docs.
- Supabase PostgreSQL/PostGIS-backed catalogue and graph data.
- SQL search and Python routing services.
- Offline snapshot fallback in the browser client.
- Supabase-authenticated admin panel.

Those changes mean several former “non-goals” are now implemented in prototype form. Use the current docs for operational and architectural truth:

- [README](../README.md)
- [Architecture](architecture.md)
- [Cartography and data quality](cartography.md)
- [Testing and verification](testing.md)
- [Roadmap](roadmap.md)