# Product design: RutaSM v2 web prototype

## Intent

Turn an early map demo into a professional, genuinely useful pedestrian-navigation prototype for the UNMSM community while keeping the repository easy to run and review. The prototype must demonstrate the routing mathematics from the Project Charter and give immediate value without accounts, API keys or a backend.

## Goals

- A first-time user reaches a route in a few taps on a phone.
- Route criteria and mobility constraints are explicit and mathematically correct.
- The interface explains data uncertainty instead of hiding it.
- The routing engine is independently testable.
- Repository documentation is professional, current and in English.

## Non-goals

- Native Android/iOS applications, PostGIS/FastAPI backend, admin panel, QR indoor positioning, downloadable offline tiles and server analytics belong to later charter phases.
- No claim of official cartographic accuracy: field validation is a separate phase.
- No user account, tracking or server-side location history.

## Constraints

- Static hosting only; ES modules require a local HTTP server during development.
- Map tiles come from third parties (OpenStreetMap, Esri) and need internet access.
- The interface serves Spanish-speaking users; repository text and code comments are English.
- Existing campus coordinates are a mix of supplied values and visual georeferencing.

## Approaches considered

1. **Keep the single-file Google Maps variant.** It offers satellite imagery but requires every user to obtain and paste a billing-enabled API key, reduces the dataset to 11 destinations, and cannot be unit-tested. Rejected: too much friction and poor reproducibility.
2. **Rewrite as a single-file Leaflet page.** Removes the key requirement and keeps 37 destinations, but mixes data, algorithms and DOM code in one file, making correctness hard to verify. Rejected as the final shape.
3. **Modular Leaflet app with a pure routing engine (chosen).** `data.js` holds the campus graph, `router.js` holds A*/Dijkstra/multi-stop logic, `app.js` handles presentation, and a Node test suite imports the same modules. This preserves the richer dataset, removes setup friction, and makes the charter's "120 automated routing cases" objective achievable now.

## Decisions made by the builder

- Leaflet remains the mapping library because it is open, key-free and already used in the repository.
- Esri World Imagery replaces satellite tiles that previously required a Google key.
- Voice guidance uses the browser SpeechSynthesis API and is opt-in.
- Favourites, recent destinations, profile and local reports use `localStorage`; nothing leaves the device.
- URL hash state makes a route shareable and restorable.
- Multi-stop ordering uses exact dynamic programming capped at six stops, matching the charter's upper bound.
- Approximate connectors are dashed and described in an About dialog.

## What remains open

Field survey, backend services, native applications, offline packaging and formal usability testing are intentionally deferred to the charter's later milestones.
