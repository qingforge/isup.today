import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {adapters} from '../../worker/sources.mjs';

// Real responses captured on 2026-12-02 (trimmed), served by URL.
const fixture = name => readFileSync(new URL('../fixtures/sources/' + name, import.meta.url));
const routes = {
  'https://ocistatus.oraclecloud.com/api/v2/incident-summary.rss': () => fixture('oracle.rss'),
  'https://status.service.huaweicloud.com/intl/v1/shd/past-events': () => fixture('huawei-past.json'),
  'https://status.service.huaweicloud.com/intl/v1/shd/current-events': () => '[]',
  'https://status.vultr.com/status.json': () => fixture('vultr.json'),
};
for (const [id, host] of [['digitalocean', 'https://status.digitalocean.com'], ['linode', 'https://status.linode.com'], ['ovhcloud', 'https://public-cloud.status-ovhcloud.com']]) {
  routes[host + '/api/v2/incidents.json'] = () => fixture(id + '.json');
  routes[host + '/api/v2/incidents/unresolved.json'] = () => fixture(id + '-unresolved.json');
}
const requested = [];
const fetcher = async url => {
  requested.push(url);
  return routes[url] ? new Response(routes[url]()) : new Response('not found', {status: 404});
};
const byTitle = (events, part) => events.find(event => event.title.includes(part));

test('Oracle Cloud: status, times (with "24:mm" midnights) and the region from each title', async () => {
  const events = await adapters.oracle(fetcher);
  const ashburn = byTitle(events, 'fd17d8bc');
  assert.deepEqual([ashburn.active, ashburn.startedAt, ashburn.regions], [true, '2026-12-01T21:31:00.000Z', ['na']]);
  assert.match(ashburn.summary, /restoration of power/);
  assert.doesNotMatch(ashburn.summary, /<|Identified -/);
  const jeddah = byTitle(events, '2b39f072');
  assert.deepEqual([jeddah.active, jeddah.endedAt, jeddah.regions, jeddah.subregions], [false, '2025-10-30T09:04:00.000Z', ['mea'], ['me']]);
  const multiple = byTitle(events, 'CN-6256486');
  assert.deepEqual([multiple.regions, multiple.unspecified], [[], true], '"Multiple Regions" is not placed anywhere');
  assert.match(ashburn.url, /^https:\/\/ocistatus\.oraclecloud\.com\/#\/incidents\/ocid1\./);
  // Oracle writes midnight as 24:mm (seen on its February 2024 Ashburn incident).
  const midnight = '<rss><channel><item><title>Networking | US East (Ashburn) | 85eafb9a</title><description>&lt;p>&lt;strong>Resolved&lt;/strong> - Done.' +
    '&lt;b>Start Time &lt;/b>: February 06, 2024 24:04 UTC&lt;b>End Time &lt;/b>: February 06, 2024 11:21 UTC&lt;/p></description>' +
    '<guid>ocid1.x</guid><pubDate>Tue, 06 Feb 2024 11:30:00 UTC</pubDate></item></channel></rss>';
  const [early] = await adapters.oracle(async () => new Response(midnight));
  assert.deepEqual([early.startedAt, early.endedAt, early.active], ['2024-02-06T00:04:00.000Z', '2024-02-06T11:21:00.000Z', false]);
});

test('Huawei Cloud: regions without their number, services, and resolved events closed at their last update', async () => {
  const [event] = await adapters.huawei(fetcher);
  assert.equal(event.active, false);
  assert.equal(event.endedAt, '2026-07-27T00:04:52.000Z');
  assert.ok(event.locations.includes('LA-Sao Paulo'));
  assert.deepEqual(event.regions.sort(), ['asia', 'eu', 'sa']);
  assert.equal(event.unspecified, false);
  assert.ok(event.services.includes('Elastic Cloud Server'));
});

test('Vultr: one event per alert, placed in every data centre that lists it', async () => {
  const events = await adapters.vultr(fetcher);
  assert.equal(events.length, 2, 'an alert repeated under one data centre is one event');
  const global = byTitle(events, 'Maintenance Window');
  assert.deepEqual([global.kind, global.global], ['maintenance', true]);
  const seattle = byTitle(events, 'NVMe');
  assert.deepEqual([seattle.locations, seattle.regions], [['Seattle, United States'], ['na']]);
});

test('DigitalOcean, Akamai (Linode) and OVHcloud: data-centre components become places, products stay services', async () => {
  const digitalocean = await adapters.digitalocean(fetcher);
  const sfo = byTitle(digitalocean, 'SFO3');
  assert.deepEqual([sfo.locations, sfo.regions, sfo.services], [['SFO3, United States'], ['na'], []]);
  assert.deepEqual(byTitle(digitalocean, 'BLR1').subregions, ['southasia']);
  const linode = await adapters.linode(fetcher);
  const frankfurt = byTitle(linode, 'Object Storage - EU-central');
  assert.deepEqual([frankfurt.locations, frankfurt.services], [['EU-Central (Frankfurt), Germany'], ['Object Storage']]);
  const jakarta = byTitle(linode, 'ID-CGK (Jakarta)');
  assert.deepEqual([jakarta.regions, jakarta.subregions], [['asia'], ['seasia']]);
  const ovh = await adapters.ovhcloud(fetcher);
  const several = byTitle(ovh, '[US-EAST-VA/US-WEST-OR/BHS5]');
  assert.deepEqual(several.locations.sort(), ['BHS5, Canada', 'US-EAST-VA, United States', 'US-WEST-OR, United States']);
  assert.ok(ovh.some(event => event.active), 'unresolved incidents are active');
});

test('every new adapter only asks its own status host', () => {
  for (const url of requested) assert.ok(Object.hasOwn(routes, url), url);
});
