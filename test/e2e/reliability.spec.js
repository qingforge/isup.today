import {test, expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {mockApis} from './helpers.js';

const statuses = () => JSON.parse(readFileSync(new URL('../fixtures/ai-status.json', import.meta.url), 'utf8'));
const place = (region, colo, extra = {}) => ({region, colo, ok: true, status: 200, ms: 80, error: null, ...extra});
const probe = extra => ({state: 'up', checkedAt: '2026-11-26T05:29:00.000Z', status: 200, ms: 80, error: null, depth: 'entrance', fails: 0, since: null,
  samples: 20, uptime: 1, windowStart: '2026-11-26T04:50:00.000Z', reachable: 3, total: 3,
  places: [place('na', 'EWR'), place('eu', 'MAD'), place('asia', 'HKG')], ...extra});

test('a probe result names its places, and what it does and does not show', async ({page}) => {
  const json = statuses();
  json.services.find(service => service.id === 'docker').probe = probe({state: 'partial', reachable: 2,
    places: [place('na', 'EWR'), place('eu', 'MAD'), place('asia', 'HKG', {ok: false, status: 503, row: 2})]});
  json.services.push({id: 'cloudflare', state: 'noReports', availability: 'fresh', fetchedAt: '2026-11-26T05:29:00.000Z', components: [], incidents: [], probe: probe({depth: 'live'})});
  json.probeOnly = [{id: 'youtube', probe: probe({state: 'unverified', ok: false, status: 403, reachable: 0, samples: 5, uptime: 0,
    places: [place('na', 'EWR', {ok: false, status: 503}), place('eu', 'MAD', {ok: false, status: 503}), place('asia', 'HKG', {ok: false, status: 503})]})}];
  await mockApis(page, {'/api/ai-status': {json}});
  await page.goto('/status/services?provider=docker');
  const docker = page.locator('#ai-provider-docker .probe-line:not(.reach-line)');
  await expect(docker).toContainText('部分地点不可达');
  await expect(docker).toContainText('连续失败的地点：亚洲 HKG；多数地点正常');
  await expect(docker).toContainText('3 个地点中 2 个可达：北美 EWR、欧洲 MAD、亚洲 HKG');
  // The link's service is on screen although the rows were sorted anew when the answer came.
  await expect(page.locator('#ai-provider-docker')).toBeInViewport();
  await page.goto('/status/services?provider=cloudflare');
  await expect(page.locator('#ai-provider-cloudflare')).toContainText('返回了实时数据');
  await expect(page.locator('#ai-provider-cloudflare')).toContainText('探测从 Cloudflare 自己的网络发出');
  await expect(page.locator('#ai-provider-cloudflare')).toBeInViewport();
  await page.goto('/status/services?provider=youtube');
  await expect(page.locator('#ai-provider-youtube')).toContainText('不代表服务故障');
  // Unverified is no outage: the service is not listed as a problem.
  await expect(page.locator('#service-row-youtube')).not.toHaveAttribute('data-issue');
});

test('the reliability card shows recorded figures, and says so where there are none', async ({page}) => {
  await mockApis(page);
  await page.route('**/api/reliability', route => route.fulfill({json: {since: '2026-11-20T00:00:00.000Z', windowDays: 30,
    official: {count: 12, medianMinutes: 3, withinFive: 9}, probes: {outages: 0, confirmed: 0, unconfirmed: 0, incomparable: 0},
    major: {count: 2, noticed: 1}, freshness: {share: 0.9876, hours: 144}}}));
  await page.goto('/about/reliability');
  const card = page.locator('#aboutReliability');
  await expect(card).toBeInViewport();
  await expect(card.locator('[data-figure=official]')).toContainText('中位数 3 分钟；12 起中有 9 起在 5 分钟内');
  await expect(card.locator('[data-figure=fresh]')).toContainText('98.7%（已统计 144 小时）');
  await expect(card.locator('[data-figure=probes]')).toContainText('还没有记录');
  await expect(card.locator('[data-figure=major]')).toContainText('2 起，其中 1 起独立探测也发现了');
  await expect(card).toContainText('没有任何监控能保证 100% 准确');
});
