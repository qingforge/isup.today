import {test} from 'node:test';
import assert from 'node:assert/strict';
import {egressConsistency, egressPool} from '../../public/egress-pools.js';

test('pools are IPv4 /24 and IPv6 /48 networks', () => {
  assert.equal(egressPool('160.79.106.241'), '160.79.106.0/24');
  assert.equal(egressPool('2606:4700:4700::1111'), '2606:4700:4700::/48');
});

test('a rotating address pool in one /24 is consistent, not different exits', () => {
  const ips = Array.from({length: 21}, (_, i) => '160.79.106.' + (16 + i * 5));
  const result = egressConsistency([...ips, ...ips]);
  assert.equal(result.state, 'pool');
  assert.equal(result.addresses, 21);
  assert.equal(result.pools.size, 1);
});

test('one IPv4 and one IPv6 exit is dual stack', () => {
  assert.equal(egressConsistency(['203.0.114.7', '2001:470:1::1']).state, 'dualStack');
});

test('exits in different networks of the same family are different', () => {
  assert.equal(egressConsistency(['160.79.106.16', '104.28.1.9']).state, 'different');
  assert.equal(egressConsistency(['2001:470:1::1', '2606:4700::1']).state, 'different');
});

test('trivial cases', () => {
  assert.equal(egressConsistency([]).state, 'none');
  assert.equal(egressConsistency(['1.1.1.1', '1.1.1.1']).state, 'same');
});
