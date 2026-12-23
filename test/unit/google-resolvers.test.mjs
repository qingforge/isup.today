import test from 'node:test';
import assert from 'node:assert/strict';
import {dnsProbe} from '../../worker/diagnostics.mjs';

const resolver = (ip, asn) => ({role: 'resolver', ip, asn, operator: 'Example', anycast: true, city: 'Mountain View', countryCode: 'US'});
const list = {prefixes: [{ipv4Prefix: '172.217.110.64/26', scope: 'cmh'}, {ipv6Prefix: '2607:f8b0:4023:1400::/54', scope: 'grq'},
  {ipv4Prefix: '172.253.1.0/24', scope: 'zzz'}]};
async function probe(resolvers, google = () => Response.json(list)) {
  const fetched = [];
  const original = globalThis.fetch;
  globalThis.fetch = async url => {
    fetched.push(String(url));
    return String(url).includes('gstatic') ? google() : Response.json({resolvers, lookups: 1});
  };
  try {
    const response = await dnsProbe(new Request('https://isup.today/api/diagnostics/dns/abcdefgh12345678'), 'abcdefgh12345678');
    return {records: (await response.json()).records, fetched};
  } finally { globalThis.fetch = original; }
}

// First: the list is remembered once it has been read.
test('without Google\'s list, or without a Google resolver, records stay as observed', async () => {
  const other = await probe([resolver('162.158.1.1', 13335)]);
  assert.equal(other.fetched.length, 1);
  assert.equal(other.records[0].anycast, true);
  const down = await probe([resolver('172.217.110.92', 15169)], () => new Response('', {status: 503}));
  assert.equal(down.records[0].anycast, true);
});

test('Google resolvers get the site Google publishes, for one more subrequest that names no address', async () => {
  const {records, fetched} = await probe([resolver('172.217.110.92', 15169), resolver('2607:f8b0:4023:1402::128', 15169),
    resolver('172.253.1.9', 15169), resolver('8.8.8.8', 15169)]);
  assert.deepEqual(fetched.slice(1), ['https://www.gstatic.com/ipranges/publicdns.json']);
  const [columbus, groningen, unknownSite, unlisted] = records;
  assert.deepEqual([columbus.anycast, columbus.country, columbus.city, columbus.site], [false, 'US', 'Columbus', 'CMH']);
  assert.deepEqual([groningen.anycast, groningen.country, groningen.city, groningen.site], [false, 'NL', 'Groningen', 'GRQ']);
  for (const record of [unknownSite, unlisted]) assert.deepEqual([record.anycast, record.site], [true, undefined]);
});
