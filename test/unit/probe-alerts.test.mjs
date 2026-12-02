import test from 'node:test';
import assert from 'node:assert/strict';
import {lastEpisode, probeAlertSource, regionAlertSource} from '../../worker/probe-alerts.mjs';

const t0 = Date.parse('2026-11-30T12:00:00Z') / 1000;
const probeRow = (id, statuses) => ({id, history: JSON.stringify(statuses.map((status, index) => [t0 + index * 120, 100, status]))});
const regionRow = (id, byRegion) => ({id, history: JSON.stringify(Object.fromEntries(Object.entries(byRegion)
  .map(([region, counts]) => [region, counts.map((ok, index) => [t0 + index * 3600, ok, 2])])))});

test('the last episode needs two bad entries in a row and knows whether it is still on', () => {
  const bad = value => value === 'x';
  assert.equal(lastEpisode(['o', 'x', 'o'], bad), null);
  assert.deepEqual(lastEpisode(['o', 'x', 'x'], bad), {start: 1, end: 2, active: true});
  assert.deepEqual(lastEpisode(['x', 'x', 'x', 'o', 'x'], bad), {start: 0, end: 2, active: false});
  assert.equal(lastEpisode([], bad), null);
});

test('probe failures become one stable incident per episode on the service, and resolve on recovery', () => {
  const down = probeAlertSource([probeRow('npm', [200, 503, 0]), probeRow('volcengine', [503, 503]), probeRow('pypi', [200, 503])]);
  assert.equal(down.availability, 'fresh');
  assert.equal(down.incidents.length, 1, 'probe-only providers and single failures raise nothing');
  const [event] = down.incidents;
  assert.deepEqual([event.id, event.ai, event.kind, event.active], ['npm:' + (t0 + 120), 'npm', 'incident', true].map((value, index) => index ? value : 'probe:' + value));
  assert.equal(event.title, 'npm: independent probes cannot reach it');
  assert.deepEqual(event.message, {key: 'alertProbeUnreachable', values: {service: 'npm'}});
  assert.equal(event.url, 'https://isup.today/status/services?provider=npm');
  // Another failed check changes nothing a subscriber would see.
  const later = probeAlertSource([probeRow('npm', [200, 503, 0, 502])]).incidents[0];
  assert.deepEqual([later.id, later.title, later.updatedAt], [event.id, event.title, event.updatedAt]);
  const recovered = probeAlertSource([probeRow('npm', [200, 503, 0, 502, 200])]).incidents[0];
  assert.deepEqual([recovered.id, recovered.active, recovered.endedAt], [event.id, false, new Date((t0 + 480) * 1000).toISOString()]);
  assert.equal(probeAlertSource([probeRow('openai', [503, 503])]).incidents[0].url, 'https://isup.today/status/services?provider=openai');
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
    ['npm', false, 'registry.npmjs.org (npm) cannot be reached from Europe', 'https://isup.today/status/services?group=reach']);
});

test('a probe minute that records and queues alerts stays inside the subrequest limit', async () => {
  const counter = {n: 0};
  const now = Date.parse('2026-11-29T12:03:00Z');
  const failing = JSON.stringify([[now / 1000 - 240, 100, 503], [now / 1000 - 120, 100, 0]]);
  // A D1 stand-in that counts every statement: probe rows with npm failing, an existing alert baseline, one delivery due.
  const statement = sql => ({
    sql, bind() { return this; },
    async first() { counter.n++; return /alert_sources/.test(sql) ? {sampled_at: now - 120000, snapshot: '{}'} : null; },
    async run() { counter.n++; return {meta: {changes: 1}}; },
    async all() {
      counter.n++;
      if (/FROM service_probes/.test(sql)) return {results: [{id: 'npm', checked_at: now + 3600000, ok: 0, status: 0, fails: 2, since: now - 240000, history: failing}]};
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
