import test from 'node:test';
import assert from 'node:assert/strict';
import {probeOutcome, probeRegion, reachSummary, readReach, regionLocations, runRegionProbes} from '../../worker/region-probes.mjs';
import {reachRegions, reachTargets, serviceCatalog} from '../../public/service-catalog.js';
import {targetForKey, watchState} from '../../public/watch-targets.js';

function fakeD1(counter = {n: 0}) {
  const rows = new Map();
  let exists = false;
  const execute = ({sql, args}) => {
    if (!/region_probes/.test(sql)) return {meta: {changes: 1}, results: []};
    if (/^CREATE TABLE/.test(sql)) { exists = true; return {results: []}; }
    if (!exists) throw Error('D1_ERROR: no such table: region_probes');
    if (/^SELECT/.test(sql)) return {results: [...rows.values()]};
    const [id, checked_at, results, history] = args;
    rows.set(id, {id, checked_at, results, history});
    return {meta: {changes: 1}};
  };
  const prepare = sql => {
    const statement = {sql: sql.trim(), args: [], bind(...args) { return {...statement, args}; },
      async all() { counter.n++; return execute(this); }, async run() { counter.n++; return execute(this); },
      async first() { counter.n++; return execute(this).results?.[0] ?? null; }};
    return statement;
  };
  return {counter, rows, prepare, async batch(list) { counter.n++; return list.map(execute); }};
}
const places = {
  na: {continent: 'NA', country: 'US', city: 'Ashburn'}, sa: {continent: 'SA', country: 'BR', city: 'Sao Paulo'},
  eu: {continent: 'EU', country: 'DE', city: 'Frankfurt'}, mea: {continent: 'AF', country: 'NG', city: 'Lagos'},
  asia: {continent: 'AS', region: 'Eastern Asia', country: 'JP', city: 'Tokyo'}, oc: {continent: 'OC', country: 'AU', city: 'Sydney'},
  cn: {continent: 'AS', region: 'Eastern Asia', country: 'CN', city: 'Beijing'},
};
const answer = (region, result) => ({probe: {...places[region], network: 'Net', asn: 1}, result});
const ok = {status: 'finished', statusCode: 200, timings: {total: 120}};
const reset = {status: 'failed', rawOutput: 'read ECONNRESET'};

// Globalping stand-in: docker is unreachable from mainland China, openai answers 403 there, the rest answer everywhere.
function globalping(counter, {quota = false} = {}) {
  const hosts = new Map();
  return async (url, options = {}) => {
    counter.n++;
    if (options.method === 'POST') {
      counter.measurements = (counter.measurements || 0) + 1;
      if (quota) return new Response('{}', {status: 429});
      const {target, locations} = JSON.parse(options.body);
      assert.deepEqual(locations, regionLocations);
      const id = 'm' + String(hosts.size).padStart(12, '0');
      hosts.set(id, target);
      return Response.json({id}, {status: 202});
    }
    const id = url.split('/').at(-1);
    const target = hosts.get(id);
    const results = reachRegions.flatMap(region => [1, 2].map(() => answer(region,
      region === 'cn' && target === 'registry-1.docker.io' ? reset :
      region === 'cn' && target === 'api.openai.com' ? {...ok, statusCode: 403} : ok)));
    return Response.json({id, target, status: 'finished', results});
  };
}

test('every reach target belongs to a catalogued service, and each region has probe locations', () => {
  for (const [id, target] of Object.entries(reachTargets)) {
    assert.ok(serviceCatalog[target.service], id);
    assert.match(target.host, /^[a-z0-9.-]+\.[a-z]+$/, id);
  }
  assert.deepEqual(reachRegions, ['na', 'sa', 'eu', 'mea', 'asia', 'oc', 'cn']);
  assert.equal(regionLocations.reduce((sum, location) => sum + location.limit, 0), 14);
});

test('probes are placed in the site regions, with mainland China on its own', () => {
  assert.equal(probeRegion({continent: 'AS', country: 'CN'}), 'cn');
  assert.equal(probeRegion({continent: 'AS', country: 'JP', region: 'Eastern Asia'}), 'asia');
  assert.equal(probeRegion({continent: 'AS', country: 'AE', region: 'Western Asia'}), 'mea');
  assert.equal(probeRegion({continent: 'AF', country: 'ZA'}), 'mea');
  assert.equal(probeRegion({}), null);
  const outcome = probeOutcome(answer('eu', {status: 'finished', statusCode: 502}));
  assert.deepEqual([outcome.region, outcome.ok, outcome.status], ['eu', false, 502]);
  // An answer behind a certificate that fails verification reaches no browser or package manager.
  const refused = probeOutcome(answer('cn', {...ok, tls: {authorized: false, error: 'ERR_TLS_CERT_ALTNAME_INVALID'}}));
  assert.deepEqual([refused.ok, refused.status, refused.certificate], [false, 200, 'ERR_TLS_CERT_ALTNAME_INVALID']);
  // Only a probe without an answer has a reason of its own; an answer's raw output is its headers.
  assert.equal(probeOutcome(answer('eu', {status: 'finished', statusCode: 502, rawOutput: 'HTTP/1.1 502 Bad Gateway'})).error, undefined);
  assert.equal(probeOutcome(answer('cn', {status: 'failed', rawOutput: 'read ECONNRESET'})).error, 'read ECONNRESET');
  assert.equal(probeOutcome(answer('cn', {...ok, tls: {authorized: true}})).ok, true);
});

test('a run measures every host in every region and summarises each region', async () => {
  const counter = {n: 0};
  const db = fakeD1(counter);
  const now = Date.parse('2026-11-30T12:01:00Z');
  const result = await runRegionProbes(db, {fetcher: globalping(counter), now, wait: async () => {}});
  assert.equal(result.measured, Object.keys(reachTargets).length);
  assert.ok(counter.n < 50, `used ${counter.n} subrequests`);
  await runRegionProbes(db, {fetcher: globalping({n: 0}), now: now + 3600000, wait: async () => {}});
  const all = await readReach(db, now + 3600000);
  const docker = all.find(entry => entry.id === 'docker');
  assert.deepEqual([docker.regions.cn.state, docker.regions.cn.reachable, docker.regions.cn.total], ['blocked', 0, 2]);
  assert.deepEqual([docker.regions.eu.state, docker.regions.eu.ms, docker.regions.eu.runs, docker.regions.eu.rate], ['reachable', 120, 2, 1]);
  assert.equal(all.find(entry => entry.id === 'openai').regions.cn.forbidden, true);
  assert.equal(reachSummary('npm', db.rows.get('npm'), now + 5 * 3600000).regions.na.state, 'stale');
});

test('a run that hits the Globalping quota writes nothing', async () => {
  const db = fakeD1();
  const result = await runRegionProbes(db, {fetcher: globalping({n: 0}, {quota: true}), wait: async () => {}});
  assert.deepEqual([result.measured, result.quota], [0, true]);
  assert.equal(db.rows.size, 0);
  assert.deepEqual(await readReach(fakeD1()), []);
});

test('regional reachability runs hourly, or every 30 minutes with a Globalping token', async () => {
  const originalFetch = globalThis.fetch;
  const originalTimeout = globalThis.setTimeout;
  globalThis.setTimeout = callback => originalTimeout(callback, 0);
  try {
    const {default: worker} = await import('../../worker/index.mjs');
    const run = async (time, env = {}) => {
      const counter = {n: 0};
      globalThis.fetch = globalping(counter);
      const db = fakeD1(counter);
      const waits = [];
      worker.scheduled({cron: '* * * * *', scheduledTime: Date.parse(time)}, {OBSERVATIONS: db, ...env}, {waitUntil: promise => waits.push(promise)});
      await Promise.all(waits);
      assert.ok(counter.n < 50, `used ${counter.n} subrequests`);
      return counter.measurements || 0;
    };
    const hosts = Object.keys(reachTargets).length;
    assert.equal(await run('2026-11-30T12:01:00Z'), hosts);
    assert.equal(await run('2026-11-30T12:31:00Z'), 0, 'without a token minute 31 runs the edge probes');
    assert.equal(await run('2026-11-30T12:31:00Z', {OBSERVE_TOKEN: 'token'}), hosts);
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

test('a late feed keeps the last known state and its time, except for a region, which needs every current feed', () => {
  const fetchedAt = '2026-12-26T10:32:00.000Z';
  const late = {id: 'npm', availability: 'stale', fetchedAt, state: 'major'};
  assert.deepEqual(watchState(targetForKey('ai:npm'), [], [late]), {code: 'major', asOf: fetchedAt});
  assert.deepEqual(watchState(targetForKey('ai:npm'), [], [{...late, availability: 'fresh'}]), {code: 'major'});
  assert.deepEqual(watchState(targetForKey('ai:npm'), [], [{...late, availability: 'unavailable'}]), {code: 'unavailable'});
  const event = {id: 'aws:one', provider: 'aws', kind: 'incident', active: true, regions: ['eu'], startedAt: new Date().toISOString()};
  const aws = {id: 'aws', availability: 'stale', fetchedAt, incidents: [event]};
  assert.deepEqual(watchState(targetForKey('aws'), [aws]), {code: 'active', count: 1, asOf: fetchedAt});
  assert.deepEqual(watchState(targetForKey('event:aws:one'), [aws]), {code: 'active', count: 1, asOf: fetchedAt});
  assert.deepEqual(watchState(targetForKey('region:eu'), [aws]), {code: 'stale'});
});
