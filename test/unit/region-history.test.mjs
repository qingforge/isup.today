import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarDays, openSince, regionalMetrics} from '../../public/region-history.js';

const now = Date.parse('2026-12-26T13:00:00Z');
const day = 86400000;
const days = calendarDays(now, true);
const ago = value => new Date(now - value * day).toISOString();
// Began and ended that many days ago; without an end it is still open.
const incident = (began, ended, more) => ({kind: 'incident', active: ended === undefined, startedAt: ago(began), endedAt: ended === undefined ? null : ago(ended),
  updatedAt: ago(ended ?? began), ...more});
const unended = (began, updated) => ({...incident(began, updated), endedAt: null});

test('an incident is in the last N days when it was open in them, whenever it was last updated', () => {
  const week = days.at(-7).start;
  assert.ok(openSince(incident(296), week, now), 'still open, last updated long ago');
  assert.ok(openSince(incident(20, 3), week, now), 'ended inside');
  assert.ok(!openSince(incident(20, 12, {updatedAt: ago(1)}), week, now), 'over before the week began, though its report was edited in it');
  assert.ok(!openSince(incident(-2), week, now), 'planned for the day after tomorrow');
  // No known end: the dates it has decide, and an archived one was open until it was last listed.
  assert.ok(openSince(unended(9, 2), week, now));
  assert.ok(!openSince(unended(9, 8), week, now));
  assert.ok(openSince({...unended(30, 30), archivedActive: true, archivedSeenAt: now - 4 * day}, week, now));
  assert.ok(openSince({...unended(30, 30), lastKnownEnd: now - 4 * day}, week, now));
});

test('availability says when it can first appear, and is never estimated from an incident that lasted for weeks', () => {
  const kept = {coverageStart: Date.parse('2026-12-10T13:28:00Z'), sampledAt: now};
  const pending = regionalMetrics([incident(3, 2.9)], kept, days, now);
  assert.deepEqual([pending.availability, pending.covered, pending.estimable, pending.count], [null, false, true, 1]);
  assert.equal(new Date(pending.readyOn).toISOString(), '2027-01-09T12:00:00.000Z');
  // That day, and not the day before, the window lies inside the archive.
  const covered = date => regionalMetrics([], {...kept, sampledAt: date}, calendarDays(date, true), date).covered;
  assert.deepEqual([covered(pending.readyOn - day), covered(pending.readyOn)], [false, true]);
  // An archive that has stopped promises nothing.
  assert.equal(regionalMetrics([], {...kept, sampledAt: now - day}, days, now).readyOn, null);

  const full = {coverageStart: 0, sampledAt: now};
  const day30 = now - days[0].start;
  const {availability} = regionalMetrics([incident(3, 2)], full, days, now);
  assert.ok(Math.abs(availability - 100 * (1 - day / day30)) < 1e-9);
  // Open for months: a notice about one part, not a provider that was down all month (it would read 0 %).
  for (const event of [incident(296), incident(40, 5), incident(3, 2, {dateOnly: true})]) {
    const stats = regionalMetrics([event], full, days, now);
    assert.deepEqual([stats.availability, stats.estimable, stats.count], [null, false, 1]);
  }
});

function memoryCache() {
  const entries = new Map();
  return {
    async match(request) { const hit = entries.get(request.url); return hit ? new Response(hit.body, {headers: hit.headers}) : undefined; },
    async put(request, response) { entries.set(request.url, {body: await response.text(), headers: response.headers}); },
  };
}

test('every region is filtered from one archive read per data centre', async () => {
  const {default: worker} = await import('../../worker/index.mjs');
  const originalCaches = globalThis.caches;
  globalThis.caches = {default: memoryCache()};
  let reads = 0;
  const event = (id, regions) => JSON.stringify({id, title: id, active: false, global: false, regions, locations: []});
  const db = {
    prepare: sql => ({sql, bind() { return this; }}),
    async batch() {
      reads++;
      return [
        {results: [{provider: 'aws', coverage_start: 1, sampled_at: 2}]},
        {results: [{provider: 'aws', sampled_at: 2, payload: event('eu-1', ['eu'])}, {provider: 'aws', sampled_at: 2, payload: event('asia-1', ['asia'])}]},
      ];
    },
  };
  const waits = [];
  const context = {waitUntil: promise => waits.push(promise)};
  const get = async region => {
    const response = await worker.fetch(new Request('https://isup.today/api/region-history?region=' + region), {OBSERVATIONS: db}, context);
    await Promise.all(waits.splice(0));
    return response.json();
  };
  try {
    const eu = await get('eu');
    const asia = await get('asia');
    assert.deepEqual(eu.providers[0].events.map(item => item.id), ['eu-1']);
    assert.deepEqual(asia.providers[0].events.map(item => item.id), ['asia-1']);
    assert.equal(reads, 1, 'the second region reused the first read');
  } finally {
    globalThis.caches = originalCaches;
  }
});

test('an archived Cloudflare incident is placed by its title, one from another provider is not', async () => {
  const {regionHistoryResponse} = await import('../../worker/region-history.mjs');
  const payload = (provider, title) => JSON.stringify({id: provider + ':1', provider, title, active: false, global: false, regions: [], subregions: [],
    unspecified: true, locations: []});
  const loadArchive = async () => ({sources: ['cloudflare', 'azure'].map(provider => ({provider, coverage_start: 1, sampled_at: 2})),
    events: [{provider: 'cloudflare', sampled_at: 2, payload: payload('cloudflare', 'Elevated R2 errors in Tel Aviv region')},
      {provider: 'azure', sampled_at: 2, payload: payload('azure', 'Errors in Paris')}]});
  const read = async region => (await (await regionHistoryResponse(new Request('https://isup.today/api/region-history?region=' + region), null, {loadArchive})).json())
    .providers.flatMap(source => source.events);
  const [event, ...rest] = await read('mea');
  assert.equal(rest.length, 0);
  assert.deepEqual([event.regions, event.subregions, event.locations, event.unspecified, event.locationSource], [['mea'], ['me'], ['Tel Aviv'], false, 'title']);
  assert.deepEqual((await read('unspecified')).map(item => item.provider), ['azure']);
});
