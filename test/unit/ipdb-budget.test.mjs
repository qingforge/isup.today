import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseIndex} from '../../worker/ipdb-format.mjs';

// Every IP database endpoint must stay inside the Workers Free limit of 50 subrequests, D1 and Cache API calls included
// (AGENTS.md). The fixture's tiny blocks make each address need its own, the worst case for a real database.
const LIMIT = 50;
const file = readFileSync(new URL('../fixtures/ipdb-mini.bin', import.meta.url));
const index = parseIndex(new Uint8Array(file));
const manifest = {format: 2, current: 'a', versions: {a: {key: 'db', buildId: index.buildId, indexRegionLen: index.indexRegionLen}}};
const addresses = [0, 40, 80, 120, 160].map(i => '2a00:' + (0x1000 + i).toString(16) + '::1').concat([0, 44, 89, 134, 199].map(i => `8.${i}.0.1`));

// A new isolate (its own copy of the module) with nothing in memory. `cache` is the colo's, shared between isolates.
let isolates = 0;
async function isolate(cache = new Map()) {
  const worker = await import('../../worker/ipdb.mjs?isolate=' + isolates++);
  const spent = {match: 0, put: 0, r2: 0, d1: 0};
  const statement = {bind: () => statement, async run() { spent.d1++; }, async first() { spent.d1++; return {r2: 0, cache: 0, r2Today: 0}; }};
  const env = {OBSERVATIONS: {prepare: () => statement}, IPDB: {async get(key, options) {
    spent.r2++;
    if (key !== 'db') return {json: async () => manifest};
    const {offset, length} = options.range;
    return {arrayBuffer: async () => new Uint8Array(file.subarray(offset, offset + length)).buffer};
  }}};
  const run = async (name, path, body) => {
    const original = globalThis.caches;
    globalThis.caches = {default: {async match(key) { spent.match++; return cache.get(key.url)?.clone(); },
      async put(key, response) { spent.put++; cache.set(key.url, response); }}};
    try {
      const response = await worker[name](new Request('https://isup.today' + path, body && {method: 'POST', body: JSON.stringify(body)}), env, {});
      return {status: response.status, body: await response.json()};
    } finally { globalThis.caches = original; }
  };
  return {run, spent, total: () => Object.values(spent).reduce((sum, n) => sum + n)};
}
const deferred = results => Object.entries(results).filter(([, record]) => record.deferred).map(([ip]) => ip);

test('a bulk lookup with nothing cached stays within the limit, and asking again answers every address', async () => {
  const cache = new Map();
  let left = addresses;
  for (let tries = 0; left.length; tries++) {
    // Five is what public/ipdb-client.js allows; each request may land in another isolate.
    assert.ok(tries < 5, left.length + ' addresses left');
    const {run, total} = await isolate(cache);
    const {status, body} = await run('ipBulk', '/api/ip/bulk', {ips: left});
    assert.equal(status, 200);
    assert.ok(total() <= LIMIT, total() + ' subrequests');
    const again = deferred(body.results);
    assert.ok(left.length - again.length >= Math.min(2, left.length), 'at least two addresses a request');
    left = again;
  }
});

test('blocks the colo has cached cost one subrequest, so a warm bulk lookup answers more', async () => {
  const cache = new Map();
  let left = addresses;
  while (left.length) left = deferred((await (await isolate(cache)).run('ipBulk', '/api/ip/bulk', {ips: left})).body.results);
  const {run, spent, total} = await isolate(cache);
  await run('ipBulk', '/api/ip/bulk', {ips: addresses});
  assert.equal(spent.r2, 1, 'only the manifest');
  assert.ok(spent.match > 15, 'the CPU budget is the limit here, not the subrequests');
  assert.ok(total() <= LIMIT);
});

test('single address, prefix and ASN lookups stay within the limit with nothing cached', async () => {
  const paths = [['ipLookup', '/api/ip/8.20.0.1'], ['ipLookup', '/api/ip/2a00:1000::1'], ['asnLookup', '/api/asn/15169'],
    ...['8.0.0.0/8', '8.0.0.0/9', '8.20.0.0/16', '2a00::/12', '2a00:1000::/32'].map(cidr => ['prefixLookup', '/api/prefix/' + cidr])];
  for (const [name, path] of paths) {
    const {run, total} = await isolate();
    const {status} = await run(name, path);
    assert.equal(status, 200, path);
    assert.ok(total() <= LIMIT, path + ': ' + total() + ' subrequests');
  }
});
