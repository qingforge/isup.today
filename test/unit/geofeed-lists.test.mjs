import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bestEntry, geofeedUrls, parseGeofeedLine, recordRange, safeFeedUrl, upLink} from '../../worker/geofeed.mjs';
import {parseDropLines, relayRowFor} from '../../worker/ip-lists.mjs';
import {classifyNetwork} from '../../public/network-profile.js';

// Shapes taken from live RDAP responses.
const ripeRecord = {
  handle: '193.32.249.0 - 193.32.249.255', startAddress: '193.32.249.0', endAddress: '193.32.249.255',
  links: [
    {rel: 'geofeed', type: 'application/geofeed+csv', href: 'https://www.31173.se/esab-networks-geo-location.csv'},
    {rel: 'rdap-up', type: 'application/rdap+json', href: 'https://rdap.db.ripe.net/ips/rirSearch1/rdap-up/193.32.249.0%20-%20193.32.249.255'},
    {rel: 'rdap-up rdap-active', href: 'https://rdap.db.ripe.net/ips/rirSearch1/rdap-up/x?status=active'},
  ],
};
const arinRecord = {
  startAddress: '104.28.0.0', endAddress: '104.31.255.255',
  remarks: [{description: ['All Cloudflare abuse reporting can be done via https://www.cloudflare.com/abuse',
    'Geofeed https://api.cloudflare.com/local-ip-ranges.csv']}],
};

test('geofeed URLs come from RFC 9877 links and RFC 9092 remarks', () => {
  assert.deepEqual(geofeedUrls(ripeRecord), ['https://www.31173.se/esab-networks-geo-location.csv']);
  assert.deepEqual(geofeedUrls(arinRecord), ['https://api.cloudflare.com/local-ip-ranges.csv']);
  assert.deepEqual(geofeedUrls({remarks: [{description: ['see https://example.com/geo.csv']}]}), []);
});

test('only safe public https geofeed URLs are followed', () => {
  assert.equal(safeFeedUrl('https://api.cloudflare.com/local-ip-ranges.csv'), true);
  for (const url of ['http://example.com/g.csv', 'https://127.0.0.1/g.csv', 'https://10.0.0.1/g.csv', 'https://localhost/g.csv',
    'https://user:pass@example.com/g.csv', 'https://example.com:8443/g.csv', 'ftp://example.com/g.csv']) {
    assert.equal(safeFeedUrl(url), false, url);
  }
});

test('the plain parent link is followed, not the filtered variants', () => {
  assert.equal(upLink(ripeRecord), 'https://rdap.db.ripe.net/ips/rirSearch1/rdap-up/193.32.249.0%20-%20193.32.249.255');
  assert.equal(upLink({links: [{rel: 'up', href: 'https://rdap.arin.net/registry/ip/104.16.0.0'}]}), 'https://rdap.arin.net/registry/ip/104.16.0.0');
});

test('geofeed lines parse per RFC 8805', () => {
  assert.deepEqual({...parseGeofeedLine('103.22.200.0/24,SG,,Singapore,'), range: undefined},
    {prefix: '103.22.200.0/24', range: undefined, country: 'SG', region: '', city: 'Singapore', postal: ''});
  assert.equal(parseGeofeedLine('# comment'), null);
  assert.equal(parseGeofeedLine('not-a-prefix,US,,,'), null);
});

test('the most specific entry inside the registry object wins; entries outside it are ignored', () => {
  const lines = ['193.32.0.0/16,SE,,Stockholm,', '193.32.249.0/24,NL,NL-NH,Amsterdam,', '193.32.249.0/28,NL,NL-NH,Haarlem,'];
  const scope = recordRange(ripeRecord);
  assert.equal(bestEntry(lines, '193.32.249.5', scope).city, 'Haarlem');
  assert.equal(bestEntry(lines, '193.32.249.200', scope).city, 'Amsterdam');
  // The /16 lies outside the referencing /24, so a feed cannot use it to claim this address (RFC 9092 section 5).
  assert.equal(bestEntry(['193.32.0.0/16,SE,,Stockholm,'], '193.32.249.5', scope), null);
  assert.equal(bestEntry(['2606:4700:110::/48,US,,Ashburn,'], '2606:4700:110::1', null).city, 'Ashburn');
});

test('Spamhaus DROP JSON lines are parsed and the metadata line is skipped', () => {
  const text = '{"cidr":"1.10.16.0/20","sblid":"SBL256894","rir":"apnic"}\n{"cidr":"2001:678:254::/48","sblid":"SBL697648","rir":"ripencc"}\n' +
    '{"type":"metadata","timestamp":1795697804,"records":2}\nnot json\n';
  assert.deepEqual(parseDropLines(text), ['1.10.16.0/20', '2001:678:254::/48']);
});

test('Apple relay rows give the slice location', () => {
  assert.deepEqual(relayRowFor('172.224.226.0/27,GB,GB-EN,London,', '172.224.226.5'),
    {prefix: '172.224.226.0/27', country: 'GB', region: 'GB-EN', city: 'London'});
  assert.equal(relayRowFor('172.224.226.0/27,GB,GB-EN,London,', '172.224.226.40'), null);
  assert.equal(relayRowFor('2a02:26f7:b000:4000::/64,GB,GB-EN,London,', '2a02:26f7:b000:4000::1').city, 'London');
});

test('a Spamhaus DROP match is a high-risk netblock and outranks other lists', () => {
  const profile = classifyNetwork({lists: ['vpn', 'drop'], asns: [64500]});
  assert.equal(profile.category, 'blocklisted');
  assert.equal(profile.confidence, 'high');
  assert.equal(profile.source, 'Spamhaus DROP');
});

test('RIPEstat whois records yield the geofeed URL and range for every spelling', async () => {
  const {whoisGeofeed} = await import('../../worker/geofeed.mjs');
  // Shapes from stat.ripe.net/data/whois for 104.22.0.1 (ARIN), 9.9.9.9 (ARIN) and 193.32.249.1 (RIPE).
  const cloudflare = whoisGeofeed([[{key: 'NetRange', value: '104.16.0.0 - 104.31.255.255'}, {key: 'CIDR', value: '104.16.0.0/12'},
    {key: 'Comment', value: 'Geofeed: https://api.cloudflare.com/local-ip-ranges.csv'}]]);
  assert.deepEqual(cloudflare.urls, ['https://api.cloudflare.com/local-ip-ranges.csv']);
  assert.equal(cloudflare.range, '104.16.0.0 - 104.31.255.255');
  assert.equal(bestEntry(['104.22.0.0/24,IN,,Chandigarh,'], '104.22.0.1', cloudflare.scope).city, 'Chandigarh');
  assert.deepEqual(whoisGeofeed([[{key: 'NetRange', value: '9.9.9.0 - 9.9.9.255'}, {key: 'Comment', value: 'Geofeed https://www.pch.net/geofeed.csv'}]]).urls,
    ['https://www.pch.net/geofeed.csv']);
  assert.deepEqual(whoisGeofeed([[{key: 'inetnum', value: '193.32.249.0 - 193.32.249.255'},
    {key: 'geofeed', value: 'https://www.31173.se/esab-networks-geo-location.csv'}]]).urls, ['https://www.31173.se/esab-networks-geo-location.csv']);
  assert.deepEqual(whoisGeofeed([[{key: 'NetRange', value: '151.101.0.0 - 151.101.255.255'}]]).urls, []);
  assert.equal(whoisGeofeed([]), null);
});
