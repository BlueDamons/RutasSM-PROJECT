# Architecture

## Overview

RutaSM v2 is a static single-page application. There is no server-side component, database or authentication layer. The browser loads Leaflet from a CDN, two map tile providers over HTTPS, and three local ES modules.

```text
index.html
  ├── assets/styles.css          design system and responsive layout
  └── assets/app.js              presentation and interaction
        ├── assets/data.js       campus graph and POIs
        └── assets/router.js     routing algorithms
tests/router.test.js  ─────────> assets/router.js + assets/data.js
```

`data.js` and `router.js` deliberately contain no DOM or Leaflet references. This lets Node run the exact production algorithms in the test suite.

## Data layer (`assets/data.js`)

- Converts latitude/longitude to a local planar coordinate system in metres around `[-12.0540, -77.0870]`. At campus scale the distortion is negligible for routing.
- Exposes 37 points of interest with id, name, short label, icon, category and verification flag.
- Adds 28 surveyed junctions (gates, intersections, a 12-node ring around the stadium).
- Builds undirected edges with attributes: `distance`, `stairs`, `work` (simulated closure) and `kind` (`path` or `access`).
- Projects visually georeferenced POIs onto the nearest non-stair path, splits that edge to preserve topology, and links the POI with a dashed `access` connector.
- Produces an adjacency list and validation helpers (`validateGraph`, `graphStats`, `edgeKey`).

Current graph scale: 80 nodes, 90 edges, 37 POIs, 2 stair segments and 26 approximate access connectors.

## Routing layer (`assets/router.js`)

- `findRoute(from, to, options)` — A* with a binary heap and an admissible heuristic.
- `dijkstra(from, to, options)` — same graph and weights with zero heuristic; the reference used by tests.
- Weight model: `d / v + τ` for time modes, `d` for distance mode; `τ = 20 s` on stairs.
- Accessibility rules: stairs are excluded for the `accessible` criterion and for `reduced`/`wheelchair` profiles; those profiles also lower walking speed.
- Dynamic closures: edges are filtered by stable key before expansion.
- `buildSteps(path)` — groups edges into turn instructions in Spanish.
- `optimiseStops(from, stops, to, options)` — computes pairwise costs, solves the fixed-endpoint travelling-salesman problem with Held–Karp DP, then concatenates optimal legs. Bounded to six intermediate stops.
- `searchPoi` and `nearestNodeFromLatLng` — accent-insensitive search and simplified map matching to the closest graph node.

## Presentation layer (`assets/app.js`)

- Owns mutable UI state: origin, destination, mode, profile, stops, closures, favourites, recent destinations, local reports and navigation progress.
- Renders POI pins and route polylines with Leaflet layer groups. Dashed orange segments indicate approximate connectors; dashed amber segments indicate stairs.
- Recalculates all three criteria for the bottom panel, highlights the selected alternative, and fits the map to the active route.
- Implements simulated walking: a marker advances along the path with `requestAnimationFrame`, the current instruction is highlighted, progress and ETA update, and optional Spanish speech synthesis announces each new instruction.
- Persists preferences in `localStorage` under the `rutasm.v2.` prefix.
- Encodes origin, destination, mode, profile and stops in the URL hash so routes can be shared.
- Handles keyboard search (`ArrowUp`, `ArrowDown`, `Enter`, `Escape`), focus states and `prefers-reduced-motion`.

## Map providers

| Layer | Source | Attribution |
| --- | --- | --- |
| Streets | OpenStreetMap tile server | © OpenStreetMap contributors |
| Satellite | Esri World Imagery | Esri, Maxar, Earthstar Geographics |

No tiles are stored in the repository. Availability and terms depend on the providers.

## Privacy and security

- No registration, cookies, analytics or network requests beyond static assets and map tiles.
- Geolocation is opt-in, snapped to a campus node, and never transmitted.
- Reports and favourites are stored only in the browser and labelled as local in the UI.
- Markdown/HTML from user reports is inserted as text, not executed; map popups escape values through Leaflet.

## Performance notes

The graph is small (80 nodes, 79 edges), so A* with linear scans would already be fast. A binary heap is used to keep the design compatible with the charter's larger target graph (~3,200 nodes, ~7,800 edges). Multi-stop planning performs at most `O(n²)` searches before the DP step; `n ≤ 6`.
