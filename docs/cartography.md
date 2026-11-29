# Cartography and data quality

## Current dataset

The current RutaSM seed is generated from the browser dataset plus additional directory records and stored in `backend/data/campus_seed.json`.

| Item | Count | Notes |
| --- | ---: | --- |
| Places | 48 | Active seeded place records |
| Categories | 4 | Facultades, Lugares, Servicios, Accesos |
| Aliases | 59 | Formal/informal/old names for search |
| Graph nodes | 91 | POIs and junction nodes |
| Graph edges | 101 | Walkable/path/access segments |
| Verified places | 11 | Seed records marked verified |
| Approximate places | 37 | Includes original visually georeferenced POIs, informal places, and faculty decanatos |

Counts above are derived from `backend/data/campus_seed.json` and should be updated by regenerating data, not by hand-editing prose literals.

## Provenance and uncertainty

- The dataset includes the original 37 campus POIs plus informal places and faculty decanatos added for directory/search usefulness.
- New locations are approximate until verified by field survey or authoritative cartography.
- The place detail response exposes `approximate_location = !verified`; the UI should treat unverified places as orientation aids, not surveyed ground truth.
- Coordinates use a local planar approximation for routing distances, as in the original prototype; this is adequate for campus-scale routing but not a substitute for surveyed geometry.

## Graph and routing implications

- Graph edges carry distance, stair, work/closure and kind metadata.
- Accessibility-aware routing excludes stairs for `accessible` mode and for `reduced`/`wheelchair` profiles.
- Authoritative closures live in the database; request closures are what-if inputs for a single route computation and are not persisted.
- Admin-created places receive a routable graph node/access edge when coordinates are available, but those connector locations are still approximate until reviewed.

## Seed behavior

`python -m backend.seed` is additive: it inserts missing categories, places, aliases, nodes and edges. It does not overwrite existing rows, which preserves admin edits. After intentional graph/catalogue changes that should be available to the offline browser client, regenerate the snapshot:

```bash
python -m backend.export_snapshot
```

## Operational cautions

- Do not present the current dataset as surveyed campus cartography.
- Do not claim complete campus coverage, indoor routing, accessibility certification, or real-time closure accuracy.
- Charter targets (54 buildings, 600 POIs, sub-2-second routing, WCAG 2.1 AA) are planning goals and must be reported as such until measured and validated.