import test from 'node:test';
import assert from 'node:assert/strict';
import {describePrefix, parsePrefix, prefixContains, splitPrefix} from '../../public/cidr.js';

test('IPv4 prefixes: network, mask, broadcast and usable hosts', () => {
  const info = describePrefix(parsePrefix('192.168.1.130/26'));
  assert.equal(info.cidr, '192.168.1.128/26');
  assert.equal(info.netmask, '255.255.255.192');
  assert.equal(info.wildcard, '0.0.0.63');
  assert.equal(info.broadcast, '192.168.1.191');
  assert.equal(info.firstHost, '192.168.1.129');
  assert.equal(info.lastHost, '192.168.1.190');
  assert.equal(info.size, 64n);
  assert.equal(info.hosts, 62n);
  assert.equal(info.hostSet, true);
  assert.equal(describePrefix(parsePrefix('10.0.0.0/8')).hostSet, false);
});

test('/31 and /32 follow RFC 3021: no broadcast, every address usable', () => {
  const pair = describePrefix(parsePrefix('203.0.113.4/31'));
  assert.equal(pair.broadcast, undefined);
  assert.equal(pair.hosts, 2n);
  assert.deepEqual([pair.firstHost, pair.lastHost], ['203.0.113.4', '203.0.113.5']);
  const host = describePrefix(parsePrefix('203.0.113.9'));
  assert.equal(host.cidr, '203.0.113.9/32');
  assert.equal(host.hosts, 1n);
  assert.equal(describePrefix(parsePrefix('0.0.0.0/0')).size, 4294967296n);
});

test('a dotted netmask is read as a prefix length, and only contiguous masks are accepted', () => {
  assert.deepEqual(parsePrefix('192.0.2.0 255.255.255.0'), {ip: '192.0.2.0', v6: false, bits: 24});
  assert.equal(parsePrefix('192.0.2.0 255.0.255.0'), null);
  assert.equal(parsePrefix('192.0.2.0/33'), null);
  assert.equal(parsePrefix('2001:db8::/129'), null);
  assert.equal(parsePrefix('example.com/24'), null);
});

test('IPv6 prefixes use BigInt end to end', () => {
  const info = describePrefix(parsePrefix('2001:db8:abcd:12::1/48'));
  assert.equal(info.cidr, '2001:db8:abcd::/48');
  assert.equal(info.last, '2001:db8:abcd:ffff:ffff:ffff:ffff:ffff');
  assert.equal(info.size, 2n ** 80n);
  assert.equal(info.netmask, undefined);
  assert.ok(prefixContains(parsePrefix('2001:db8:abcd::/48'), '2001:db8:abcd:ff::9'));
  assert.ok(!prefixContains(parsePrefix('2001:db8:abcd::/48'), '192.0.2.1'));
});

test('subnets are listed up to the limit and counted in full', () => {
  const split = splitPrefix(parsePrefix('10.0.0.0/22'), 24);
  assert.deepEqual(split.subnets, ['10.0.0.0/24', '10.0.1.0/24', '10.0.2.0/24', '10.0.3.0/24']);
  assert.equal(split.total, 4n);
  const many = splitPrefix(parsePrefix('2001:db8::/32'), 64, 3);
  assert.equal(many.total, 2n ** 32n);
  assert.deepEqual(many.subnets, ['2001:db8::/64', '2001:db8:0:1::/64', '2001:db8:0:2::/64']);
  assert.equal(splitPrefix(parsePrefix('10.0.0.0/24'), 24), null);
});
