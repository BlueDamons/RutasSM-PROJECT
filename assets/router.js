/**
 * Pure routing engine for RutaSM.
 *
 * The campus is modelled as an undirected weighted graph G = (V, E, w).
 * For time-based modes:
 *   w(e) = d(e) / v(profile) + tau(e), tau = 20 s for stairs.
 * For the distance mode:
 *   w(e) = d(e).
 *
 * A* uses the straight-line distance divided by the fastest possible walking
 * speed as a heuristic. It is admissible, so A* returns an optimal route.
 * Dijkstra is kept as a reference implementation for the automated tests.
 *
 * createRouter() accepts any node/edge dataset, so the browser dataset remains
 * the default while the offline snapshot can supply its own graph.
 */

import { ADJACENCY, EDGES, NODES, POI_BY_ID, edgeKey, normalise, toLocal } from './data.js';

export const MODES = ['fast', 'short', 'accessible'];
export const MODE_LABELS = {
  fast: 'Más rápida',
  short: 'Más corta',
  accessible: 'Accesible',
};

export const PROFILES = {
  standard: { label: 'Peatón estándar', speed: 1.4, allowsStairs: true },
  reduced: { label: 'Movilidad reducida', speed: 1.05, allowsStairs: false },
  wheelchair: { label: 'Silla de ruedas', speed: 0.9, allowsStairs: false },
};

export const STAIRS_PENALTY_SECONDS = 20;
export const MAX_WALKING_SPEED = 1.4;
export const MAX_STOPS = 6;

class MinHeap {
  constructor() {
    this.items = [];
  }

  get size() {
    return this.items.length;
  }

  push(priority, tie, value) {
    const item = { priority, tie, value };
    this.items.push(item);
    let index = this.items.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (!this.isBefore(item, this.items[parent])) break;
      this.items[index] = this.items[parent];
      index = parent;
    }
    this.items[index] = item;
  }

  pop() {
    const root = this.items[0];
    const last = this.items.pop();
    if (this.items.length) {
      this.items[0] = last;
      let index = 0;
      while (true) {
        const left = index * 2 + 1;
        const right = left + 1;
        let smallest = index;
        if (left < this.items.length && this.isBefore(this.items[left], this.items[smallest])) smallest = left;
        if (right < this.items.length && this.isBefore(this.items[right], this.items[smallest])) smallest = right;
        if (smallest === index) break;
        [this.items[index], this.items[smallest]] = [this.items[smallest], this.items[index]];
        index = smallest;
      }
    }
    return root.value;
  }

  isBefore(a, b) {
    return a.priority < b.priority || (a.priority === b.priority && a.tie < b.tie);
  }
}

const profileFor = (profile) => (typeof profile === 'string' ? PROFILES[profile] : profile) || PROFILES.standard;

const speedFor = (mode, profile) => {
  if (mode === 'accessible') return Math.min(1, profileFor(profile).speed);
  return profileFor(profile).speed;
};

const weightFor = (edge, mode, profile) => {
  if (mode === 'short') return edge.distance;
  return edge.distance / speedFor(mode, profile) + (edge.stairs ? STAIRS_PENALTY_SECONDS : 0);
};

const timeFor = (edge, profile) => edge.distance / profileFor(profile).speed
  + (edge.stairs ? STAIRS_PENALTY_SECONDS : 0);

const toClosedSet = (closedEdges) => new Set(closedEdges || []);

function normaliseNodes(nodes) {
  const entries = Array.isArray(nodes)
    ? nodes.map((node) => [node.id, node])
    : Object.entries(nodes || {});
  const result = {};
  for (const [id, node] of entries) {
    if (!id || !node) continue;
    result[id] = {
      ...node,
      id,
      name: node.name ?? node.label ?? id,
      short: node.short ?? node.short_name ?? null,
      icon: node.icon ?? null,
      poi: node.poi === undefined ? Boolean(node.is_poi) : Boolean(node.poi),
    };
  }
  return result;
}

function normaliseEdges(edges) {
  return (edges || []).map((edge) => ({
    ...edge,
    a: edge.a ?? edge.from_node,
    b: edge.b ?? edge.to_node,
    distance: edge.distance ?? edge.distance_m,
    stairs: Boolean(edge.stairs),
    work: Boolean(edge.work),
    kind: edge.kind || 'path',
  }));
}

function buildAdjacency(nodes, edges) {
  const adjacency = {};
  for (const id of Object.keys(nodes)) adjacency[id] = [];
  for (const edge of edges) {
    if (!nodes[edge.a] || !nodes[edge.b]) continue;
    adjacency[edge.a].push({ to: edge.b, edge });
    adjacency[edge.b].push({ to: edge.a, edge });
  }
  return adjacency;
}

function derivePoiById(nodes, provided) {
  if (provided) return provided;
  const poiById = {};
  for (const [id, node] of Object.entries(nodes)) {
    if (!node.poi) continue;
    poiById[id] = {
      id,
      name: node.name,
      short: node.short ?? null,
      icon: node.icon ?? null,
      category: node.category ?? null,
      group: node.group ?? 'Lugares',
      verified: Boolean(node.verified),
    };
  }
  return poiById;
}

/**
 * Build a router over a node/edge dataset. Omitted fields fall back to the
 * embedded campus graph, so callers can pass a complete replacement or only
 * override the part they own.
 */
export function createRouter(dataset = {}) {
  const nodes = normaliseNodes(dataset.nodes ?? NODES);
  const edges = normaliseEdges(dataset.edges ?? EDGES);
  const adjacency = dataset.adjacency ?? buildAdjacency(nodes, edges);
  const poiById = derivePoiById(nodes, dataset.poiById);

  const isEdgeTraversable = (edge, mode, profile, closedKeys) => {
    const mobility = profileFor(profile);
    if (closedKeys?.has(edgeKey(edge.a, edge.b))) return false;
    if (edge.stairs && (mode === 'accessible' || !mobility.allowsStairs)) return false;
    return true;
  };

  const heuristic = (nodeId, destinationId, mode) => {
    const a = nodes[nodeId];
    const b = nodes[destinationId];
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    return mode === 'short' ? distance : distance / MAX_WALKING_SPEED;
  };

  const search = (from, to, options, useHeuristic) => {
    const { mode = 'fast', profile = 'standard', closedEdges = [] } = options || {};
    if (!nodes[from] || !nodes[to]) return null;
    if (from === to) {
      return { path: [from], cost: 0, explored: 0 };
    }

    const closedKeys = toClosedSet(closedEdges);
    const costs = Object.fromEntries(Object.keys(nodes).map((id) => [id, Infinity]));
    const parents = {};
    const visited = new Set();
    const open = new MinHeap();
    costs[from] = 0;
    open.push(useHeuristic ? heuristic(from, to, mode) : 0, heuristic(from, to, mode), from);
    let explored = 0;

    while (open.size) {
      const node = open.pop();
      if (visited.has(node)) continue;
      visited.add(node);
      explored += 1;
      if (node === to) {
        const path = [node];
        while (parents[path[0]]) path.unshift(parents[path[0]]);
        return { path, cost: costs[node], explored };
      }
      for (const { to: neighbour, edge } of adjacency[node] || []) {
        if (visited.has(neighbour) || !isEdgeTraversable(edge, mode, profile, closedKeys)) continue;
        const candidate = costs[node] + weightFor(edge, mode, profile);
        if (candidate < costs[neighbour]) {
          costs[neighbour] = candidate;
          parents[neighbour] = node;
          const tie = heuristic(neighbour, to, mode);
          open.push((useHeuristic ? candidate + tie : candidate), tie, neighbour);
        }
      }
    }
    return null;
  };

  const withStats = (result, options) => {
    const profile = profileFor(options.profile);
    const mode = options.mode || 'fast';
    let distance = 0;
    let duration = 0;
    let stairs = 0;
    for (let index = 0; index < result.path.length - 1; index += 1) {
      const edge = adjacency[result.path[index]].find((item) => item.to === result.path[index + 1]).edge;
      distance += edge.distance;
      duration += mode === 'short' ? timeFor(edge, profile) : weightFor(edge, mode, profile);
      if (edge.stairs) stairs += 1;
    }
    return {
      ...result,
      distance,
      duration,
      stairs,
      minutes: Math.max(1, Math.round(duration / 60)),
    };
  };

  /** Optimal route using A* with an admissible straight-line heuristic. */
  const findRoute = (from, to, options = {}) => {
    const result = search(from, to, options, true);
    return result ? withStats(result, options) : null;
  };

  /** Reference algorithm: identical graph, zero heuristic (plain Dijkstra). */
  const dijkstra = (from, to, options = {}) => search(from, to, options, false);

  /** Human-readable turn-by-turn instructions in Spanish. */
  const buildSteps = (path) => {
    if (!path?.length) return [];
    const steps = [];
    let firstIndex = 0;
    let accumulated = 0;
    let action = 'Sal y avanza';
    let usesStairs = false;

    for (let index = 0; index < path.length - 1; index += 1) {
      const edge = adjacency[path[index]].find((item) => item.to === path[index + 1]).edge;
      accumulated += edge.distance;
      usesStairs = usesStairs || edge.stairs;
      const isLast = index + 1 === path.length - 1;
      let turn = 0;
      if (!isLast) {
        const a = nodes[path[index]];
        const b = nodes[path[index + 1]];
        const c = nodes[path[index + 2]];
        const incoming = [b.x - a.x, b.y - a.y];
        const outgoing = [c.x - b.x, c.y - b.y];
        turn = Math.atan2(
          incoming[0] * outgoing[1] - incoming[1] * outgoing[0],
          incoming[0] * outgoing[0] + incoming[1] * outgoing[1],
        ) * 180 / Math.PI;
      }
      if (isLast || Math.abs(turn) > 35) {
        const prefix = usesStairs ? 'Sube o baja las escaleras · ' : '';
        steps.push({
          text: `${prefix}${action} ${Math.round(accumulated)} m`,
          from: firstIndex,
          to: index + 1,
          distance: accumulated,
          icon: usesStairs ? '🪜' : turn > 35 ? '➡️' : turn < -35 ? '⬅️' : '⬆️',
        });
        firstIndex = index + 1;
        accumulated = 0;
        usesStairs = false;
        action = turn > 0 ? 'Gira a la derecha y avanza' : 'Gira a la izquierda y avanza';
      }
    }
    steps.push({
      text: `Llegaste: ${nodes[path[path.length - 1]].name}`,
      from: path.length - 1,
      to: path.length - 1,
      distance: 0,
      icon: '🏁',
    });
    return steps;
  };

  /** Nearest graph node to a point expressed in local metres. */
  const nearestNode = (x, y) => {
    let best = null;
    for (const [id, node] of Object.entries(nodes)) {
      const distance = Math.hypot(node.x - x, node.y - y);
      if (!best || distance < best.distance) best = { id, distance };
    }
    return best;
  };

  const nearestNodeFromLatLng = (lat, lng) => {
    const [x, y] = toLocal(lat, lng);
    return nearestNode(x, y);
  };

  /** Search destinations by name, short name or category group. */
  const searchPoi = (query, group = 'all', favouritesOnly = false, favourites = []) => {
    const needle = normalise(query.trim());
    return Object.values(poiById).filter((poi) => {
      if (group !== 'all' && poi.group !== group) return false;
      if (favouritesOnly && !favourites.includes(poi.id)) return false;
      if (!needle) return true;
      return normalise(`${poi.name} ${poi.short}`).includes(needle);
    });
  };

  /**
   * Exact multi-stop ordering (Held-Karp dynamic programming) for up to six
   * intermediate stops. Routes between consecutive points are concatenated.
   */
  const optimiseStops = (from, stops, to, options = {}) => {
    const via = [...new Set(stops)].filter((id) => id && id !== from && id !== to).slice(0, MAX_STOPS);
    if (!via.length) return findRoute(from, to, options);

    const points = [from, ...via, to];
    const n = via.length;
    const size = 1 << n;
    const matrix = Array.from({ length: n + 2 }, () => Array(n + 2).fill(Infinity));

    for (let i = 0; i < points.length; i += 1) {
      for (let j = 0; j < points.length; j += 1) {
        if (i === j) {
          matrix[i][j] = 0;
          continue;
        }
        const result = dijkstra(points[i], points[j], options);
        if (result) matrix[i][j] = result.cost;
      }
    }

    const dp = Array.from({ length: size }, () => Array(n).fill(Infinity));
    const previous = Array.from({ length: size }, () => Array(n).fill(-1));
    for (let last = 0; last < n; last += 1) dp[1 << last][last] = matrix[0][last + 1];

    for (let mask = 1; mask < size; mask += 1) {
      for (let last = 0; last < n; last += 1) {
        if (!(mask & (1 << last)) || !Number.isFinite(dp[mask][last])) continue;
        for (let next = 0; next < n; next += 1) {
          if (mask & (1 << next)) continue;
          const nextMask = mask | (1 << next);
          const cost = dp[mask][last] + matrix[last + 1][next + 1];
          if (cost < dp[nextMask][next]) {
            dp[nextMask][next] = cost;
            previous[nextMask][next] = last;
          }
        }
      }
    }

    let bestLast = -1;
    let bestCost = Infinity;
    for (let last = 0; last < n; last += 1) {
      const total = dp[size - 1][last] + matrix[last + 1][n + 1];
      if (total < bestCost) {
        bestCost = total;
        bestLast = last;
      }
    }
    if (bestLast < 0 || !Number.isFinite(bestCost)) return null;

    const orderReversed = [];
    let mask = size - 1;
    let cursor = bestLast;
    while (cursor >= 0) {
      orderReversed.push(via[cursor]);
      const previousCursor = previous[mask][cursor];
      mask ^= 1 << cursor;
      cursor = previousCursor;
    }
    const order = orderReversed.reverse();
    const itinerary = [from, ...order, to];
    const path = [from];
    let explored = 0;

    for (let index = 0; index < itinerary.length - 1; index += 1) {
      const leg = findRoute(itinerary[index], itinerary[index + 1], options);
      if (!leg) return null;
      path.push(...leg.path.slice(1));
      explored += leg.explored;
    }
    return { ...withStats({ path, cost: bestCost, explored }, options), order, itinerary };
  };

  /** Validate graph integrity and connectivity; used by tests and the About panel. */
  const validateGraph = () => {
    const problems = [];
    for (const edge of edges) {
      if (!nodes[edge.a] || !nodes[edge.b]) problems.push(`Dangling edge ${edge.a}-${edge.b}`);
      if (!(edge.distance > 0)) problems.push(`Non-positive edge ${edge.a}-${edge.b}`);
    }
    const first = Object.keys(nodes)[0];
    const seen = new Set([first]);
    const queue = [first];
    while (queue.length) {
      const node = queue.shift();
      for (const { to } of adjacency[node] || []) {
        if (!seen.has(to)) {
          seen.add(to);
          queue.push(to);
        }
      }
    }
    if (seen.size !== Object.keys(nodes).length) problems.push('Graph is not connected');
    return { valid: problems.length === 0, problems, reachable: seen.size };
  };

  const demoClosureKeys = () => edges.filter((edge) => edge.work).map((edge) => edgeKey(edge.a, edge.b));

  return {
    nodes,
    edges,
    adjacency,
    poiById,
    isEdgeTraversable,
    findRoute,
    dijkstra,
    buildSteps,
    nearestNode,
    nearestNodeFromLatLng,
    searchPoi,
    optimiseStops,
    validateGraph,
    demoClosureKeys,
  };
}

const embeddedRouter = createRouter({
  nodes: NODES,
  edges: EDGES,
  adjacency: ADJACENCY,
  poiById: POI_BY_ID,
});

export const isEdgeTraversable = (...args) => embeddedRouter.isEdgeTraversable(...args);
export const findRoute = (...args) => embeddedRouter.findRoute(...args);
export const dijkstra = (...args) => embeddedRouter.dijkstra(...args);
export const buildSteps = (...args) => embeddedRouter.buildSteps(...args);
export const nearestNode = (...args) => embeddedRouter.nearestNode(...args);
export const nearestNodeFromLatLng = (...args) => embeddedRouter.nearestNodeFromLatLng(...args);
export const searchPoi = (...args) => embeddedRouter.searchPoi(...args);
export const optimiseStops = (...args) => embeddedRouter.optimiseStops(...args);
export const validateGraph = (...args) => embeddedRouter.validateGraph(...args);
export const demoClosureKeys = (...args) => embeddedRouter.demoClosureKeys(...args);
