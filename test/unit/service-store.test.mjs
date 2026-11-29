import test from 'node:test';
import assert from 'node:assert/strict';
import {availability,serviceStore,storedServices} from '../../worker/service-store.mjs';

function fakeCache(counter = {n: 0}) {
  const entries = new Map();
  return {
    counter,
    async match(request) {
      counter.n++;
      const hit = entries.get(request.url);
      return hit ? new Response(hit) : undefined;
    },
    async put(request, response) {
      counter.n++;
      entries.set(request.url, await response.text());
    },
  };
}
const source = (calls, {fail = false} = {}) => ({
  async read() { calls.push('read'); if (fail) throw Error('down'); return {state: 'none', description: '', headline: '', components: []}; },
  async readIncidents() { calls.push('incidents'); if (fail) throw Error('down'); return [{id: '1', title: 'x', active: false}]; },
});

test('the store refreshes at most its budget per invocation, oldest first, and saves once', async () => {
  const calls = [];
  const sources = Object.fromEntries(['a', 'b', 'c', 'd'].map(id => [id, source(calls)]));
  const cache = fakeCache();
  const first = serviceStore(cache, 'https://isup.today', {budget: 2, sources});
  await first.ensure(['a', 'b', 'c', 'd']);
  assert.deepEqual([...first.refreshed], ['a', 'b']);
  assert.equal(calls.length, 4);
  assert.equal((await first.status('c')).availability, 'unavailable');
  assert.equal((await first.status('a')).availability, 'fresh');
  await first.save();
  await first.save();
  assert.equal(cache.counter.n, 2, 'one read and one write');

  const second = serviceStore(cache, 'https://isup.today', {budget: 2, sources});
  await second.ensure(['a', 'b', 'c', 'd']);
  assert.deepEqual([...second.refreshed], ['c', 'd'], 'recently checked services wait their turn');
  assert.equal((await second.incidents('a')).incidents.length, 1);
});

test('a failed refresh keeps the last good data and is retried later', async () => {
  const good = [];
  const cache = fakeCache();
  let store = serviceStore(cache, 'https://isup.today', {sources: {a: source(good)}});
  await store.ensure(['a']);
  await store.save();
  const snapshot = JSON.parse(await (await cache.match(new Request('https://isup.today/api/service-cache/v2/all'))).text());
  snapshot.entries.a.checkedAt = new Date(Date.now() - 120000).toISOString();
  await cache.put(new Request('https://isup.today/api/service-cache/v2/all'), Response.json(snapshot));
  store = serviceStore(cache, 'https://isup.today', {sources: {a: source([], {fail: true})}});
  const status = await store.status('a');
  assert.equal(status.availability, 'fresh');
  assert.equal(store.refreshed.size, 0);
});

test('availability ages from fresh to stale to unavailable', () => {
  const now = Date.parse('2026-11-29T12:00:00Z');
  const at = minutes => ({fetchedAt: new Date(now - minutes * 60000).toISOString()});
  assert.equal(availability(at(5), now), 'fresh');
  assert.equal(availability(at(15), now), 'stale');
  assert.equal(availability(at(25 * 60), now), 'unavailable');
  assert.equal(availability(undefined, now), 'unavailable');
});

test('a request for every service stays well inside the 50-subrequest limit', async () => {
  const counter = {n: 0};
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  globalThis.caches = {default: fakeCache(counter)};
  globalThis.fetch = async () => { counter.n++; return new Response('unavailable', {status: 503}); };
  try {
    const {default: worker} = await import('../../worker/index.mjs');
    const waits = [];
    const response = await worker.fetch(new Request('https://isup.today/api/ai-status'), {}, {waitUntil: promise => waits.push(promise)});
    await Promise.all(waits);
    const body = await response.json();
    assert.equal(body.services.length, storedServices.length + 2);
    assert.ok(counter.n < 50, `used ${counter.n} subrequests`);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.caches = originalCaches;
  }
});

function fakeD1(counter) {
  const statement = {
    bind() { return statement; },
    async first() { counter.n++; return null; },
    async run() { counter.n++; return {meta: {changes: 1}}; },
    async all() { counter.n++; return {results: []}; },
  };
  return {
    prepare() { return statement; },
    async batch(list) { counter.n++; return list.map(() => ({meta: {changes: 1}, results: []})); },
  };
}

for (const alerts of [false, true]) {
  test(`the service refresh cron stays inside the subrequest limit (alerts ${alerts ? 'on' : 'off'})`, async () => {
    const counter = {n: 0};
    const originalFetch = globalThis.fetch;
    const originalCaches = globalThis.caches;
    globalThis.caches = {default: fakeCache(counter)};
    let fetches = 0;
    // A Statuspage-shaped answer, so refreshes succeed and the alert path writes to D1.
    const page = {page: {id: 'p'}, status: {indicator: 'none', description: ''}, components: [], incidents: []};
    globalThis.fetch = async () => { counter.n++; fetches++; return Response.json(page); };
    try {
      const {default: worker} = await import('../../worker/index.mjs');
      const waits = [];
      const env = {OBSERVATIONS: fakeD1(counter), ALERT_QUEUE: {async sendBatch() { counter.n++; }},
        ...(alerts ? {ALERT_EVENT_COLLECTION: 'true'} : {})};
      worker.scheduled({cron: '* * * * *', scheduledTime: Date.now()}, env, {waitUntil: promise => waits.push(promise)});
      await Promise.all(waits);
      assert.equal(fetches, alerts ? 18 : 40, 'two fetches per refreshed service');
      if (alerts) assert.ok(counter.n > fetches + 2 + 9, 'alert statements were counted');
      assert.ok(counter.n < 50, `used ${counter.n} subrequests`);
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.caches = originalCaches;
    }
  });
}
