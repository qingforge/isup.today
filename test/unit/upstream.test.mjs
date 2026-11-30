import test from 'node:test';
import assert from 'node:assert/strict';
import {mentions, upstreamLinks} from '../../worker/upstream.mjs';

const now = Date.parse('2026-11-30T12:00:00Z');
const ago = minutes => new Date(now - minutes * 60000).toISOString();
const cloud = (id, incidents) => ({id, availability: 'fresh', incidents});
const incident = (id, startedAt, extra = {}) => ({id, title: id, startedAt, active: true, kind: 'incident', regions: [], locations: [], ...extra});

test('incident text names providers by name or region code, and upstream blame', () => {
  const {providers, upstream} = mentions('Impaired Cluster operations in AWS me-central-1 and AWS me-south-1');
  assert.deepEqual([...providers.get('aws')], ['me-central-1', 'me-south-1']);
  assert.equal(upstream, false);
  assert.deepEqual([...mentions('Errors in us-central1 for some customers').providers.keys()], ['gcp']);
  assert.equal(mentions('an issue with an upstream cloud provider').upstream, true);
  assert.equal(mentions('GPU nodes in US-EAST-15A').providers.size, 0, 'a vendor zone name is not an AWS region');
});

test('a named region links to the provider incident there, however old', () => {
  const clouds = [cloud('aws', [incident('aws:me', '2026-03-01T12:51:25.000Z', {locations: ['me-central-1']}),
    incident('aws:us', ago(30), {locations: ['us-east-1']})])];
  const services = [{id: 'mongodb', incidents: [{active: true, kind: 'incident', title: 'Impaired clusters in AWS me-central-1', startedAt: ago(600)}]}];
  const {clusters, unmatched} = upstreamLinks({clouds, services, now});
  assert.deepEqual(clusters.map(cluster => [cluster.incident.id, cluster.services.map(item => [item.id, item.evidence])]),
    [['aws:me', [['mongodb', 'mentioned']]]]);
  assert.deepEqual(unmatched, []);
});

test('problems that begin around a recent provider incident are concurrent; earlier or older ones are not', () => {
  const clouds = [cloud('cloudflare', [incident('cf:1', ago(60))]), cloud('aws', [incident('aws:old', ago(3 * 24 * 60))])];
  const services = [
    {id: 'vercel', incidents: [{active: true, kind: 'incident', title: 'Elevated errors', startedAt: ago(45)}]},
    {id: 'heroku', incidents: [{active: true, kind: 'incident', title: 'Degraded', summary: 'due to an issue with an upstream cloud provider', startedAt: ago(20)}]},
    {id: 'npm', incidents: [], probe: {state: 'down', since: ago(55)}},
    {id: 'pypi', incidents: [{active: true, kind: 'incident', title: 'Slow', startedAt: ago(200)}]},
    {id: 'docker', incidents: [{active: true, kind: 'maintenance', title: 'Planned', startedAt: ago(50)}]},
    {id: 'github', incidents: [], probe: {state: 'suspect', since: ago(50)}},
  ];
  const {clusters} = upstreamLinks({clouds, services, now});
  assert.equal(clusters.length, 1);
  assert.deepEqual(clusters[0].services.map(item => [item.id, item.evidence, item.source]),
    [['vercel', 'concurrent', 'official'], ['heroku', 'upstream', 'official'], ['npm', 'concurrent', 'probe']]);
});

test('a named provider without a matching incident is reported as unmatched, and unavailable feeds are ignored', () => {
  const clouds = [{id: 'azure', availability: 'unavailable', incidents: [incident('az:1', ago(10))]}];
  const services = [{id: 'slack', incidents: [{active: true, kind: 'incident', title: 'Azure dependency degraded', startedAt: ago(5)}]}];
  const {clusters, unmatched} = upstreamLinks({clouds, services, now});
  assert.deepEqual(clusters, []);
  assert.deepEqual(unmatched.map(item => [item.id, item.provider]), [['slack', 'azure']]);
});
