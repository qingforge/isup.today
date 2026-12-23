import test from 'node:test';
import assert from 'node:assert/strict';
import {logOfficial, logProbes, reliability, sampleFreshness} from '../../worker/reliability.mjs';

const now = Date.parse('2026-12-20T12:00:00Z');
const ago = minutes => now - minutes * 60000;
const official = (service, posted, seen, extra = {}) => ({kind: 'official', service, severity: null, started_at: ago(posted), seen_at: ago(seen), ended_at: null, baseline: 0, ...extra});
const outage = (service, started, ended, extra = {}) => ({kind: 'probe', service, severity: null, started_at: ago(started), seen_at: ago(started - 2), ended_at: ended === null ? null : ago(ended), baseline: 0, ...extra});

test('with nothing recorded, every figure is absent rather than perfect', () => {
  const empty = reliability([], null, now);
  assert.deepEqual([empty.since, empty.official.count, empty.official.medianMinutes, empty.probes.outages, empty.major.count, empty.freshness.share],
    [null, 0, null, 0, 0, null]);
});

test('delay counts incidents published while the site was recording, not what was already open', () => {
  const {official: figures} = reliability([
    official('npm', 5000, 3000), // published before the log began
    official('github', 100, 97), official('slack', 80, 78), official('zoom', 60, 40),
    official('figma', 50, 49, {baseline: 1}), // the first time the site ever read Figma
  ], null, now);
  assert.deepEqual(figures, {count: 3, medianMinutes: 3, withinFive: 2});
});

test('probe outages are compared with the provider\'s own reports, where it publishes any', () => {
  const {probes, major} = reliability([
    official('aws', 9000, 8999),
    outage('npm', 300, 280), official('npm', 290, 288, {severity: 'major'}), // both saw it
    outage('github', 200, 190), // the provider never said so
    outage('youtube', 100, 90), // no official source to compare with
    outage('google', 400, 390), official('gcp', 395, 393), // Google AI is read from Google Cloud's feed
    official('slack', 150, 149, {severity: 'critical'}), official('zoom', 140, 139, {severity: 'minor'}),
  ], null, now);
  assert.deepEqual(probes, {outages: 4, confirmed: 2, unconfirmed: 1, incomparable: 1});
  assert.deepEqual(major, {count: 2, noticed: 1});
});

test('freshness is weighted by time, and a gap in the site\'s own jobs counts against it', async () => {
  let row = {total: 10, fresh: 10};
  const db = {prepare: () => ({bind: () => ({first: async () => row})})};
  const state = {};
  await sampleFreshness(db, state, ago(120));
  assert.equal(state.days, undefined, 'one sample measures no time');
  await sampleFreshness(db, state, ago(118));
  assert.equal(reliability([], state, now).freshness.share, 1);
  row = {total: 10, fresh: 5};
  await sampleFreshness(db, state, ago(116));
  assert.equal(reliability([], state, now).freshness.share, 0.75);
  row = {total: 10, fresh: 10};
  await sampleFreshness(db, state, ago(16)); // the jobs stood still for 100 minutes
  assert.equal(Math.round(reliability([], state, now).freshness.share * 100), Math.round(13 / 104 * 100));
});

test('logging writes one batch, creates its table once, and never throws', async () => {
  const calls = [];
  let table = false;
  const db = {
    prepare: sql => ({sql, bind(...args) { return {sql, args}; }, async run() { calls.push('create'); table = true; }}),
    async batch(list) { calls.push(list.length); if (!table) throw Error('D1_ERROR: no such table: reliability_events'); },
  };
  const incidents = [{id: '1', active: true, kind: 'incident', startedAt: '2026-12-20T11:00:00Z'}, {id: '2', active: false, kind: 'incident', startedAt: '2026-12-20T11:00:00Z'},
    {id: '3', active: true, kind: 'maintenance', startedAt: '2026-12-20T11:00:00Z'}, {id: '4', active: true, kind: 'incident', startedAt: null}];
  await logOfficial(db, [{service: 'npm', incidents, baseline: false}], now);
  assert.deepEqual(calls, [1, 'create', 1]);
  await logOfficial(db, [{service: 'npm', incidents: [], baseline: false}], now);
  await logProbes(db, {began: [], ended: []}, now);
  assert.equal(calls.length, 3, 'nothing to log costs nothing');
  await logProbes({prepare: db.prepare, async batch() { throw Error('D1 is down'); }}, {began: [{id: 'npm', since: now}], ended: []}, now);
});
