import test from 'node:test';
import assert from 'node:assert/strict';
import {edgeCached} from '../../worker/edge-cache.mjs';
import {siteHealth} from '../../worker/site-health.mjs';
import {asnInfo} from '../../worker/registry.mjs';

// Like Cloudflare's cache, a copy comes back with the zone's Browser Cache TTL when its own lifetime was shorter.
const zoneBrowserTtl = 14400;
function memoryCache() {
  const entries = new Map();
  return {
    async match(request) {
      const hit = entries.get(request.url);
      if (!hit) return undefined;
      const headers = new Headers(hit.headers);
      headers.set('Cache-Control', headers.get('Cache-Control').replace(/max-age=(\d+)/, (_, age) => 'max-age=' + Math.max(age, zoneBrowserTtl)));
      return new Response(hit.body, {headers});
    },
    async put(request, response) { entries.set(request.url, {body: await response.text(), headers: response.headers}); },
  };
}

test('a hot API is computed once per ttl and then served from the data centre cache', async () => {
  const originalCaches = globalThis.caches;
  globalThis.caches = {default: memoryCache()};
  try {
    let computed = 0;
    const waits = [];
    const context = {waitUntil: promise => waits.push(promise)};
    const compute = async () => { computed++; return Response.json({n: computed}, {headers: {'Cache-Control': 'public, max-age=30'}}); };
    const call = url => edgeCached(new Request(url), context, {ttl: 30000, params: ['region'], compute});
    const first = await call('https://isup.today/api/ai-status');
    await Promise.all(waits);
    assert.equal(first.headers.get('X-Isup-Cache'), 'miss');
    const second = await call('https://isup.today/api/ai-status');
    assert.deepEqual([await second.json(), second.headers.get('X-Isup-Cache'), second.headers.get('X-Isup-Cached-At')], [{n: 1}, 'hit', null]);
    assert.equal(first.headers.get('Cache-Control'), 'public, max-age=30');
    assert.equal(second.headers.get('Cache-Control'), 'public, max-age=30', 'a browser keeps a cached copy no longer than a fresh one');
    assert.equal(second.headers.get('X-Isup-Cache-Control'), null);
    // A parameter the answer depends on is a different response; any other parameter is not.
    await call('https://isup.today/api/region-history?region=eu');
    assert.equal(computed, 2);
    await Promise.all(waits);
    await call('https://isup.today/api/region-history?region=eu&a=1');
    await call('https://isup.today/api/region-history?b=2&region=eu');
    assert.equal(computed, 2);
    // Errors are never cached.
    let failing = 0;
    const error = () => edgeCached(new Request('https://isup.today/api/observe'), context,
      {ttl: 30000, compute: async () => { failing++; return new Response('down', {status: 503}); }});
    await error(); await Promise.all(waits); await error();
    assert.equal(failing, 2);
  } finally {
    globalThis.caches = originalCaches;
  }
});

test('site health and network names keep their own browser lifetime when they come from the cache', async () => {
  const saved = {caches: globalThis.caches, fetch: globalThis.fetch};
  globalThis.caches = {default: memoryCache()};
  globalThis.fetch = async () => Response.json({}); // Neither source knows the network: the answer is kept for half an hour.
  try {
    const waits = [];
    const health = () => siteHealth(new Request('https://isup.today/api/health'), {}, {waitUntil: promise => waits.push(promise)}, async () => new Response('', {status: 503}));
    const network = () => asnInfo(new Request('https://isup.today/api/tools/asn?asn=64496'));
    for (const [name, call, lifetime] of [['health', health, 'public, max-age=30'], ['asn', network, 'public, max-age=1800']]) {
      const fresh = await call();
      await Promise.all(waits);
      const cached = await call();
      assert.deepEqual(await cached.json(), await fresh.json(), name);
      assert.deepEqual([fresh.headers.get('Cache-Control'), cached.headers.get('Cache-Control')], [lifetime, lifetime], name);
    }
  } finally {
    Object.assign(globalThis, saved);
  }
});

test('an expired entry is recomputed, and a missing cache only costs a computation', async () => {
  const originalCaches = globalThis.caches;
  const originalNow = Date.now;
  globalThis.caches = {default: memoryCache()};
  try {
    let computed = 0;
    const waits = [];
    const call = () => edgeCached(new Request('https://isup.today/api/ai-status'), {waitUntil: p => waits.push(p)},
      {ttl: 30000, compute: async () => Response.json({n: ++computed})});
    await call(); await Promise.all(waits);
    Date.now = () => originalNow() + 31000;
    await call();
    assert.equal(computed, 2);
    globalThis.caches = undefined;
    assert.equal((await call()).status, 200);
  } finally {
    globalThis.caches = originalCaches;
    Date.now = originalNow;
  }
});

test('the status summary drops only what a service\'s details need', async () => {
  const {summarize} = await import('../../worker/status-summary.mjs');
  const payload = {
    services: [{id: 'npm', state: 'minor', components: [{name: 'Publishing', status: 'degraded_performance'}, {name: 'Install', status: 'operational'}]}],
    probeOnly: [{id: 'oracle'}],
    reach: [{id: 'npm', regions: {eu: {state: 'reachable', reachable: 2, total: 2, results: [{city: 'Frankfurt'}]}}}],
    upstream: {clusters: [], unmatched: []},
  };
  const summary = summarize(payload);
  assert.deepEqual(summary.services[0], {id: 'npm', state: 'minor', componentCount: 2});
  assert.deepEqual(summary.reach[0].regions.eu, {state: 'reachable', reachable: 2, total: 2});
  assert.deepEqual([summary.probeOnly, summary.upstream], [payload.probeOnly, payload.upstream]);
  assert.equal(payload.services[0].components.length, 2, 'the full payload is left intact');
});
