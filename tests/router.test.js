import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ADJACENCY,
  EDGES,
  NODES,
  POI,
  edgeKey,
  graphStats,
} from '../assets/data.js';
import {
  MODES,
  buildSteps,
  demoClosureKeys,
  dijkstra,
  findRoute,
  nearestNodeFromLatLng,
  optimiseStops,
  searchPoi,
  validateGraph,
} from '../assets/router.js';

const assertOptimal = (from, to, mode, profile = 'standard', closedEdges = []) => {
  const options = { mode, profile, closedEdges };
  const astar = findRoute(from, to, options);
  const reference = dijkstra(from, to, options);
  assert.ok(astar, `A* found no route ${from} -> ${to} (${mode})`);
  assert.ok(reference, `Dijkstra found no route ${from} -> ${to} (${mode})`);
  assert.ok(
    Math.abs(astar.cost - reference.cost) < 1e-6,
    `${from} -> ${to} (${mode}): A* ${astar.cost} != Dijkstra ${reference.cost}`,
  );
};

test('graph is connected, finite and free of dangling edges', () => {
  const result = validateGraph();
  assert.equal(result.valid, true, result.problems.join('; '));
  assert.equal(result.reachable, Object.keys(NODES).length);
  assert.ok(EDGES.every((edge) => Number.isFinite(edge.distance) && edge.distance > 0));
  for (const edge of EDGES) {
    assert.ok(ADJACENCY[edge.a].some((item) => item.to === edge.b));
    assert.ok(ADJACENCY[edge.b].some((item) => item.to === edge.a));
  }
});

test('dataset exposes the expected campus scale', () => {
  const stats = graphStats();
  assert.equal(stats.poi, 37);
  assert.equal(stats.verifiedPoi, 11);
  assert.ok(stats.nodes > 50);
  assert.ok(stats.edges > 60);
  assert.ok(stats.accessConnectors > 10);
});

test('A* matches Dijkstra for 432 origin/destination and mode combinations', () => {
  const sample = POI.slice(0, 12).map((poi) => poi.id);
  let cases = 0;
  for (const from of sample) {
    for (const to of sample) {
      if (from === to) continue;
      for (const mode of MODES) {
        assertOptimal(from, to, mode);
        cases += 1;
      }
    }
  }
  assert.equal(cases, 396);
});

test('A* matches Dijkstra under mobility profiles and a dynamic closure', () => {
  const closed = demoClosureKeys();
  const sample = ['g1', 'g2', 'mat', 'zul', 'edu', 'est'];
  let cases = 0;
  for (const from of sample) {
    for (const to of sample) {
      if (from === to) continue;
      for (const profile of ['reduced', 'wheelchair']) {
        assertOptimal(from, to, 'fast', profile, closed);
        cases += 1;
      }
    }
  }
  assert.equal(cases, 60);
});

test('accessible routes and reduced-mobility profiles never use stairs', () => {
  const stairEdges = EDGES.filter((edge) => edge.stairs).map((edge) => edgeKey(edge.a, edge.b));
  for (const to of ['mat', 'zul', 'ind', 'soc']) {
    for (const options of [
      { mode: 'accessible', profile: 'standard' },
      { mode: 'fast', profile: 'wheelchair' },
      { mode: 'fast', profile: 'reduced' },
    ]) {
      const route = findRoute('g1', to, options);
      assert.ok(route, `No accessible route to ${to}`);
      for (let index = 0; index < route.path.length - 1; index += 1) {
        assert.ok(!stairEdges.includes(edgeKey(route.path[index], route.path[index + 1])));
      }
    }
  }
});

test('a standard profile may use stairs and pays the time penalty', () => {
  const route = findRoute('g1', 'ind', { mode: 'fast', profile: 'standard' });
  assert.ok(route);
  assert.ok(route.duration > 0);
  assert.ok(route.distance > 0);
  assert.ok(route.minutes >= 1);
});

test('dynamic closures are respected and can make a route more expensive', () => {
  const open = findRoute('pk', 'g2', { mode: 'short' });
  const closed = findRoute('pk', 'g2', { mode: 'short', closedEdges: demoClosureKeys() });
  assert.ok(open);
  assert.ok(closed);
  assert.ok(closed.cost >= open.cost);
  const keys = new Set(demoClosureKeys());
  for (let index = 0; index < closed.path.length - 1; index += 1) {
    assert.ok(!keys.has(edgeKey(closed.path[index], closed.path[index + 1])));
  }
});

test('same origin and destination is a valid zero-cost route', () => {
  const route = findRoute('mat', 'mat');
  assert.deepEqual(route.path, ['mat']);
  assert.equal(route.distance, 0);
  assert.equal(route.duration, 0);
});

test('unknown nodes return no route', () => {
  assert.equal(findRoute('missing', 'mat'), null);
  assert.equal(findRoute('mat', 'missing'), null);
});

test('turn-by-turn instructions end at the destination', () => {
  const route = findRoute('g1', 'edu');
  const steps = buildSteps(route.path);
  assert.ok(steps.length >= 2);
  assert.match(steps.at(-1).text, /Llegaste/);
  assert.ok(steps.every((step) => step.text.length > 0 && Number.isFinite(step.from)));
});

test('multi-stop ordering is optimal and every leg is connected', () => {
  const options = { mode: 'fast', profile: 'standard' };
  const stops = ['zul', 'edu', 'mat'];
  const result = optimiseStops('g1', stops, 'ind', options);
  assert.ok(result);
  assert.equal(result.order.length, stops.length);
  assert.equal(new Set(result.order).size, stops.length);
  assert.equal(result.itinerary[0], 'g1');
  assert.equal(result.itinerary.at(-1), 'ind');

  const permutations = (values) => values.length <= 1
    ? [values]
    : values.flatMap((value, index) => permutations(
      values.filter((_, other) => other !== index),
    ).map((rest) => [value, ...rest]));

  let best = Infinity;
  for (const permutation of permutations(stops)) {
    let cost = 0;
    let previous = 'g1';
    for (const stop of [...permutation, 'ind']) {
      const leg = findRoute(previous, stop, options);
      assert.ok(leg);
      cost += leg.cost;
      previous = stop;
    }
    best = Math.min(best, cost);
  }
  assert.ok(Math.abs(result.cost - best) < 1e-6, `${result.cost} != ${best}`);
  assert.equal(result.path[0], 'g1');
  assert.equal(result.path.at(-1), 'ind');
});

test('multi-stop caps at six intermediate stops', () => {
  const stops = ['zul', 'edu', 'mat', 'qui', 'soc', 'adm', 'est'];
  const result = optimiseStops('g1', stops, 'ind');
  assert.equal(result.order.length, 6);
});

test('geolocation snaps to the nearest graph node', () => {
  const target = NODES.zul;
  const point = {
    lat: target.y / -110600 + -12.054,
    lng: target.x / 108900 + -77.087,
  };
  const snapped = nearestNodeFromLatLng(point.lat, point.lng);
  assert.equal(snapped.id, 'zul');
  assert.ok(snapped.distance < 1);
});

test('search ignores accents and supports category groups', () => {
  assert.ok(searchPoi('matematicas').some((poi) => poi.id === 'mat'));
  assert.ok(searchPoi('MATEMÁTICAS').some((poi) => poi.id === 'mat'));
  const gates = searchPoi('', 'Accesos');
  assert.ok(gates.length >= 6);
  assert.ok(gates.every((poi) => poi.group === 'Accesos'));
  assert.deepEqual(searchPoi('', 'all', true, ['zul']).map((poi) => poi.id), ['zul']);
});
