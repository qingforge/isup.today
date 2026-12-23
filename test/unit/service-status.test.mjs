import test from 'node:test';
import assert from 'node:assert/strict';
import {aiSources,betterStack,hetznerEvents,ibmEvents,statusIo,statusPageComponents} from '../../worker/ai-status.mjs';
import {serviceCatalog,serviceCategories} from '../../public/service-catalog.js';
import {serviceHref,targetForKey} from '../../public/watch-targets.js';

const fetcherFor = routes => async url => {
  const body = routes[url];
  if (body === undefined) return new Response('missing', {status: 404});
  return typeof body === 'string' ? new Response(body) : Response.json(body);
};

test('every catalogued service has an adapter, a known category and an https status page', () => {
  for (const [id, entry] of Object.entries(serviceCatalog)) {
    assert.ok(serviceCategories.includes(entry.category), id);
    assert.match(entry.url, /^https:\/\//, id);
    assert.ok(entry.mark, id);
    const source = aiSources[id];
    assert.ok(source, id);
    assert.ok(source.source ? source.fromEvents : source.read && source.readIncidents, id);
  }
  assert.deepEqual(Object.keys(aiSources).sort(), Object.keys(serviceCatalog).sort());
});

test('existing watch ids keep working and point to the page that shows them', () => {
  for (const id of ['anthropic', 'openai', 'google', 'github', 'deepseek', 'bedrock']) assert.ok(targetForKey('ai:' + id), id);
  assert.equal(serviceHref('openai'), '/status/services?provider=openai');
  assert.equal(serviceHref('github'), '/status/services?provider=github');
  assert.equal(targetForKey('ai:npm').href, '/status/services?provider=npm');
});

test('small Statuspage pages list components; large ones collapse to groups with the worst member status', () => {
  const small = statusPageComponents([
    {id: 'g', name: 'Group', status: 'operational', group: true},
    {id: 'a', name: 'API', status: 'operational', group_id: 'g'},
    {id: 'b', name: 'Web', status: 'partial_outage'},
    {id: 'c', name: 'Visit example.com for more information', status: 'operational'},
  ]);
  assert.deepEqual(small, [{name: 'Web', status: 'partial_outage'}, {name: 'API', status: 'operational'}]);

  const many = Array.from({length: 45}, (_, index) => ({id: 'c' + index, name: 'Region ' + index, status: 'operational', group_id: 'eu'}));
  many[7].status = 'major_outage';
  const large = statusPageComponents([
    {id: 'eu', name: 'Europe', status: 'operational', group: true},
    {id: 'us', name: 'Americas', status: 'operational', group: true},
    {id: 'api', name: 'API', status: 'degraded_performance'},
    ...many,
  ]);
  assert.deepEqual(large, [
    {name: 'Europe', status: 'major_outage'},
    {name: 'API', status: 'degraded_performance'},
    {name: 'Americas', status: 'operational'},
  ]);
});

test('status.io pages map overall codes, components and current incidents', async () => {
  const source = statusIo('Example', 'https://status.example.com/', 'page1');
  const fetcher = fetcherFor({'https://api.status.io/1.0/status/page1': {result: {
    status_overall: {status: 'Partial Service Disruption', status_code: 400},
    status: [{name: 'API', status_code: 400}, {name: 'Website', status_code: 100}],
    incidents: [{_id: 'inc1', name: 'API errors', datetime_open: '2026-11-28T10:00:00Z',
      messages: [{details: '<p>Investigating</p>', datetime: '2026-11-28T10:05:00Z'}], components_affected: [{name: 'API'}]}],
    maintenance: {active: [], upcoming: [{_id: 'm1', name: 'Upgrade', datetime_planned_start: '2026-12-01T00:00:00Z', messages: []}]},
  }}});
  const status = await source.read(fetcher);
  assert.equal(status.state, 'major');
  assert.equal(status.headline, 'API errors');
  assert.deepEqual(status.components, [{name: 'API', status: 'partial_outage'}, {name: 'Website', status: 'operational'}]);
  const incidents = await source.readIncidents(fetcher);
  assert.equal(incidents.length, 2);
  assert.deepEqual(incidents[0], {
    id: 'inc1', title: 'API errors', startedAt: '2026-11-28T10:00:00.000Z', updatedAt: '2026-11-28T10:05:00.000Z',
    status: 'investigating', active: true, kind: 'incident', summary: 'Investigating', services: ['API'],
    url: 'https://status.example.com/pages/incident/page1/inc1',
  });
  assert.equal(incidents[1].kind, 'maintenance');
  await assert.rejects(source.read(fetcherFor({'https://api.status.io/1.0/status/page1': {result: {}}})));
});

test('Better Stack pages read aggregate state, resources and reports', async () => {
  const source = betterStack('Example', 'https://status.example.com/');
  const fetcher = fetcherFor({'https://status.example.com/index.json': {
    data: {attributes: {aggregate_state: 'degraded'}},
    included: [
      {id: '1', type: 'status_page_resource', attributes: {public_name: 'Hub', status: 'degraded'}},
      {id: '2', type: 'status_page_resource', attributes: {public_name: 'Hub', status: 'operational'}},
      {id: '3', type: 'status_page_resource', attributes: {public_name: 'API', status: 'operational'}},
      {id: '9', type: 'status_report', attributes: {title: 'Slow downloads', report_type: 'manual',
        starts_at: '2026-11-28T06:30:00Z', ends_at: null, aggregate_state: 'degraded'}},
      {id: '10', type: 'status_update', attributes: {status_report_id: 9, message: 'Looking into it', published_at: '2026-11-28T06:40:00Z'}},
    ],
  }});
  const status = await source.read(fetcher);
  assert.equal(status.state, 'minor');
  assert.equal(status.headline, 'Slow downloads');
  assert.deepEqual(status.components, [{name: 'Hub', status: 'degraded_performance'}, {name: 'API', status: 'operational'}]);
  const [report] = await source.readIncidents(fetcher);
  assert.equal(report.active, true);
  assert.equal(report.summary, 'Looking into it');
  assert.equal(report.updatedAt, '2026-11-28T06:40:00.000Z');
  assert.equal(report.url, 'https://status.example.com/incident/9');
});

test('Heroku current status and maintenance that Heroku never closed', async () => {
  const now = Date.now();
  const recent = new Date(now - 3600000).toISOString();
  const fetcher = fetcherFor({
    'https://status.heroku.com/api/v4/current-status': {
      status: [{system: 'Apps', status: 'yellow'}, {system: 'Data', status: 'green'}],
      incidents: [{id: 1, title: 'Slow builds', state: 'investigating', created_at: recent, updates: [{update_type: 'investigating', created_at: recent}]}],
      scheduled: [{id: 2, title: 'Platform Maintenance', state: 'upcoming', created_at: '2026-07-15T17:00:00Z',
        updates: [{update_type: 'scheduled', created_at: '2026-07-15T17:00:00Z'}]}],
    },
    'https://status.heroku.com/api/v4/incidents?limit=35': [
      {id: 3, title: 'Old maintenance', state: 'upcoming', created_at: '2026-07-15T17:00:00Z',
        full_url: 'https://evil.example/', updates: [{update_type: 'scheduled', created_at: '2026-07-15T17:00:00Z'}]},
    ],
  });
  const status = await aiSources.heroku.read(fetcher);
  assert.equal(status.state, 'minor');
  assert.equal(status.headline, 'Slow builds');
  const [old] = await aiSources.heroku.readIncidents(fetcher);
  assert.equal(old.active, false);
  assert.equal(old.kind, 'maintenance');
  assert.equal(old.url, 'https://status.heroku.com/');
});

test('Slack status maps outage types', async () => {
  const fetcher = fetcherFor({'https://slack-status.com/api/v2.0.0/current': {status: 'active', active_incidents: [
    {id: 5, title: 'Messages delayed', type: 'incident', status: 'active', services: ['Messaging']},
  ]}});
  const status = await aiSources.slack.read(fetcher);
  assert.equal(status.state, 'minor');
  assert.deepEqual(status.components, [{name: 'Messaging', status: 'degraded_performance'}]);
});

test('IBM feed keeps only incidents and treats unresolved ones as ongoing for three days', () => {
  const now = Date.parse('2026-11-29T12:00:00Z');
  const item = (category, title, date, guid) => `<item><title><![CDATA[${title}]]></title>` +
    `<link>https://cloud.ibm.com/status?query=${guid}&amp;selected=history</link><guid>${guid}</guid>` +
    `<category><![CDATA[${category}]]></category><pubDate>${date}</pubDate><description><![CDATA[<p>Impact</p>]]></description></item>`;
  const events = ibmEvents('<rss><channel>' +
    item('release_note', 'New feature', 'Sun, 29 Nov 2026 10:00:00 GMT', 'R1') +
    item('incident', 'Provisioning failures', 'Sun, 29 Nov 2026 10:00:00 GMT', 'INC1') +
    item('incident', 'RESOLVED: Login errors', 'Sat, 28 Nov 2026 10:00:00 GMT', 'INC2') +
    item('incident', 'Old untitled issue', 'Mon, 02 Nov 2026 10:00:00 GMT', 'INC3') +
    '</channel></rss>', now);
  assert.deepEqual(events.map(event => [event.id, event.active]), [['INC1', true], ['INC2', false], ['INC3', false]]);
  assert.equal(events[0].url, 'https://cloud.ibm.com/status?query=INC1&selected=history');
  assert.equal(events[0].summary, 'Impact');
});

test('Hetzner feed separates planned work, outages and standing notices', () => {
  const now = Date.parse('2026-11-29T12:00:00Z');
  const entry = (id, title, body) => `<entry><id>https://status.hetzner.com/${id}/0</id><updated>2026-11-28T00:00:00+00:00</updated>` +
    `<link href="https://status.hetzner.com/incident/${id}" /><title>${title}</title><category term="Object Storage"/>` +
    `<content type="xhtml"><div>${body}<p>Details</p></div></content></entry>`;
  const events = hetznerEvents('<feed>' +
    entry('a', 'Increased latency', '<p>Start: 2026-11-25T16:04:12+00:00</p>') +
    entry('b', 'Maintenance work', '<p>Start: 2026-12-02T11:00:00+00:00</p><p>Ends on: 2026-12-02T23:00:00+00:00</p>') +
    entry('c', 'Phishing warning', '<p>Start: 2024-07-05T06:00:00+00:00</p>') +
    '</feed>', now);
  assert.deepEqual(events.map(event => [event.kind, event.active, event.status]),
    [['incident', true, 'ongoing'], ['maintenance', true, 'scheduled'], ['incident', false, 'resolved']]);
  assert.equal(events[0].summary, 'Details');
  assert.deepEqual(events[0].services, ['Object Storage']);
});
