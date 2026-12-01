import test from 'node:test';
import assert from 'node:assert/strict';
import {probe,probeSummary,readProbes,runProbes} from '../../worker/service-probes.mjs';
import {probeOnlyCatalog,probeTargets,serviceCatalog} from '../../public/service-catalog.js';

// Enough of D1 for service_probes, counting statements and batches.
function fakeD1(counter = {n: 0}) {
  const rows = new Map();
  let exists = false;
  const columns = ['id', 'checked_at', 'ok', 'status', 'ms', 'error', 'fails', 'since', 'history'];
  const execute = ({sql, args}) => {
    if (/^CREATE TABLE/.test(sql)) { exists = true; return {results: []}; }
    if (!exists) throw Error('D1_ERROR: no such table: service_probes');
    if (/^SELECT/.test(sql)) return {results: [...rows.values()].map(row => ({...row}))};
    rows.set(args[0], Object.fromEntries(columns.map((column, index) => [column, args[index]])));
    return {meta: {changes: 1}};
  };
  const prepare = sql => {
    const statement = {sql: sql.trim(), args: [], bind(...args) { return {...statement, args}; },
      async all() { counter.n++; return execute(this); }, async run() { counter.n++; return execute(this); }};
    return statement;
  };
  return {counter, rows, prepare, async batch(list) { counter.n++; return list.map(execute); }};
}
const respond = status => async () => new Response('x', {status});

test('every catalogued service and probe-only provider has an https probe', () => {
  for (const id of Object.keys(serviceCatalog)) assert.match(probeTargets[id], /^https:\/\//, id);
  for (const id of Object.keys(probeOnlyCatalog)) assert.match(probeTargets[id], /^https:\/\//, id);
  assert.ok(Object.keys(probeTargets).length <= 60, 'one run should cover most targets');
});

test('any answer below 500 is reachable; 5xx, timeouts and network errors are failures', async () => {
  assert.deepEqual((await probe('https://x', respond(401))).ok, true);
  assert.deepEqual((await probe('https://x', respond(301))).ok, true);
  const down = await probe('https://x', respond(503));
  assert.equal(down.ok, false);
  assert.equal(down.status, 503);
  const timeout = await probe('https://x', async () => { throw Object.assign(Error('t'), {name: 'TimeoutError'}); });
  assert.deepEqual([timeout.ok, timeout.error], [false, 'timeout']);
  const network = await probe('https://x', async () => { throw TypeError('fetch failed'); });
  assert.equal(network.error, 'network');
});

test('consecutive failures move a service from suspect to down, and a success clears it', async () => {
  const db = fakeD1();
  const targets = Object.fromEntries(Array.from({length: 8}, (_, index) => ['s' + index, 'https://s' + index]));
  let failing = new Set(['s0']);
  const fetcher = async url => new Response('x', {status: failing.has(new URL(url).hostname) ? 502 : 200});
  const at = minute => Date.parse('2026-11-29T12:00:00Z') + minute * 60000;
  await runProbes(db, {targets, fetcher, now: at(1)});
  assert.equal(probeSummary(db.rows.get('s0'), at(1)).state, 'suspect');
  await runProbes(db, {targets, fetcher, now: at(3)});
  const down = probeSummary(db.rows.get('s0'), at(3));
  assert.deepEqual([down.state, down.fails, down.since], ['down', 2, new Date(at(1)).toISOString()]);
  assert.equal(down.uptime, 0);
  failing = new Set();
  await runProbes(db, {targets, fetcher, now: at(5)});
  const up = probeSummary(db.rows.get('s0'), at(5));
  assert.deepEqual([up.state, up.samples, Math.round(up.uptime * 100)], ['up', 3, 33]);
  assert.equal(probeSummary(db.rows.get('s1'), at(5)).uptime, 1);
  assert.equal(probeSummary(db.rows.get('s1'), at(30)).state, 'stale');
});

test('a run where most probes fail is ours, not theirs', async () => {
  const db = fakeD1();
  const targets = Object.fromEntries(Array.from({length: 8}, (_, index) => ['s' + index, 'https://s' + index]));
  const result = await runProbes(db, {targets, fetcher: respond(503)});
  assert.equal(result.inconclusive, true);
  for (const row of db.rows.values()) {
    assert.equal(row.fails, 0);
    assert.equal(JSON.parse(row.history).length, 0);
  }
});

test('probes rotate least recently checked first within the budget, and history is capped', async () => {
  const db = fakeD1();
  const targets = {a: 'https://a', b: 'https://b', c: 'https://c'};
  const seen = [];
  const fetcher = async url => { seen.push(new URL(url).hostname); return new Response('x'); };
  await runProbes(db, {targets, fetcher, budget: 2, now: 1000});
  await runProbes(db, {targets, fetcher, budget: 2, now: 2000});
  assert.deepEqual(seen.sort(), ['a', 'a', 'b', 'c']);
  for (let minute = 0; minute < 70; minute++) await runProbes(db, {targets, fetcher, now: 3000 + minute * 60000});
  assert.equal(JSON.parse(db.rows.get('a').history).length, 60);
});

test('reading probes tolerates a missing table', async () => {
  assert.equal((await readProbes(fakeD1())).size, 0);
});

test('the probe minute stays inside the subrequest limit', async () => {
  const counter = {n: 0};
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { counter.n++; return new Response('x', {status: 401}); };
  try {
    const {default: worker} = await import('../../worker/index.mjs');
    const waits = [];
    // A fixed odd minute: minutes 1 and 31 run the China measurement instead.
    const odd = Date.parse('2026-11-29T12:03:00Z');
    worker.scheduled({cron: '* * * * *', scheduledTime: odd}, {OBSERVATIONS: fakeD1(counter)}, {waitUntil: promise => waits.push(promise)});
    await Promise.all(waits);
    assert.ok(counter.n < 50, `used ${counter.n} subrequests`);
    assert.ok(counter.n >= 44, 'probed a full batch');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('each run records the Cloudflare data centre its answers name, and the summary says where probes came from', async () => {
  const db = fakeD1();
  const ray = colo => async () => new Response('x', {status: 200, headers: colo ? {'cf-ray': '8f1a2b3c4d5e6f70-' + colo} : {}});
  const targets = {a: 'https://a', b: 'https://b', c: 'https://c'};
  const answers = {'https://a': 'FRA', 'https://b': 'FRA', 'https://c': null};
  const fetcher = url => ray(answers[url])();
  const first = await runProbes(db, {targets, fetcher, now: 1_000_000});
  assert.equal(first.colo, 'FRA');
  assert.deepEqual(JSON.parse(db.rows.get('c').history)[0].slice(3), ['FRA'], 'a run names one place for all its probes');
  answers['https://a'] = answers['https://b'] = 'AMS';
  await runProbes(db, {targets, fetcher, now: 1_120_000});
  const summary = probeSummary(db.rows.get('a'), 1_130_000);
  assert.deepEqual([summary.colo, summary.colos], ['AMS', 2]);
  // Older rows without a data centre read as before.
  assert.equal(probeSummary({checked_at: 0, ok: 1, fails: 0, history: '[[1,10,200]]'}, 1).colo, undefined);
});
