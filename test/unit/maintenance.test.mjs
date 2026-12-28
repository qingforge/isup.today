import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker/index.mjs';
import {maintenanceAdapters} from '../../worker/maintenance.mjs';
import {maintenanceCalendar} from '../../worker/maintenance-calendar.mjs';

// Windows as the Statuspage API returns them (December 2026, trimmed).
const upcoming = {
  'status.linode.com': [{id: 'mygkr0j9rv4d', name: 'Scheduled Maintenance for Linode Cloud Manager, API', status: 'scheduled',
    scheduled_for: '2027-01-04T00:30:00.000Z', scheduled_until: '2027-01-04T03:30:00.000Z', updated_at: '2026-12-04T15:08:00.000Z',
    components: [{name: 'Linode.com'}, {name: 'Cloud Manager and API'}], incident_updates: [{status: 'scheduled', body: 'The API will be offline.'}]},
  {id: 'k8sfrankfurt', name: 'Block Storage switches', status: 'scheduled',
    scheduled_for: '2027-01-08T00:30:00.000Z', scheduled_until: '2027-01-08T03:30:00.000Z',
    components: [{name: 'EU-Central (Frankfurt) Block Storage'}], incident_updates: []}],
  'public-cloud.status-ovhcloud.com': [{id: 'lb90m4blxrs5', name: '[VA][Containers & Orchestration] - Managed Private Registry maintenance notification',
    status: 'scheduled', scheduled_for: '2027-01-05T08:00:00.000Z', scheduled_until: '2027-01-05T11:00:00.000Z', components: [{name: 'VA'}],
    incident_updates: [{status: 'scheduled', body: 'Maintenance is scheduled.\n\n<b>Start time :</b> 05/01/2027 08:00 UTC'}]},
  {id: 'rr6h222xbs9x', name: '[Global][Containers & Orchestration] - Managed Rancher Service maintenance notification', status: 'scheduled',
    scheduled_for: '2027-02-09T08:30:00.000Z', scheduled_until: '2027-02-09T17:00:00.000Z',
    components: [{name: 'Containers & Orchestration || Managed Rancher Service'}], incident_updates: []}],
  'status.digitalocean.com': [{id: 'nyc3network1', name: 'NYC3 Network Maintenance', status: 'scheduled',
    scheduled_for: '2027-01-09T14:30:00.000Z', scheduled_until: '2027-01-09T18:30:00.000Z', components: [{name: 'NYC3'}], incident_updates: []}],
  'www.cloudflarestatus.com': [{id: 'qtljltyjnxse', name: 'ATL (Atlanta) on 2027-01-04', status: 'scheduled',
    scheduled_for: '2027-01-04T06:00:00.000Z', scheduled_until: '2027-01-04T11:00:00.000Z', components: [{name: 'Atlanta, United States - (ATL)'}],
    incident_updates: [{status: 'scheduled', body: 'x'.repeat(120),
      affected_components: [{name: 'North America - Atlanta, United States - (ATL)'}]}]}],
};
const active = {'public-cloud.status-ovhcloud.com': [{id: '3jtrwg98bb57', name: '[RBX][Storage] - Cold Archive maintenance notification',
  status: 'in_progress', scheduled_for: '2026-12-02T09:00:00.000Z', scheduled_until: '2027-01-05T15:00:00.000Z', components: [{name: 'RBX-ARCHIVE'}],
  incident_updates: [{status: 'in_progress', body: 'Scheduled maintenance is currently in progress. We will provide updates as necessary.'},
    {status: 'in_progress', body: 'The end of the maintenance has been rescheduled. End time : 05/01/2027 15:00 UTC. ' + 'x'.repeat(40)},
    {status: 'scheduled', body: 'Maintenance is scheduled on our Cold Archive offer. End time : 09/12/2026 15:00 UTC. ' + 'x'.repeat(40)}]}]};
const rss = `<rss><channel><item><title>ApsaraMQ January 2099 Upgrade Notice</title><link>https://www.alibabacloud.com/en/notice/detail?id=2429</link>
  <pubDate>Tue, 22 Dec 2026 10:00:00 GMT</pubDate><content:encoded><![CDATA[<h3>Affected time</h3>
  <p>2099-01-04 22:30 ~ 2099-01-05 05:00 (UTC+8) [Beijing]</p>]]></content:encoded></item></channel></rss>`;
function feeds(counter = {}) {
  return async url => {
    const {hostname, pathname} = new URL(url);
    counter[hostname] = (counter[hostname] || 0) + 1;
    if (hostname === 'file-intl.alicdn.com') return new Response(rss);
    const list = pathname.endsWith('/upcoming.json') ? upcoming[hostname] : active[hostname] || [];
    return Response.json({scheduled_maintenances: list});
  };
}
const byId = (events, id) => events.find(event => event.id === id);

test('Akamai (Linode), OVHcloud and DigitalOcean windows: places, plain text and the official page', async () => {
  const linode = (await maintenanceAdapters.linode(feeds())).events;
  assert.deepEqual([linode[0].unspecified, linode[0].locations], [true, []], 'a product is not a place');
  assert.deepEqual([linode[1].locations, linode[1].regions], [['EU-Central (Frankfurt), Germany'], ['eu']]);
  assert.equal(linode[0].url, 'https://status.linode.com/incidents/mygkr0j9rv4d');
  const ovhcloud = (await maintenanceAdapters.ovhcloud(feeds())).events;
  assert.deepEqual([byId(ovhcloud, 'lb90m4blxrs5').locations, byId(ovhcloud, 'lb90m4blxrs5').regions], [['VA, United States'], ['na']]);
  assert.equal(byId(ovhcloud, 'lb90m4blxrs5').summary, 'Maintenance is scheduled.\n\nStart time : 05/01/2027 08:00 UTC');
  assert.equal(byId(ovhcloud, 'rr6h222xbs9x').global, true, 'the title says [Global]');
  const [archive] = ovhcloud;
  assert.deepEqual([archive.id, archive.status, archive.locations], ['3jtrwg98bb57', 'in_progress', ['RBX-ARCHIVE, France']]);
  assert.match(archive.summary, /05\/01\/2027 15:00/, 'the newest text, not the one it replaced');
  const [network] = (await maintenanceAdapters.digitalocean(feeds())).events;
  assert.deepEqual([network.locations, network.regions], [['NYC3, United States'], ['na']]);
  const [atlanta] = (await maintenanceAdapters.cloudflare(feeds())).events;
  assert.deepEqual([atlanta.locations, atlanta.summary.length], [['North America - Atlanta, United States - (ATL)'], 120]);
});

test('one unanswered feed of two leaves a provider partial; both leave it unavailable', async () => {
  const failing = scope => async url => String(url).endsWith(scope + '.json') || scope === 'both' ? new Response('', {status: 503}) : feeds()(url);
  const partial = await maintenanceAdapters.ovhcloud(failing('active'));
  assert.deepEqual([partial.partial, partial.events.length], [true, 2]);
  await assert.rejects(maintenanceAdapters.ovhcloud(failing('both')), /HTTP 503/);
});

test('one visit reads every provider within the 50-subrequest budget, Cache API calls included', async t => {
  const counter = {};
  let cached = 0;
  t.mock.method(globalThis, 'fetch', feeds(counter));
  globalThis.caches = {default: {async match() { cached++; }, async put() { cached++; }}};
  t.after(() => { delete globalThis.caches; });
  const response = await worker.fetch(new Request('https://isup.today/api/maintenance'), {}, {waitUntil() {}});
  const {sources} = await response.json();
  assert.deepEqual(sources.map(({id, availability, events}) => [id, availability, events.length]),
    [['cloudflare', 'fresh', 1], ['alibaba', 'fresh', 1], ['digitalocean', 'fresh', 1], ['linode', 'fresh', 2], ['ovhcloud', 'fresh', 3]]);
  const requests = Object.values(counter).reduce((sum, count) => sum + count, 0);
  assert.deepEqual([requests, cached], [9, 10]);
  assert.ok(requests + cached <= 50);
});

test('the calendar holds every announced window, in lines of at most 75 bytes', async () => {
  const now = Date.parse('2026-12-26T12:00:00Z');
  const {events} = await maintenanceAdapters.ovhcloud(feeds());
  const title = '升级通知 — São Paulo 😀 '.repeat(9).trim();
  const sources = [{id: 'ovhcloud', availability: 'fresh', events: [...events, {...events[1], id: 'long-title', title}]},
    {id: 'linode', availability: 'fresh', events: (await maintenanceAdapters.linode(feeds())).events}];
  const calendar = await maintenanceCalendar(new Request('https://isup.today/maintenance.ics'), sources, '', now).text();
  assert.equal(calendar.match(/BEGIN:VEVENT/g).length, 6);
  assert.match(calendar, /DTSTART:20270209T083000Z/, 'a window six weeks ahead');
  assert.match(calendar, /SUMMARY:Akamai Cloud \(Linode\) · Scheduled Maintenance/);
  const lines = calendar.split('\r\n');
  assert.ok(lines.every(line => Buffer.byteLength(line) <= 75));
  assert.ok(calendar.replaceAll('\r\n ', '').includes('SUMMARY:OVHcloud · ' + title + '\r\n'), 'unfolding gives the title back');
});
