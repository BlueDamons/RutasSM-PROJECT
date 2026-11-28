/**
 * RutaSM campus dataset.
 *
 * Coordinates for the first 11 points of interest were supplied directly. The
 * remaining points were georeferenced visually from the campus sketch and are
 * connected to the pedestrian graph with approximate access connectors.
 *
 * This module has no DOM or mapping-library dependencies so it can be imported
 * by both the browser application and the Node.js test suite.
 */

/** Local planar origin used to convert latitude/longitude to metres. */
export const ORIGIN = [-12.054, -77.087];

/** Metres per degree at the campus latitude. */
const M_PER_DEG_LAT = 110600;
const M_PER_DEG_LNG = 108900;

export const toLocal = (lat, lng) => [
  (lng - ORIGIN[1]) * M_PER_DEG_LNG,
  (ORIGIN[0] - lat) * M_PER_DEG_LAT,
];

export const toLatLng = (x, y) => ({
  lat: ORIGIN[0] - y / M_PER_DEG_LAT,
  lng: ORIGIN[1] + x / M_PER_DEG_LNG,
});

export const CATEGORY_LABELS = {
  faculty: 'Facultad',
  service: 'Servicio',
  library: 'Biblioteca',
  health: 'Salud',
  admin: 'Oficina',
  gate: 'Acceso',
  landmark: 'Lugar histórico',
  sport: 'Deporte',
};

export const CATEGORY_GROUPS = {
  faculty: 'Facultades',
  service: 'Servicios',
  library: 'Servicios',
  health: 'Servicios',
  admin: 'Servicios',
  gate: 'Accesos',
  landmark: 'Lugares',
  sport: 'Lugares',
};

const CATEGORY_BY_ID = {
  zul: 'library',
  cli: 'health',
  oca: 'admin',
  pre: 'service',
  pos: 'service',
  est: 'sport',
  edf: 'sport',
  hua: 'landmark',
  p1: 'gate',
  p2: 'gate',
  p3: 'gate',
  p7: 'gate',
  p7a: 'gate',
  p8: 'gate',
};

/** [id, name, short name, icon, latitude, longitude] */
const RAW_POI = [
  ['mat', 'Facultad de Ciencias Matemáticas', 'CCMM', '➗', -12.06033073769272, -77.08206930876248],
  ['qui', 'Facultad de Química e Ing. Química', 'Química', '⚗️', -12.060269261047916, -77.08367980893114],
  ['ind', 'Facultad de Ingeniería Industrial', 'Industrial', '⚙️', -12.05979044168939, -77.08101475736547],
  ['der', 'Facultad de Derecho y Cs. Políticas', 'Derecho', '⚖️', -12.058457016178801, -77.08072346103854],
  ['soc', 'Facultad de Ciencias Sociales', 'Sociales', '👥', -12.05801689201402, -77.08167203500615],
  ['adm', 'Facultad de Ciencias Administrativas', 'Administrativas', '📊', -12.057653055172262, -77.08148551687623],
  ['est', 'Estadio de la Universidad', 'Estadio', '🏟️', -12.057402917111627, -77.0832528707949],
  ['edu', 'Facultad de Educación', 'Educación', '🎓', -12.054531618206415, -77.08473999140207],
  ['zul', 'Biblioteca Pedro Zulen', 'Biblioteca', '📚', -12.055711061437478, -77.08584978487283],
  ['hua', 'Huaca San Marcos', 'Huaca', '🏺', -12.06011570700252, -77.08651450619321],
  ['geo', 'Facultad de Ingeniería Geológica', 'Geológica', '⛏️', -12.06058421278241, -77.08482667050951],
  ['met', 'E.P. Ingeniería Metalúrgica', 'Metalúrgica', '🔩', -12.06041861, -77.08246337],
  ['qant', 'Fac. Química e Ing. Química – Pabellón Antiguo', 'Química antiguo', '⚗️', -12.06044121, -77.08373621],
  ['bio', 'Facultad de Ciencias Biológicas', 'Biológicas', '🧬', -12.06042973, -77.08156206],
  ['fis', 'Facultad de Ciencias Físicas', 'Físicas', '⚛️', -12.06016368, -77.08185861],
  ['eco', 'Fac. Ciencias Económicas y Ciencias Contables', 'Económicas / Contables', '📊', -12.05920587, -77.08063329],
  ['let', 'Facultad de Letras y Ciencias Humanas', 'Letras', '📖', -12.05749539, -77.08132975],
  ['cli', 'Clínica Universitaria', 'Clínica', '🏥', -12.05685094, -77.08017989],
  ['edf', 'E.P. Educación Física', 'Educación Física', '🏃', -12.05540800, -77.08371970],
  ['geo2', 'E.P. Geografía e Ingeniería Geográfica', 'Geografía', '🌎', -12.05577897, -77.08474720],
  ['odo', 'Facultad de Odontología', 'Odontología', '🦷', -12.05480619, -77.08497052],
  ['econ2', 'Facultad de Ciencias Económicas – Pabellón Nuevo', 'Económicas nuevo', '📈', -12.05412347, -77.08472101],
  ['sis', 'Facultad de Ingeniería de Sistemas', 'Sistemas', '💻', -12.05377209, -77.08403234],
  ['pre', 'Centro Preuniversitario', 'Preuniversitario', '🏫', -12.05322969, -77.08404541],
  ['min', 'E.P. Ingeniería de Minas', 'Minas', '⛏️', -12.05367568, -77.08547811],
  ['psi', 'Facultad de Psicología', 'Psicología', '🧠', -12.05324887, -77.08512491],
  ['ele', 'Fac. Ingeniería Electrónica y Eléctrica – Pabellón Nuevo', 'Electrónica', '🔌', -12.05620050, -77.08556716],
  ['civil', 'E.P. Ingeniería Civil', 'Civil', '🏗️', -12.05592145, -77.08589546],
  ['mec', 'E.P. Ingeniería Mecánica de Fluidos – Pabellón Nuevo', 'Mecánica de Fluidos', '⚙️', -12.05623996, -77.08626093],
  ['pos', 'Escuela de Posgrado', 'Posgrado', '🎓', -12.05327070, -77.08406296],
  ['oca', 'Oficina Central de Admisión (OCA)', 'OCA', '📝', -12.05300322, -77.08427895],
  ['p1', 'Puerta 1 – Av. Venezuela', 'Puerta 1', '🚪', -12.06112213, -77.08617550],
  ['p2', 'Puerta 2 – Av. Universitaria', 'Puerta 2', '🚪', -12.06039968, -77.07987031],
  ['p3', 'Puerta 3 – Av. Universitaria', 'Puerta 3', '🚪', -12.05815849, -77.07971075],
  ['p7', 'Puerta 7 – Av. Germán Amézaga', 'Puerta 7', '🚪', -12.05489144, -77.08289639],
  ['p7a', 'Puerta 7A – Av. Germán Amézaga', 'Puerta 7A', '🚪', -12.05299533, -77.08307104],
  ['p8', 'Puerta 8 – Av. Óscar R. Benavides', 'Puerta 8', '🚪', -12.05298613, -77.08637159],
];

/** Normalises accents so search works with or without diacritics. */
export const normalise = (value) => String(value)
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase();

export const POI = RAW_POI.map(([id, name, short, icon, lat, lng]) => ({
  id,
  name,
  short,
  icon,
  lat,
  lng,
  category: CATEGORY_BY_ID[id] || 'faculty',
  group: CATEGORY_GROUPS[CATEGORY_BY_ID[id] || 'faculty'],
  verified: RAW_POI.findIndex((entry) => entry[0] === id) < 11,
}));

export const POI_BY_ID = Object.fromEntries(POI.map((poi) => [poi.id, poi]));

/** Graph nodes: points of interest plus surveyed junctions. */
export const NODES = {};

for (const poi of POI) {
  const [x, y] = toLocal(poi.lat, poi.lng);
  NODES[poi.id] = { x, y, name: poi.name, short: poi.short, icon: poi.icon, poi: true };
}

const addJunction = (id, x, y, name = null) => {
  NODES[id] = { x, y, name, short: null, icon: null, poi: false };
};

addJunction('g1', 718, 300, 'Puerta de la Av. Amézaga');
addJunction('g2', 470, 748, 'Puerta de la Av. Venezuela');

for (const [id, x, y] of [
  ['am', 650, 330], ['j1', 650, 400], ['j2', 630, 480], ['j3', 640, 560],
  ['j4', 590, 650], ['jr', 560, 390], ['pk', 455, 690], ['js', 450, 600],
  ['jq', 355, 600], ['jw', 210, 300], ['jn', 190, 120], ['je', 330, 130],
  ['w1', 110, 400], ['w2', 90, 560],
]) addJunction(id, x, y);

// Ring road around the stadium.
for (let index = 0; index < 12; index += 1) {
  const angle = index * Math.PI / 6;
  addJunction(`r${index}`, 408 + 115 * Math.cos(angle), 376 + 150 * Math.sin(angle));
}

/**
 * Graph edges. `stairs` marks steps, `work` marks the simulated closure and
 * `kind: 'access'` marks an approximate connector to a building or gate.
 */
export const EDGES = [];

const addEdge = (a, b, stairs = false, work = false, kind = 'path') => {
  if (!NODES[a] || !NODES[b]) throw new Error(`Unknown graph node: ${a} / ${b}`);
  EDGES.push({
    a,
    b,
    distance: Math.hypot(NODES[a].x - NODES[b].x, NODES[a].y - NODES[b].y),
    stairs: Boolean(stairs),
    work: Boolean(work),
    kind,
  });
};

for (let index = 0; index < 12; index += 1) addEdge(`r${index}`, `r${(index + 1) % 12}`);

for (const [a, b] of [
  ['g1', 'am'], ['am', 'j1'], ['j1', 'jr'], ['jr', 'r0'], ['adm', 'jr'],
  ['adm', 'j1'], ['j1', 'j2'], ['j2', 'der'], ['j2', 'soc'], ['soc', 'adm'],
  ['j2', 'j3'], ['j3', 'j4'], ['j4', 'ind'], ['j4', 'mat'], ['mat', 'pk'],
  ['pk', 'qui'], ['pk', 'g2'], ['js', 'r3'], ['js', 'j4'], ['qui', 'jq'],
  ['jq', 'r4'], ['qui', 'geo'], ['geo', 'hua'], ['hua', 'w2'], ['w2', 'w1'],
  ['w1', 'zul'], ['w1', 'jw'], ['zul', 'jn'], ['jn', 'edu'], ['edu', 'je'],
  ['je', 'r9'], ['r6', 'jw'], ['est', 'r0'], ['est', 'r6'],
]) addEdge(a, b);

addEdge('soc', 'r1', true);
addEdge('j3', 'ind', true);
addEdge('pk', 'js', false, true);

/** Connect georeferenced POIs to the nearest non-stair path without breaking topology. */
const addedPoi = POI.slice(11);
const baseEdges = EDGES.slice();
const snapped = new Map();

const projectToSegment = (point, a, b) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const denominator = dx * dx + dy * dy;
  const t = denominator
    ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / denominator))
    : 0;
  const x = a.x + t * dx;
  const y = a.y + t * dy;
  return { t, x, y, distance: Math.hypot(point.x - x, point.y - y) };
};

for (const poi of addedPoi) {
  const point = NODES[poi.id];
  let best = null;
  for (const edge of baseEdges) {
    if (edge.stairs) continue;
    const projection = projectToSegment(point, NODES[edge.a], NODES[edge.b]);
    if (!best || projection.distance < best.distance) best = { ...projection, edge };
  }
  if (!best) continue;

  let accessNode;
  if (best.t <= 0.015) accessNode = best.edge.a;
  else if (best.t >= 0.985) accessNode = best.edge.b;
  else {
    accessNode = `ac_${poi.id}`;
    NODES[accessNode] = {
      x: best.x,
      y: best.y,
      name: `Conexión peatonal a ${point.name}`,
      short: null,
      icon: null,
      poi: false,
      access: true,
    };
    if (!snapped.has(best.edge)) snapped.set(best.edge, []);
    snapped.get(best.edge).push({ id: accessNode, t: best.t });
  }
  point.accessNode = accessNode;
  point.accessDistance = best.distance;
}

const rebuiltEdges = [];
for (const edge of baseEdges) {
  const cuts = (snapped.get(edge) || []).sort((a, b) => a.t - b.t);
  if (!cuts.length) {
    rebuiltEdges.push(edge);
    continue;
  }
  let previous = edge.a;
  for (const cut of cuts) {
    rebuiltEdges.push({
      a: previous,
      b: cut.id,
      distance: Math.hypot(NODES[previous].x - NODES[cut.id].x, NODES[previous].y - NODES[cut.id].y),
      stairs: edge.stairs,
      work: edge.work,
      kind: edge.kind,
    });
    previous = cut.id;
  }
  rebuiltEdges.push({
    a: previous,
    b: edge.b,
    distance: Math.hypot(NODES[previous].x - NODES[edge.b].x, NODES[previous].y - NODES[edge.b].y),
    stairs: edge.stairs,
    work: edge.work,
    kind: edge.kind,
  });
}
EDGES.splice(0, EDGES.length, ...rebuiltEdges);
for (const poi of addedPoi) {
  const point = NODES[poi.id];
  if (point.accessNode) addEdge(poi.id, point.accessNode, false, false, 'access');
}

/** Undirected adjacency list. */
export const ADJACENCY = {};
for (const id of Object.keys(NODES)) ADJACENCY[id] = [];
for (const edge of EDGES) {
  ADJACENCY[edge.a].push({ to: edge.b, edge });
  ADJACENCY[edge.b].push({ to: edge.a, edge });
}

/** Stable identifier used for dynamic closures. */
export const edgeKey = (a, b) => [a, b].sort().join('|');

export const EDGE_BY_KEY = Object.fromEntries(
  EDGES.map((edge) => [edgeKey(edge.a, edge.b), edge]),
);

export const DEMO_CLOSURES = [
  { key: edgeKey('pk', 'js'), label: 'Cierre por obra · acceso al estacionamiento' },
];

export const graphStats = () => ({
  nodes: Object.keys(NODES).length,
  edges: EDGES.length,
  poi: POI.length,
  verifiedPoi: POI.filter((poi) => poi.verified).length,
  stairs: EDGES.filter((edge) => edge.stairs).length,
  accessConnectors: EDGES.filter((edge) => edge.kind === 'access').length,
});
