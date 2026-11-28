/**
 * Export the browser dataset, plus the additional directory places, to the
 * JSON document consumed by the Python seed. This module is browser-independent
 * and can be run with `node scripts/export_dataset.mjs`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { EDGES, NODES, POI, normalise } from '../assets/data.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = resolve(ROOT, 'backend/data/campus_seed.json');

const edgeKey = (a, b) => [a, b].sort().join('|');
const categoryId = (group) => normalise(group);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const categories = [...new Set(POI.map((poi) => poi.group))].map((name, index) => ({
  id: categoryId(name),
  name,
  slug: categoryId(name),
  icon: null,
  parent_id: null,
  sort_order: index,
}));

const datasetPlaces = POI.map((poi) => ({
  id: poi.id,
  name: poi.name,
  normalized_name: normalise(poi.name),
  short_name: poi.short,
  category_id: categoryId(poi.group),
  lat: poi.lat,
  lng: poi.lng,
  icon: poi.icon,
  verified: poi.verified,
  active: true,
  source: 'dataset',
  related_place_id: null,
}));

const poiById = new Map(POI.map((poi) => [poi.id, poi]));
const informalDefinitions = [
  {
    id: 'tubos',
    name: 'Los Tubos',
    short: 'Tubos',
    related: 'mat',
    group: 'Lugares',
    aliases: ['tubos', 'los tubos'],
  },
  {
    id: 'bosque_letras',
    name: 'Bosque de Letras',
    short: 'Bosque de letras',
    related: 'let',
    group: 'Lugares',
    aliases: ['bosque de letras', 'el bosque de letras'],
  },
  {
    id: 'bienestar',
    name: 'Bienestar Universitario',
    short: 'Bienestar',
    related: 'adm',
    group: 'Servicios',
    aliases: ['bienestar', 'bienestar universitario'],
  },
];

/** New places reuse their related POI coordinates as an approximation. */
const createNewPlace = (definition) => {
  const related = poiById.get(definition.related);
  if (!related) throw new Error(`Unknown related place: ${definition.related}`);
  return {
    id: definition.id,
    name: definition.name,
    normalized_name: normalise(definition.name),
    short_name: definition.short,
    category_id: categoryId(definition.group),
    lat: related.lat,
    lng: related.lng,
    icon: null,
    verified: false,
    active: true,
    source: 'new',
    related_place_id: related.id,
  };
};

const newPlaces = informalDefinitions.map(createNewPlace);

// One decanato per verified faculty POI; other verified landmarks are not faculties.
for (const faculty of POI.filter((poi) => poi.verified && poi.category === 'faculty')) {
  newPlaces.push(createNewPlace({
    id: `decanato_${faculty.id}`,
    name: `Decanato de ${faculty.name}`,
    short: `Decanato ${faculty.short}`,
    related: faculty.id,
    group: 'Facultades',
    aliases: ['decanato'],
  }));
}

const aliases = [];
const aliasKeys = new Set();
const addAlias = (placeId, alias, kind) => {
  if (!alias) return;
  const normalizedAlias = normalise(alias);
  const key = `${placeId}\u0000${normalizedAlias}`;
  if (aliasKeys.has(key)) return;
  aliasKeys.add(key);
  aliases.push({
    place_id: placeId,
    alias,
    normalized_alias: normalizedAlias,
    kind,
  });
};

for (const poi of POI) addAlias(poi.id, poi.short, 'formal');
for (const definition of informalDefinitions) {
  addAlias(definition.id, definition.short, 'formal');
  for (const alias of definition.aliases) addAlias(definition.id, alias, 'student');
}
for (const place of newPlaces.filter((item) => item.id.startsWith('decanato_'))) {
  const faculty = poiById.get(place.related_place_id);
  addAlias(place.id, place.short_name, 'formal');
  addAlias(place.id, 'decanato', 'student');
  // Qualified alias so students can narrow the shared "decanato" results.
  addAlias(place.id, `decanato ${faculty.short}`, 'student');
}

const nodeIds = new Set(Object.keys(NODES));
const nodeById = new Map(Object.entries(NODES).map(([id, node]) => [id, { x: node.x, y: node.y }]));
const nodes = Object.entries(NODES).map(([id, node]) => ({
  id,
  place_id: poiById.has(id) ? id : null,
  x: node.x,
  y: node.y,
  label: node.name ?? null,
  is_poi: Boolean(node.poi),
}));

for (const place of newPlaces) {
  if (nodeIds.has(place.id)) throw new Error(`Duplicate graph node: ${place.id}`);
  nodeIds.add(place.id);
  const point = nodeById.get(place.related_place_id);
  nodeById.set(place.id, { x: point.x, y: point.y });
  nodes.push({
    id: place.id,
    place_id: place.id,
    x: point.x,
    y: point.y,
    label: place.name,
    is_poi: true,
  });
}

const edges = EDGES.map((edge) => ({
  id: edgeKey(edge.a, edge.b),
  from_node: edge.a,
  to_node: edge.b,
  distance_m: edge.distance,
  stairs: Boolean(edge.stairs),
  work: Boolean(edge.work),
  kind: edge.kind || 'path',
}));

/** Project a point onto a segment and clamp it to the segment extent. */
const projectToSegment = (point, a, b) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const denominator = dx * dx + dy * dy;
  const t = denominator
    ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / denominator))
    : 0;
  const projected = { x: a.x + t * dx, y: a.y + t * dy };
  return { t, ...projected, distance: distance(point, projected) };
};

const baseSegments = EDGES.filter((edge) => !edge.stairs);
const splitNodes = new Map();

/** Attach every new place to the nearest non-stair segment with an access edge. */
for (const place of newPlaces) {
  const point = nodeById.get(place.id);
  let best = null;
  for (const edge of baseSegments) {
    const projection = projectToSegment(point, nodeById.get(edge.a), nodeById.get(edge.b));
    if (!best || projection.distance < best.distance) best = { ...projection, edge };
  }
  if (!best) throw new Error(`No non-stair access segment for ${place.id}`);

  const baseId = edgeKey(best.edge.a, best.edge.b);
  let accessNode;
  if (best.t <= 0.015) {
    accessNode = best.edge.a;
  } else if (best.t >= 0.985) {
    accessNode = best.edge.b;
  } else if (splitNodes.has(baseId)) {
    accessNode = splitNodes.get(baseId);
  } else {
    accessNode = `ac_${place.id}`;
    if (nodeIds.has(accessNode)) throw new Error(`Duplicate graph node: ${accessNode}`);
    nodeIds.add(accessNode);
    const accessPoint = { x: best.x, y: best.y };
    nodeById.set(accessNode, accessPoint);
    nodes.push({
      id: accessNode,
      place_id: null,
      x: best.x,
      y: best.y,
      label: `Conexión peatonal a ${place.name}`,
      is_poi: false,
    });
    const index = edges.findIndex((edge) => edge.id === baseId);
    if (index < 0) throw new Error(`Missing graph edge: ${baseId}`);
    const [original] = edges.splice(index, 1);
    edges.push({
      ...original,
      id: edgeKey(original.from_node, accessNode),
      to_node: accessNode,
      distance_m: distance(nodeById.get(original.from_node), accessPoint),
    });
    edges.push({
      ...original,
      id: edgeKey(accessNode, original.to_node),
      from_node: accessNode,
      distance_m: distance(accessPoint, nodeById.get(original.to_node)),
    });
    splitNodes.set(baseId, accessNode);
  }

  edges.push({
    id: edgeKey(accessNode, place.id),
    from_node: accessNode,
    to_node: place.id,
    distance_m: distance(nodeById.get(accessNode), point),
    stairs: false,
    work: false,
    kind: 'access',
  });
}

const places = [...datasetPlaces, ...newPlaces];
const placeIds = new Set(places.map((place) => place.id));
if (placeIds.size !== places.length) throw new Error('Duplicate place id in seed');
const edgeIds = new Set();
for (const edge of edges) {
  if (edgeIds.has(edge.id)) throw new Error(`Duplicate graph edge: ${edge.id}`);
  edgeIds.add(edge.id);
  if (!nodeIds.has(edge.from_node) || !nodeIds.has(edge.to_node)) {
    throw new Error(`Edge with unknown node: ${edge.id}`);
  }
}

mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(
  OUTPUT,
  `${JSON.stringify({ categories, places, aliases, nodes, edges }, null, 2)}\n`,
  'utf8',
);
console.log(
  `Wrote ${OUTPUT}: ${places.length} places, ${aliases.length} aliases, `
  + `${nodes.length} nodes, ${edges.length} edges`,
);
