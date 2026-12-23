import test from 'node:test';
import assert from 'node:assert/strict';
import {lastEpisode, probeAlertSource, regionAlertSource} from '../../worker/probe-alerts.mjs';

const t0 = Date.parse('2026-11-30T12:00:00Z') / 1000;
const regionRow = (id, byRegion) => ({id, history: JSON.stringify(Object.fromEntries(Object.entries(byRegion)
  .map(([region, counts]) => [region, counts.map((ok, index) => [t0 + index * 3600, ok, 2])])))});

test('the last episode needs two bad entries in a row and knows whether it is still on', () => {
  const bad = value => value === 'x';
  assert.equal(lastEpisode(['o', 'x', 'o'], bad), null);
  assert.deepEqual(lastEpisode(['o', 'x', 'x'], bad), {start: 1, end: 2, active: true});
  assert.deepEqual(lastEpisode(['x', 'x', 'x', 'o', 'x'], bad), {start: 0, end: 2, active: false});
  assert.equal(lastEpisode([], bad), null);
});

test('probe failures become one stable incident per outage on the service, and resolve on recovery', () => {
  const ms = seconds => (t0 + seconds) * 1000;
  const source = probeAlertSource({npm: {ok: 1, fails: 2, since: ms(120)}, volcengine: {ok: 1, fails: 2, since: ms(0)},
    pypi: {ok: 1, fails: 1, since: ms(120)}, github: {fails: 9, since: ms(0)}});
  assert.equal(source.availability, 'fresh');
  assert.equal(source.incidents.length, 1, 'probe-only providers, single failures and services never reached raise nothing');
  const [event] = source.incidents;
  assert.deepEqual([event.id, event.ai, event.kind, event.active], ['probe:npm:' + (t0 + 120), 'npm', 'incident', true]);
  assert.equal(event.title, 'npm: independent probes cannot reach it');
  assert.deepEqual(event.message, {key: 'alertProbeUnreachable', values: {service: 'npm'}});
  assert.equal(event.url, '/status/services?provider=npm');
  // However long it lasts, another failed check changes nothing a subscriber would see.
  assert.deepEqual(probeAlertSource({npm: {ok: 1, fails: 500, since: ms(120)}}).incidents[0], event);
  const [recovered] = probeAlertSource({npm: {ok: 1, fails: 0, ended: {since: ms(120), until: ms(480)}}}).incidents;
  assert.deepEqual([recovered.id, recovered.active, recovered.endedAt], [event.id, false, new Date(ms(480)).toISOString()]);
});

test('a region alerts after two fully blocked measurements there; partial reachability is not an outage', () => {
  const source = regionAlertSource([
    regionRow('docker', {eu: [2, 2, 2], cn: [2, 0, 0]}),
    regionRow('github', {asia: [2, 1, 0, 1], cn: [0, 2]}),
  ]);
  assert.deepEqual(source.incidents.map(event => [event.ai, event.active, event.id.split(':').slice(0, 3).join(':')]),
    [['docker', true, 'reach:docker:cn']]);
  assert.equal(source.incidents[0].title, 'registry-1.docker.io (Docker Hub) cannot be reached from mainland China');
  assert.deepEqual(source.incidents[0].message,
    {key: 'alertRegionUnreachable', values: {host: 'registry-1.docker.io', service: 'Docker Hub', region: 'cn'}});
  const eu = regionAlertSource([regionRow('npm', {eu: [0, 0, 2]})]).incidents[0];
  assert.deepEqual([eu.ai, eu.active, eu.title, eu.url],
    ['npm', false, 'registry.npmjs.org (npm) cannot be reached from Europe', '/status/services?group=reach']);
});

test('a probe minute that records and queues alerts stays inside the subrequest limit', async () => {
  const counter = {n: 0};
  const now = Date.parse('2026-11-29T12:03:00Z');
  // npm failed the last two runs and is not due in this one's rotation.
  const payload = JSON.stringify({targets: {npm: {ok: 1, checked: now + 3600000, fails: 2, since: now - 240000, last: [{ok: false, status: 503, ms: 9}], h: []}}});
  // A D1 stand-in that counts every statement: stored probes with npm failing, an existing alert baseline, one delivery due.
  const statement = sql => ({
    sql, bind() { return this; },
    async first() { counter.n++; return /probe_state/.test(sql) ? {payload} : /alert_sources/.test(sql) ? {sampled_at: now - 120000, snapshot: '{}'} : null; },
    async run() { counter.n++; return {meta: {changes: 1}}; },
    async all() {
      counter.n++;
      return {results: /RETURNING id/.test(sql) ? [{id: 1}] : []};
    },
  });
  const db = {prepare: statement, async batch(list) { counter.n++; return list.map(() => ({meta: {changes: 1}, results: []})); }};
  let queued = 0;
  const env = {OBSERVATIONS: db, ALERT_EVENT_COLLECTION: 'true', ALERT_STORAGE_KEY: 'a'.repeat(64),
    ALERT_QUEUE: {async sendBatch(list) { counter.n++; queued += list.length; }}};
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { counter.n++; return new Response('x', {status: 401}); };
  try {
    const {default: worker} = await import('../../worker/index.mjs');
    const waits = [];
    worker.scheduled({cron: '* * * * *', scheduledTime: now}, env, {waitUntil: promise => waits.push(promise)});
    await Promise.all(waits);
    assert.equal(queued, 1, 'the npm outage reached the queue');
    assert.ok(counter.n < 50, `used ${counter.n} subrequests`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
