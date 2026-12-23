import test from 'node:test';
import assert from 'node:assert/strict';
import {placeBatch,probe,probePlaces,probeSummary,readProbes,runProbes} from '../../worker/service-probes.mjs';
import {VantageProbe} from '../../worker/vantage.mjs';
import {probeOnlyCatalog,probeTargets,serviceCatalog} from '../../public/service-catalog.js';

// Enough of D1 for probe_state, counting statements and batches. Other tables answer empty.
function fakeD1(counter = {n: 0}) {
  let payload = null, exists = false;
  const execute = ({sql, args}) => {
    if (/^CREATE TABLE/.test(sql)) { if (/probe_state/.test(sql)) exists = true; return {results: []}; }
    if (!/probe_state/.test(sql)) return {results: [], meta: {changes: 1}};
    if (!exists) throw Error('D1_ERROR: no such table: probe_state');
    if (/^SELECT/.test(sql)) return {results: payload ? [{payload}] : []};
    payload = args[2];
    return {meta: {changes: 1}};
  };
  const prepare = sql => {
    const statement = {sql: sql.trim(), args: [], bind(...args) { return {...statement, args}; },
      async first() { counter.n++; return execute(this).results?.[0] ?? null; },
      async all() { counter.n++; return execute(this); }, async run() { counter.n++; return execute(this); }};
    return statement;
  };
  return {counter, prepare, state: () => JSON.parse(payload), async batch(list) { counter.n++; return list.map(execute); }};
}
const respond = status => async () => new Response('x', {status});
const many = Object.fromEntries(Array.from({length: 8}, (_, index) => ['s' + index, 'https://s' + index]));
const at = minute => Date.parse('2026-11-29T12:00:00Z') + minute * 60000;
// Places whose answers a test decides: fails(hint, id) says whether that place cannot reach that service.
function places(fails = () => false, {counter = {n: 0}, silent = []} = {}) {
  return {counter, idFromName: name => name, get: (name, {locationHint}) => ({
    async fetch(url, init) {
      counter.n++;
      if (silent.includes(locationHint)) throw Error('object unavailable');
      const {ids} = JSON.parse(init.body);
      assert.ok(ids.length <= placeBatch, 'one object request fits its own subrequest budget');
      return Response.json({results: ids.map(id => fails(locationHint, id) ?
        {id, ok: false, status: 503, ms: 9, colo: null} : {id, ok: true, status: 401, ms: 40, colo: {enam: 'EWR', weur: 'MAD', apac: 'HKG'}[locationHint]})});
    },
  })};
}

test('every catalogued service and probe-only provider has an https probe', () => {
  for (const id of [...Object.keys(serviceCatalog), ...Object.keys(probeOnlyCatalog)]) assert.match(probeTargets[id], /^https:\/\//, id);
  // Each place and batch is one subrequest of the cron; the rest of the run and the extra official pages need the others.
  assert.ok(Math.ceil(Object.keys(probeTargets).length / placeBatch) * probePlaces.length <= 12, 'too many probe batches for one cron run');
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

test('most places failing twice in a row is an outage; a success ends it and is remembered', async () => {
  const db = fakeD1();
  let failing = () => false;
  const run = minute => runProbes(db, {targets: many, vantage: places((hint, id) => failing(hint, id)), now: at(minute)});
  const summary = (id, minute) => probeSummary(id, db.state().targets[id], at(minute));
  await run(1);
  failing = (hint, id) => id === 's0' && hint !== 'weur';
  assert.deepEqual((await run(3)).began, []);
  assert.equal(summary('s0', 3).state, 'suspect');
  const second = await run(5);
  assert.deepEqual(second.began, [{id: 's0', since: at(3)}]);
  const down = summary('s0', 5);
  assert.deepEqual([down.state, down.fails, down.since, down.reachable, down.total, down.status],
    ['down', 2, new Date(at(3)).toISOString(), 1, 3, 503]);
  assert.deepEqual((await run(7)).began, [], 'an outage under way is announced once');
  failing = () => false;
  assert.deepEqual((await run(9)).ended, [{id: 's0', since: at(3), until: at(9)}]);
  assert.deepEqual((await run(11)).ended, []);
  assert.deepEqual([summary('s0', 11).state, summary('s0', 11).samples, summary('s0', 11).uptime], ['up', 6, 3 / 6]);
  assert.equal(summary('s1', 40).state, 'stale');
});

test('one place failing is never an outage: it is "partial" once it repeats, and names the place', async () => {
  const db = fakeD1();
  const vantage = places((hint, id) => id === 's0' && hint === 'apac');
  await runProbes(db, {targets: many, vantage, now: at(1)});
  assert.equal(probeSummary('s0', db.state().targets.s0, at(1)).state, 'up', 'a single miss says nothing yet');
  for (const minute of [3, 5, 7]) await runProbes(db, {targets: many, vantage, now: at(minute)});
  const partial = probeSummary('s0', db.state().targets.s0, at(7));
  assert.deepEqual([partial.state, partial.fails, partial.reachable, partial.total], ['partial', 0, 2, 3]);
  assert.deepEqual(partial.places.map(({region, colo, ok}) => [region, colo, ok]), [['na', 'EWR', true], ['eu', 'MAD', true], ['asia', 'HKG', false]]);
});

test('different places failing one after the other is not a place failing twice', async () => {
  const db = fakeD1();
  let place = 'apac';
  for (const minute of [1, 3, 5]) {
    await runProbes(db, {targets: many, vantage: places((hint, id) => id === 's0' && hint === place), now: at(minute)});
    assert.equal(probeSummary('s0', db.state().targets.s0, at(minute)).state, 'up', String(minute));
    place = place === 'apac' ? 'weur' : 'apac';
  }
});

test('every run starts at another service, so a slow run does not always drop the same ones', async () => {
  const first = [];
  const vantage = {idFromName: name => name, get: (name, {locationHint}) => ({async fetch(url, init) {
    const {ids} = JSON.parse(init.body);
    if (locationHint === 'enam') first.push(ids[0]);
    assert.deepEqual([...ids].sort(), Object.keys(many).sort());
    return Response.json({results: ids.map(id => ({id, ok: true, status: 200, ms: 1}))});
  }})};
  for (const minute of [1, 3, 5]) await runProbes(fakeD1(), {targets: many, vantage, now: at(minute)});
  assert.equal(new Set(first).size, 3);
});

test('a service that has never answered is unverified, not down', async () => {
  const db = fakeD1();
  let result;
  for (const minute of [1, 3, 5]) result = await runProbes(db, {targets: many, vantage: places((hint, id) => id === 's0'), now: at(minute)});
  assert.deepEqual(result.began, []);
  assert.equal(probeSummary('s0', db.state().targets.s0, at(5)).state, 'unverified');
});

test('a place where most services fail is left out; when every place fails the run changes nothing', async () => {
  const db = fakeD1();
  await runProbes(db, {targets: many, vantage: places(), now: at(1)});
  const one = await runProbes(db, {targets: many, vantage: places(hint => hint === 'apac'), now: at(3)});
  assert.deepEqual(one.places.map(place => place.usable), [true, true, false]);
  assert.equal(probeSummary('s0', db.state().targets.s0, at(3)).total, 2);
  const all = await runProbes(db, {targets: many, vantage: places(() => true), now: at(5)});
  assert.equal(all.inconclusive, true);
  assert.deepEqual([db.state().targets.s0.fails, db.state().targets.s0.h.length], [0, 2]);
});

test('without places, or when none answers, the Worker probes in rotation itself', async () => {
  const db = fakeD1();
  const targets = {a: 'https://a', b: 'https://b', c: 'https://c'};
  const seen = [];
  const fetcher = async url => { seen.push(new URL(url).hostname); return new Response('x', {headers: {'cf-ray': '8f1a2b3c4d5e6f70-FRA'}}); };
  await runProbes(db, {targets, fetcher, budget: 2, now: 1000});
  const silent = places(undefined, {silent: ['enam', 'weur', 'apac']});
  const result = await runProbes(db, {targets, fetcher, budget: 2, now: 2000, vantage: silent});
  assert.equal(result.multi, false);
  assert.deepEqual(seen.sort(), ['a', 'a', 'b', 'c']);
  assert.deepEqual(db.state().targets.a.last.map(({region, colo}) => [region, colo]), [[undefined, 'FRA']]);
  for (let minute = 0; minute < 70; minute++) await runProbes(db, {targets, fetcher, now: 3000 + minute * 60000});
  assert.equal(db.state().targets.a.h.length, 60, 'history is capped');
});

test('only an endpoint that returns the service\'s own data counts as more than its entrance', async () => {
  const entry = status => ({checked: 0, ok: 1, fails: 0, last: [{ok: true, status, ms: 5}], h: [[0, 5, 0, 1]]});
  assert.equal(probeSummary('aws', entry(200), 0).depth, 'live');
  assert.equal(probeSummary('aws', entry(403), 0).depth, 'entrance');
  assert.equal(probeSummary('openai', entry(401), 0).depth, 'entrance');
  assert.equal(probeSummary('reddit', entry(200), 0).depth, 'entrance', 'a robots.txt says nothing about the service');
});

test('reading probes tolerates a missing table', async () => {
  assert.equal((await readProbes(fakeD1())).size, 0);
});

test('a check object probes only catalogued services and stops at its batch size', async () => {
  const requested = [];
  const original = globalThis.fetch;
  globalThis.fetch = async url => { requested.push(url); return new Response('', {status: 200}); };
  try {
    const ask = async ids => (await (await new VantageProbe().fetch(new Request('https://vantage.internal/check',
      {method: 'POST', body: JSON.stringify({ids})}))).json()).results;
    assert.deepEqual((await ask(['npm', 'evil', 'https://attacker.example/'])).map(result => result.id), ['npm']);
    assert.deepEqual(requested, [probeTargets.npm]);
    assert.equal((await ask(Object.keys(probeTargets))).length, placeBatch);
  } finally {
    globalThis.fetch = original;
  }
});

for (const multi of [true, false]) {
  test(`the probe minute stays inside the subrequest limit (${multi ? 'with' : 'without'} places)`, async () => {
    const counter = {n: 0};
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => { counter.n++; return new Response('x', {status: 401}); };
    try {
      const {default: worker} = await import('../../worker/index.mjs');
      const waits = [];
      const db = fakeD1(counter);
      const env = {OBSERVATIONS: db, ...(multi ? {VANTAGE: places((hint, id) => id === 'npm', {counter})} : {})};
      // npm is known to answer, and has already failed once, so this run also logs an outage.
      await runProbes(fakeD1(), {vantage: places()});
      const seed = Date.parse('2026-11-29T11:59:00Z');
      await runProbes(db, {vantage: places(), now: seed});
      await runProbes(db, {vantage: places((hint, id) => id === 'npm'), now: seed + 120000});
      counter.n = 0;
      // Minutes 1 and 31 measure regional reachability instead, and 15 and 45 add the experiment.
      worker.scheduled({cron: '* * * * *', scheduledTime: Date.parse('2026-11-29T12:03:00Z')}, env, {waitUntil: promise => waits.push(promise)});
      const [result] = await Promise.all(waits);
      assert.equal(result.multi, multi);
      assert.equal(result.probed, multi ? Object.keys(probeTargets).length : 43);
      assert.ok(counter.n < 50, `used ${counter.n} subrequests`);
      assert.ok(counter.n >= (multi ? 36 : 43), `the budget is put to use (${counter.n})`);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
}
