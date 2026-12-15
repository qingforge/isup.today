import test from 'node:test';
import assert from 'node:assert/strict';
import {cloudEndpoints, cloudLatencyPlan, fastest, rankLatencies, requestsPerRun} from '../../public/cloud-endpoints.js';
import {cloudIds} from '../../public/registry.js';

test('every endpoint is a regional host of a known provider, once', () => {
  const urls = new Set();
  for (const endpoint of cloudEndpoints) {
    assert.ok(cloudIds.includes(endpoint.provider), endpoint.provider);
    const host = new URL(endpoint.url).hostname;
    assert.ok(host.includes(endpoint.region), host + ' names ' + endpoint.region);
    assert.match(endpoint.country, /^[A-Z]{2}$/);
    assert.ok(!urls.has(endpoint.url));
    urls.add(endpoint.url);
  }
  // Google's regional API names answer from front ends near the visitor, not from the region.
  assert.ok(!cloudEndpoints.some(endpoint => /googleapis\.com$/.test(new URL(endpoint.url).hostname)));
});

test('a run stays a bounded number of small browser requests', () => {
  assert.equal(requestsPerRun, cloudEndpoints.length * 4);
  assert.ok(requestsPerRun <= 120, requestsPerRun);
  assert.ok(cloudLatencyPlan.concurrency <= 6);
});

test('the fastest timed sample stands for the endpoint, and failures sort last', () => {
  assert.equal(fastest([88.4, 61.2, 70]), 61);
  assert.equal(fastest([null, NaN]), null);
  assert.deepEqual(rankLatencies([{region: 'a', ms: null}, {region: 'b', ms: 120}, {region: 'c', ms: 40}]).map(item => item.region), ['c', 'b', 'a']);
});
