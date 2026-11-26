import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chronicDays, isAcute, isChronic} from '../../public/incident-tiers.js';

const now = Date.parse('2026-11-26T05:30:00Z');
const daysAgo = days => new Date(now - days * 86400000).toISOString();

test('an incident open for months is long-running, not acute', () => {
  const event = {active: true, kind: 'incident', startedAt: '2026-03-01T12:51:25.000Z'};
  assert.equal(isChronic(event, now), true);
  assert.equal(isAcute(event, now), false);
});

test('recent incidents are acute', () => {
  const event = {active: true, kind: 'incident', startedAt: daysAgo(chronicDays - 1)};
  assert.equal(isAcute(event, now), true);
  assert.equal(isChronic(event, now), false);
});

test('resolved incidents and maintenance are neither', () => {
  assert.equal(isAcute({active: false, kind: 'incident', startedAt: daysAgo(1)}, now), false);
  assert.equal(isChronic({active: true, kind: 'maintenance', startedAt: daysAgo(90)}, now), false);
  assert.equal(isAcute({active: true, kind: 'maintenance', startedAt: daysAgo(1)}, now), false);
});

test('missing start dates are treated as acute rather than hidden', () => {
  assert.equal(isAcute({active: true, kind: 'incident'}, now), true);
});
