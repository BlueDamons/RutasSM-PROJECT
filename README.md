# RutaSM

[![CI](https://github.com/BlueDamons/RutasSM-PROJECT/actions/workflows/ci.yml/badge.svg)](https://github.com/BlueDamons/RutasSM-PROJECT/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-gold.svg)](LICENSE)
[![Static app](https://img.shields.io/badge/app-static%20%2F%20no%20build-blue.svg)](index.html)

**A zero-setup pedestrian navigation prototype for the UNMSM University City campus (Lima, Peru).**

RutaSM helps a student, applicant or visitor answer one question quickly: *"How do I walk to this faculty from where I am?"* It searches 37 campus destinations, compares three route criteria, plans multi-stop trips, and simulates step-by-step walking guidance with optional Spanish voice prompts.

> **Status:** research prototype. Coordinates and path connectors are approximate and require field validation before operational use. See [Cartography and data quality](docs/cartography.md).

---

## Why it exists

Commercial maps do not represent internal pedestrian paths, shortcuts, building entrances or temporary closures. UNMSM's own [Project Charter](https://github.com/BlueDamons/RutasSM-PROJECT) frames RutaSM as a campus-specific "Google Maps" built on graph theory and optimisation by the Faculty of Mathematical Sciences.

This repository contains the **web prototype**: a real, usable application that demonstrates the routing engine and interaction model while the full mobile/backend platform described in the charter is planned.

## Highlights

- **No API key, no build step.** Leaflet with OpenStreetMap street tiles and Esri World Imagery satellite tiles.
- **37 destinations** — faculties, services, gates and landmarks — with accent-tolerant search, category filters, favourites and recent destinations.
- **Three optimal route criteria** computed with A*: fastest, shortest and stair-free accessible.
- **Multi-stop planning** for up to six intermediate stops, ordered exactly with Held–Karp dynamic programming.
- **Mobility profiles** (standard, reduced mobility, wheelchair) that change walking speed and stair access.
- **Simulated walking navigation** with turn-by-turn instructions, progress, ETA and optional Spanish speech synthesis.
- **Dynamic closures** that immediately recalculate routes around a blocked segment.
- **Shareable routes** through URL state, e.g. `#/r/g1/edu/fast/standard?via=zul`.
- **Local-only reports** for map issues, stored in the browser with an explicit "not sent to the university" notice.
- **Accessible interface**: keyboard search navigation, visible focus states, ARIA labels and reduced-motion support.
- **Automatically tested routing engine** with 456 optimality checks against a Dijkstra reference implementation.

The interface is in Spanish because the end users are the UNMSM community. All code comments, documentation and repository metadata are in English.

## Quick start

Requirements: a browser and a local static server (ES modules do not load from `file://`).

```bash
git clone https://github.com/BlueDamons/RutasSM-PROJECT.git
cd RutasSM-PROJECT
python -m http.server 8000
```

Open <http://localhost:8000>. No packages, environment variables, keys or database are required. Internet access is needed for the map tiles.

### Try it

1. Type `educacion` in the search box and press **Enter**.
2. Compare the **Fastest**, **Shortest** and **Accessible** alternatives in the bottom panel (the app labels appear in Spanish).
3. Press **+ Parada**, add *Biblioteca Pedro Zulen*, and watch the optimal stop order.
4. Press **🚧** to close a segment and see the route adapt.
5. Press **Iniciar caminata** for simulated turn-by-turn guidance.
6. Press **Compartir** to copy a URL that restores the same route.

## Architecture

```mermaid
flowchart LR
    A[assets/data.js<br/>campus graph + POIs] --> B[assets/router.js<br/>A*, Dijkstra, steps, multi-stop DP]
    B --> C[assets/app.js<br/>UI state, Leaflet, navigation]
    C --> D[index.html<br/>semantic interface]
    E[assets/styles.css] --> D
    F[tests/router.test.js] --> B
    G[.github/workflows/ci.yml] --> F
```

The routing engine is plain JavaScript with no DOM or mapping dependency, so the browser app and the Node.js test suite import the same code.

| Path | Responsibility |
| --- | --- |
| `index.html` | Semantic, accessible markup and dialogs |
| `assets/data.js` | Campus coordinates, POIs, graph construction, validation helpers |
| `assets/router.js` | A* search, Dijkstra reference, turn-by-turn steps, stop optimisation |
| `assets/app.js` | Map rendering, search, favourites, URL state, simulated navigation |
| `assets/styles.css` | Responsive design system, focus states, reduced-motion rules |
| `tests/router.test.js` | Node test suite for graph integrity and route optimality |
| `docs/` | Design, architecture, cartography, testing and roadmap |

See [Architecture](docs/architecture.md) for details.

## Routing model

The campus is an undirected weighted graph `G = (V, E, w)`. For time-based modes:

```text
w(e) = d(e) / v + τ(e)
```

where `d(e)` is segment length in metres, `v` is the mobility-profile speed, and `τ(e) = 20 s` for stairs. The shortest-distance mode uses `w(e) = d(e)`.

A* uses straight-line distance divided by the fastest possible walking speed as a heuristic. It is **admissible**, so the returned route is optimal. Stairs are excluded for the accessible mode and for reduced-mobility profiles. Openings, closures and accessibility constraints are applied before search.

Multi-stop trips use pairwise shortest paths and Held–Karp dynamic programming (`O(n² · 2ⁿ)`, bounded to six stops) instead of enumerating every permutation at runtime.

## Testing

```bash
node --test tests/router.test.js
node --check assets/app.js
```

The suite verifies graph connectivity, 456 A*-vs-Dijkstra optimality comparisons across modes, profiles and closures, stair exclusion, turn-by-turn output, exact multi-stop ordering and search normalisation. GitHub Actions runs it on every push and pull request. Details: [Testing](docs/testing.md).

## Data sources and limitations

- Street layer: © OpenStreetMap contributors. Satellite layer: Esri World Imagery (Esri, Maxar, Earthstar Geographics). The repository stores no tiles.
- The first 11 POI coordinates were supplied directly; the remaining 26 were georeferenced visually from a campus sketch.
- Approximate building/gate connectors are drawn as dashed orange segments and are labelled as estimates in the interface.
- Times ignore traffic lights, crowding and gate opening hours. No indoor routing, QR positioning, offline package, backend, accounts or analytics are implemented in this prototype.

See [Cartography and data quality](docs/cartography.md) and [Roadmap](docs/roadmap.md).

## Relation to the Project Charter

This prototype delivers an early, testable slice of charter deliverables D4 (routing engine and mathematical foundation) and D7 (web MVP). It intentionally stays dependency-light and privacy-preserving: no registration, no location history on a server, and no personal data collection. The remaining charter deliverables — PostGIS backend, FastAPI service, native app, indoor/QR navigation, offline package, admin panel, security audit and pilot — are tracked in the [roadmap](docs/roadmap.md).

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md), open an issue with a reproducible case, and keep new code covered by tests.

## License

Released under the [MIT License](LICENSE). Map data remains subject to the terms of its respective providers.

**RutaSM · Faculty of Mathematical Sciences, Universidad Nacional Mayor de San Marcos.**
