import test from 'node:test';
import assert from 'node:assert/strict';
import {batches, bulkCsv, bulkLimit, bulkRow, parseAddressList} from '../../public/bulk-ip.js';

test('a pasted list keeps public addresses once and sets aside the rest', () => {
  const parsed = parseAddressList('1.1.1.1, 8.8.8.8\n1.1.1.1;10.0.0.1 [2606:4700::1111] nonsense 2606:4700:0::1111 999.1.1.1');
  assert.deepEqual(parsed.addresses, ['1.1.1.1', '8.8.8.8', '2606:4700::1111']);
  assert.deepEqual(parsed.reserved, ['10.0.0.1']);
  assert.deepEqual(parsed.invalid, ['nonsense', '999.1.1.1']);
  assert.equal(parsed.over, 0);
});

test('at most the limit is sent, and the rest is counted', () => {
  const many = Array.from({length: bulkLimit + 5}, (_, index) => '8.8.' + Math.floor(index / 250) + '.' + (index % 250 + 1));
  const parsed = parseAddressList(many.join('\n'));
  assert.equal(parsed.addresses.length, bulkLimit);
  assert.equal(parsed.over, 5);
  // Ten a request, as /api/ip/bulk takes: the whole list costs ten requests at most.
  assert.deepEqual(batches(parsed.addresses).map(batch => batch.length), Array(10).fill(10));
});

test('rows show what the database holds and nothing it does not', () => {
  const row = bulkRow('3.5.140.1', {registry: {cc: 'US'}, geo: {cc: 'KR', city: 'Seoul'},
    network: {cloud: {provider: 'AWS', region: 'ap-northeast-2'}},
    routing: {prefix: '3.5.140.0/22', origins: [{asn: 16509, org: 'Amazon', type: 'hosting'}]}});
  assert.deepEqual(row, {ip: '3.5.140.1', state: 'found', asn: 'AS16509', operator: 'Amazon', type: 'hosting',
    prefix: '3.5.140.0/22', anycast: false, country: 'KR', city: 'Seoul', registeredCountry: 'US', cloud: 'AWS · ap-northeast-2'});
  const bare = bulkRow('192.0.2.1', {registry: null, geo: null, network: null, routing: null});
  assert.equal(bare.asn, '');
  assert.equal(bare.country, '');
  assert.equal(bulkRow('1.1.1.1', null).state, 'missing');
  assert.equal(bulkRow('1.1.1.1', {deferred: true}).state, 'deferred');
});

test('CSV quotes what needs quoting', () => {
  const csv = bulkCsv([{ip: '1.1.1.1', state: 'found', asn: 'AS13335', operator: 'Cloudflare, Inc.', type: 'hosting', prefix: '1.1.1.0/24',
    country: '', city: '', anycast: true, cloud: '', registeredCountry: 'AU'}, {ip: '9.9.9.9', state: 'missing'}]);
  assert.equal(csv, 'ip,asn,operator,type,prefix,country,city,anycast,cloud,registered_country\n' +
    '1.1.1.1,AS13335,"Cloudflare, Inc.",hosting,1.1.1.0/24,,,true,,AU\n9.9.9.9,,,,,,,,,\n');
});
