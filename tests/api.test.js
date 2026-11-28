import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = {};
const api = await import('../assets/api.js');
const { CAMPUS_SNAPSHOT } = await import('../assets/campus-snapshot.js');
const router = await import('../assets/router.js');

const offline = async () => {
  throw new Error('network unavailable');
};

const respond = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

const withFetch = async (handler, run) => {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
};

const assertHttpError = async (promise, status, message) => {
  await assert.rejects(promise, (error) => {
    assert.equal(error.status, status, `expected HTTP ${status}: ${error.message}`);
    assert.match(error.message, message);
    return true;
  });
};

const PREVIOUSLY_MISSING = [
  'bienestar',
  'bosque_letras',
  'tubos',
  'decanato_adm',
  'decanato_der',
  'decanato_edu',
  'decanato_geo',
  'decanato_ind',
  'decanato_mat',
  'decanato_qui',
  'decanato_soc',
];

test('offline search reproduces live ranking, category filtering and limits', async () => {
  await withFetch(offline, async () => {
    const exact = await api.search('LOS TUBOS');
    assert.equal(exact[0].id, 'tubos');
    assert.equal(exact[0].category_name, 'Lugares');

    const partial = await api.search('tubos');
    assert.equal(partial[0].id, 'tubos');

    const gates = await api.search('', { category: 'accesos', limit: 2 });
    assert.equal(gates.length, 2);
    assert.ok(gates.every((place) => place.category_name === 'Accesos'));
  });
});

test('offline place detail and categories keep the API response shapes', async () => {
  await withFetch(offline, async () => {
    const place = await api.getPlace('tubos');
    assert.equal(place.id, 'tubos');
    assert.equal(place.normalized_name, 'los tubos');
    assert.ok(place.aliases.some((alias) => alias.alias === 'los tubos'));
    assert.equal(place.approximate_location, true);

    const categories = await api.categories();
    assert.ok(categories.length >= 4);
    assert.ok(categories.every((category) => Number.isInteger(category.place_count)));
    assert.equal(await api.status(), 'offline-snapshot');
  });
});

test('offline route uses the snapshot graph and mirrors RouteResponse', async () => {
  await withFetch(offline, async () => {
    const route = await api.route({
      from: 'g1',
      to: 'zul',
      via: [],
      mode: 'fast',
      profile: 'standard',
      closures: [],
    });
    for (const field of [
      'path', 'order', 'itinerary', 'mode', 'profile', 'cost',
      'distance', 'duration', 'minutes', 'stairs', 'explored', 'steps',
    ]) {
      assert.ok(field in route, `missing ${field}`);
    }
    assert.equal(route.path[0], 'g1');
    assert.equal(route.mode, 'fast');
    assert.deepEqual(route.itinerary, ['g1', 'zul']);
    assert.ok(route.minutes >= 1);
    assert.match(route.steps.at(-1).text, /^Llegaste:/);
  });
});

test('createRouter accepts a snapshot graph without changing the embedded default', async () => {
  assert.equal(typeof router.createRouter, 'function', 'createRouter is not exported');

  const snapshotRouter = router.createRouter({
    nodes: CAMPUS_SNAPSHOT.nodes,
    edges: CAMPUS_SNAPSHOT.edges,
  });
  const snapshotGraph = snapshotRouter.validateGraph();
  assert.ok(
    !snapshotGraph.problems.some((problem) => problem.startsWith('Dangling')),
    snapshotGraph.problems.join('; '),
  );
  assert.equal(snapshotGraph.reachable, CAMPUS_SNAPSHOT.nodes.length);
  assert.equal(snapshotRouter.findRoute('tubos', 'zul').path[0], 'tubos');

  const embedded = router.validateGraph();
  assert.equal(embedded.valid, true);
  assert.ok(embedded.reachable < CAMPUS_SNAPSHOT.nodes.length);
});

test('every active routable place resolves offline through the snapshot graph', async () => {
  const nodeIds = new Set(CAMPUS_SNAPSHOT.nodes.map((node) => node.id));
  const routable = CAMPUS_SNAPSHOT.places.filter(
    (place) => place.active !== false && nodeIds.has(place.id),
  );
  assert.equal(PREVIOUSLY_MISSING.length, 11);
  assert.ok(PREVIOUSLY_MISSING.every((id) => nodeIds.has(id)));

  await withFetch(offline, async () => {
    const tubos = await api.route({ from: 'tubos', to: 'zul' });
    assert.equal(tubos.path[0], 'tubos');
    assert.equal(tubos.path.at(-1), 'zul');
    assert.match(tubos.steps.at(-1).text, /^Llegaste:/);

    for (const id of PREVIOUSLY_MISSING) {
      const route = await api.route({ from: id, to: 'zul' });
      assert.equal(route.path[0], id, `no offline route from ${id}`);
      assert.equal(route.path.at(-1), 'zul');
    }
    for (const place of routable) {
      const route = await api.route({ from: place.id, to: 'zul' });
      assert.equal(route.path[0], place.id, `no offline route from ${place.id}`);
      assert.equal(route.path.at(-1), 'zul');
    }
    assert.ok(routable.length >= 48, `only ${routable.length} routable places in snapshot`);
  });
});

test('4xx responses reject with status and message instead of using the snapshot', async () => {
  const calls = [];
  await withFetch(async (url) => {
    calls.push(url);
    if (url.includes('/api/health')) return respond({ status: 'ok' });
    if (url.includes('/api/places/')) return respond({ detail: 'Place not found' }, 404);
    throw new Error(`unexpected URL ${url}`);
  }, async () => {
    await assertHttpError(api.getPlace('tubos'), 404, /Place not found/);
  });
  assert.ok(!calls.some((url) => url.includes('/api/health')), '404 should not trigger a health probe');

  await withFetch(async (url) => {
    if (url.includes('/api/routes')) return respond({ detail: 'invalid route payload' }, 422);
    throw new Error(`unexpected URL ${url}`);
  }, async () => {
    await assertHttpError(api.route({ from: 'g1', to: 'zul' }), 422, /invalid route payload/);
  });
});

test('5xx responses still fall back to the snapshot', async () => {
  await withFetch(async () => respond({ detail: 'service unavailable' }, 503), async () => {
    const results = await api.search('tubos');
    assert.equal(results[0].id, 'tubos');
  });
});

test('search rejects limits outside the live API range before any request', async () => {
  const calls = [];
  await withFetch(async (url) => {
    calls.push(url);
    throw new Error('fetch should not be called');
  }, async () => {
    for (const limit of [0, -1, 101, 2.5, 'many']) {
      await assert.rejects(
        () => api.search('tubos', { limit }),
        (error) => error instanceof RangeError && /1 and 100/.test(error.message),
        `limit ${limit} was not rejected`,
      );
    }
  });
  assert.deepEqual(calls, []);
});

test('live responses are returned unchanged and set the status to live', async () => {
  const livePlace = [{ id: 'live-place', name: 'Live Place', category_name: null }];
  const calls = [];
  await withFetch(async (url, init) => {
    calls.push({ url, init });
    if (url.includes('/api/health')) return respond({ status: 'ok' });
    if (url.includes('/api/places')) return respond(livePlace);
    throw new Error(`unexpected URL ${url}`);
  }, async () => {
    assert.deepEqual(await api.search('live'), livePlace);
    assert.equal(await api.status(), 'live');
  });
  assert.ok(calls.some((call) => call.url.includes('/api/places?q=live')));
});

test('live route calls POST /api/routes with the public payload shape', async () => {
  const liveRoute = {
    path: ['g1', 'zul'],
    order: [],
    itinerary: ['g1', 'zul'],
    mode: 'short',
    profile: 'wheelchair',
    cost: 10,
    distance: 10,
    duration: 11,
    minutes: 1,
    stairs: 0,
    explored: 2,
    steps: [],
  };
  const calls = [];
  await withFetch(async (url, init) => {
    calls.push({ url, init });
    return respond(liveRoute);
  }, async () => {
    const route = await api.route({
      from: 'g1',
      to: 'zul',
      via: ['mat'],
      mode: 'short',
      profile: 'wheelchair',
      closures: ['g1|g2'],
    });
    assert.deepEqual(route, liveRoute);
  });
  const call = calls.find((item) => item.url.endsWith('/api/routes'));
  assert.ok(call, 'POST /api/routes was not attempted');
  assert.equal(call.init.method, 'POST');
  assert.deepEqual(JSON.parse(call.init.body), {
    from: 'g1',
    to: 'zul',
    via: ['mat'],
    mode: 'short',
    profile: 'wheelchair',
    closures: ['g1|g2'],
  });
});

test('a slow API call times out after two seconds and falls back to the snapshot', async () => {
  const started = Date.now();
  await withFetch(async (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }), async () => {
    const results = await api.search('tubos');
    assert.equal(results[0].id, 'tubos');
  });
  const elapsed = Date.now() - started;
  assert.ok(elapsed >= 1900, `timeout fired too early: ${elapsed} ms`);
  assert.ok(elapsed < 5000, `timeout fired too late: ${elapsed} ms`);
});
