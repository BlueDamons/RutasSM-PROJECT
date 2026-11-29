/**
 * RutaSM browser application.
 *
 * Leaflet rendering, directory and sheets, route comparison, multi-stop
 * planning, simulated navigation, local reports and shareable URL state live
 * here. All place discovery, detail, category and routing data goes through
 * assets/api.js; assets/data.js and assets/router.js only supply graph
 * geometry, overlays and pure display helpers.
 */

import {
  ADJACENCY,
  DEMO_CLOSURES,
  EDGES,
  NODES,
  graphStats,
  toLatLng,
  toLocal,
} from './data.js';
import {
  MAX_STOPS,
  MODE_LABELS,
  PROFILES,
  buildSteps,
  demoClosureKeys,
  nearestNodeFromLatLng,
  optimiseStops,
} from './router.js';
import * as api from './api.js';

const $ = (id) => document.getElementById(id);
const storeKey = 'rutasm.v2.';
const modeOrder = Object.keys(MODE_LABELS);

const readStore = (name, fallback) => {
  try {
    const value = JSON.parse(localStorage.getItem(storeKey + name));
    return value ?? fallback;
  } catch {
    return fallback;
  }
};

const writeStore = (name, value) => {
  try {
    localStorage.setItem(storeKey + name, JSON.stringify(value));
  } catch {
    /* Private browsing or disabled storage: the app still works in memory. */
  }
};

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const safeDecode = (value) => {
  try { return decodeURIComponent(value); } catch { return value; }
};

const state = {
  origin: 'g1',
  destination: null,
  mode: 'fast',
  profile: readStore('profile', 'standard'),
  stops: [],
  closures: false,
  satellite: true,
  showGraph: false,
  voice: false,
  favourites: readStore('favourites', []),
  recent: readStore('recent', []),
  reports: readStore('reports', []),
  place: null,
  panel: null,
  connection: 'checking',
  categories: [],
  places: new Map(),
  directory: [],
  originMatches: [],
  stopMatches: [],
  activeResult: -1,
  originActive: -1,
  stopActive: -1,
  category: 'all',
  alternatives: [],
  route: null,
  routeError: false,
  nav: null,
  walker: null,
  hashSync: false,
  searchTimer: null,
  searchSeq: 0,
  originSeq: 0,
  stopSeq: 0,
  placeSeq: 0,
  routeSeq: 0,
};

if (!PROFILES[state.profile]) state.profile = 'standard';

/* ── Map setup ───────────────────────────────────────────────────────────── */

const map = L.map('map', { zoomControl: false, zoomSnap: 0.5, preferCanvas: true })
  .setView([-12.0576, -77.0836], 17);
L.control.zoom({ position: 'topright' }).addTo(map);

const streetLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
});
const satelliteLayer = L.tileLayer(
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  {
    maxZoom: 19,
    attribution: 'Tiles &copy; <a href="https://www.esri.com/">Esri</a> — Source: Esri, Maxar, Earthstar Geographics',
  },
);
satelliteLayer.addTo(map);

const markerLayer = L.layerGroup().addTo(map);
const routeLayer = L.layerGroup().addTo(map);
const graphLayer = L.layerGroup();
let gpsWatch = null;

const rememberPlace = (place) => {
  if (!place?.id) return place;
  state.places.set(place.id, { ...(state.places.get(place.id) || {}), ...place });
  return place;
};

const placeOf = (id) => state.places.get(id);
const labelOf = (id) => placeOf(id)?.short_name || placeOf(id)?.name
  || NODES[id]?.short || NODES[id]?.name || id;
const iconOf = (id) => placeOf(id)?.icon || NODES[id]?.icon || '📍';
const localPointOf = (id) => {
  const node = NODES[id];
  if (node) return { x: node.x, y: node.y };
  const place = placeOf(id);
  if (Number.isFinite(place?.lat) && Number.isFinite(place?.lng)) {
    const [x, y] = toLocal(place.lat, place.lng);
    return { x, y };
  }
  return null;
};
const pointOf = (id) => {
  const node = NODES[id];
  if (node) return toLatLng(node.x, node.y);
  const place = placeOf(id);
  if (Number.isFinite(place?.lat) && Number.isFinite(place?.lng)) {
    return { lat: place.lat, lng: place.lng };
  }
  return null;
};
const minutes = (seconds) => `${Math.max(1, Math.round(seconds / 60))} min`;
const metres = (value) => `${Math.round(value)} m`;

/* ── Small UI helpers ────────────────────────────────────────────────────── */

let toastTimer = null;
function toast(message) {
  const node = $('toast');
  node.textContent = message;
  node.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('show'), 4200);
}

function setConnection(status) {
  const next = status === 'live' ? 'live'
    : status === 'offline-snapshot' ? 'offline-snapshot' : 'checking';
  state.connection = next;
  const badge = $('connectionBadge');
  badge.dataset.status = next;
  badge.textContent = next === 'live' ? 'En línea'
    : next === 'offline-snapshot' ? 'offline-snapshot' : 'Conectando…';
  badge.title = next === 'live'
    ? 'API conectada: los datos están actualizados.'
    : 'API no disponible: se usa la copia local del campus.';
}

let statusTimer = null;
async function refreshConnection() {
  try {
    setConnection(await api.status());
  } catch {
    setConnection('offline-snapshot');
  }
}
function queueStatusRefresh() {
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { refreshConnection(); }, 250);
}

function showPanel(name) {
  state.panel = name;
  for (const [panelName, id] of [['place', 'placeSheet'], ['route', 'routeSheet']]) {
    const element = $(id);
    if (panelName === name) {
      element.hidden = false;
      requestAnimationFrame(() => element.classList.add('show'));
    } else {
      element.classList.remove('show');
      element.hidden = true;
    }
  }
  document.body.classList.toggle('panel-open', Boolean(name));
}

/* Keep an input's listbox semantics in sync with the rendered options. */
function syncCombo(inputId, prefix, items, activeIndex, expanded) {
  const input = $(inputId);
  input.setAttribute('aria-expanded', String(expanded));
  const active = activeIndex >= 0 && items[activeIndex]
    ? `${prefix}${items[activeIndex].id}` : null;
  if (active) input.setAttribute('aria-activedescendant', active);
  else input.removeAttribute('aria-activedescendant');
}

function syncDirectoryExpanded() {
  $('q').setAttribute('aria-expanded', String(
    $('results').classList.contains('open') || window.innerWidth > 860,
  ));
}

function pinHtml(id, variant) {
  const label = placeOf(id)?.short_name || labelOf(id);
  return `<div class="pin ${variant}"><i><span>${escapeHtml(iconOf(id))}</span></i><em>${escapeHtml(label)}</em></div>`;
}

function addPin(id, variant, zIndex, handler) {
  const point = pointOf(id);
  if (!point) return null;
  const marker = L.marker(point, {
    icon: L.divIcon({
      className: '',
      html: pinHtml(id, variant),
      iconSize: [96, 58],
      iconAnchor: [40, 44],
    }),
    zIndexOffset: zIndex,
    keyboard: false,
  }).addTo(markerLayer);
  if (handler) marker.on('click', handler);
  return marker;
}

function edgeBetween(a, b) {
  return ADJACENCY[a]?.find((item) => item.to === b)?.edge || null;
}

/* ── Map rendering ───────────────────────────────────────────────────────── */

function renderMarkers() {
  markerLayer.clearLayers();
  const hidden = new Set([state.origin, state.destination, ...state.stops]);
  for (const place of state.directory) {
    if (hidden.has(place.id)) continue;
    addPin(place.id, '', 0, () => openPlace(place.id));
  }

  if (state.closures) {
    for (const edge of EDGES.filter((item) => item.work)) {
      const midpoint = {
        x: (NODES[edge.a].x + NODES[edge.b].x) / 2,
        y: (NODES[edge.a].y + NODES[edge.b].y) / 2,
      };
      const marker = L.marker(toLatLng(midpoint.x, midpoint.y), {
        icon: L.divIcon({
          className: '',
          html: '<div style="font-size:26px">🚧</div>',
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        }),
        zIndexOffset: 400,
        keyboard: false,
      }).addTo(markerLayer);
      marker.bindPopup(escapeHtml(DEMO_CLOSURES[0]?.label || 'Cierre simulado'));
    }
  }

  for (const id of state.stops) addPin(id, 'via', 300, () => openPlace(id));
  if (state.origin) addPin(state.origin, 'from', 500);
  if (state.destination) addPin(state.destination, 'to', 600);
  else if (state.place) addPin(state.place.id, 'selected', 600);

  for (const report of state.reports.filter((item) => NODES[item.node])) {
    const marker = L.marker(pointOf(report.node), {
      icon: L.divIcon({
        className: '',
        html: '<div class="pin report"><i><span>⚑</span></i></div>',
        iconSize: [40, 48],
        iconAnchor: [20, 42],
      }),
      keyboard: false,
    }).addTo(markerLayer);
    marker.bindPopup(`<b>${escapeHtml(report.type)}</b><br>${escapeHtml(report.text)}<br><small>Guardado localmente · ${new Date(report.at).toLocaleString('es-PE')}</small>`);
  }
}

function drawPolyline(path, style, bounds) {
  const casing = style.color === '#ffffff';
  for (let index = 0; index < path.length - 1; index += 1) {
    const from = path[index];
    const to = path[index + 1];
    const edge = edgeBetween(from, to);
    const approximate = !NODES[from] || !NODES[to] || edge?.kind === 'access';
    const points = [pointOf(from), pointOf(to)];
    if (points.some((point) => !point)) continue;
    points.forEach((point) => bounds.extend(point));
    L.polyline(points, {
      color: casing ? '#ffffff' : approximate ? '#e37400' : edge?.stairs ? '#f5b400' : style.color,
      weight: casing ? style.weight : approximate ? Math.max(3, style.weight - 2) : style.weight,
      opacity: style.opacity ?? 1,
      dashArray: casing ? null : approximate ? '6 7' : edge?.stairs ? '3 5' : null,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(routeLayer);
  }
}

function renderRoute({ fit = true } = {}) {
  routeLayer.clearLayers();
  if (!state.route?.path?.length) return;
  const bounds = L.latLngBounds([]);
  drawPolyline(state.route.path, { color: '#ffffff', weight: 11, opacity: 0.95 }, bounds);
  drawPolyline(state.route.path, { color: '#1a73e8', weight: 6 }, bounds);
  if (fit && bounds.isValid()) {
    const mobile = window.innerWidth <= 860;
    const bottomPad = mobile
      ? state.panel === 'route' ? Math.min(window.innerHeight * 0.5, 420)
        : state.panel === 'place' ? Math.min(window.innerHeight * 0.4, 320) : 90
      : 80;
    map.fitBounds(bounds, {
      paddingTopLeft: mobile ? [50, 170] : [32, 60],
      paddingBottomRight: mobile ? [50, bottomPad] : [32, bottomPad],
      maxZoom: 18,
    });
  }
}

/* ── Sheets ──────────────────────────────────────────────────────────────── */

function renderFilters() {
  const chips = [
    { id: 'all', name: 'Todos', icon: '▦' },
    ...state.categories.map((category) => ({
      id: category.id,
      name: category.name,
      count: category.place_count,
    })),
    { id: 'fav', name: '★ Favoritos' },
  ];
  if (!chips.some((chip) => chip.id === state.category)) state.category = 'all';
  $('filters').innerHTML = chips.map((chip) => `
    <button class="filter ${chip.id === state.category ? 'on' : ''}" type="button"
      data-category="${escapeHtml(chip.id)}" aria-pressed="${chip.id === state.category}">
      ${escapeHtml(chip.name)}${Number.isFinite(chip.count) ? `<small>${chip.count}</small>` : ''}
    </button>
  `).join('');
}

function renderResults() {
  const list = state.directory;
  const heading = `<div class="hint">${list.length} ${list.length === 1 ? 'lugar' : 'lugares'} · usa ↑ ↓ y Enter para elegir</div>`;
  $('results').innerHTML = heading + (list.length ? list.map((place, index) => `
    <div id="place-opt-${escapeHtml(place.id)}" class="result ${index === state.activeResult ? 'active' : ''}" role="option"
      aria-selected="${index === state.activeResult}" data-id="${escapeHtml(place.id)}">
      <span class="glyph" aria-hidden="true">${escapeHtml(place.icon || '📍')}</span>
      <span class="label"><b>${escapeHtml(place.name)}</b><small>${escapeHtml(place.category_name || 'Lugar')} · ${escapeHtml(place.building || 'Ciudad Universitaria')}</small></span>
      <button class="star ${state.favourites.includes(place.id) ? '' : 'off'}" type="button"
        data-fav="${escapeHtml(place.id)}" aria-label="${state.favourites.includes(place.id) ? 'Quitar de favoritos' : 'Añadir a favoritos'}">★</button>
    </div>
  `).join('') : '<div class="empty">Sin resultados. Prueba con otro nombre o categoría.</div>');
  syncCombo('q', 'place-opt-', list, state.activeResult,
    $('results').classList.contains('open') || window.innerWidth > 860);
}

function renderPlaceSheet() {
  const place = state.place;
  if (!place) return;
  const needsNotice = place.approximate_location === true || place.verified === false;
  const saved = state.favourites.includes(place.id);
  $('placeIcon').textContent = place.icon || '📍';
  $('placeName').textContent = place.name;
  $('placeLocation').textContent = [
    place.building,
    place.floor ? `Piso ${place.floor}` : null,
    'Ciudad Universitaria',
  ].filter(Boolean).join(' · ');
  $('placeDescription').hidden = !place.description;
  $('placeDescription').textContent = place.description || '';
  $('placeNotice').hidden = !needsNotice;
  $('placeNotice').textContent = needsNotice
    ? 'Ubicación aproximada: este lugar no tiene coordenadas verificadas. El punto y la ruta pueden desviarse unos metros.'
    : '';
  $('placeCategory').textContent = place.category_name || 'Sin categoría';
  $('placeBuilding').textContent = place.building || 'No registrado';
  $('placeFloor').textContent = place.floor || 'No registrado';
  $('placeHours').textContent = place.hours || 'Horario no disponible';
  const kindLabels = { formal: 'formal', student: 'estudiantil', old: 'antiguo' };
  $('placeAliases').innerHTML = place.aliases?.length
    ? place.aliases.map((alias) => `<li>${escapeHtml(alias.alias)} <small>· ${escapeHtml(kindLabels[alias.kind] || alias.kind || 'alias')}</small></li>`).join('')
    : '<li>Sin alias registrados.</li>';
  $('savePlace').textContent = saved ? '★ Guardado' : '☆ Guardar';
  $('savePlace').setAttribute('aria-pressed', String(saved));
}

function renderStops() {
  $('stops').innerHTML = state.stops.map((id, index) => `
    <span class="stop-chip">${index + 1}. ${escapeHtml(labelOf(id))}
      <button type="button" data-remove="${escapeHtml(id)}" aria-label="Quitar parada ${escapeHtml(labelOf(id))}">×</button>
    </span>
  `).join('');
}

function renderAlternatives() {
  const container = $('alts');
  container.hidden = Boolean(state.nav);
  if (!state.destination || !state.alternatives.length) {
    container.innerHTML = '';
    return;
  }
  const best = Math.min(...state.alternatives
    .map((item) => item.route?.duration)
    .filter(Number.isFinite));
  container.innerHTML = modeOrder.map((mode) => {
    const item = state.alternatives.find((entry) => entry.mode === mode);
    const route = item?.route;
    const extra = Number.isFinite(best) && route ? route.duration - best : 0;
    return `
      <button class="alt ${mode === state.mode ? 'on' : ''}" type="button" data-mode="${mode}"
        aria-pressed="${mode === state.mode}" ${route && !state.nav ? '' : 'disabled'}>
        <span class="name">${escapeHtml(MODE_LABELS[mode])}</span>
        <span class="time">${route ? minutes(route.duration) : '—'}</span>
        <span class="meta">${route ? `${metres(route.distance)}${extra > 30 ? ` · +${Math.round(extra / 60)} min` : ''}` : 'Sin ruta'}</span>
      </button>
    `;
  }).join('');
}

function renderSteps() {
  const container = $('steps');
  const steps = state.route?.steps || [];
  if (!steps.length) {
    container.hidden = true;
    container.innerHTML = '';
    return;
  }
  container.hidden = false;
  container.innerHTML = `<ol>${steps.map((step, index) => `
    <li data-step="${index}" class="${state.nav && index === state.nav.stepIndex ? 'current' : ''}">
      ${escapeHtml(step.icon || '➡️')} ${escapeHtml(step.text)} <small>${metres(step.distance)}</small>
    </li>
  `).join('')}</ol>`;
}

function renderRouteSheet() {
  if (!state.destination) {
    $('destName').textContent = 'Selecciona un destino';
    $('routeSummary').textContent = '';
    $('destField').textContent = '—';
    $('alts').hidden = Boolean(state.nav);
    $('alts').innerHTML = '';
    $('go').disabled = true;
    return;
  }
  const originInput = $('originSearch');
  if (document.activeElement !== originInput) originInput.value = labelOf(state.origin);
  $('clearOrigin').hidden = !originInput.value;
  $('destName').textContent = labelOf(state.destination);
  $('destField').textContent = labelOf(state.destination);
  if (state.routeError) $('routeSummary').textContent = 'No encontramos una ruta con las restricciones actuales.';
  else if (state.route) {
    const stairs = state.route.stairs ? ` · ${state.route.stairs} tramo(s) con escaleras` : '';
    $('routeSummary').textContent = `${metres(state.route.distance)} · ${minutes(state.route.duration)} · ${state.route.steps?.length || 0} indicaciones${stairs}`;
  } else $('routeSummary').textContent = 'Calculando la mejor ruta…';
  renderStops();
  renderAlternatives();
  renderSteps();
  $('go').disabled = !state.route;
}

/* ── Catalogue through the API client ────────────────────────────────────── */

async function loadCategories() {
  try {
    state.categories = await api.categories();
  } catch {
    state.categories = [];
  }
  renderFilters();
}

async function loadDirectory() {
  const seq = ++state.searchSeq;
  const query = $('q').value.trim();
  const category = state.category;
  let list;
  try {
    list = await api.search(query, {
      category: category === 'all' || category === 'fav' ? undefined : category,
      limit: 100,
    });
  } catch {
    list = [];
    toast('No se pudo consultar el directorio.');
  }
  if (seq !== state.searchSeq) return;
  list.forEach(rememberPlace);
  if (category === 'fav') list = list.filter((place) => state.favourites.includes(place.id));
  if (!query && category === 'all') {
    const rank = (id) => {
      const index = state.recent.indexOf(id);
      return index < 0 ? Number.MAX_SAFE_INTEGER : index;
    };
    list = [...list].sort((a, b) => rank(a.id) - rank(b.id));
  }
  state.directory = list;
  renderResults();
  renderMarkers();
  queueStatusRefresh();
}

function scheduleSearch() {
  clearTimeout(state.searchTimer);
  state.searchTimer = setTimeout(() => { loadDirectory(); }, 160);
}

function rememberRecent(id) {
  state.recent = [id, ...state.recent.filter((item) => item !== id)].slice(0, 8);
  writeStore('recent', state.recent);
}

async function openPlace(id, { fromHash = false } = {}) {
  const seq = ++state.placeSeq;
  try {
    const detail = await api.getPlace(id);
    if (seq !== state.placeSeq) return;
    rememberPlace(detail);
    state.place = detail;
    rememberRecent(id);
    showPanel('place');
    renderPlaceSheet();
    renderMarkers();
    writeHash();
    queueStatusRefresh();
    const point = pointOf(id);
    if (point) map.panTo(point, { animate: true });
  } catch {
    if (fromHash) invalidDeepLink();
    else toast('No se pudo abrir la ficha del lugar.');
  }
}

function toggleFavourite(id) {
  state.favourites = state.favourites.includes(id)
    ? state.favourites.filter((item) => item !== id)
    : [...state.favourites, id];
  writeStore('favourites', state.favourites);
  if (state.category === 'fav') loadDirectory();
  else renderResults();
  if (state.place?.id === id) renderPlaceSheet();
}

/* ── Routing through the API client ──────────────────────────────────────── */

async function recalculate({ fit = true } = {}) {
  const seq = ++state.routeSeq;
  stopNavigation(false);
  state.routeError = false;
  if (!state.destination) {
    state.route = null;
    state.alternatives = [];
    renderMarkers();
    renderRoute({ fit: false });
    renderRouteSheet();
    if (!(state.panel === 'place' && state.place)) showPanel(null);
    writeHash();
    return;
  }

  if (!(state.panel === 'place' && state.place)) showPanel('route');
  const payload = {
    from: state.origin,
    to: state.destination,
    via: [...state.stops],
    mode: state.mode,
    profile: state.profile,
    closures: state.closures ? demoClosureKeys() : [],
  };
  const settled = await Promise.all(modeOrder.map((mode) => api.route({ ...payload, mode })
    .then((route) => ({ mode, route }))
    .catch(() => ({ mode, route: null }))));
  if (seq !== state.routeSeq) return;

  state.alternatives = settled;
  const selected = settled.find((item) => item.mode === state.mode && item.route)
    || settled.find((item) => item.route);
  state.mode = selected?.mode || state.mode;
  state.route = selected?.route || null;
  state.routeError = !state.route;
  if (state.route) rememberRecent(state.destination);
  renderMarkers();
  renderRoute({ fit });
  renderRouteSheet();
  writeHash();
  queueStatusRefresh();
  if (state.routeError) {
    toast('No encontramos una ruta con las restricciones actuales. Prueba otro criterio o quita el cierre.');
  }
}

function chooseAlternative(mode) {
  const chosen = state.alternatives.find((item) => item.mode === mode && item.route);
  if (!chosen) return;
  if (state.nav) stopNavigation(false);
  state.mode = mode;
  state.route = chosen.route;
  state.routeError = false;
  renderRoute({ fit: false });
  renderRouteSheet();
  writeHash();
}

/* ── Shareable state ─────────────────────────────────────────────────────── */

function writeHash() {
  if (state.hashSync) return;
  let next = '#/';
  if (state.panel === 'place' && state.place) next = `#/p/${encodeURIComponent(state.place.id)}`;
  else if (state.destination) {
    const via = state.stops.length ? `?via=${state.stops.join(',')}` : '';
    next = `#/r/${state.origin}/${state.destination}/${state.mode}/${state.profile}${via}`;
  }
  if (location.hash !== next) history.replaceState(null, '', next);
}

function invalidDeepLink() {
  stopNavigation(false);
  state.destination = null;
  state.stops = [];
  state.place = null;
  state.route = null;
  state.alternatives = [];
  showPanel(null);
  renderMarkers();
  renderRoute({ fit: false });
  if (location.hash !== '#/') history.replaceState(null, '', '#/');
  toast('Ese enlace no es válido; se mostró el directorio.');
}

function readHash() {
  const placeMatch = location.hash.match(/^#\/p\/([^/?]+)/);
  if (placeMatch) {
    openPlace(safeDecode(placeMatch[1]), { fromHash: true });
    return true;
  }
  const match = location.hash.match(/^#\/r\/([^/?]+)\/([^/?]+)\/([^/?]+)(?:\/([^/?]+))?(?:\?via=([^&]+))?/);
  if (!match) return false;
  const origin = safeDecode(match[1]);
  const destination = safeDecode(match[2]);
  if ((!NODES[origin] && !placeOf(origin)) || (!NODES[destination] && !placeOf(destination))) {
    invalidDeepLink();
    return true;
  }
  state.origin = origin;
  state.destination = destination;
  if (MODE_LABELS[match[3]]) state.mode = match[3];
  if (PROFILES[match[4]]) state.profile = match[4];
  state.stops = (match[5] || '').split(',')
    .map(safeDecode)
    .filter((id) => id && (NODES[id] || placeOf(id)))
    .slice(0, MAX_STOPS);
  showPanel('route');
  recalculate({ fit: false });
  return true;
}

async function copyLink(message) {
  writeHash();
  try {
    await navigator.clipboard.writeText(location.href);
    toast(message);
  } catch {
    toast('No se pudo copiar. Puedes compartir la dirección del navegador.');
  }
}

/* ── Simulated navigation ────────────────────────────────────────────────── */

function stopNavigation(reset = true) {
  if (state.nav) {
    cancelAnimationFrame(state.nav.frame);
    state.walker?.remove();
    state.walker = null;
  }
  state.nav = null;
  $('navBanner').hidden = true;
  $('navActions').hidden = true;
  $('progress').hidden = true;
  $('go').textContent = 'Iniciar caminata';
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  renderAlternatives();
  if (reset || !state.destination) renderSteps();
}

function speak(text) {
  if (!state.voice || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'es-PE';
  utterance.rate = 1;
  window.speechSynthesis.speak(utterance);
}

function startNavigation() {
  if (!state.route || state.nav) return;
  const points = state.route.path.map((id) => localPointOf(id));
  if (points.some((point) => !point) || points.length < 2) {
    toast('No podemos animar la caminata en este tramo.');
    return;
  }
  const cumulative = [0];
  for (let index = 1; index < points.length; index += 1) {
    cumulative.push(cumulative[index - 1] + Math.hypot(
      points[index].x - points[index - 1].x,
      points[index].y - points[index - 1].y,
    ));
  }
  const total = cumulative.at(-1);
  if (!total) return;
  const speed = Math.max(total / 14, 24);
  const walker = L.marker(pointOf(state.route.path[0]), {
    icon: L.divIcon({ className: '', html: '<div class="dot"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }),
    zIndexOffset: 900,
    keyboard: false,
  }).addTo(markerLayer);

  state.walker = walker;
  state.nav = { frame: 0, start: null, stepIndex: -1, total };
  $('navBanner').hidden = false;
  $('navActions').hidden = false;
  $('progress').hidden = false;
  $('go').textContent = 'Reiniciar caminata';
  renderAlternatives();
  renderSteps();

  const frame = (timestamp) => {
    if (!state.nav) return;
    if (state.nav.start === null) state.nav.start = timestamp;
    const travelled = Math.min((timestamp - state.nav.start) / 1000 * speed, total);
    let segment = 1;
    while (segment < cumulative.length - 1 && cumulative[segment] < travelled) segment += 1;
    const ratio = (travelled - cumulative[segment - 1]) / ((cumulative[segment] - cumulative[segment - 1]) || 1);
    const x = points[segment - 1].x + (points[segment].x - points[segment - 1].x) * ratio;
    const y = points[segment - 1].y + (points[segment].y - points[segment - 1].y) * ratio;
    const position = toLatLng(x, y);
    walker.setLatLng(position);
    map.panTo(position, { animate: false });
    $('progressBar').style.width = `${Math.round(travelled / total * 100)}%`;

    const steps = state.route?.steps || [];
    const stepIndex = travelled >= total
      ? steps.length - 1
      : Math.max(0, steps.findIndex((step) => segment - 1 >= Number(step.from) && segment - 1 < Number(step.to)));
    if (stepIndex !== state.nav.stepIndex) {
      state.nav.stepIndex = stepIndex;
      const step = steps[stepIndex];
      $('navIcon').textContent = step?.icon || '⬆️';
      $('navText').textContent = step?.text || 'Sigue el sendero marcado';
      const walkingSpeed = state.route.distance / Math.max(state.route.duration, 1) || 1.4;
      $('navMeta').textContent = `${metres(total - travelled)} restantes · ${minutes((total - travelled) / walkingSpeed)} aprox.`;
      speak(step?.text || '');
      renderSteps();
    }

    if (travelled < total) {
      state.nav.frame = requestAnimationFrame(frame);
    } else {
      toast(`¡Llegaste a ${labelOf(state.destination)}!`);
      stopNavigation(false);
      setTimeout(() => recalculate({ fit: false }), 1400);
    }
  };
  state.nav.frame = requestAnimationFrame(frame);
}

/* ── Guided tour ─────────────────────────────────────────────────────────── */

const tourSteps = [
  {
    title: 'Bienvenido a RutaSM',
    text: 'Un directorio de lugares, fichas con nombres alternos y un mapa peatonal de la UNMSM con rutas calculadas por nuestro propio motor.',
    apply() {
      state.origin = 'g1'; state.destination = null; state.stops = []; state.place = null;
      recalculate();
    },
  },
  {
    title: '1. Busca y elige',
    text: 'Busca un destino en el directorio o toca su ícono en el mapa. Aquí vamos de la Av. Amézaga a la Facultad de Educación.',
    apply() { state.origin = 'g1'; state.destination = 'edu'; state.stops = []; recalculate(); },
  },
  {
    title: '2. Compara y personaliza',
    text: 'Cambia entre ruta rápida, corta y accesible. Ajusta tu perfil de movilidad en el botón de información.',
    apply() { state.origin = 'soc'; state.destination = 'ind'; state.mode = 'accessible'; recalculate(); },
  },
  {
    title: '3. Obras, paradas y caminata',
    text: 'Cierra un tramo con 🚧, añade paradas con «+ Parada» y prueba «Iniciar caminata» para ver indicaciones y voz.',
    apply() {
      state.origin = 'g2'; state.destination = 'est'; state.mode = 'fast';
      state.closures = true;
      $('works').classList.add('on');
      $('works').setAttribute('aria-pressed', 'true');
      recalculate();
    },
  },
];
let tourIndex = 0;

function showTour(index) {
  tourIndex = index;
  $('tour').hidden = false;
  const step = tourSteps[index];
  $('tourTitle').textContent = step.title;
  $('tourText').textContent = step.text;
  $('tourDots').textContent = '●'.repeat(index + 1) + '○'.repeat(tourSteps.length - index - 1);
  $('tourNext').textContent = index === tourSteps.length - 1 ? 'Empezar' : 'Siguiente';
  step.apply();
}

function hideTour() {
  $('tour').hidden = true;
  writeStore('tourSeen', true);
}

/* ── Events: directory search ────────────────────────────────────────────── */

$('q').addEventListener('input', () => {
  state.activeResult = -1;
  $('clear').hidden = !$('q').value;
  $('results').classList.add('open');
  syncDirectoryExpanded();
  scheduleSearch();
});
$('q').addEventListener('focus', () => {
  $('q').select();
  $('results').classList.add('open');
  renderResults();
  syncDirectoryExpanded();
});
$('q').addEventListener('keydown', (event) => {
  const list = state.directory;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    state.activeResult = Math.max(0, Math.min(
      list.length - 1,
      state.activeResult + (event.key === 'ArrowDown' ? 1 : -1),
    ));
    renderResults();
  } else if (event.key === 'Enter' && list[state.activeResult]) {
    event.preventDefault();
    openPlace(list[state.activeResult].id);
  } else if (event.key === 'Escape') {
    $('results').classList.remove('open');
    state.activeResult = -1;
    renderResults();
    syncDirectoryExpanded();
    $('q').blur();
  }
});
$('clear').addEventListener('click', () => {
  $('q').value = '';
  $('clear').hidden = true;
  $('q').focus();
  loadDirectory();
});
$('results').addEventListener('click', (event) => {
  const favourite = event.target.closest('[data-fav]');
  if (favourite) {
    event.stopPropagation();
    toggleFavourite(favourite.dataset.fav);
    return;
  }
  const option = event.target.closest('[data-id]');
  if (option) {
    $('results').classList.remove('open');
    syncDirectoryExpanded();
    $('q').blur();
    openPlace(option.dataset.id);
  }
});

$('filters').addEventListener('click', (event) => {
  const button = event.target.closest('.filter');
  if (!button) return;
  state.category = button.dataset.category;
  state.activeResult = -1;
  renderFilters();
  loadDirectory();
});

document.addEventListener('click', (event) => {
  if (!event.target.closest('.sidebar-top') && !event.target.closest('#results')) {
    $('results').classList.remove('open');
    state.activeResult = -1;
    renderResults();
    syncDirectoryExpanded();
  }
  if (!event.target.closest('.route-fields')) hideOriginResults();
});

/* ── Events: place sheet ─────────────────────────────────────────────────── */

$('closePlace').addEventListener('click', () => {
  state.place = null;
  showPanel(state.destination ? 'route' : null);
  renderMarkers();
  writeHash();
});
$('directions').addEventListener('click', () => {
  if (!state.place) return;
  state.destination = state.place.id;
  state.place = null;
  showPanel('route');
  renderMarkers();
  recalculate();
});
$('savePlace').addEventListener('click', () => {
  if (state.place) toggleFavourite(state.place.id);
});
$('sharePlace').addEventListener('click', () => {
  if (state.place) copyLink('Enlace del lugar copiado al portapapeles.');
});

/* ── Events: origin and stop pickers ─────────────────────────────────────── */

async function loadOriginResults() {
  const query = $('originSearch').value.trim();
  const seq = ++state.originSeq;
  let list;
  try {
    list = await api.search(query, { limit: 20 });
  } catch {
    list = [];
  }
  if (seq !== state.originSeq) return;
  list.forEach(rememberPlace);
  state.originMatches = list.filter((place) => place.id !== state.destination && !state.stops.includes(place.id));
  state.originActive = -1;
  renderOriginResults();
  queueStatusRefresh();
}

function renderOriginResults() {
  const list = state.originMatches;
  $('originResults').hidden = false;
  $('originResults').innerHTML = `<div class="hint">${list.length} ${list.length === 1 ? 'origen' : 'orígenes'} disponibles</div>`
    + (list.length ? list.map((place, index) => `
      <div id="origin-opt-${escapeHtml(place.id)}" class="result ${index === state.originActive ? 'active' : ''}" role="option"
        aria-selected="${index === state.originActive}" data-id="${escapeHtml(place.id)}">
        <span class="glyph" aria-hidden="true">${escapeHtml(place.icon || '📍')}</span>
        <span class="label"><b>${escapeHtml(place.name)}</b><small>${escapeHtml(place.category_name || 'Lugar')}</small></span>
      </div>
    `).join('') : '<div class="empty">Sin orígenes disponibles.</div>');
  syncCombo('originSearch', 'origin-opt-', list, state.originActive, true);
}

function hideOriginResults() {
  $('originResults').hidden = true;
  syncCombo('originSearch', 'origin-opt-', [], -1, false);
  state.originActive = -1;
}

function chooseOrigin(id) {
  state.origin = id;
  rememberRecent(id);
  hideOriginResults();
  renderRouteSheet();
  renderMarkers();
  recalculate({ fit: false });
}

$('originSearch').addEventListener('input', () => {
  $('clearOrigin').hidden = !$('originSearch').value;
  loadOriginResults();
});
$('originSearch').addEventListener('focus', () => {
  $('originSearch').select();
  loadOriginResults();
});
$('originSearch').addEventListener('keydown', (event) => {
  const list = state.originMatches;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    state.originActive = Math.max(0, Math.min(
      list.length - 1,
      state.originActive + (event.key === 'ArrowDown' ? 1 : -1),
    ));
    renderOriginResults();
  } else if (event.key === 'Enter' && list[state.originActive]) {
    event.preventDefault();
    chooseOrigin(list[state.originActive].id);
  } else if (event.key === 'Escape') hideOriginResults();
});
$('clearOrigin').addEventListener('click', () => {
  $('originSearch').value = '';
  $('clearOrigin').hidden = true;
  $('originSearch').focus();
});
$('originResults').addEventListener('click', (event) => {
  const option = event.target.closest('[data-id]');
  if (option) chooseOrigin(option.dataset.id);
});

async function loadStopResults() {
  const query = $('stopSearch').value.trim();
  const seq = ++state.stopSeq;
  let list;
  try {
    list = await api.search(query, { limit: 30 });
  } catch {
    list = [];
  }
  if (seq !== state.stopSeq) return;
  list.forEach(rememberPlace);
  state.stopMatches = list.filter((place) => place.id !== state.origin
    && place.id !== state.destination && !state.stops.includes(place.id));
  state.stopActive = -1;
  renderStopResults();
  queueStatusRefresh();
}

function renderStopResults() {
  const list = state.stopMatches;
  $('stopResults').innerHTML = `<div class="hint">${list.length} ${list.length === 1 ? 'parada' : 'paradas'} disponibles</div>`
    + (list.length ? list.map((place, index) => `
      <div id="stop-opt-${escapeHtml(place.id)}" class="result ${index === state.stopActive ? 'active' : ''}" role="option"
        aria-selected="${index === state.stopActive}" data-id="${escapeHtml(place.id)}">
        <span class="glyph" aria-hidden="true">${escapeHtml(place.icon || '📍')}</span>
        <span class="label"><b>${escapeHtml(place.name)}</b><small>${escapeHtml(place.category_name || 'Lugar')}</small></span>
      </div>
    `).join('') : '<div class="empty">Sin destinos disponibles.</div>');
  syncCombo('stopSearch', 'stop-opt-', list, state.stopActive, true);
}

function addStop(id) {
  if (state.stops.includes(id) || id === state.origin || id === state.destination) {
    toast('Ese destino ya está en la ruta.');
    return;
  }
  if (state.stops.length >= MAX_STOPS) {
    toast(`El máximo es ${MAX_STOPS} paradas intermedias.`);
    return;
  }
  state.stops.push(id);
  recalculate();
  loadStopResults();
}

$('addStop').addEventListener('click', () => {
  $('stopSearch').value = '';
  loadStopResults();
  $('stopsDlg').showModal();
});
$('stopsClose').addEventListener('click', () => $('stopsDlg').close());
$('stopsDlg').addEventListener('close', () => {
  syncCombo('stopSearch', 'stop-opt-', [], -1, false);
  state.stopActive = -1;
});
$('stopSearch').addEventListener('input', loadStopResults);
$('stopSearch').addEventListener('keydown', (event) => {
  const list = state.stopMatches;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    state.stopActive = Math.max(0, Math.min(
      list.length - 1,
      state.stopActive + (event.key === 'ArrowDown' ? 1 : -1),
    ));
    renderStopResults();
  } else if (event.key === 'Enter' && list[state.stopActive]) {
    event.preventDefault();
    addStop(list[state.stopActive].id);
  }
});
$('stopResults').addEventListener('click', (event) => {
  const option = event.target.closest('[data-id]');
  if (option) addStop(option.dataset.id);
});
$('stops').addEventListener('click', (event) => {
  const button = event.target.closest('[data-remove]');
  if (!button) return;
  state.stops = state.stops.filter((id) => id !== button.dataset.remove);
  recalculate();
});

/* ── Events: route sheet ─────────────────────────────────────────────────── */

$('alts').addEventListener('click', (event) => {
  const button = event.target.closest('[data-mode]');
  if (button) chooseAlternative(button.dataset.mode);
});
$('closeRoute').addEventListener('click', () => {
  state.destination = null;
  state.stops = [];
  state.route = null;
  state.alternatives = [];
  state.place = null;
  showPanel(null);
  renderMarkers();
  renderRoute({ fit: false });
  renderRouteSheet();
  writeHash();
});
$('go').addEventListener('click', () => {
  if (state.nav) {
    stopNavigation();
    recalculate({ fit: false });
  } else startNavigation();
});
$('navExit').addEventListener('click', () => { stopNavigation(); recalculate({ fit: false }); });
$('stopNav').addEventListener('click', () => { stopNavigation(); recalculate({ fit: false }); });
$('voice').addEventListener('click', () => {
  state.voice = !state.voice;
  $('voice').classList.toggle('on', state.voice);
  $('voice').setAttribute('aria-pressed', String(state.voice));
  if (!state.voice && window.speechSynthesis) window.speechSynthesis.cancel();
  toast(state.voice ? 'Guía por voz activada.' : 'Guía por voz desactivada.');
});
$('share').addEventListener('click', () => copyLink('Enlace de la ruta copiado al portapapeles.'));

/* ── Events: map tools ───────────────────────────────────────────────────── */

$('layers').addEventListener('click', () => {
  state.satellite = !state.satellite;
  map.removeLayer(state.satellite ? streetLayer : satelliteLayer);
  (state.satellite ? satelliteLayer : streetLayer).addTo(map);
  $('layers').textContent = state.satellite ? '🗺️' : '🛰️';
  $('layers').setAttribute('aria-label', state.satellite ? 'Cambiar a mapa de calles' : 'Cambiar a mapa satélite');
});

$('graph').addEventListener('click', () => {
  state.showGraph = !state.showGraph;
  $('graph').classList.toggle('on', state.showGraph);
  $('graph').setAttribute('aria-pressed', String(state.showGraph));
  if (state.showGraph) {
    graphLayer.clearLayers();
    for (const edge of EDGES) {
      const color = edge.kind === 'access' ? '#e37400' : edge.stairs ? '#f5b400' : '#33e0ff';
      L.polyline([pointOf(edge.a), pointOf(edge.b)], {
        color,
        weight: edge.kind === 'access' ? 4 : 3,
        dashArray: edge.kind === 'access' ? '5 7' : null,
        interactive: false,
      }).addTo(graphLayer);
    }
    for (const id of Object.keys(NODES)) {
      L.circleMarker(pointOf(id), { radius: 3.5, stroke: false, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(graphLayer);
    }
    graphLayer.addTo(map);
    toast('Celeste = senderos · amarillo = escaleras · naranja discontinuo = conexión aproximada.');
  } else map.removeLayer(graphLayer);
});

$('works').addEventListener('click', () => {
  state.closures = !state.closures;
  $('works').classList.toggle('on', state.closures);
  $('works').setAttribute('aria-pressed', String(state.closures));
  recalculate({ fit: false });
  toast(state.closures ? 'Cierre simulado activo: las rutas se recalcularon.' : 'Cierre simulado desactivado.');
});

$('gps').addEventListener('click', () => {
  if (gpsWatch !== null) {
    navigator.geolocation.clearWatch(gpsWatch);
    gpsWatch = null;
    $('gps').classList.remove('on');
    $('gps').setAttribute('aria-pressed', 'false');
    return;
  }
  if (!navigator.geolocation) {
    toast('Este navegador no ofrece GPS. Toca el mapa para indicar tu posición.');
    return;
  }
  $('gps').classList.add('on');
  $('gps').setAttribute('aria-pressed', 'true');
  gpsWatch = navigator.geolocation.watchPosition((position) => {
    const snapped = nearestNodeFromLatLng(position.coords.latitude, position.coords.longitude);
    if (snapped.distance > 250) {
      toast(`Estás a ${metres(snapped.distance)} del mapa del campus. Usa la simulación mientras estés fuera.`);
      return;
    }
    state.origin = snapped.id;
    renderRouteSheet();
    recalculate({ fit: false });
  }, (error) => {
    toast(`No se pudo leer el GPS: ${error.message}`);
    $('gps').classList.remove('on');
    $('gps').setAttribute('aria-pressed', 'false');
    gpsWatch = null;
  }, { enableHighAccuracy: true, maximumAge: 2000 });
});

map.on('click', (event) => {
  const snapped = nearestNodeFromLatLng(event.latlng.lat, event.latlng.lng);
  if (snapped.distance > 150) {
    toast('Toca más cerca de los senderos del campus.');
    return;
  }
  if (gpsWatch !== null) {
    navigator.geolocation.clearWatch(gpsWatch);
    gpsWatch = null;
    $('gps').classList.remove('on');
    $('gps').setAttribute('aria-pressed', 'false');
  }
  state.origin = snapped.id;
  renderRouteSheet();
  recalculate({ fit: false });
  toast(`Origen actualizado: ${labelOf(snapped.id)}`);
});

/* ── Events: dialogs ─────────────────────────────────────────────────────── */

$('algo').addEventListener('click', () => {
  $('algoCode').textContent = `Modelo: G = (V, E, w)\n\n${optimiseStops.toString()}\n\n${buildSteps.toString()}`;
  $('algoDlg').showModal();
});
$('algoClose').addEventListener('click', () => $('algoDlg').close());

$('aboutBtn').addEventListener('click', async () => {
  try {
    state.categories = await api.categories();
    renderFilters();
  } catch {
    /* The existing category chips remain usable. */
  }
  const stats = graphStats();
  const total = state.categories.reduce((sum, category) => sum + (category.place_count || 0), 0);
  const source = state.connection === 'live' ? 'datos en línea' : 'copia local';
  $('aboutStats').textContent = `${total} lugares activos en ${state.categories.length} categorías (${source}), ${stats.nodes} nodos, ${stats.edges} tramos, ${stats.stairs} tramos con escaleras y ${stats.accessConnectors} conectores aproximados.`;
  $('profile').value = state.profile;
  $('aboutDlg').showModal();
  queueStatusRefresh();
});
$('aboutClose').addEventListener('click', () => $('aboutDlg').close());
$('profile').addEventListener('change', (event) => {
  state.profile = event.target.value;
  writeStore('profile', state.profile);
  recalculate({ fit: false });
});

$('reportBtn').addEventListener('click', () => $('reportDlg').showModal());
$('reportCancel').addEventListener('click', () => $('reportDlg').close());
$('reportSave').addEventListener('click', () => {
  const text = $('reportText').value.trim();
  if (!text) {
    toast('Escribe un detalle para guardar el reporte.');
    return;
  }
  const snapped = nearestNodeFromLatLng(map.getCenter().lat, map.getCenter().lng);
  state.reports.push({
    node: snapped.id,
    type: $('reportType').value,
    text: text.slice(0, 240),
    at: Date.now(),
  });
  writeStore('reports', state.reports);
  $('reportText').value = '';
  $('reportDlg').close();
  renderMarkers();
  toast('Reporte guardado en este dispositivo (no se envía a la universidad).');
});

$('tourBtn').addEventListener('click', () => showTour(0));
$('tourNext').addEventListener('click', () => (tourIndex < tourSteps.length - 1 ? showTour(tourIndex + 1) : hideTour()));
$('tourSkip').addEventListener('click', hideTour);

window.addEventListener('hashchange', () => {
  state.hashSync = true;
  readHash();
  state.hashSync = false;
});
window.addEventListener('resize', () => {
  map.invalidateSize();
  syncDirectoryExpanded();
});
window.addEventListener('focus', () => { refreshConnection(); });

/* ── Boot ────────────────────────────────────────────────────────────────── */

async function boot() {
  renderMarkers();
  await loadCategories();
  await loadDirectory();
  const restored = readHash();
  if (!restored && !readStore('tourSeen', false)) showTour(0);
  refreshConnection();
  setInterval(() => { refreshConnection(); }, 20000);
}
boot().catch((error) => {
  console.error('RutaSM could not start:', error);
  toast('No se pudo iniciar la aplicación.');
});
