import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chronicDays, isAcute, isChronic, officialState} from '../../public/incident-tiers.js';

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

test('a feed whose only open incident is months old reads as long-running, never as maintenance', () => {
  const chronic = {active: true, kind: 'incident', startedAt: daysAgo(270)};
  const acute = {active: true, kind: 'incident', startedAt: daysAgo(1)};
  const works = {active: true, kind: 'maintenance', startedAt: daysAgo(1)};
  const state = (events, extra) => officialState({availability: 'fresh', incidents: events}, events, {now, ...extra});
  assert.equal(state([chronic]), 'longRunning');
  assert.equal(state([chronic, works]), 'longRunning');
  assert.equal(state([chronic, acute]), 'incident');
  assert.equal(state([works]), 'maintenance');
  assert.equal(state([]), 'none');
  const unspecified = {availability: 'fresh', incidents: [{...acute, unspecified: true}]};
  assert.equal(officialState(unspecified, [], {region: {id: 'eu'}, now}), 'unlocated');
  assert.equal(officialState({availability: 'stale', incidents: [acute]}, [acute], {now}), 'stale');
  assert.equal(officialState(undefined, [], {now}), 'unavailable');
});
