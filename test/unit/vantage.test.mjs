import test from 'node:test';
import assert from 'node:assert/strict';
import {VantageProbe, runVantageProbes, vantageHints, vantageResponse, vantageUrls} from '../../worker/vantage.mjs';
import {reachTargets} from '../../public/service-catalog.js';

// Enough of D1 for vantage_probes, counting every statement and batch as one subrequest.
function fakeD1(counter) {
  const rows = new Map();
  let exists = false;
  const execute = ({sql, args}) => {
    if (!/vantage_probes/.test(sql)) return {results: [], meta: {changes: 1}};
    if (/^CREATE TABLE/.test(sql)) { exists = true; return {results: []}; }
    if (!exists) throw Error('D1_ERROR: no such table: vantage_probes');
    if (/^SELECT/.test(sql)) return {results: [...rows.values()]};
    const [id, checked_at, colo, results, history] = args;
    rows.set(id, {id, checked_at, colo, results, history});
    return {meta: {changes: 1}};
  };
  const prepare = sql => {
    const statement = {sql: sql.trim(), args: [], bind(...args) { return {...statement, args}; },
      async all() { counter.n++; return execute(this); }, async run() { counter.n++; return execute(this); },
      async first() { counter.n++; return execute(this).results?.[0] ?? null; }};
    return statement;
  };
  return {rows, prepare, async batch(list) { counter.n++; return list.map(execute); }};
}
// A Durable Object namespace whose objects answer from a fixed data centre per hint, or fail for some hints.
function fakeNamespace(counter, place, calls = []) {
  return {
    idFromName: name => name,
    get: (name, {locationHint}) => ({
      async fetch(url, init) {
        counter.n++;
        calls.push(locationHint);
        if (!place[locationHint]) throw Error('object unavailable');
        const urls = JSON.parse(init.body);
        if (url.endsWith('/check')) return Response.json({results: urls.ids.map(id => ({id, ok: true, status: 200, ms: 50, colo: place[locationHint]}))});
        return Response.json({colo: place[locationHint],
          results: Object.keys(urls).map(id => ({id, ok: id !== 'openai', status: id === 'openai' ? 503 : 200, ms: 50, colo: place[locationHint]}))});
      },
    }),
  };
}

test('a run asks every location hint, keeps what each answered, and fits the cron subrequest budget', async () => {
  const counter = {n: 0}, calls = [];
  const place = {wnam: 'SJC', enam: 'IAD', sam: 'GRU', weur: 'AMS', eeur: 'WAW', apac: 'SIN', oc: 'SYD', afr: null, me: 'DXB'};
  const env = {OBSERVATIONS: fakeD1(counter), VANTAGE: fakeNamespace(counter, place, calls)};
  const result = await runVantageProbes(env, {now: Date.parse('2026-12-01T12:15:00Z')});
  assert.deepEqual(result, {measured: 8, failed: 1});
  assert.deepEqual(calls.sort(), Object.keys(vantageHints).sort());
  assert.ok(counter.n < 50, `used ${counter.n} subrequests`);
  const body = await (await vantageResponse(env.OBSERVATIONS)).json();
  const sam = body.locations.find(location => location.hint === 'sam');
  assert.deepEqual([sam.region, sam.colo, sam.colos, sam.runs], ['sa', 'GRU', {GRU: 1}, 1]);
  assert.equal(sam.reachable, 10 / 11);
  assert.equal(sam.hosts.find(host => host.id === 'openai').host, 'api.openai.com');
  assert.deepEqual(body.locations.find(location => location.hint === 'afr'), {hint: 'afr', region: 'mea', runs: 0});
});

test('without the binding the experiment does nothing', async () => {
  assert.deepEqual(await runVantageProbes({OBSERVATIONS: fakeD1({n: 0})}), {measured: 0});
});

test('the object probes only catalogued hosts', async () => {
  const requested = [];
  const original = globalThis.fetch;
  globalThis.fetch = async url => { requested.push(url); return new Response('', {status: 200, headers: {'cf-ray': '8f00aa11bb22cc33-NRT'}}); };
  try {
    const urls = {...vantageUrls(), evil: 'https://attacker.example/'};
    const response = await new VantageProbe().fetch(new Request('https://vantage.internal/probe', {method: 'POST', body: JSON.stringify(urls)}));
    const {colo, results} = await response.json();
    assert.equal(colo, 'NRT');
    assert.equal(results.length, Object.keys(reachTargets).length);
    assert.ok(!requested.includes('https://attacker.example/'));
  } finally {
    globalThis.fetch = original;
  }
});

test('minutes 15 and 45 run the experiment after the service probes, inside the subrequest limit', async () => {
  const counter = {n: 0};
  const {default: worker} = await import('../../worker/index.mjs');
  const place = Object.fromEntries(Object.keys(vantageHints).map(hint => [hint, 'FRA']));
  const env = {OBSERVATIONS: fakeD1(counter), VANTAGE: fakeNamespace(counter, place)};
  const waits = [];
  worker.scheduled({cron: '* * * * *', scheduledTime: Date.parse('2026-12-01T12:45:00Z')}, env, {waitUntil: promise => waits.push(promise)});
  const [result] = await Promise.all(waits);
  assert.equal(result.measured, Object.keys(vantageHints).length);
  assert.equal(result.multi, true);
  assert.ok(counter.n < 50, `used ${counter.n} subrequests`);
});
