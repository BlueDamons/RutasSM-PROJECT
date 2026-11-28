# Contributing to RutaSM

Thanks for helping improve pedestrian navigation at the UNMSM University City campus.

## Before you start

- Read [Architecture](docs/architecture.md) and [Cartography and data quality](docs/cartography.md).
- Search existing issues before opening a new one.
- The app interface is Spanish; code comments, tests, commits and documentation are English.

## Local setup

```bash
git clone https://github.com/BlueDamons/RutasSM-PROJECT.git
cd RutasSM-PROJECT
python -m http.server 8000
```

Open `http://localhost:8000`. There is no build step and no API key.

## Checks before a pull request

```bash
node --test tests/router.test.js
node --check assets/data.js
node --check assets/router.js
node --check assets/app.js
```

All tests must pass. Add a test whenever you change routing weights, graph topology, accessibility rules, stop ordering or search behaviour.

## Making map-data changes

- Keep POI coordinates in `assets/data.js` and set `verified` honestly: visually placed points are not surveyed points.
- Never hard-code a connector as step-free unless it has been checked on site. Mark uncertain connectors with `kind: 'access'`; the UI renders them dashed and orange.
- Update `docs/cartography.md` and the in-app About dialog when provenance changes.
- Adjust expected counts in `tests/router.test.js` when the dataset grows.

## Code style

- Plain modern JavaScript ES modules; no framework or build tooling in the prototype.
- Keep `data.js` and `router.js` free of DOM and Leaflet references.
- Prefer descriptive names and short comments explaining *why*, not *what*.
- Keep changes focused; separate cartography, algorithm and UI concerns.

## Reporting problems

Use an issue with: expected behaviour, actual behaviour, browser and OS, a reproducible route URL (the `#/r/...` link) and a screenshot when useful. For a map-location error, include the destination id from `assets/data.js`.

## Licence and data

By contributing you agree that your work is released under the [MIT License](LICENSE). Map tiles remain governed by the terms of OpenStreetMap and Esri.
