import {test} from 'node:test';
import assert from 'node:assert/strict';
import {classifyNetwork} from '../../public/network-profile.js';

test('an address on Apple\'s Private Relay list is a privacy relay with high confidence', () => {
  // Real example: 172.224.226.0/27 is in mask-api.icloud.com/egress-ip-ranges.csv and announced by AS36183 (Akamai).
  const profile = classifyNetwork({lists: ['relay'], asns: [36183], holders: ['AKAMAI-AS - Akamai Technologies, Inc.']});
  assert.equal(profile.category, 'relay');
  assert.equal(profile.confidence, 'high');
  assert.equal(profile.name, 'Apple iCloud Private Relay · Akamai');
  assert.equal(profile.source, 'Apple iCloud Private Relay');
});

test('a CDN egress that is on no public list is a CDN with medium confidence, not a hosting candidate', () => {
  // Real example: 2a04:4e40:dc00::/48 (AS54113 Fastly, PeeringDB "Content") is not on Apple's list.
  const profile = classifyNetwork({asns: [54113], holders: ['FASTLY - Fastly, Inc.'], peeringdb: 'Content'});
  assert.equal(profile.category, 'cdn');
  assert.equal(profile.confidence, 'medium');
  assert.equal(profile.name, 'Fastly');
});

test('an ISP address with residential reverse DNS is residential broadband with high confidence', () => {
  const profile = classifyNetwork({asns: [7018], holders: ['ATT-INTERNET4 - AT&T Enterprises, LLC'], asnClass: 'isp',
    ptr: ['162-192-10-1.lightspeed.tukrga.sbcglobal.net.']});
  assert.equal(profile.category, 'residential');
  assert.equal(profile.confidence, 'high');
  assert.equal(profile.name, 'AT&T Enterprises, LLC');
});

test('an ISP address without reverse DNS stays a generic ISP with medium confidence', () => {
  const profile = classifyNetwork({asns: [7018], holders: ['ATT-INTERNET4 - AT&T Enterprises, LLC'], peeringdb: 'NSP'});
  assert.equal(profile.category, 'isp');
  assert.equal(profile.confidence, 'medium');
});

test('mobile carriers are recognised by ASN, operator name or reverse DNS', () => {
  assert.equal(classifyNetwork({asns: [21928], asnClass: 'isp'}).category, 'mobile');
  assert.equal(classifyNetwork({asns: [64500], holders: ['EXAMPLE-WIRELESS - Example Wireless Inc.']}).category, 'mobile');
  assert.equal(classifyNetwork({asns: [64500], ptr: ['mobile-166-1-2-3.mycingular.net']}).category, 'mobile');
});

test('lists and cloud ranges win over ASN-level hints', () => {
  assert.equal(classifyNetwork({lists: ['tor'], asns: [24940]}).category, 'tor');
  assert.equal(classifyNetwork({lists: ['vpn'], asns: [9009]}).category, 'vpn');
  assert.equal(classifyNetwork({lists: ['googlebot'], asns: [15169]}).category, 'crawler');
  assert.deepEqual([classifyNetwork({cloud: ['AWS'], asns: [16509]}).category, classifyNetwork({cloud: ['AWS']}).confidence], ['cloud', 'high']);
});

test('hosting is confirmed by class and reverse DNS together', () => {
  assert.equal(classifyNetwork({asns: [64501], asnClass: 'hosting', ptr: ['vps123.example-hosting.net']}).confidence, 'high');
  assert.equal(classifyNetwork({asns: [64501], asnClass: 'hosting'}).confidence, 'medium');
  assert.equal(classifyNetwork({asns: [24940]}).name, 'Hetzner');
});

test('education networks and the unknown case', () => {
  assert.equal(classifyNetwork({asns: [64502], peeringdb: 'Educational/Research'}).category, 'education');
  const unknown = classifyNetwork({asns: [64503], holders: ['EXAMPLE - Example Org']});
  assert.deepEqual([unknown.category, unknown.confidence], ['unknown', 'low']);
  assert.equal(classifyNetwork().category, 'unknown');
});

test('every conclusion carries at least one piece of evidence when evidence exists', () => {
  for (const input of [{lists: ['relay'], asns: [54113]}, {cloud: ['AWS']}, {asns: [54113]}, {asns: [7018], asnClass: 'isp'}]) {
    assert.ok(classifyNetwork(input).evidence.length > 0, JSON.stringify(input));
  }
});

test('residential reverse DNS outranks a network-wide hosting class', () => {
  // AS4837 (China Unicom) is classed as hosting in the ASN snapshot, but its home lines are residential.
  const profile = classifyNetwork({asns: [4837], asnClass: 'hosting', holders: ['CHINA169-BACKBONE - CHINA UNICOM China169 Backbone'],
    ptr: ['dsl.123.45.67.89.example-unicom.cn']});
  assert.equal(profile.category, 'residential');
  assert.equal(profile.confidence, 'medium');
});

test('a CDN\'s own published ranges classify as a CDN, not a cloud', () => {
  // Real example: 2a04:4e40:dc00::/48 is in Fastly's published ranges (api.fastly.com/public-ip-list).
  const fastly = classifyNetwork({cloud: ['Fastly'], asns: [54113]});
  assert.deepEqual([fastly.category, fastly.name, fastly.confidence], ['cdn', 'Fastly', 'high']);
  assert.equal(classifyNetwork({cloud: ['Cloudflare']}).category, 'cdn');
  assert.equal(classifyNetwork({cloud: ['Fastly', 'AWS']}).category, 'cloud');
});

test('PeeringDB network types read with their meaning', async () => {
  const dictionaries = {zh: JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../../public/i18n/zh.json', import.meta.url), 'utf8'))};
  // Same lookup the page uses: peeringType_<slug>, wrapped by peeringTypeLabel.
  const slug = type => 'peeringType_' + type.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  for (const type of ['NSP', 'Cable/DSL/ISP', 'Content', 'Enterprise', 'Educational/Research', 'Non-Profit', 'Route Server',
    'Route Collector', 'Network Services', 'Government', 'Not Disclosed']) {
    assert.ok(dictionaries.zh[slug(type)], `${type} has a description`);
  }
  assert.match(dictionaries.zh[slug('NSP')], /Network Service Provider/);
});
