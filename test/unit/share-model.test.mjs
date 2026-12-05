// Shared results are public links kept for 30 days, so what they may contain is enforced here.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareShare} from '../../public/share-model.js';
import {maxPortsPerScan} from '../../public/port-groups.js';

const tool = (tool, target, extra = {}) => prepareShare({kind: 'tool', tool, target, ...extra});

test('masked shares keep only the first two IPv4 octets and the first two IPv6 groups', () => {
  assert.equal(tool('ip', '203.0.113.77').target, '203.0.x.x');
  assert.equal(tool('ip', '2001:db8:85a3::8a2e:370:7334').target, '2001:db8:…');
  assert.equal(tool('bgp', '203.0.113.0/24').target, '203.0.x.x/24');
  assert.equal(tool('ip', '203.0.113.77', {masked: false}).target, '203.0.113.77');
  const egress = prepareShare({kind: 'egress', service: 'claude', checked: 2, total: 3,
    exits: [{ip: '198.51.100.9', hosts: 1}, {ip: '2001:db8::1', hosts: 1}], score: 90});
  assert.deepEqual(egress.exits.map(exit => exit.ip), ['198.51.x.x', '2001:db8:…']);
});

test('several exits share a zero score, whatever score the page sent', () => {
  const egress = prepareShare({kind: 'egress', service: 'claude', checked: 2, total: 2,
    exits: [{ip: '198.51.100.9', hosts: 1}, {ip: '203.0.113.5', hosts: 1}], score: 90, masked: false});
  assert.equal(egress.score, 0);
});

test('HTTP shares keep the origin only, and hostnames that encode an address are hidden', () => {
  assert.equal(tool('http', 'https://example.com/private/path?token=secret').target, 'https://example.com');
  assert.deepEqual(tool('http', 'https://10-0-0-1.nip.io/'), {kind: 'tool', tool: 'http', target: '', targetRedacted: true, masked: true, metrics: {}, dns: []});
  assert.equal(tool('dns', '203-0-113-7.example.net').targetRedacted, true);
  assert.equal(tool('ip', '7.113.0.203.in-addr.arpa').target, '203.0.x.x');
});

test('port scan shares hold at most the per-scan port limit', () => {
  assert.equal(maxPortsPerScan, 20);
  const scan = samples => tool('scan', 'example.com', {metrics: {samples, replies: samples, timeouts: 0, refused: 0, unconfirmed: 0}});
  assert.ok(scan(20));
  assert.equal(scan(21), null);
});
