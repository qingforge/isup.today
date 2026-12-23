import test from 'node:test';
import assert from 'node:assert/strict';
import {edgeCached} from '../../worker/edge-cache.mjs';

function memoryCache() {
  const entries = new Map();
  return {
    async match(request) { const hit = entries.get(request.url); return hit ? new Response(hit.body, {headers: hit.headers}) : undefined; },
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
    assert.equal(second.headers.get('Cache-Control'), 'max-age=30');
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
