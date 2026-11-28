/**
 * RutaSM browser application.
 *
 * Responsibilities: Leaflet map rendering, search and favourites, route
 * comparison, multi-stop planning, simulated turn-by-turn navigation, local
 * reports and shareable URL state. All algorithm work lives in router.js.
 */

import {
  ADJACENCY,
  CATEGORY_LABELS,
  DEMO_CLOSURES,
  EDGES,
  NODES,
  POI_BY_ID,
  graphStats,
  toLatLng,
} from './data.js';
import {
  MAX_STOPS,
  MODE_LABELS,
  PROFILES,
  buildSteps,
  demoClosureKeys,
  nearestNodeFromLatLng,
  optimiseStops,
  searchPoi,
} from './router.js';

const $ = (id) => document.getElementById(id);
const storeKey = 'rutasm.v2.';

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
    /* Private browsing or storage disabled: the app still works in memory. */
  }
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
  route: null,
  steps: [],
  nav: null,
  hashSync: false,
  activeResult: -1,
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

const pointOf = (id) => {
  const node = NODES[id];
  return toLatLng(node.x, node.y);
};

const nodeName = (id) => NODES[id]?.name || 'un punto del mapa';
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

function pinHtml(id, variant = '') {
  const node = NODES[id];
  const icon = node.icon || '📍';
  const label = node.short || node.name;
  return `<div class="pin ${variant}"><i><span>${icon}</span></i><em>${label}</em></div>`;
}

function addPin(id, variant, zIndex, handler) {
  const marker = L.marker(pointOf(id), {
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

/* ── Rendering ───────────────────────────────────────────────────────────── */

function renderMarkers() {
  markerLayer.clearLayers();
  for (const poi of Object.values(POI_BY_ID)) {
    if (poi.id === state.destination || state.stops.includes(poi.id) || poi.id === state.origin) continue;
    addPin(poi.id, '', 0, () => chooseDestination(poi.id));
  }
  if (state.closures) {
    for (const edge of EDGES.filter((item) => item.work)) {
      const midpoint = {
        x: (NODES[edge.a].x + NODES[edge.b].x) / 2,
        y: (NODES[edge.a].y + NODES[edge.b].y) / 2,
      };
      const marker = L.marker(toLatLng(midpoint.x, midpoint.y), {
        icon: L.divIcon({ className: '', html: '<div style="font-size:26px">🚧</div>', iconSize: [32, 32], iconAnchor: [16, 16] }),
        zIndexOffset: 400,
        keyboard: false,
      }).addTo(markerLayer);
      marker.bindPopup(DEMO_CLOSURES[0].label);
    }
  }
  for (const id of state.stops) addPin(id, 'via', 300, () => chooseDestination(id));
  addPin(state.origin, 'from', 500);
  if (state.destination) addPin(state.destination, '', 600);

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
    marker.bindPopup(`<b>${report.type}</b><br>${report.text}<br><small>Guardado localmente · ${new Date(report.at).toLocaleString('es-PE')}</small>`);
  }
}

function drawPolyline(path, style, bounds) {
  for (let index = 0; index < path.length - 1; index += 1) {
    const edge = edgeBetween(path[index], path[index + 1]);
    if (!edge) continue;
    const access = edge.kind === 'access';
    const stairs = edge.stairs;
    const points = [pointOf(path[index]), pointOf(path[index + 1])];
    points.forEach((point) => bounds.extend(point));
    L.polyline(points, {
      color: access ? '#ef8b24' : stairs ? '#ffb300' : style.color,
      weight: access ? Math.max(3, style.weight - 2) : style.weight,
      opacity: style.opacity ?? 1,
      dashArray: access ? '6 7' : stairs ? '3 5' : null,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(routeLayer);
  }
}

function renderRoute({ fit = true } = {}) {
  routeLayer.clearLayers();
  if (!state.route) return;
  const bounds = L.latLngBounds([]);
  drawPolyline(state.route.path, { color: '#ffffff', weight: 11, opacity: 0.85 }, bounds);
  drawPolyline(state.route.path, { color: '#c0262d', weight: 6 }, bounds);
  if (fit && bounds.isValid()) {
    map.fitBounds(bounds, {
      paddingTopLeft: [70, 210],
      paddingBottomRight: [70, state.nav ? 220 : 300],
      maxZoom: 18,
    });
  }
}

function renderAlternatives() {
  const options = state.destination && state.route && !state.nav ? {
    mode: state.mode,
    profile: state.profile,
    closedEdges: state.closures ? demoClosureKeys() : [],
  } : null;
  if (!options) {
    $('alts').innerHTML = '';
    return;
  }
  const results = Object.keys(MODE_LABELS).map((mode) => {
    const route = optimiseStops(state.origin, state.stops, state.destination, { ...options, mode });
    return route ? { mode, route } : null;
  }).filter(Boolean);
  const bestTime = Math.min(...results.map((item) => item.route.duration));
  $('alts').innerHTML = results.map(({ mode, route }) => `
    <button class="alt ${mode === state.mode ? 'on' : ''}" type="button" data-mode="${mode}" aria-pressed="${mode === state.mode}">
      <span class="name">${MODE_LABELS[mode]}</span>
      <span class="time">${minutes(route.duration)}</span>
      <span class="meta">${metres(route.distance)}${route.duration > bestTime + 30 ? ' · +' + Math.round((route.duration - bestTime) / 60) + ' min' : ''}</span>
    </button>
  `).join('');
}

function renderSteps() {
  const container = $('steps');
  if (!state.steps.length || !state.nav) {
    container.hidden = true;
    container.innerHTML = '';
    return;
  }
  container.hidden = false;
  container.innerHTML = `<ol>${state.steps.map((step, index) => `
    <li data-step="${index}" class="${index === state.nav.stepIndex ? 'current' : ''}">${step.icon} ${step.text}</li>
  `).join('')}</ol>`;
}

function renderStops() {
  $('stops').innerHTML = state.stops.map((id, index) => `
    <span class="stop-chip">${index + 1}. ${NODES[id].name}
      <button type="button" data-remove="${id}" aria-label="Quitar parada ${NODES[id].name}">×</button>
    </span>
  `).join('');
}

function renderSheet() {
  const sheet = $('sheet');
  if (!state.destination || !state.route) {
    sheet.classList.remove('show');
    $('navBanner').hidden = true;
    return;
  }
  sheet.classList.add('show');
  $('destName').textContent = NODES[state.destination].name;
  const category = POI_BY_ID[state.destination]?.category;
  $('routeEyebrow').textContent = category ? CATEGORY_LABELS[category].toUpperCase() : 'RUTA SUGERIDA';
  const access = state.route.path.reduce((sum, id, index, path) => {
    if (index === path.length - 1) return sum;
    const edge = edgeBetween(id, path[index + 1]);
    return sum + (edge?.kind === 'access' ? edge.distance : 0);
  }, 0);
  $('originLine').textContent = `Desde ${nodeName(state.origin)} · ${metres(state.route.distance)} · ${minutes(state.route.duration)}`
    + (access > 20 ? ` · conexión estimada ${metres(access)}` : '');
  renderStops();
  renderAlternatives();
  renderSteps();
  $('go').disabled = false;
}

function recalculate({ fit = true } = {}) {
  stopNavigation(false);
  if (!state.destination) {
    state.route = null;
    state.steps = [];
    renderMarkers();
    renderRoute({ fit: false });
    renderSheet();
    return;
  }
  const closedEdges = state.closures ? demoClosureKeys() : [];
  state.route = optimiseStops(state.origin, state.stops, state.destination, {
    mode: state.mode,
    profile: state.profile,
    closedEdges,
  });
  if (!state.route) {
    toast('No encontramos una ruta con las restricciones actuales. Prueba otro criterio o quita el cierre.');
    state.steps = [];
    renderMarkers();
    renderRoute({ fit: false });
    $('alts').innerHTML = '';
    $('go').disabled = true;
    return;
  }
  state.steps = buildSteps(state.route.path);
  renderMarkers();
  renderRoute({ fit });
  renderSheet();
  writeHash();
}

/* ── Search ──────────────────────────────────────────────────────────────── */

function visiblePois() {
  const query = $('q').value;
  const group = document.querySelector('.filter.on')?.dataset.group || 'all';
  const favouritesOnly = group === 'fav';
  let list = searchPoi(query, favouritesOnly ? 'all' : group, favouritesOnly, state.favourites);
  if (!query.trim() && !favouritesOnly) {
    const rank = (id) => state.recent.indexOf(id);
    list = [...list].sort((a, b) => {
      const ra = rank(a.id) < 0 ? 999 : rank(a.id);
      const rb = rank(b.id) < 0 ? 999 : rank(b.id);
      return ra - rb;
    });
  }
  return list;
}

function renderResults() {
  const box = $('results');
  const list = visiblePois().slice(0, 40);
  const heading = !$('q').value.trim() && !document.querySelector('.filter.on')?.dataset.group?.match(/Facultades|Servicios|Accesos|Lugares/)
    ? '<div class="hint">Destinos recientes y sugeridos · usa ↑ ↓ y Enter para elegir</div>' : '';
  box.innerHTML = heading + (list.length ? list.map((poi, index) => `
    <div class="result ${index === state.activeResult ? 'active' : ''}" role="option" aria-selected="${index === state.activeResult}" data-id="${poi.id}">
      <span class="glyph" aria-hidden="true">${poi.icon}</span>
      <span class="label"><b>${poi.name}</b><small>${CATEGORY_LABELS[poi.category]} · Ciudad Universitaria</small></span>
      <button class="star ${state.favourites.includes(poi.id) ? '' : 'off'}" type="button" data-fav="${poi.id}" aria-label="${state.favourites.includes(poi.id) ? 'Quitar de favoritos' : 'Añadir a favoritos'}">★</button>
    </div>
  `).join('') : '<div class="empty">Sin resultados. Prueba con otro nombre o categoría.</div>');
  box.hidden = false;
  $('q').setAttribute('aria-expanded', 'true');
}

function hideResults() {
  $('results').hidden = true;
  $('q').setAttribute('aria-expanded', 'false');
  state.activeResult = -1;
}

function chooseDestination(id) {
  state.destination = id;
  state.recent = [id, ...state.recent.filter((item) => item !== id)].slice(0, 8);
  writeStore('recent', state.recent);
  $('q').value = NODES[id].name;
  $('clear').hidden = false;
  hideResults();
  $('q').blur();
  recalculate();
}

function toggleFavourite(id) {
  state.favourites = state.favourites.includes(id)
    ? state.favourites.filter((item) => item !== id)
    : [...state.favourites, id];
  writeStore('favourites', state.favourites);
  renderResults();
}

/* ── Shareable state ─────────────────────────────────────────────────────── */

function writeHash() {
  if (state.hashSync) return;
  const via = state.stops.length ? `?via=${state.stops.join(',')}` : '';
  const next = state.destination
    ? `#/r/${state.origin}/${state.destination}/${state.mode}/${state.profile}${via}`
    : '#/';
  if (location.hash !== next) history.replaceState(null, '', next);
}

function readHash() {
  const match = location.hash.match(/^#\/r\/([^/?]+)\/([^/?]+)\/([^/?]+)(?:\/([^/?]+))?(?:\?via=([^&]+))?/);
  if (!match || !NODES[match[1]] || !NODES[match[2]]) return false;
  state.origin = match[1];
  state.destination = match[2];
  if (MODE_LABELS[match[3]]) state.mode = match[3];
  if (PROFILES[match[4]]) state.profile = match[4];
  state.stops = (match[5] || '').split(',').filter((id) => NODES[id]).slice(0, MAX_STOPS);
  $('q').value = NODES[state.destination].name;
  $('clear').hidden = false;
  return true;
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
  if (reset) {
    renderAlternatives();
    renderSteps();
  }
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
  const points = state.route.path.map((id) => NODES[id]);
  const cumulative = [0];
  for (let index = 1; index < points.length; index += 1) {
    cumulative.push(cumulative[index - 1] + Math.hypot(
      points[index].x - points[index - 1].x,
      points[index].y - points[index - 1].y,
    ));
  }
  const total = cumulative.at(-1);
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

    const stepIndex = travelled >= total
      ? state.steps.length - 1
      : Math.max(0, state.steps.findIndex((step) => segment - 1 >= step.from && segment - 1 < step.to));
    if (stepIndex !== state.nav.stepIndex) {
      state.nav.stepIndex = stepIndex;
      const step = state.steps[stepIndex];
      $('navIcon').textContent = step?.icon || '⬆️';
      $('navText').textContent = step?.text || 'Sigue el sendero marcado';
      $('navMeta').textContent = `${metres(total - travelled)} restantes · ${minutes((total - travelled) / Math.max(state.route.distance / state.route.duration, 0.01))} aprox.`;
      speak(step?.text || '');
      renderSteps();
    }

    if (travelled < total) {
      state.nav.frame = requestAnimationFrame(frame);
    } else {
      toast(`¡Llegaste a ${nodeName(state.destination)}!`);
      stopNavigation(false);
      setTimeout(() => recalculate(), 1400);
    }
  };
  state.nav.frame = requestAnimationFrame(frame);
}

/* ── Tour ────────────────────────────────────────────────────────────────── */

const tourSteps = [
  {
    title: 'Bienvenido a RutaSM',
    text: 'Un mapa peatonal de la UNMSM con capas de calle y satélite, búsqueda de destinos y nuestro propio motor de rutas.',
    apply() { state.origin = 'g1'; state.destination = null; state.stops = []; recalculate(); },
  },
  {
    title: '1. Busca y elige',
    text: 'Escribe un destino o toca su ícono en el mapa. Aquí vamos de la Av. Amézaga a la Facultad de Educación.',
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
      state.closures = true; $('works').classList.add('on'); $('works').setAttribute('aria-pressed', 'true');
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

/* ── Events ──────────────────────────────────────────────────────────────── */

$('q').addEventListener('input', () => {
  state.activeResult = -1;
  $('clear').hidden = !$('q').value;
  renderResults();
});
$('q').addEventListener('focus', () => { $('q').select(); renderResults(); });
$('q').addEventListener('keydown', (event) => {
  const list = visiblePois();
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    state.activeResult = Math.max(0, Math.min(
      list.length - 1,
      state.activeResult + (event.key === 'ArrowDown' ? 1 : -1),
    ));
    renderResults();
  } else if (event.key === 'Enter' && state.activeResult >= 0 && list[state.activeResult]) {
    event.preventDefault();
    chooseDestination(list[state.activeResult].id);
  } else if (event.key === 'Escape') {
    hideResults();
    $('q').blur();
  }
});
$('clear').addEventListener('click', () => {
  $('q').value = '';
  $('clear').hidden = true;
  $('q').focus();
  renderResults();
});
$('results').addEventListener('click', (event) => {
  const favourite = event.target.closest('[data-fav]');
  if (favourite) {
    event.stopPropagation();
    toggleFavourite(favourite.dataset.fav);
    return;
  }
  const option = event.target.closest('[data-id]');
  if (option) chooseDestination(option.dataset.id);
});
document.addEventListener('click', (event) => {
  if (!event.target.closest('.topbar')) hideResults();
});

$('filters').addEventListener('click', (event) => {
  const button = event.target.closest('.filter');
  if (!button) return;
  document.querySelectorAll('.filter').forEach((item) => {
    item.classList.toggle('on', item === button);
    item.setAttribute('aria-pressed', String(item === button));
  });
  state.activeResult = -1;
  renderResults();
});

$('alts').addEventListener('click', (event) => {
  const button = event.target.closest('[data-mode]');
  if (!button) return;
  state.mode = button.dataset.mode;
  recalculate({ fit: false });
});

$('stops').addEventListener('click', (event) => {
  const button = event.target.closest('[data-remove]');
  if (!button) return;
  state.stops = state.stops.filter((id) => id !== button.dataset.remove);
  recalculate();
});

$('closeRoute').addEventListener('click', () => {
  state.destination = null;
  state.stops = [];
  $('q').value = '';
  $('clear').hidden = true;
  recalculate();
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
      const color = edge.kind === 'access' ? '#ef8b24' : edge.stairs ? '#ffb300' : '#33e0ff';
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
    toast('Celeste = senderos · naranja = escaleras · discontinuo = conexión aproximada.');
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
  recalculate({ fit: false });
  toast(`Origen actualizado: ${nodeName(snapped.id)}`);
});

$('algo').addEventListener('click', () => {
  $('algoCode').textContent = `Modelo: G = (V, E, w)\n\n${optimiseStops.toString()}\n\n${buildSteps.toString()}`;
  $('algoDlg').showModal();
});
$('algoClose').addEventListener('click', () => $('algoDlg').close());

$('aboutBtn').addEventListener('click', () => {
  const stats = graphStats();
  $('aboutStats').textContent = `${stats.poi} destinos (${stats.verifiedPoi} con coordenadas verificadas), ${stats.nodes} nodos, ${stats.edges} tramos y ${stats.accessConnectors} conectores aproximados.`;
  $('profile').value = state.profile;
  $('aboutDlg').showModal();
});
$('aboutClose').addEventListener('click', () => $('aboutDlg').close());
$('profile').addEventListener('change', (event) => {
  state.profile = event.target.value;
  writeStore('profile', state.profile);
  recalculate({ fit: false });
});

$('addStop').addEventListener('click', () => {
  $('stopSearch').value = '';
  renderStopResults();
  $('stopsDlg').showModal();
});
$('stopsClose').addEventListener('click', () => $('stopsDlg').close());
$('stopSearch').addEventListener('input', renderStopResults);
$('stopResults').addEventListener('click', (event) => {
  const option = event.target.closest('[data-id]');
  if (!option) return;
  const id = option.dataset.id;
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
  renderStopResults();
});

function renderStopResults() {
  const query = $('stopSearch').value;
  const list = searchPoi(query).filter((poi) =>
    poi.id !== state.origin && poi.id !== state.destination && !state.stops.includes(poi.id)).slice(0, 30);
  $('stopResults').innerHTML = list.length ? list.map((poi) => `
    <div class="result" role="option" data-id="${poi.id}">
      <span class="glyph" aria-hidden="true">${poi.icon}</span>
      <span class="label"><b>${poi.name}</b><small>${CATEGORY_LABELS[poi.category]}</small></span>
    </div>
  `).join('') : '<div class="empty">Sin destinos disponibles.</div>';
}

$('share').addEventListener('click', async () => {
  writeHash();
  try {
    await navigator.clipboard.writeText(location.href);
    toast('Enlace de la ruta copiado al portapapeles.');
  } catch {
    toast('No se pudo copiar. Puedes compartir la dirección del navegador.');
  }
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
  if (readHash()) recalculate({ fit: false });
  state.hashSync = false;
});
window.addEventListener('resize', () => map.invalidateSize());

/* ── Boot ────────────────────────────────────────────────────────────────── */

const restored = readHash();
recalculate({ fit: restored });
if (!restored && !readStore('tourSeen', false)) showTour(0);
