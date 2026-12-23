import test from 'node:test';
import assert from 'node:assert/strict';
import {availability,serviceStore,storedServices} from '../../worker/service-store.mjs';
import {aiSources} from '../../worker/ai-status.mjs';

// Enough of D1 for service_status, counting every statement and batch as one subrequest.
function fakeD1(counter = {n: 0}, {table = true} = {}) {
  const rows = new Map();
  let exists = table;
  const execute = ({sql, args}) => {
    if (/^CREATE TABLE/.test(sql)) { exists = true; return {results: []}; }
    if (!/service_status/.test(sql)) return /^SELECT/.test(sql) ? {results: []} : {meta: {changes: 1}, results: []};
    if (!exists) throw Error('D1_ERROR: no such table: service_status');
    if (/^SELECT/.test(sql)) return {results: [...rows.values()].map(row => ({...row}))};
    const [id, ...rest] = args;
    const row = rows.get(id) || {id};
    if (/fetched_at,checked_at,status,incidents/.test(sql)) Object.assign(row, {fetched_at: rest[0], checked_at: rest[1], status: rest[2], incidents: rest[3]});
    else row.checked_at = rest[0];
    rows.set(id, row);
    return {meta: {changes: 1}, results: []};
  };
  const prepare = sql => {
    const statement = {sql: sql.trim(), args: [],
      bind(...args) { return {...statement, args}; },
      async all() { counter.n++; return execute(this); },
      async run() { counter.n++; return execute(this); },
      async first() { counter.n++; return execute(this).results?.[0] ?? null; }};
    return statement;
  };
  return {counter, rows, prepare, async batch(list) { counter.n++; return list.map(execute); }};
}
const source = (calls, {fail = false} = {}) => ({
  async read() { calls.push('read'); if (fail) throw Error('down'); return {state: 'none', description: '', headline: '', components: []}; },
  async readIncidents() { calls.push('incidents'); if (fail) throw Error('down'); return [{id: '1', title: 'x', active: false}]; },
});

test('the store refreshes at most its budget per invocation, oldest first, and writes once', async () => {
  const calls = [];
  const sources = Object.fromEntries(['a', 'b', 'c', 'd'].map(id => [id, source(calls)]));
  const db = fakeD1();
  const first = serviceStore(db, {budget: 2, refreshAfter: 60000, sources});
  await first.ensure(['a', 'b', 'c', 'd']);
  assert.deepEqual([...first.refreshed], ['a', 'b']);
  assert.equal(calls.length, 4);
  assert.equal((await first.status('c')).availability, 'unavailable');
  assert.equal((await first.status('a')).availability, 'fresh');
  await first.save();
  await first.save();
  assert.equal(db.counter.n, 2, 'one read and one batch');

  const second = serviceStore(db, {budget: 2, refreshAfter: 60000, sources});
  await second.ensure(['a', 'b', 'c', 'd']);
  assert.deepEqual([...second.refreshed], ['c', 'd'], 'recently checked services wait their turn');
  // Incidents come from the table when this invocation did not refresh the service.
  assert.deepEqual((await second.incidents('a')).incidents, [{id: '1', title: 'x', active: false}]);
});

test('a failed refresh keeps the last good data; a missing table is created', async () => {
  const db = fakeD1(undefined, {table: false});
  let store = serviceStore(db, {refreshAfter: 0, sources: {a: source([])}});
  await store.ensure(['a']);
  await store.save();
  assert.ok(db.rows.get('a').fetched_at, 'the read created the table before the write');
  const before = db.rows.get('a').fetched_at;
  store = serviceStore(db, {refreshAfter: 0, sources: {a: source([], {fail: true})}});
  const status = await store.status('a');
  await store.save();
  assert.equal(status.availability, 'fresh');
  assert.equal(db.rows.get('a').fetched_at, before);
  assert.equal(store.refreshed.size, 0);
});

test('visitors leave recent entries to the cron', async () => {
  const calls = [];
  const db = fakeD1();
  db.rows.set('a', {id: 'a', fetched_at: Date.now() - 120000, checked_at: Date.now() - 120000, status: '{}', incidents: '[]'});
  await serviceStore(db, {sources: {a: source(calls)}}).ensure(['a']);
  assert.equal(calls.length, 0);
  await serviceStore(db, {refreshAfter: 60000, sources: {a: source(calls)}}).ensure(['a']);
  assert.equal(calls.length, 2);
});

test('availability ages from fresh to stale to unavailable', () => {
  const now = Date.parse('2026-11-29T12:00:00Z');
  const at = minutes => ({fetchedAt: now - minutes * 60000});
  assert.equal(availability(at(5), now), 'fresh');
  assert.equal(availability(at(15), now), 'stale');
  assert.equal(availability(at(25 * 60), now), 'unavailable');
  assert.equal(availability(undefined, now), 'unavailable');
});

test('a request for every service stays well inside the 50-subrequest limit', async () => {
  const counter = {n: 0};
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  globalThis.caches = {default: {async match() { counter.n++; }, async put() { counter.n++; }}};
  globalThis.fetch = async () => { counter.n++; return new Response('unavailable', {status: 503}); };
  try {
    const {default: worker} = await import('../../worker/index.mjs');
    const waits = [];
    const response = await worker.fetch(new Request('https://isup.today/api/ai-status'), {OBSERVATIONS: fakeD1(counter)},
      {waitUntil: promise => waits.push(promise)});
    await Promise.all(waits);
    const body = await response.json();
    // Services read from a cloud provider's feed (Google AI, Bedrock, Oracle, Huawei) are not stored separately.
    assert.equal(body.services.length, Object.keys(aiSources).length);
    assert.ok(storedServices.length < Object.keys(aiSources).length);
    assert.ok(counter.n < 50, `used ${counter.n} subrequests`);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.caches = originalCaches;
  }
});

for (const alerts of [false, true]) {
  test(`the service refresh cron stays inside the subrequest limit (alerts ${alerts ? 'on' : 'off'})`, async () => {
    const counter = {n: 0};
    const originalFetch = globalThis.fetch;
    const originalCaches = globalThis.caches;
    globalThis.caches = {default: {async match() { counter.n++; }, async put() { counter.n++; }}};
    let fetches = 0;
    // A Statuspage-shaped answer, so refreshes succeed and the alert path writes to D1.
    const page = {page: {id: 'p'}, status: {indicator: 'none', description: ''}, components: [], incidents: []};
    globalThis.fetch = async () => { counter.n++; fetches++; return Response.json(page); };
    try {
      const {default: worker} = await import('../../worker/index.mjs');
      const waits = [];
      const env = {OBSERVATIONS: fakeD1(counter), ALERT_QUEUE: {async sendBatch() { counter.n++; }},
        ...(alerts ? {ALERT_EVENT_COLLECTION: 'true'} : {})};
      worker.scheduled({cron: '* * * * *', scheduledTime: Math.floor(Date.now() / 120000) * 120000}, env, {waitUntil: promise => waits.push(promise)});
      await Promise.all(waits);
      // Most services take two fetches; the everyday pages (worker/everyday-status.mjs) take one.
      assert.ok(fetches <= (alerts ? 18 : 40) && fetches >= (alerts ? 9 : 30), `${fetches} fetches`);
      if (alerts) assert.ok(counter.n > fetches + 2 + 6, 'alert statements were counted');
      assert.ok(counter.n >= fetches + 2, 'one read and one write of the service table');
      assert.ok(counter.n < 50, `used ${counter.n} subrequests`);
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.caches = originalCaches;
    }
  });
}
