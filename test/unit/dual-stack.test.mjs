import test from 'node:test';
import assert from 'node:assert/strict';
import {dualStackFindings} from '../../public/dual-stack.js';

const vpn = {ip: '203.0.113.9', asns: ['AS9009'], operators: ['M247'], countryCode: 'NL', hosting: true};
const home = {ip: '2001:db8::9', asns: ['AS3320'], operators: ['Deutsche Telekom'], countryCode: 'DE', hosting: false};

test('IPv4 through a VPN-type network and IPv6 through an access network is named as the exposure it is', () => {
  const result = dualStackFindings(vpn, home);
  assert.equal(result.state, 'exposed');
  assert.deepEqual(result.lines, [
    {key: 'dualStackSplit', values: {v4: 'AS9009 M247', v6: 'AS3320 Deutsche Telekom'}},
    {key: 'dualStackCountries', values: {v4: 'NL', v6: 'DE'}},
    {key: 'dualStackExposed', values: {hidden: 'IPv4', open: 'IPv6'}},
  ]);
  assert.deepEqual(dualStackFindings({...home, ip: '198.51.100.1'}, {...vpn, ip: '2001:db8::1'}).lines.at(-1).values, {hidden: 'IPv6', open: 'IPv4'});
});

test('one network for both is said once; different networks of the same kind are only a split', () => {
  assert.deepEqual(dualStackFindings({...home, ip: '198.51.100.1', asns: ['AS3320', 'AS3209']}, home),
    {state: 'same', lines: [{key: 'dualStackSame', values: {network: 'AS3320 Deutsche Telekom'}}]});
  const split = dualStackFindings({...home, ip: '198.51.100.1', asns: ['AS6805'], operators: ['Telefonica']}, home);
  assert.equal(split.state, 'split');
  assert.deepEqual(split.lines.map(line => line.key), ['dualStackSplit']);
});

test('without both addresses, or without their networks, nothing is claimed', () => {
  assert.equal(dualStackFindings(vpn, null), null);
  assert.equal(dualStackFindings({ip: '198.51.100.1'}, home).state, 'unknown');
  // An unknown kind (hosting null) never reads as an exposure.
  assert.equal(dualStackFindings({...vpn, hosting: null}, home).state, 'split');
  assert.ok(!dualStackFindings({...vpn, hosting: null}, home).lines.some(line => line.key === 'dualStackExposed'));
});
