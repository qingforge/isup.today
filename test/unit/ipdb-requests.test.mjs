import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ipBulk, ipLookup} from '../../worker/ipdb.mjs';
import {parseIndex} from '../../worker/ipdb-format.mjs';

const file = readFileSync(new URL('../fixtures/ipdb-mini.bin', import.meta.url));
const index = parseIndex(new Uint8Array(file));
const manifest = {format: 2, current: 'a', versions: {a: {key: 'db', buildId: index.buildId, indexRegionLen: index.indexRegionLen}}};
// `read(offset)` may hold a block back or fail it; the index region always answers.
const env = read => ({IPDB: {async get(key, options) {
  if (key !== 'db') return {json: async () => manifest};
  const {offset, length} = options.range;
  if (offset) await read?.(offset);
  return {arrayBuffer: async () => new Uint8Array(file.subarray(offset, offset + length)).buffer};
}}});
const one = (ip, read) => ipLookup(new Request('https://isup.today/api/ip/' + ip), env(read), {});
const bulk = (ips, read) => ipBulk(new Request('https://isup.today/api/ip/bulk', {method: 'POST', body: JSON.stringify({ips})}), env(read), {});

test('a request never waits for a block another request is reading', async () => {
  // workerd drops the I/O of a request that ended: what it was reading never arrives.
  void one('8.20.0.1', () => new Promise(() => {}));
  await new Promise(resolve => setTimeout(resolve, 20));
  const response = await Promise.race([one('8.20.0.1'), new Promise(resolve => setTimeout(resolve, 2000, null))]);
  assert.equal(response?.status, 200);
  assert.equal((await response.json()).registry.cc, 'US');
});

test('an unreadable block is a 503 for one address and a deferred entry in a batch, not a crash', async () => {
  const broken = async () => { throw Error('R2 read failed'); };
  assert.equal((await one('8.199.0.1', broken)).status, 503);
  const response = await bulk(['8.199.0.1', 'nonsense'], broken);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).results, {'8.199.0.1': {ip: '8.199.0.1', deferred: true}, nonsense: {error: 'ipInvalid'}});
});
