# Cartography and data quality

## Coordinate system

The application uses a local planar approximation around the origin `[-12.0540, -77.0870]`:

```text
x = (lng - lng₀) · 108 900
y = (lat₀ - lat) · 110 600
```

The inverse transformation maps graph coordinates back to latitude/longitude for Leaflet. Across the roughly 1 km campus the error introduced by this approximation is far below the positional uncertainty of the source data.

## Points of interest

| Group | Count | Provenance |
| --- | --- | --- |
| Supplied coordinates | 11 | Provided directly during development; treated as verified |
| Visually georeferenced | 26 | Placed from a campus sketch, not a GNSS survey |
| Total | 37 | Faculties, services, gates, sports and landmark destinations |

The interface labels this distinction in **ℹ️ → Acerca de RutaSM**, and the dataset keeps a `verified` flag on every POI.

## Pedestrian graph

- 28 junctions model gates, intersections and a 12-node ring around the stadium.
- 64 base path segments plus 26 approximate connectors make 90 edges.
- Two segments are marked as stairs; they are excluded from accessible routes.
- One segment is marked as a temporary work closure and can be toggled in the UI.

A visually placed POI is projected onto the nearest non-stair segment. That segment is split at the projection point so topology and weights remain correct. The connector is drawn dashed and orange. **It is an estimate, not a surveyed path.**

## What the data can and cannot support

The prototype is suitable for:

- Demonstrating the routing algorithm and interface.
- Comparing route criteria and mobility constraints.
- Finding the general location of a faculty, gate or service.

It is **not** suitable for:

- Turn-by-turn use without field validation of paths and entrances.
- Verified step-free routing (ramps and slopes have not been surveyed).
- Indoor navigation, floor numbers or opening hours.
- Emergency or accessibility-critical decisions.

## Updating the data

1. Edit the corresponding record in `assets/data.js` (coordinate, label or category).
2. If you add a POI, append it to `RAW_POI` and add its category to `CATEGORY_BY_ID`; the projection logic will connect it automatically.
3. Run `node --test tests/router.test.js`. The suite checks graph connectivity and updates to the expected POI count should be reflected in the test.
4. Update this document and the About dialog description when data provenance changes.

## Map tiles

The repository stores no tiles. The street layer is © OpenStreetMap contributors; the satellite layer is Esri World Imagery (Esri, Maxar, Earthstar Geographics). Attribution is always visible in the map corner.
