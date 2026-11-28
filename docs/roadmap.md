# Known limitations and roadmap

## Current limitations

1. **Provisional geometry.** Several points were placed visually from a campus sketch and must be checked against accurate cartography and on site.
2. **Approximate connectors.** Each visually georeferenced destination is linked by a straight line to the closest base path. This connects the graph but does not digitise real walkways. Eleven connectors exceed 100 m, the longest being Gates 7A and 8 (247 m each).
3. **Simplified pedestrian network.** Junctions and segments were modelled manually. It is not a complete inventory of paths, crossings, access points and barriers.
4. **Partial accessibility.** The accessible criterion avoids known stair edges but does not yet model ramps, slopes, surfaces, widths, curbs or temporary restrictions.
5. **Approximate GPS snapping.** A browser position is associated with the nearest graph node within a threshold; it is not a precise position on a specific path.
6. **Simulated navigation.** The marker animates along the precomputed route. There is no turn-by-turn tracking with GPS deviation detection and recalculation.
7. **No backend in this prototype.** Data lives in versioned JS modules. There is no spatial database, admin panel, authentication or collaborative updates.
8. **Internet dependency.** Leaflet and map tiles are loaded from third-party services; an offline package is not included.

## Completed in v2

These items were open in the earlier prototype and are now delivered:

- Separation of cartographic data, routing algorithms and interface into independent files.
- Reproducible automated tests for connectivity, weights and constraints.
- Edge cases: origin equal to destination, unknown nodes and absent routes.
- Connectivity validation for every POI and graph health reporting in the interface.
- Removal of the Google Maps API-key requirement and restoration of all 37 destinations.
- English, current repository documentation and CI.

## Roadmap

### Priority 1 — Cartographic validation

- Review all 37 locations against satellite imagery and on campus.
- Survey real pedestrian paths as line geometries with nodes at intersections and entrances.
- Replace every approximate `access` connector with a verified walking segment, starting with the 11 connectors over 100 m.
- Confirm which gates are operational and their opening hours.

### Priority 2 — Accessibility and restrictions

- Classify ramps, stairs, slopes, surfaces, widths and curb cuts.
- Add verified temporary closures and works as first-class data.
- Validate accessible routes with people who understand diverse mobility needs.

### Priority 3 — Navigation and operations

- Implement map-matched position tracking, deviation detection and automatic rerouting.
- Build an admin interface to update points, paths, gates and restrictions.
- Evaluate PostgreSQL/PostGIS once the cartography is validated.

### Priority 4 — Charter platform

Aligned with the Project Charter's later deliverables:

- FastAPI routing service with a documented API and a sub-2-second response target.
- Flutter mobile application with an offline map package.
- QR-based indoor positioning and multi-floor routing.
- React administration panel, analytics and privacy audit under Ley N.º 29733.
- Pilot with 120 automated routing cases, WCAG 2.1 AA review and field acceptance.

## Charter context

The charter defines a 20-week hybrid PMBOK 7 project (4 January–21 May 2027, budget S/240,000) with targets of 54 buildings, 11 access points, 14.5 km of paths and 600 POIs. This repository is the early, low-risk slice: a working web prototype that proves the mathematical model and user interaction before the larger platform is built.
