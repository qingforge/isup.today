import test from 'node:test';
import assert from 'node:assert/strict';
import {rttRulesOut} from '../../public/rtt-distance.js';

const buffalo = {latitude: 42.89, longitude: -78.88};
const atlanta = {level: 'city', lat: 33.75, lon: -84.39, radiusKm: 25};

test('a place farther than light travels in the round trip is ruled out', () => {
  assert.equal(rttRulesOut(buffalo, atlanta, 0.8), true);
  assert.equal(rttRulesOut({latitude: -26.2, longitude: 28.05}, {lat: 50.08, lon: 14.43}, 0.2), true, 'Johannesburg to Prague');
});

test('a possible place stays, whatever cannot be compared too', () => {
  assert.equal(rttRulesOut(buffalo, atlanta, 18), false);
  assert.equal(rttRulesOut(buffalo, {lat: 43.16, lon: -77.61, radiusKm: 25}, 0.3), false, 'Rochester, 100 km away');
  assert.equal(rttRulesOut(buffalo, {...atlanta, radiusKm: 1200}, 0.8), false, 'the database is only that sure');
  for (const rtt of [null, undefined, 0]) assert.equal(rttRulesOut(buffalo, atlanta, rtt), false);
  assert.equal(rttRulesOut(buffalo, {level: 'country', cc: 'ZA', lat: null, lon: null}, 0.2), false);
  assert.equal(rttRulesOut(buffalo, {...atlanta, level: 'anycast'}, 0.2), false);
  assert.equal(rttRulesOut({}, atlanta, 0.2), false);
  assert.equal(rttRulesOut(buffalo, null, 0.2), false);
});
