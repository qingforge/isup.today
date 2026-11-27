import {test} from 'node:test';
import assert from 'node:assert/strict';
import {distanceKm,judge,networkOf} from '../../worker/ipdb-verify.mjs';

const frankfurt={lat:50.11,lon:8.68}, amsterdam={lat:52.37,lon:4.89}, tokyo={lat:35.68,lon:139.69}, nyc={lat:40.71,lon:-74.01};
const probe=(at,rtt,city)=>({...at,rtt,city,country:'XX'});

test('distances', () => {
  assert.ok(Math.abs(distanceKm(frankfurt,amsterdam)-365)<10);
  assert.ok(Math.abs(distanceKm(frankfurt,nyc)-6200)<100);
});

test('networks are /24 and /48', () => {
  assert.equal(networkOf('203.0.113.77'),'203.0.113.0/24');
  assert.equal(networkOf('2001:db8:abcd:12::1'),'2001:db8:abcd::/48');
  assert.equal(networkOf('2a00:1450:4001::1'),'2a00:1450:4001::/48');
});

test('a close probe locates the target', () => {
  const r=judge([probe(frankfurt,0.9,'Frankfurt'),probe(tokyo,230,'Tokyo'),probe(nyc,85,'New York')],frankfurt);
  assert.equal(r.verdict,'located');
  assert.equal(r.located.city,'Frankfurt');
  assert.equal(r.located.radiusKm,140);
});

test('a claim is falsified only when two probes rule it out', () => {
  // Target really near Amsterdam (3 ms from Amsterdam), claimed in Tokyo.
  const probes=[probe(amsterdam,3,'Amsterdam'),probe(frankfurt,7,'Frankfurt'),probe(nyc,80,'New York')];
  const r=judge(probes,tokyo);
  assert.equal(r.verdict,'falsified');
  assert.ok(r.violations.length>=2);
  // One violating probe is not enough.
  assert.notEqual(judge([probe(amsterdam,3,'Amsterdam'),probe(tokyo,240,'Tokyo')],tokyo).verdict,'falsified');
});

test('a residential target with access delay is consistent, never falsified, near its true place', () => {
  const r=judge([probe(frankfurt,12,'Frankfurt'),probe(amsterdam,18,'Amsterdam'),probe(nyc,95,'New York')],frankfurt);
  assert.equal(r.verdict,'consistent');
});

test('speed-of-light violations reveal anycast', () => {
  const r=judge([probe(frankfurt,1.1,'Frankfurt'),probe(tokyo,1.4,'Tokyo'),probe(nyc,2,'New York')],null);
  assert.equal(r.verdict,'anycast');
});

test('too few replies are unmeasurable', () => {
  assert.equal(judge([probe(frankfurt,null,'Frankfurt'),probe(tokyo,5,'Tokyo')],frankfurt).verdict,'unmeasurable');
});
