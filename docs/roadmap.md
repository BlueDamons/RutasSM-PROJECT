# Roadmap

## Current status

The repository currently delivers a research prototype with:

- Supabase PostgreSQL/PostGIS-backed catalogue and graph storage.
- FastAPI public API and OpenAPI docs.
- SQL search over places, buildings and aliases.
- Python A* routing, Dijkstra reference tests, and exact Held–Karp multi-stop ordering.
- Static browser client with live API use and offline snapshot fallback.
- Supabase-authenticated admin panel for catalogue, aliases, closures and photo URL management.
- CI running Python tests, JS syntax checks, and Node frontend tests.

## Known limitations

1. **Approximate data.** The seed has 48 places derived from the original 37 POIs plus informal places and faculty decanatos; new locations are approximate until verified.
2. **Not surveyed cartography.** Connectors, building entrances, accessibility surfaces, ramps, slopes and gate operations are not fully field-validated.
3. **No indoor navigation.** There is no floor-plan routing, QR positioning, or room-level guidance.
4. **No production operations layer.** There is no full moderation workflow, audit trail UI, monitoring dashboard, or formal backup/restore runbook in this repo.
5. **Offline snapshot is partial resilience.** It supports read/search/route fallback for seeded data; it is not a full offline map/tile package or sync system.
6. **Accessibility is not certified.** The UI and routing include accessibility-minded features, but WCAG 2.1 AA compliance is a target to be audited, not a completed claim.
7. **Performance targets are unproven.** The charter's sub-2-second routing and larger dataset targets are goals pending measurement on representative deployments and data volumes.

## Next priorities

### Data quality

- Field-verify place coordinates, entrances, gate availability, and accessibility-relevant paths.
- Replace approximate connectors with surveyed pedestrian segments.
- Add provenance metadata and review workflow for community/admin edits.

### Product and operations

- Add browser E2E coverage for critical flows (search, route, offline fallback, admin auth).
- Add observability, error reporting, and deployment/runbook documentation.
- Harden admin bootstrap/provisioning for shared environments and document Supabase Storage bucket/policy setup.

### Charter-aligned expansion

- Expand to charter coverage targets (buildings, POIs, path length) only with verified data.
- Evaluate mobile/offline packaging, indoor/QR navigation, and formal accessibility/usability audits.
- Reassess performance against the sub-2-second target as the graph and feature set grow.