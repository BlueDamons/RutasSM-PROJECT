/**
 * Frontend API client with an offline campus snapshot fallback.
 *
 * Every call tries the FastAPI service first with a short timeout. The static
 * preview is served on port 8000, while the API runs on port 8001, so the
 * default base is explicit and can be overridden with window.RUTASM_API_BASE.
 * When the API cannot answer, catalogue reads and routing both come from
 * CAMPUS_SNAPSHOT through the graph-aware router in assets/router.js.
 */

import { CAMPUS_SNAPSHOT } from './campus-snapshot.js';
import { edgeKey } from './data.js';
import { MAX_STOPS, MODES, PROFILES, createRouter } from './router.js';

const configuredBase = typeof window !== 'undefined' && window.RUTASM_API_BASE
  ? window.RUTASM_API_BASE
  : (typeof window !== 'undefined' && window.location && /^https?:$/.test(window.location.protocol)
    ? window.location.origin
    : 'http://127.0.0.1:8001');
const API_BASE = String(configuredBase).replace(/\/+$/, '');
const TIMEOUT_MS = 2000;
const DEFAULT_LIMIT = 40;
const MIN_LIMIT = 1;
const MAX_LIMIT = 100;

let currentStatus = 'offline-snapshot';

const markLive = () => { currentStatus = 'live'; };
const markOffline = () => { currentStatus = 'offline-snapshot'; };

class ApiHttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
  }
}

const isClientError = (error) => Number.isInteger(error?.status)
  && error.status >= 400 && error.status < 500;

const shouldFallback = (error) => {
  if (isClientError(error)) return false;
  if (error instanceof ApiHttpError) return error.status >= 500;
  return true;
};

async function request(path, init = {}) {
  if (typeof fetch !== 'function') throw new Error('fetch is unavailable');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const headers = { ...(init.headers || {}) };
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
    if (!response.ok) {
      let message = `API request failed: ${response.status}`;
      try {
        const body = await response.json();
        const detail = body?.detail;
        const text = typeof detail === 'string' ? detail : JSON.stringify(detail ?? body);
        if (text && text !== '{}') message = `API ${response.status}: ${text}`;
      } catch {
        // An error body without JSON still carries a usable status code.
      }
      const error = new ApiHttpError(response.status, message);
      if (response.status >= 500) markOffline();
      else markLive();
      throw error;
    }
    const body = await response.json();
    markLive();
    return body;
  } catch (error) {
    if (!(error instanceof ApiHttpError)) markOffline();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function withFallback(live, offline) {
  try {
    return await live();
  } catch (error) {
    if (!shouldFallback(error)) throw error;
    return offline();
  }
}

const fold = (value) => String(value ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/\s+/g, ' ')
  .trim();

const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const categoryById = new Map(
  CAMPUS_SNAPSHOT.categories.map((category) => [category.id, category]),
);

const aliasesByPlace = new Map();
for (const alias of CAMPUS_SNAPSHOT.aliases) {
  const list = aliasesByPlace.get(alias.place_id) || [];
  list.push(alias);
  aliasesByPlace.set(alias.place_id, list);
}

const snapshotPoiById = Object.fromEntries(
  CAMPUS_SNAPSHOT.places.map((place) => [place.id, {
    id: place.id,
    name: place.name,
    short: place.short_name || null,
    icon: place.icon || null,
    category: place.category_id || null,
    group: categoryById.get(place.category_id)?.name || 'Lugares',
    verified: Boolean(place.verified),
  }]),
);

const snapshotRouter = createRouter({
  nodes: CAMPUS_SNAPSHOT.nodes,
  edges: CAMPUS_SNAPSHOT.edges,
  poiById: snapshotPoiById,
});

function validatedLimit(limit) {
  const value = Number(limit);
  if (!Number.isInteger(value) || value < MIN_LIMIT || value > MAX_LIMIT) {
    throw new RangeError(`limit must be an integer between ${MIN_LIMIT} and ${MAX_LIMIT}`);
  }
  return value;
}

function summary(place) {
  return {
    id: place.id,
    name: place.name,
    short_name: place.short_name ?? null,
    category_id: place.category_id ?? null,
    category_name: place.category_name ?? null,
    building: place.building ?? null,
    floor: place.floor ?? null,
    lat: place.lat ?? null,
    lng: place.lng ?? null,
    icon: place.icon ?? null,
    photo_url: place.photo_url ?? null,
    verified: Boolean(place.verified),
    active: place.active !== false,
  };
}

function matchesCategory(place, needle) {
  const category = categoryById.get(place.category_id);
  return Boolean(category && (category.slug === needle || fold(place.category_name) === needle));
}

function rank(entries, limit) {
  return entries
    .sort((a, b) => {
      if (a.exact !== b.exact) return a.exact ? -1 : 1;
      if (a.place.verified !== b.place.verified) return a.place.verified ? -1 : 1;
      return compareText(fold(a.place.name), fold(b.place.name));
    })
    .slice(0, limit)
    .map((entry) => summary(entry.place));
}

function searchSnapshot(query, category, limit) {
  const needle = fold(query);
  const categoryNeedle = category == null || category === '' ? null : fold(category);
  const candidates = CAMPUS_SNAPSHOT.places.filter(
    (place) => place.active !== false
      && (!categoryNeedle || matchesCategory(place, categoryNeedle)),
  );

  if (!needle) {
    return rank(candidates.map((place) => ({ place, exact: true })), limit);
  }

  const matches = [];
  for (const place of candidates) {
    const values = [
      fold(place.normalized_name || place.name),
      fold(place.building || ''),
      ...(aliasesByPlace.get(place.id) || []).map(
        (alias) => fold(alias.normalized_alias || alias.alias),
      ),
    ];
    const exact = values.includes(needle);
    if (exact || values.some((value) => value.includes(needle))) {
      matches.push({ place, exact });
    }
  }
  return rank(matches, limit);
}

function normaliseClosures(closures) {
  const keysById = new Map(
    CAMPUS_SNAPSHOT.edges.map((edge) => [edge.id, edgeKey(edge.from_node, edge.to_node)]),
  );
  return closures.map((value) => {
    const text = String(value).trim();
    if (!text.includes('|')) return keysById.get(text) ?? text;
    const parts = text.split('|').map((part) => part.trim());
    return parts.length === 2 ? edgeKey(parts[0], parts[1]) : text;
  });
}

function routeSnapshot(payload) {
  const mode = MODES.includes(payload.mode) ? payload.mode : 'fast';
  const profile = PROFILES[payload.profile] ? payload.profile : 'standard';
  const options = {
    mode,
    profile,
    closedEdges: normaliseClosures(payload.closures),
  };
  const result = payload.via.length
    ? snapshotRouter.optimiseStops(payload.from, payload.via, payload.to, options)
    : snapshotRouter.findRoute(payload.from, payload.to, options);
  if (!result) throw new Error('Route not found');

  return {
    path: result.path,
    order: result.order || [],
    itinerary: result.itinerary || [payload.from, payload.to],
    mode,
    profile,
    cost: result.cost,
    distance: result.distance,
    duration: result.duration,
    minutes: result.minutes,
    stairs: result.stairs,
    explored: result.explored,
    steps: snapshotRouter.buildSteps(result.path),
  };
}

/** Search places; options accept a category name/slug and a result limit (1-100). */
export async function search(query, options = {}) {
  const { category, limit = DEFAULT_LIMIT } = options || {};
  const validated = validatedLimit(limit);
  const params = new URLSearchParams({ q: query ?? '' });
  if (category) params.set('category', category);
  params.set('limit', String(validated));
  return withFallback(
    () => request(`/api/places?${params}`),
    () => searchSnapshot(query, category, validated),
  );
}

/** Return the full place sheet, or reject with the API status when unknown. */
export async function getPlace(id) {
  return withFallback(
    () => request(`/api/places/${encodeURIComponent(id)}`),
    () => {
      const place = CAMPUS_SNAPSHOT.places.find(
        (item) => item.id === id && item.active !== false,
      );
      if (!place) throw new Error('Place not found');
      return {
        ...place,
        aliases: (place.aliases || []).map(({ id: aliasId, alias, kind }) => ({
          id: aliasId,
          alias,
          kind,
        })),
      };
    },
  );
}

/** Return the category tree with active-place counts. */
export async function categories() {
  return withFallback(
    () => request('/api/categories'),
    () => CAMPUS_SNAPSHOT.categories.map((category) => ({ ...category })),
  );
}

/** Compute a route with the same payload and response shape as POST /api/routes. */
export async function route(payload = {}) {
  const body = {
    from: payload.from ?? payload.origin,
    to: payload.to ?? payload.destination,
    via: Array.isArray(payload.via) ? payload.via.slice(0, MAX_STOPS) : [],
    mode: payload.mode || 'fast',
    profile: payload.profile || 'standard',
    closures: Array.isArray(payload.closures) ? [...payload.closures] : [],
  };
  if (!body.from || !body.to) throw new Error('from and to are required');
  return withFallback(
    () => request('/api/routes', { method: 'POST', body: JSON.stringify(body) }),
    () => routeSnapshot(body),
  );
}

/** Report whether the most recent API contact succeeded. */
export async function status() {
  try {
    await request('/api/health');
    markLive();
  } catch (error) {
    if (!isClientError(error)) markOffline();
  }
  return currentStatus;
}
