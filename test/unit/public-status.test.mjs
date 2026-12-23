import test from 'node:test';
import assert from 'node:assert/strict';
import {statusBadge} from '../../worker/public-status.mjs';

const quiet = async id => ({id, availability: 'fresh', incidents: []});
const badge = async query => (await statusBadge(new URL('https://isup.today/badge/v/alibaba.svg' + query), quiet, quiet)).text();

test('badges are written in any interface language, with the provider name in that language', async () => {
  assert.match(await badge('?lang=en'), /aria-label="Alibaba Cloud · No incidents reported"/);
  assert.match(await badge('?lang=zh'), /aria-label="阿里云 · 无公开事件"/);
  assert.match(await badge('?lang=es-MX'), /aria-label="Alibaba Cloud · Sin incidentes informados"/);
  assert.match(await badge('?lang=xx'), /No incidents reported/, 'an unknown language gets English');
});

test('a feed says what it holds: AI services only when subscribed to', async () => {
  const {statusFeed} = await import('../../worker/public-status.mjs');
  const source = {availability: 'fresh', incidents: []};
  const describe = async query => /<description>([^<]*)</.exec(await (await statusFeed(new URL('https://isup.today/feed.xml' + query), async () => source, async () => source)).text())[1];
  assert.equal(await describe(''), 'Official cloud incidents.');
  assert.equal(await describe('?w=v-aws'), 'Official incidents of the subscribed providers, regions and services.');
});

const colourOf = svg => /<rect x="\d+" width="\d+" height="22" fill="([^"]+)"/.exec(svg)[1];
const incident = (id, daysOpen) => ({id: 'aws:' + id, provider: 'aws', kind: 'incident', active: true, regions: ['mea'], title: id,
  startedAt: new Date(Date.now() - daysOpen * 86400000).toISOString(), updatedAt: new Date().toISOString()});
const awsBadge = async incidents => (await statusBadge(new URL('https://isup.today/badge/v/aws.svg?lang=en'),
  async id => ({id, availability: 'fresh', incidents}), quiet)).text();

test('a long-running incident is not badged as a current outage, and does not hide one', async () => {
  const old = await awsBadge([incident('one', 296), incident('two', 200)]);
  assert.match(old, /aria-label="[^"]* · 2 long-running incidents"/);
  assert.equal(colourOf(old), '#7b5200');
  const mixed = await awsBadge([incident('one', 296), incident('now', 0.1)]);
  assert.match(mixed, /aria-label="[^"]* · 1 ongoing"/, 'only the current outage is counted');
  assert.equal(colourOf(mixed), '#ac303a');
});

test('every state a followed target or badge can have has words and one colour', async () => {
  const {serviceStateCode, stateTone} = await import('../../public/status-tone.js');
  const {dictionaries} = await import('../../worker/messages.mjs');
  const worded = Object.keys(dictionaries.en).filter(key => /^watchState_[a-zA-Z]+$/.test(key)).map(key => key.slice(11)).sort();
  assert.deepEqual(Object.keys(stateTone).sort(), worded);
  for (const code of Object.values(serviceStateCode)) assert.ok(stateTone[code], code);
  const badgeOf = async state => (await statusBadge(new URL('https://isup.today/badge/a/github.svg'), quiet,
    async id => ({id, availability: 'fresh', state}))).text();
  assert.equal(colourOf(await badgeOf('minor')), '#7b5200');
  assert.equal(colourOf(await badgeOf('critical')), '#ac303a');
});

test('the maintenance calendar can be narrowed to a sub-region', async () => {
  const {calendarRegion, maintenanceCalendar} = await import('../../worker/maintenance-calendar.mjs');
  assert.equal(calendarRegion(new URLSearchParams('region=cn')), 'cn');
  assert.equal(calendarRegion(new URLSearchParams('region=nowhere')), null);
  const at = hours => new Date(Date.now() + hours * 3600000).toISOString();
  const event = (id, location) => ({id, title: id, url: 'https://www.cloudflarestatus.com/', status: 'scheduled', scheduledFor: at(5), scheduledUntil: at(9),
    updatedAt: at(-1), regions: ['asia'], global: false, unspecified: false, locations: [location]});
  const calendar = await (await maintenanceCalendar(new Request('https://isup.today/maintenance.ics?region=cn'),
    [{id: 'cloudflare', availability: 'fresh', events: [event('beijing-window', 'cn-beijing'), event('tokyo-window', 'ap-northeast-1')]}], 'cn')).text();
  assert.match(calendar, /beijing-window/);
  assert.doesNotMatch(calendar, /tokyo-window/);
});
