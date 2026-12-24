import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {backupPage, siteProblems, summary} from '../../scripts/monitor.mjs';
import {aiSources} from '../../worker/ai-status.mjs';
import {adapters} from '../../worker/sources.mjs';
import {probeOnlyCatalog, probeTargets, serviceCatalog} from '../../public/service-catalog.js';

const now = Date.parse('2026-12-23T14:00:00Z');
const ago = minutes => new Date(now - minutes * 60000).toISOString();
const health = (extra = {}) => ({cloud: ['a', 'b', 'c'].map(id => ({id, fetchedAt: ago(2)})), services: {state: 'fresh', fresh: 60, total: 61}, checks: {state: 'fresh'}, ...extra});
const site = (body, {home = 200, status = 200} = {}) => async path => path === '/' ? {status: home} : {status, body};

test('a working site has no problems; a dead page, a stopped cron or stale feeds are each named', async () => {
  assert.deepEqual(await siteProblems(site(health()), now), []);
  assert.match((await siteProblems(site(health(), {home: 522}), now)).join(), /home page answered 522/);
  assert.match((await siteProblems(site(health({checks: {state: 'stale'}})), now)).join(), /probes are stale/);
  assert.match((await siteProblems(site(health({services: {state: 'stale'}})), now)).join(), /refresh is stale/);
  assert.match((await siteProblems(site(health({cloud: [{fetchedAt: ago(50)}, {fetchedAt: ago(50)}, {fetchedAt: ago(1)}]})), now)).join(), /Only 1 of 3 cloud feeds/);
  assert.match((await siteProblems(async () => { throw Error('fetch failed'); }, now)).join(), /home page answered fetch failed.*health answered fetch failed/);
});

const readings = {
  clouds: new Map(Object.keys(adapters).map(id => [id, {id, availability: 'fresh', incidents: []}])),
  services: new Map(Object.keys(aiSources).filter(id => !aiSources[id].source).map(id => [id, {state: 'none'}])),
  probes: new Map(Object.keys(probeTargets).map(id => [id, {id, ok: true, status: 200}])),
};

test('the backup page has one row for every service, and never turns an unread source into good news', () => {
  const failed = {...readings, clouds: new Map([...readings.clouds, ['aws', {error: 'timeout'}]]), services: new Map([...readings.services, ['npm', {error: 'HTTP 503'}]]),
    probes: new Map([...readings.probes, ['youtube', {id: 'youtube', ok: false, status: null}]])};
  const rows = summary(failed);
  assert.deepEqual(rows.map(row => row.id).sort(), [...Object.keys(serviceCatalog), ...Object.keys(probeOnlyCatalog)].sort());
  const row = id => rows.find(item => item.id === id);
  assert.equal(row('aws').state, 'unavailable');
  assert.equal(row('bedrock').state, 'unavailable', 'read from the AWS feed');
  assert.equal(row('npm').state, 'unavailable');
  for (const lang of ['en', 'zh', 'es']) {
    const page = backupPage(lang, {rows, problems: ['<b>x</b>'], site: 'https://isup.today', at: ago(0)});
    assert.ok(!/undefined|\{\w+\}|<b>x/.test(page), lang);
    assert.ok(!/<script|src=|url\(/.test(page), 'the page loads nothing from anywhere else');
  }
});

test('the monitor starts its next run itself, in one chain, and only from the default branch', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/monitor.yml', import.meta.url), 'utf8');
  const next = workflow.slice(workflow.indexOf('\n  next:'));
  assert.match(next, /gh workflow run monitor\.yml/);
  assert.match(next, /actions: write/);
  assert.match(next, /!cancelled\(\)/, 'a failed run does not end the chain');
  assert.match(next, /github\.ref_name == github\.event\.repository\.default_branch/);
  assert.match(workflow, /concurrency:\n {2}group: external-monitor\n {2}cancel-in-progress: false/, 'one chain at a time');
  const [, slow, normal] = next.match(/'failure'\) && (\d+) \|\| (\d+)/).map(Number);
  const limit = Number(next.match(/timeout-minutes: (\d+)/)[1]) * 60;
  assert.ok(normal <= 600 && slow + 5 * 30 < limit, 'the wait fits the job\'s time limit');
});

test('the monitor workflow publishes only where the owner turned the page on', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/monitor.yml', import.meta.url), 'utf8');
  assert.equal(workflow.match(/if: vars\.BACKUP_PAGE_ENABLED == 'true'/g).length, 2);
});
