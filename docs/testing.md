# Testing and verification

## How to run

```bash
node --test tests/router.test.js        # routing engine suite
node --check assets/data.js             # syntax
node --check assets/router.js
node --check assets/app.js
```

No npm install is required; Node.js 20 or newer is sufficient. GitHub Actions runs the same suite on every push and pull request via `.github/workflows/ci.yml`.

## Automated suite (current version)

The suite contains 14 tests and 456 optimality comparisons. Because `data.js` and `router.js` are DOM-free ES modules, the browser and the test runner execute the same production code.

| Area | What is verified |
| --- | --- |
| Graph integrity | All nodes reachable, no dangling or zero-length edges, symmetric adjacency |
| Dataset scale | 37 POIs, 11 verified coordinates, 80 nodes, 90 edges, 26 access connectors |
| Optimality | A* cost equals Dijkstra cost for 396 origin/destination/mode combinations |
| Constraints | 60 additional comparisons under reduced-mobility profiles and a simulated closure |
| Accessibility | No accessible or reduced-mobility route uses a stair edge |
| Closures | Closed segments are never traversed and cost cannot decrease |
| Edge cases | Same origin/destination, unknown nodes, missing routes |
| Instructions | Turn-by-turn steps are generated and end at the destination |
| Multi-stop | Exact Held–Karp ordering matches all permutations; six-stop cap enforced |
| Map matching | A GPS point converts back to the expected graph node |
| Search | Accent-insensitive matching, category filters and favourites |

Result at the time of writing: **14 passed, 0 failed**.

## Browser verification

The application was served locally and exercised in Chromium:

- Searching for the Education faculty resolved to the correct destination and produced a route from the Amezaga gate (715 m, 9 min).
- All three alternatives rendered with distinct accessibility behaviour (accessible mode: 12 min).
- Starting walking navigation showed instruction, ETA, progress and step highlighting; stopping restored the normal state.
- Simulating a work closure recalculated the available alternatives without console errors.
- Adding *Biblioteca Pedro Zulen* as an intermediate stop updated the URL hash to `?via=zul` and recomputed the itinerary (1,070 m, 13 min).
- No JavaScript console errors were recorded in these flows.

## Historical exhaustive run

An earlier verification report covered the original single-file Leaflet version with the same 37-POI graph. Those results are preserved as a baseline, not as a guarantee for future data edits:

| Metric | Recorded result |
| --- | ---: |
| Ordered origin/destination pairs per mode | 37 × 36 = 1,332 |
| Modes | 3 (fast, short, accessible) |
| Closure states | 2 (open, closed) |
| Route computations | 7,992 |
| Failed routes | 0 |
| Routes with missing edges | 0 |
| Instruction-generation errors | 0 |
| Maximum A*-vs-Dijkstra cost difference | 0 |
| Before/after comparisons for the 11 original destinations | 660 |
| Cost changes in those comparisons | 0 |

The full translated report is kept in [docs/verification-report.txt](verification-report.txt).

## Scope of these results

The tests prove graph connectivity, route optimality within the modelled graph, correct enforcement of the implemented constraints and stable browser behaviour in the exercised flows. They do **not** prove that straight access connectors follow real sidewalks, that gates are open, that the surface is step-free, or that the app can replace surveyed field navigation. Real-time GPS deviation detection and automatic rerouting remain future work; the current "walking" view is an animation over the precomputed path.
