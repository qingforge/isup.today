import test from 'node:test';
import assert from 'node:assert/strict';
import {ipdbRecord, ipdbRecords} from '../../public/ipdb-client.js';

const addresses = n => Array.from({length: n}, (_, i) => '8.8.' + (n % 250) + '.' + (i + 1));
// Answers like the Worker with nothing cached: `settle` addresses a request, the rest deferred.
async function serving(settle, run, refuse) {
  const sent = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(url, '/api/ip/bulk');
    const {ips} = JSON.parse(init.body);
    sent.push(ips);
    const status = refuse?.(sent.length);
    if (status) return new Response('', {status});
    return Response.json({build: {version: 'v1'}, results: Object.fromEntries(ips.map((ip, i) => [ip, i < settle ? {ip, geo: null} : {ip, deferred: true}]))});
  };
  try { return {out: await run(), sent}; } finally { globalThis.fetch = original; }
}

test('a list asks again for deferred addresses, ten at a time, until every one is answered', async () => {
  const ips = addresses(24);
  const progress = [];
  const {out, sent} = await serving(3, () => ipdbRecords(ips, {onProgress: done => progress.push(done)}));
  assert.equal(out.failure, null);
  assert.equal(out.version, 'v1');
  assert.deepEqual([...out.records.keys()].sort(), [...ips].sort());
  assert.ok([...out.records.values()].every(record => !record.deferred));
  assert.ok(sent.every(batch => batch.length <= 10));
  assert.deepEqual(progress, [...progress].sort((a, b) => a - b), 'progress never goes back');
});

test('a hundred addresses stay within the thirty requests a minute the endpoint allows', async () => {
  const {out, sent} = await serving(4, () => ipdbRecords(addresses(100)));
  assert.equal(out.failure, null);
  assert.ok(sent.length <= 30, sent.length + ' requests');
});

test('a list that is refused part-way keeps what it has, and gives up on addresses that are always deferred', async () => {
  const limited = await serving(10, () => ipdbRecords(addresses(25)), n => n === 2 && 429);
  assert.equal(limited.out.failure, 'bulkRateLimit');
  assert.equal(limited.out.records.size, 10);
  const stuck = await serving(0, () => ipdbRecords(addresses(5)));
  assert.equal(stuck.sent.length, 4);
  assert.ok([...stuck.out.records.values()].every(record => record.deferred));
});

test('single lookups share requests, retry what was deferred and are asked once', async () => {
  const ips = addresses(12);
  const {out, sent} = await serving(4, () => Promise.all([...ips, ips[0]].map(ipdbRecord)));
  assert.deepEqual(out.map(record => record?.ip), [...ips, ips[0]]);
  assert.ok(sent.length <= 5, sent.length + ' requests');
  const again = await serving(4, () => ipdbRecord(ips[0]));
  assert.equal(again.sent.length, 0);
});

test('an unreadable database gives null and is left alone for a minute', async () => {
  const {out, sent} = await serving(10, async () => [await ipdbRecord('9.9.9.9'), await ipdbRecord('9.9.9.10')], () => 503);
  assert.deepEqual(out, [null, null]);
  assert.equal(sent.length, 1);
});
