// The site says it neither logs nor caches the addresses people look up, and that location reports keep only a network,
// a place and a salted hash (AGENTS.md; ipLookupSources and ipFeedbackStored in public/i18n). These tests hold it to that.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {geofeedLookup} from '../../worker/geofeed.mjs';
import {registryQuery} from '../../worker/registry.mjs';
import {ipLookup} from '../../worker/ipdb.mjs';
import {FEEDBACK_RETENTION, locationFeedback} from '../../worker/ipdb-verify.mjs';

const ip = '8.8.4.4';

// Runs `call` with the network, the edge cache and the console recorded.
async function recorded(answer, call) {
  const saved = {fetch: globalThis.fetch, caches: globalThis.caches, warn: console.warn};
  const seen = {logs: [], cacheKeys: [], fetches: []};
  globalThis.fetch = async (url, init) => { seen.fetches.push([String(url), init]); return answer(String(url)); };
  globalThis.caches = {default: {
    async match(request) { seen.cacheKeys.push(request.url); },
    async put(request) { seen.cacheKeys.push(request.url); },
  }};
  console.warn = (...args) => seen.logs.push(args.join(' '));
  try {
    seen.response = await call();
  } finally {
    globalThis.fetch = saved.fetch;
    globalThis.caches = saved.caches;
    console.warn = saved.warn;
  }
  return seen;
}
function assertNoTrace({logs, cacheKeys, fetches}) {
  for (const line of logs) assert.ok(!line.includes(ip), 'logged: ' + line);
  for (const key of cacheKeys) assert.ok(!decodeURIComponent(key).includes(ip), 'cache key: ' + key);
  for (const [url, init] of fetches) if (url.includes(ip)) assert.equal(init?.cf, undefined, 'edge-cached fetch: ' + url);
}
const bootstrap = {services: [[['8.0.0.0/8'], ['https://rdap.arin.net/registry/']]]};
const network = {handle: 'NET-8', startAddress: '8.8.4.0', endAddress: '8.8.4.255'};
const geofeed = () => geofeedLookup(new Request('https://isup.today/api/tools/geofeed?ip=' + ip));

test('a geofeed lookup leaves no trace of the address, whether it succeeds or fails', async () => {
  const good = await recorded(url => Response.json(url.includes('data.iana.org') ? bootstrap : network), geofeed);
  assert.equal(good.response.status, 200);
  assertNoTrace(good);
  const bad = await recorded(url => url.includes('data.iana.org') ? Response.json(bootstrap) : new Response('', {status: 503}), geofeed);
  assert.equal(bad.response.status, 502);
  assert.ok(bad.logs.length, 'the failure itself is still logged');
  assert.equal((await bad.response.json()).detail, 'HTTP 503 from stat.ripe.net');
  assertNoTrace(bad);
  // Errors of the network layer may quote the URL.
  const broken = await recorded(url => { throw new TypeError('Too many redirects: ' + url); }, geofeed);
  assertNoTrace(broken);
});

test('a BGP lookup caches networks and ASNs, never a single address', async () => {
  const ripe = url => Response.json({status: 'ok', data: url.includes('network-info') ? {prefix: '8.8.4.0/24', asns: ['15169']} : {}});
  const query = target => () => registryQuery(new Request('https://isup.today/api/tools/bgp?target=' + encodeURIComponent(target)), 'bgp');
  const single = await recorded(ripe, query(ip));
  assert.equal(single.response.status, 200);
  assertNoTrace(single);
  const prefix = await recorded(ripe, query('8.8.4.0/24'));
  assert.ok(prefix.cacheKeys.some(key => decodeURIComponent(key).endsWith('/bgp/8.8.4.0/24')));
});

test('an IP database lookup leaves no trace of the address', async () => {
  const seen = await recorded(() => new Response('', {status: 503}), () => ipLookup(new Request('https://isup.today/api/ip/' + ip + '?live=1'), {}, {waitUntil() {}}));
  assertNoTrace(seen);
});

function feedbackEnv(extra = {}) {
  const kv = new Map(), rows = [];
  return {rows, kv, env: {
    SHARE_RESULTS: {get: async key => kv.get(key) ?? null, put: async (key, value) => { kv.set(key, value); }},
    OBSERVATIONS: {prepare: () => ({bind: (...args) => ({run: async () => { rows.push(args); }})})},
    ...extra,
  }};
}
const report = (env, from) => locationFeedback(new Request('https://isup.today/api/ip/' + ip + '/feedback',
  {method: 'POST', headers: {'cf-connecting-ip': from, 'Content-Type': 'application/json'}, body: JSON.stringify({cc: 'DE', city: 'Berlin'})}), env);

test('a location report stores the network and a hash whose salt is never public', async () => {
  const first = feedbackEnv(), second = feedbackEnv();
  assert.equal((await report(first.env, '203.0.113.9')).status, 200);
  await report(first.env, '203.0.113.9');
  await report(first.env, '203.0.113.10');
  await report(second.env, '203.0.113.9');
  assert.equal(first.rows[0][0], '8.8.4.0/24');
  assert.ok(!JSON.stringify(first.rows).includes(ip) && !JSON.stringify(first.rows).includes('203.0.113.'));
  assert.equal(first.rows[0][1], first.rows[1][1], 'one reporter keeps one hash');
  assert.notEqual(first.rows[0][1], first.rows[2][1]);
  assert.notEqual(first.rows[0][1], second.rows[0][1], 'two deployments without FEEDBACK_SALT do not share a salt');
  const configured = feedbackEnv({FEEDBACK_SALT: 'secret'});
  await report(configured.env, '203.0.113.9');
  assert.equal(configured.kv.size, 0);
  // Without anywhere to keep a salt, nothing is stored.
  const bare = feedbackEnv({SHARE_RESULTS: undefined});
  assert.equal((await report(bare.env, '203.0.113.9')).status, 503);
  assert.equal(bare.rows.length, 0);
});

test('location reports are kept for the 180 days the form names', async () => {
  const {readFileSync} = await import('node:fs');
  assert.equal(FEEDBACK_RETENTION, 180 * 24 * 3600 * 1000);
  for (const lang of ['en', 'zh', 'es']) {
    assert.match(JSON.parse(readFileSync(new URL(`../../public/i18n/${lang}.json`, import.meta.url), 'utf8')).ipFeedbackStored, /180/);
  }
});
