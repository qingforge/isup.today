import test from 'node:test';
import assert from 'node:assert/strict';
import {cloudSourceHealth, freshFor, keepFor, readCloudSources, refreshCloudSources, sourceFromRow} from '../../worker/cloud-store.mjs';
import {adapterCosts, adapters} from '../../worker/sources.mjs';

// Enough of D1 for cloud_sources, counting statements and batches as subrequests.
function fakeD1(counter = {n: 0}) {
  const rows = new Map();
  let exists = false;
  const execute = ({sql, args}) => {
    if (/^CREATE TABLE/.test(sql)) { exists = true; return {results: []}; }
    if (!exists) throw Error('D1_ERROR: no such table: cloud_sources');
    if (/^SELECT/.test(sql)) return {results: [...rows.values()].map(row => ({...row}))};
    const old = rows.get(args[0]) || {};
    if (/payload=excluded.payload/.test(sql)) rows.set(args[0], {id: args[0], fetched_at: args[1], attempted_at: args[2], payload: args[3], error: null});
    else rows.set(args[0], {fetched_at: null, payload: null, ...old, id: args[0], attempted_at: args[1], error: args[2]});
    return {meta: {changes: 1}};
  };
  const prepare = sql => {
    const statement = {sql: sql.trim(), args: [], bind(...args) { return {...statement, args}; },
      async all() { counter.n++; return execute(this); }, async run() { counter.n++; return execute(this); }};
    return statement;
  };
  return {counter, rows, prepare, async batch(list) { counter.n++; return list.map(execute); }};
}
const event = (id, active = true) => ({id, title: id, active, updatedAt: '2026-12-01T00:00:00Z'});

test('every adapter declares how many subrequests a refresh may cost', () => {
  for (const id of Object.keys(adapters)) assert.ok(Number.isInteger(adapterCosts[id]) && adapterCosts[id] > 0, id);
  assert.deepEqual(Object.keys(adapterCosts).sort(), Object.keys(adapters).sort());
});

test('a run refreshes the providers tried longest ago, within its budget and cap, and keeps the last good copy on failure', async () => {
  const db = fakeD1();
  const fetchers = {a: async () => [event('a1'), event('a0', false)], b: async () => [event('b1')], c: async () => { throw Error('HTTP 503'); }};
  const ids = ['a', 'b', 'c'];
  const costs = {a: 2, b: 30, c: 2};
  const run = (now, options) => refreshCloudSources(db, {now, ids, ...options});
  // Patch the adapter table for the test: the store reads adapters and costs by id.
  Object.assign(adapters, fetchers); Object.assign(adapterCosts, costs);
  try {
    const first = await run(1000, {budget: 10, maxProviders: 7});
    assert.deepEqual(first.refreshed, ['a'], 'b does not fit the budget');
    assert.deepEqual(first.failed, ['c']);
    assert.deepEqual(first.sources.get('a').incidents.map(item => item.id), ['a1', 'a0'], 'active incidents first');
    const second = await run(2000, {budget: 40, maxProviders: 1});
    assert.deepEqual(second.refreshed, ['b'], 'b was never tried, so it goes first');
    fetchers.a = adapters.a = async () => { throw Error('timeout'); };
    await run(3000, {budget: 40, maxProviders: 3});
    const stored = await readCloudSources(db, 3000);
    assert.equal(stored.get('a').availability, 'fresh', 'a failed refresh keeps the last good copy');
    assert.equal(stored.get('a').fetchedAt, new Date(1000).toISOString());
    assert.equal(stored.get('c').availability, 'unavailable', 'never fetched');
  } finally {
    for (const id of ids) { delete adapters[id]; delete adapterCosts[id]; }
  }
});

test('snapshots read as fresh, then stale, then unavailable', () => {
  const row = {id: 'aws', fetched_at: 0, attempted_at: 0, payload: JSON.stringify({incidents: [event('x')]})};
  assert.equal(sourceFromRow(row, freshFor).availability, 'fresh');
  assert.equal(sourceFromRow(row, freshFor + 1).availability, 'stale');
  assert.equal(sourceFromRow(row, keepFor + 1).availability, 'unavailable');
  assert.deepEqual(sourceFromRow(row, 1).incidents.map(item => item.id), ['x']);
});

test('the */2 cron refreshes clouds inside the subrequest limit, with and without alerts', async () => {
  const {default: worker} = await import('../../worker/index.mjs');
  const original = globalThis.fetch;
  for (const alerts of [false, true]) {
    const counter = {n: 0};
    // Every upstream answers with something unusable, so each adapter fails after its first request.
    globalThis.fetch = async () => { counter.n++; return new Response('{}', {status: 503}); };
    try {
      const waits = [];
      const env = {OBSERVATIONS: fakeD1(counter), ...(alerts ? {ALERT_EVENT_COLLECTION: 'true'} : {})};
      worker.scheduled({cron: '*/2 * * * *', scheduledTime: Date.parse('2026-12-02T05:00:00Z')}, env, {waitUntil: promise => waits.push(promise)});
      const [result] = await Promise.all(waits);
      assert.ok(result.refreshed.length + result.failed.length >= (alerts ? 1 : 4), 'some providers were tried');
      assert.ok(result.spent <= (alerts ? 22 : 44), `planned ${result.spent} subrequests`);
      assert.ok(counter.n < 50, `used ${counter.n} subrequests`);
    } finally {
      globalThis.fetch = original;
    }
  }
});

test('/api/health shows when each provider was last fetched and tried, and why a failing one failed', async () => {
  const db = fakeD1();
  await db.prepare('CREATE TABLE cloud_sources').run();
  db.rows.set('aws', {id: 'aws', fetched_at: 1000, attempted_at: 1000, payload: '{}', error: null});
  db.rows.set('oracle', {id: 'oracle', fetched_at: null, attempted_at: 2000, payload: null, error: 'HTTP 403'});
  const health = await cloudSourceHealth(db, 2000);
  assert.deepEqual(health.find(entry => entry.id === 'aws'), {id: 'aws', state: 'fresh', fetchedAt: new Date(1000).toISOString(), attemptedAt: new Date(1000).toISOString()});
  assert.deepEqual(health.find(entry => entry.id === 'oracle'), {id: 'oracle', state: 'unavailable', attemptedAt: new Date(2000).toISOString(), error: 'HTTP 403'});
  assert.equal(health.find(entry => entry.id === 'gcp').state, 'waiting', 'never tried');
  assert.equal(health.length, Object.keys(adapters).length);
  assert.equal(await cloudSourceHealth({prepare() { throw Error('D1 down'); }}), null);
});
