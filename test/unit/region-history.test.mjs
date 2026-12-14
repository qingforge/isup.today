import test from 'node:test';
import assert from 'node:assert/strict';

function memoryCache() {
  const entries = new Map();
  return {
    async match(request) { const hit = entries.get(request.url); return hit ? new Response(hit.body, {headers: hit.headers}) : undefined; },
    async put(request, response) { entries.set(request.url, {body: await response.text(), headers: response.headers}); },
  };
}

test('every region is filtered from one archive read per data centre', async () => {
  const {default: worker} = await import('../../worker/index.mjs');
  const originalCaches = globalThis.caches;
  globalThis.caches = {default: memoryCache()};
  let reads = 0;
  const event = (id, regions) => JSON.stringify({id, title: id, active: false, global: false, regions, locations: []});
  const db = {
    prepare: sql => ({sql, bind() { return this; }}),
    async batch() {
      reads++;
      return [
        {results: [{provider: 'aws', coverage_start: 1, sampled_at: 2}]},
        {results: [{provider: 'aws', sampled_at: 2, payload: event('eu-1', ['eu'])}, {provider: 'aws', sampled_at: 2, payload: event('asia-1', ['asia'])}]},
      ];
    },
  };
  const waits = [];
  const context = {waitUntil: promise => waits.push(promise)};
  const get = async region => {
    const response = await worker.fetch(new Request('https://isup.today/api/region-history?region=' + region), {OBSERVATIONS: db}, context);
    await Promise.all(waits.splice(0));
    return response.json();
  };
  try {
    const eu = await get('eu');
    const asia = await get('asia');
    assert.deepEqual(eu.providers[0].events.map(item => item.id), ['eu-1']);
    assert.deepEqual(asia.providers[0].events.map(item => item.id), ['asia-1']);
    assert.equal(reads, 1, 'the second region reused the first read');
  } finally {
    globalThis.caches = originalCaches;
  }
});
