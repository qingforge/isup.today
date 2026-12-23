import test from 'node:test';
import assert from 'node:assert/strict';
import {appleStatus, googleWorkspaceStatus, metaStatus, microsoftStatus, paypalStatus, playstationStatus, salesforceStatus, xboxStatus}
  from '../../worker/everyday-status.mjs';
import {aiSources} from '../../worker/ai-status.mjs';

const ago = hours => new Date(Date.now() - hours * 3600000).toISOString();
const apple = events => ({services: [...Array.from({length: 11}, (_, index) => ({serviceName: 'Service ' + index, events: []})), ...events]});

test('Apple: healthy until a service has an open event; one event across services is one incident', () => {
  assert.deepEqual([appleStatus(apple([])).status.state, appleStatus(apple([])).status.components.length], ['none', 11]);
  const event = {messageId: 7, statusType: 'Outage', epochStartDate: Date.parse(ago(1)), eventStatus: 'ongoing', message: 'Some users are affected'};
  const {status, incidents} = appleStatus(apple([{serviceName: 'iCloud Mail', events: [event]}, {serviceName: 'iMessage', events: [event]}]));
  assert.deepEqual([status.state, status.headline, status.components[0].status], ['reported', 'iCloud Mail · Outage', 'partial_outage']);
  assert.deepEqual([incidents.length, incidents[0].services, incidents[0].active], [1, ['iCloud Mail', 'iMessage'], true]);
  const over = appleStatus(apple([{serviceName: 'Siri', events: [{...event, eventStatus: 'resolved', epochEndDate: Date.now() - 1}]}]));
  assert.deepEqual([over.status.state, over.incidents[0].active], ['none', false]);
  assert.throws(() => appleStatus({services: []}), /Unexpected/);
});

test('Microsoft 365: any product that is not Operational is reported; unset dates never become an incident date', () => {
  const row = (name, extra = {}) => ({ServiceDisplayName: name, ServiceWorkloadName: name === 'Consumer' ? 'M365Consumer' : name, Id: null,
    AuthoredDateTime: '0001-01-01T00:00:00+00:00', InternalDateTime: '0001-01-01T00:00:00+00:00', LastUpdatedTime: ago(0), Title: '', Message: '', Status: 'Operational', ...extra});
  assert.equal(microsoftStatus([row('Consumer'), row('Outlook.com')]).status.state, 'none');
  const undated = microsoftStatus([row('Consumer'), row('Outlook.com', {Status: 'Investigating'})]);
  assert.deepEqual([undated.status.state, undated.status.headline, undated.incidents], ['reported', 'Outlook.com · Investigating', []]);
  const dated = microsoftStatus([row('Consumer'), row('Outlook.com', {Status: 'Investigating', Id: 'MO1', Title: 'Cannot sign in', AuthoredDateTime: ago(1)})]);
  assert.deepEqual([dated.incidents[0].id, dated.incidents[0].title, dated.incidents[0].active], ['MO1', 'Cannot sign in', true]);
  assert.throws(() => microsoftStatus([]), /Unexpected/);
});

test('Google Workspace: Google\'s own grade decides the state, and only while the incident is open', () => {
  const item = (extra = {}) => ({id: 'a', begin: ago(3), created: ago(2), modified: ago(1), external_desc: '**Summary:**\nGmail delivery is delayed\n**Description:**\nWe are looking into it',
    status_impact: 'SERVICE_OUTAGE', affected_products: [{title: 'Gmail'}], uri: 'incidents/a', ...extra});
  const {status, incidents: [event]} = googleWorkspaceStatus([item()]);
  assert.deepEqual([status.state, status.headline], ['major', 'Gmail delivery is delayed']);
  assert.deepEqual([event.services, event.severity, event.postedAt > event.startedAt, event.url],
    [['Gmail'], 'major', true, 'https://www.google.com/appsstatus/dashboard/incidents/a']);
  assert.equal(googleWorkspaceStatus([item({status_impact: 'SERVICE_DISRUPTION'})]).status.state, 'minor');
  assert.equal(googleWorkspaceStatus([item({status_impact: 'SERVICE_INFORMATION'})]).status.state, 'reported');
  assert.equal(googleWorkspaceStatus([item({end: ago(1)})]).status.state, 'noReports');
});

test('PayPal: production events only; planned work is maintenance', () => {
  const item = extra => ({id: 1, environment: 'production', type: 'Incident', state: 'open', summary: 'Checkout errors', body: '<p>Working on it</p>', startDate: ago(1), pubDate: ago(1), impactedComponents: [{name: 'REST APIs'}], ...extra});
  assert.deepEqual([paypalStatus({result: [item({})]}).status.state, paypalStatus({result: [item({})]}).incidents[0].summary], ['reported', 'Working on it']);
  assert.equal(paypalStatus({result: [item({environment: 'sandbox'})]}).status.state, 'noReports');
  assert.equal(paypalStatus({result: [item({type: 'Maintenance'})]}).status.state, 'maintenance');
  assert.equal(paypalStatus({result: [item({state: 'closed'})]}).incidents[0].active, false);
});

test('Salesforce, Meta and PlayStation: an open problem is reported, never graded', () => {
  const sf = salesforceStatus([{id: 5, type: 'Degradation', status: 'Confirmed', createdAt: ago(1), instanceKeys: ['NA1', 'NA2', 'NA3', 'NA4'], IncidentImpacts: [{startTime: ago(2)}]}]);
  assert.deepEqual([sf.status.state, sf.incidents[0].title, sf.incidents[0].active], ['reported', 'Degradation · NA1, NA2, NA3 +1', true]);
  const meta = status => [{id: 'login', name: 'Facebook Login', services: [{id: 1, name: 'Platform Status', status, time: ago(1)}]}];
  assert.equal(metaStatus(meta('No known issues')).status.state, 'none');
  assert.deepEqual([metaStatus(meta('Major disruptions')).status.state, metaStatus(meta('Major disruptions')).incidents.length], ['reported', 1]);
  const psn = status => ({countries: [{countryCode: 'US', services: [{serviceName: 'PlayStation Store', status, resources: []}]}]});
  assert.equal(playstationStatus(psn([])).status.state, 'none');
  assert.deepEqual([playstationStatus(psn([{statusId: 9, statusType: 'Outage', startDate: ago(1)}])).status.state,
    playstationStatus(psn([{statusId: 9, statusType: 'Maintenance', startDate: ago(1)}])).status.state], ['reported', 'maintenance']);
});

test('Xbox: the state comes from its categories, and no incident is invented without a start time', () => {
  const page = state => `<?xml version="1.0"?><ServiceStatus><CoreServices><Category><Id>23</Id><Name>Account &amp; profile</Name><Status><Name>${state}</Name><Id>1</Id></Status></Category></CoreServices></ServiceStatus>`;
  assert.deepEqual(xboxStatus(page('None')).status.components, [{name: 'Account & profile', status: 'operational'}]);
  assert.deepEqual([xboxStatus(page('Impacted')).status.state, xboxStatus(page('Impacted')).status.headline, xboxStatus(page('Impacted')).incidents], ['reported', 'Account & profile', []]);
  assert.throws(() => xboxStatus('<html></html>'), /Unexpected/);
});

test('the six clouds read their feed; one open for weeks is long-running, not a current problem', () => {
  const event = (id, hours, kind = 'incident') => ({id, title: id, active: true, kind, startedAt: ago(hours)});
  assert.deepEqual(aiSources.aws.source, 'aws');
  assert.equal(aiSources.aws.fromEvents([]).state, 'noReports');
  const old = aiSources.aws.fromEvents([event('old', 24 * 200), event('older', 24 * 300)]);
  assert.deepEqual([old.state, old.openCount], ['longRunning', 2]);
  const both = aiSources.aws.fromEvents([event('old', 24 * 200), event('new', 1)]);
  assert.deepEqual([both.state, both.headline], ['reported', 'new']);
  assert.equal(aiSources.cloudflare.fromEvents([event('work', 1, 'maintenance')]).state, 'maintenance');
});
