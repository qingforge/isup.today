import test from 'node:test';
import assert from 'node:assert/strict';
import {chinaSummary,probeOutcome,readChina,runChinaProbes} from '../../worker/china-probes.mjs';
import {chinaTargets,serviceCatalog} from '../../public/service-catalog.js';
import {targetForKey,watchState} from '../../public/watch-targets.js';

function fakeD1(counter = {n: 0}) {
  const rows = new Map();
  let exists = false;
  const execute = ({sql, args}) => {
    if (/^CREATE TABLE/.test(sql)) { exists = true; return {results: []}; }
    if (!exists) throw Error('D1_ERROR: no such table: china_probes');
    if (/^SELECT/.test(sql)) return {results: [...rows.values()]};
    const [id, checked_at, results, history] = args;
    rows.set(id, {id, checked_at, results, history});
    return {meta: {changes: 1}};
  };
  const prepare = sql => {
    const statement = {sql: sql.trim(), args: [], bind(...args) { return {...statement, args}; },
      async all() { counter.n++; return execute(this); }, async run() { counter.n++; return execute(this); }};
    return statement;
  };
  return {counter, rows, prepare, async batch(list) { counter.n++; return list.map(execute); }};
}
const probe = (city, network, result) => ({probe: {city, network, asn: 4134}, result});

// Globalping stand-in: github.com is reset everywhere, other hosts answer from two of three probes.
function globalping(counter, {quota = false} = {}) {
  const hosts = new Map();
  return async (url, options = {}) => {
    counter.n++;
    if (options.method === 'POST') {
      if (quota) return new Response('{}', {status: 429});
      const {target} = JSON.parse(options.body);
      const id = 'm' + String(hosts.size).padStart(12, '0');
      hosts.set(id, target);
      return Response.json({id}, {status: 202});
    }
    const id = url.split('/').at(-1);
    const target = hosts.get(id);
    const blocked = target === 'github.com';
    return Response.json({id, target, status: 'finished', results: [
      probe('Shanghai', 'Chinanet', blocked ? {status: 'failed', rawOutput: 'read ECONNRESET'} : {status: 'finished', statusCode: 200, timings: {total: 600}}),
      probe('Wuhan', 'China Unicom', blocked ? {status: 'failed', rawOutput: 'Timeout awaiting socket'} : {status: 'finished', statusCode: 401, timings: {total: 800}}),
      probe('Chengdu', 'Tencent', {status: 'failed', rawOutput: 'connect ETIMEDOUT'}),
    ]});
  };
}

test('every China target belongs to a catalogued service', () => {
  for (const [id, target] of Object.entries(chinaTargets)) {
    assert.ok(serviceCatalog[target.service], id);
    assert.match(target.host, /^[a-z0-9.-]+\.[a-z]+$/, id);
    assert.match(target.path, /^\//, id);
  }
});

test('a probe outcome keeps where it ran and whether the host answered below 500', () => {
  assert.deepEqual(probeOutcome(probe('Beijing', 'Volcano', {status: 'finished', statusCode: 403, timings: {total: 512.4}})),
    {city: 'Beijing', network: 'Volcano', asn: 4134, ok: true, status: 403, ms: 512});
  const failed = probeOutcome(probe('Beijing', 'Volcano', {status: 'failed', rawOutput: 'read ECONNRESET\n at x'}));
  assert.deepEqual([failed.ok, failed.error], [false, 'read ECONNRESET at x']);
  assert.equal(probeOutcome(probe('X', 'Y', {status: 'finished', statusCode: 502})).ok, false);
});

test('a run measures every host, keeps history and summarises reachability', async () => {
  const counter = {n: 0};
  const db = fakeD1(counter);
  const now = Date.parse('2026-11-29T12:01:00Z');
  const result = await runChinaProbes(db, {fetcher: globalping(counter), now, wait: async () => {}});
  assert.equal(result.measured, Object.keys(chinaTargets).length);
  assert.ok(counter.n < 50, `used ${counter.n} subrequests`);
  await runChinaProbes(db, {fetcher: globalping({n: 0}), now: now + 1800000, wait: async () => {}});
  const [github, raw] = await readChina(db, now + 1800000);
  assert.deepEqual([github.id, github.state, github.reachable, github.total], ['github', 'blocked', 0, 3]);
  assert.equal(github.results[0].error, 'read ECONNRESET');
  assert.deepEqual([raw.state, raw.reachable, raw.ms, raw.runs, Math.round(raw.rate * 100)], ['partial', 2, 700, 2, 67]);
  assert.equal(chinaSummary('npm', db.rows.get('npm'), now + 3 * 3600000).state, 'stale');
});

test('a run that hits the Globalping quota writes nothing', async () => {
  const db = fakeD1();
  const result = await runChinaProbes(db, {fetcher: globalping({n: 0}, {quota: true}), wait: async () => {}});
  assert.deepEqual(result, {measured: 0, quota: true});
  assert.equal(db.rows.size, 0);
  assert.deepEqual(await readChina(fakeD1()), []);
});

test('minutes 1 and 31 measure China instead of the edge probes', async () => {
  const counter = {n: 0};
  const originalFetch = globalThis.fetch;
  const originalTimeout = globalThis.setTimeout;
  globalThis.fetch = globalping(counter);
  globalThis.setTimeout = (callback) => originalTimeout(callback, 0);
  try {
    const {default: worker} = await import('../../worker/index.mjs');
    const db = fakeD1(counter);
    const waits = [];
    worker.scheduled({cron: '* * * * *', scheduledTime: Date.parse('2026-11-29T12:31:00Z')}, {OBSERVATIONS: db},
      {waitUntil: promise => waits.push(promise)});
    await Promise.all(waits);
    assert.equal(db.rows.size, Object.keys(chinaTargets).length);
    assert.ok(counter.n < 50, `used ${counter.n} subrequests`);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.setTimeout = originalTimeout;
  }
});

test('a followed service whose probes fail reads as unreachable, unless officials already report it', () => {
  const target = targetForKey('ai:npm');
  const fresh = {id: 'npm', availability: 'fresh', state: 'none', probe: {state: 'down'}};
  assert.equal(watchState(target, [], [fresh]).code, 'unreachable');
  assert.equal(watchState(target, [], [{...fresh, state: 'major'}]).code, 'major');
  assert.equal(watchState(target, [], [{...fresh, probe: {state: 'suspect'}}]).code, 'normal');
});
