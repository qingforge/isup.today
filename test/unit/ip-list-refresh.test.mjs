import test from 'node:test';
import assert from 'node:assert/strict';
import {readAppleRanges} from '../../worker/apple-relay.mjs';
import {listDue, listFresh, refreshIpLists} from '../../worker/ip-lists.mjs';

const minute = 60000;
const stream = (text, size) => {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({start(controller) {
    for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
    controller.close();
  }});
};

test('Apple ranges: neighbours join, unusual rows still count, and chunk borders do not matter', async () => {
  const csv = ['172.224.226.0/27,GB,GB-EN,London,', '172.224.226.32/31,GB,GB-SC,Aberdeen,', '172.224.226.34/31,GB,GB-EN,Oxford,\r',
    '172.224.226.36/30,GB,GB-EN,"Bath, Somerset",', '2a02:26f7:e528:5876::/64,BR,BR-PA,Castanhal,', '2a02:26f7:e528:5877::/64,BR,BR-PA,Maraba,',
    '2a02:26f7:e528:5880::/60,BR,BR-PA,Belém,', '2606:54c0::/45,US,US-CA,,', '2606:54c0:7:ffff::/64,US,US-CA,,', '2001:db8::/64,US,,,', '10.0.0.0/8,US,,,',
    'fd00::/48,US,,,', '2a09:bac1:0:8::1/128,US,,,', 'not a prefix', '', '1.1.1.300/24,AU,,,', '8.8.8.0/24,US,,,'].join('\n');
  const expected = ['172.224.226.0/27', '172.224.226.32/29', '2606:54c0::/45', '2a02:26f7:e528:5876::/63', '2a02:26f7:e528:5880::/60',
    '2a09:bac1:0:8::1/128', '8.8.8.0/24'];
  for (const size of [1, 7, 64, 100000]) assert.deepEqual((await readAppleRanges(stream(csv, size))).sort(), expected, 'chunks of ' + size);
});

test('Apple ranges: 200,000 consecutive slices become the fewest prefixes', async () => {
  let csv = '';
  for (let i = 0; i < 200000; i++) csv += `2a02:26f7:${(i >> 16).toString(16)}:${(i & 65535).toString(16)}::/64,US,US-CA,San Francisco,\n`;
  assert.deepEqual(await readAppleRanges(stream(csv, 65536)), ['2a02:26f7::/47', '2a02:26f7:2::/48', '2a02:26f7:3::/53', '2a02:26f7:3:800::/54',
    '2a02:26f7:3:c00::/56', '2a02:26f7:3:d00::/58']);
});

test('a list is due on the cron run nearest its interval, and Spamhaus never within the hour', () => {
  const row = (kind, age, checkedAge = age) => ({kind, attemptedAt: 1e12 - age, checkedAt: 1e12 - checkedAge});
  const due = (...args) => listDue(row(...args), 1e12);
  assert.equal(due('tor', 30 * minute - 2000), true, 'two seconds early');
  assert.equal(due('tor', 15 * minute), false);
  assert.equal(due('drop', 60 * minute - 2000), false);
  assert.equal(due('drop', 60 * minute), true);
  assert.equal(due('relay', 5 * 60 * minute), false, 'Apple: every six hours');
  assert.equal(due('relay', 6 * 60 * minute), true);
  assert.equal(due('relay', 30 * minute, 7 * 60 * minute), true, 'a failed refresh is tried again after 30 minutes');
  assert.equal(due('drop', 30 * minute, 90 * minute), false, 'but not Spamhaus');
  assert.equal(listFresh(row('drop', 75 * minute), 1e12), true, 'the run after a just-missed hour');
  assert.equal(listFresh(row('tor', 61 * minute), 1e12), false);
  assert.equal(listFresh(row('tor', 5 * minute, 40 * minute), 1e12), false, 'the last refresh failed');
});

test('the small lists are stored before Apple\'s is read, each source is fetched once, and nothing is fetched again until due', async () => {
  const log = [];
  const env = {OBSERVATIONS: {
    prepare: sql => ({bind: (...args) => ({args}), async all() { log.push('read'); return {results: []}; }, sql}),
    async batch(list) { log.push('store ' + list.map(({args}) => args[0]).sort().join()); },
  }};
  const original = globalThis.fetch;
  globalThis.fetch = async url => {
    log.push(new URL(url).hostname);
    if (url.includes('icloud')) return new Response('172.224.226.0/27,GB,GB-EN,London,\n');
    if (url.includes('torproject')) return new Response('185.220.101.1\n');
    if (url.includes('spamhaus')) return new Response('{"cidr":"1.10.16.0/20"}\n');
    if (url.includes('mullvad')) return Response.json([{active: true, ipv4_addr_in: '185.65.134.66'}]);
    return Response.json({prefixes: [{ipv4Prefix: '66.249.64.0/27'}]});
  };
  try {
    await refreshIpLists(env);
    const fetched = log.filter(entry => entry.includes('.'));
    assert.equal(fetched.length, 7, 'six lists, Spamhaus in two files');
    assert.deepEqual(log.slice(-3), ['store bingbot,drop,googlebot,tor,vpn', 'mask-api.icloud.com', 'store relay']);
    const done = log.length;
    await refreshIpLists(env);
    assert.equal(log.length, done);
  } finally { globalThis.fetch = original; }
});
