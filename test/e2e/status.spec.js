import {expect, test} from '@playwright/test';
import {mockApis} from './helpers.js';

test('incident filter counts stay pending until the official feed arrives', async ({page}) => {
  await mockApis(page, {'/api/status': {delay: 2500}});
  await page.goto('/status/incidents');
  const active = page.locator('[data-filter=scope][data-value=active]');
  await expect(active.locator('.count-pending')).toBeVisible();
  await expect(active.locator('small')).toHaveText('3', {timeout: 8000});
  await expect(page.locator('[data-filter=vendor][data-value=azure] small')).toHaveText('2');
});

test('incident filters narrow the list', async ({page}) => {
  await mockApis(page);
  await page.goto('/status/incidents');
  await page.click('[data-filter=scope][data-value=active]');
  await expect(page.locator('#incidentsTitle')).toContainText('3');
  // On phones provider and region filters sit in a collapsed drawer.
  if (!await page.locator('[data-filter=vendor][data-value=aws]').isVisible()) await page.click('#incidentMoreFilters > summary');
  await page.click('[data-filter=vendor][data-value=aws]');
  await expect(page.locator('#incidentsTitle')).toContainText('2');
  await expect(page).toHaveURL(/scope=active&vendor=aws/);
});

test('open dialogs close when the route changes', async ({page}) => {
  await mockApis(page);
  await page.goto('/#incidents?scope=active');
  await page.locator('#incidentsList button:has-text("分享")').first().click();
  await expect(page.locator('#shareDialog')).toBeVisible();
  await page.evaluate(() => { location.hash = 'tools/dns'; });
  await expect(page.locator('#shareDialog')).toBeHidden();
  await page.fill('#toolTarget', 'example.com');
  await expect(page.locator('#toolTarget')).toHaveValue('example.com');
});

test('keyboard focus stays inside an open modal', async ({page}) => {
  await mockApis(page);
  await page.goto('/#incidents?scope=active');
  await page.locator('#incidentsList button:has-text("分享")').first().click();
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => !document.activeElement || document.activeElement === document.body ||
      Boolean(document.activeElement.closest('#shareDialog')));
    expect(inside).toBe(true);
  }
});

test('long-running incidents are reported separately from acute outages', async ({page}) => {
  await mockApis(page);
  await page.goto('/');
  // Fixture: two AWS regions open since March and a Cloudflare incident open for 16 days - all long-running.
  await expect(page.locator('#activeOutages')).toHaveText('0');
  await expect(page.locator('#chronicOutages')).toBeVisible();
  await expect(page.locator('#chronicOutages')).toContainText('另有 3 起长期事件');
  await expect(page.locator('#map-shape-mea')).toHaveAttribute('data-active', 'false');
  await expect(page.locator('#map-shape-mea')).toHaveAttribute('data-chronic', 'true');
});

test('an unavailable status API is shown as unknown with a working retry', async ({page}) => {
  let fail = true;
  await mockApis(page);
  await page.route('**/api/status', route => fail ? route.fulfill({status: 500, json: {}}) : route.fallback());
  await page.goto('/');
  await expect(page.locator('#sourceBanner')).toBeVisible();
  await expect(page.locator('.active-total')).toHaveAttribute('data-unknown', '');
  await expect(page.locator('#activeOutages')).toHaveText('—');
  fail = false;
  await page.click('#sourceRetry');
  await expect(page.locator('#sourceBanner')).toBeHidden();
  await expect(page.locator('#activeOutages')).toHaveText('0');
});

test('the incident total explains its live and archived parts', async ({page}) => {
  await mockApis(page);
  await page.goto('/status/incidents');
  await expect(page.locator('#eventScope')).toContainText(/官方源当前列出 \d+ 条，另 \d+ 条来自本站 30 天存档/);
  const [live, archived] = (await page.locator('#eventScope').textContent()).match(/\d+/g).map(Number);
  await expect(page.locator('#incidentsTitle')).toContainText(String(live + archived));
});

test('developer and infrastructure services are grouped, and problems surface on the home page', async ({page}) => {
  await mockApis(page);
  await page.goto('/status/services');
  await expect(page.locator('#service-group-dev h2')).toHaveText('代码托管与软件包');
  const npm = page.locator('#ai-provider-npm');
  await expect(npm.locator('.ai-card-header .service-status')).toHaveText('轻微故障');
  await expect(npm.locator('.ai-notice:not(.probe-alert)')).toHaveText('Elevated publish latency');
  await expect(page.locator('#ai-provider-docker .ai-card-header .service-status')).toHaveText('正常');
  await expect(page.locator('.services-summary')).toContainText('npm');
  // AI services stay on the AI page.
  await expect(page.locator('#servicesGrid #ai-provider-openai')).toHaveCount(0);

  await page.goto('/');
  const issues = page.locator('#cloudInfraList a.ai-component:not(.upstream-home)');
  await expect(issues).toHaveCount(1);
  await expect(issues).toContainText('npm');
  await expect(page.locator('#cloudInfraList .services-rest')).toBeVisible();
});

test('old AI-page links to non-AI services open the services page', async ({page}) => {
  await mockApis(page);
  await page.goto('/#ai?provider=github');
  await expect(page).toHaveURL(/#services\?provider=github$/);
  await expect(page.locator('#servicesView')).toBeVisible();
  await expect(page.locator('#ai-provider-github')).toBeVisible();
});

test('independent probes show on cards, flag what officials confirm, and cover probe-only providers', async ({page}) => {
  await mockApis(page);
  await page.goto('/status/services');
  const npm = page.locator('#ai-provider-npm');
  await expect(npm.locator('.probe-alert')).toHaveText('官方已通报，独立探测也确认无法访问。');
  await expect(npm.locator('.probe-line:not(.reach-line) .service-status')).toHaveText('不可达');
  await expect(npm.locator('.probe-detail')).toContainText('连续 3 次失败：HTTP 503');
  await expect(page.locator('#ai-provider-docker .probe-line:not(.reach-line) .probe-detail')).toHaveText('响应 87 ms · 近 20 次 100% 可达');
  const oracle = page.locator('#service-group-probe #ai-provider-oracle');
  await expect(oracle.locator('h3')).toHaveText('Oracle Cloud (OCI)');
  await expect(oracle.locator('.ai-card-header .service-status')).toHaveText('可达');
  await expect(page.locator('#ai-provider-huawei h3')).toHaveText('华为云');
  await expect(page.locator('#ai-provider-huawei .probe-detail')).toContainText('最近一次失败：超时');
  // A single failed probe is not an outage yet.
  await expect(page.locator('.services-summary')).not.toContainText('华为云');
});

test('reachability by region shows a host-by-region matrix, card summaries and regional refusals', async ({page}) => {
  await mockApis(page);
  await page.goto('/status/services?group=reach');
  const table = page.locator('#service-group-reach .reach-table');
  await expect(table.locator('thead th')).toHaveText(['地址', '北美', '南美', '欧洲', '中东与非洲', '亚洲', '大洋洲', '中国大陆']);
  await expect(table.locator('tbody tr')).toHaveCount(11);
  const docker = table.locator('tbody tr').filter({hasText: 'registry-1.docker.io'});
  await expect(docker.locator('td[data-state=blocked]')).toHaveCount(1);
  await expect(docker.locator('td').last()).toHaveAttribute('aria-label', '中国大陆: 无法访问');
  await expect(docker.locator('td[data-state=reachable]')).toHaveCount(6);
  await expect(table.locator('tbody tr').filter({hasText: 'pypi.org'}).locator('td[data-state=waiting]')).toHaveCount(7);
  await expect(page.locator('#ai-provider-docker .reach-line .service-status')).toHaveText('部分地区受限');
  await expect(page.locator('#ai-provider-docker .reach-line .probe-detail')).toHaveText('中国大陆无法访问');
  await expect(page.locator('#ai-provider-github .reach-line .probe-detail')).toHaveText('7 个地区全部可达');
  await page.goto('/status/ai');
  await expect(page.locator('#ai-provider-anthropic .reach-line .probe-detail')).toHaveText('中国大陆返回 HTTP 403，可能受地区限制');
  // Links to the section this replaced still land on it.
  await page.goto('/#services?group=china');
  await expect(page.locator('#service-group-reach')).toBeInViewport();
});

test('the status menu and search cover every service group and service', async ({page}) => {
  await mockApis(page);
  await page.goto('/');
  // Phones have no mega menu; search covers the same entries there.
  const opener = page.locator('button[data-menu="status"]');
  if (await opener.isVisible()) {
    await opener.click();
    const menu = page.locator('#megaMenu');
    await expect(menu.getByRole('link', {name: '代码托管与软件包'})).toHaveAttribute('href', '#services?group=dev');
    await expect(menu.getByRole('link', {name: '仅独立探测'})).toBeVisible();
    await page.keyboard.press('Escape');
  }
  await page.keyboard.press('Control+k');
  await page.fill('#paletteQuery', '华为');
  await expect(page.locator('#paletteResults .palette-option').first()).toHaveAttribute('href', '#services?provider=huawei');
});

test('the services page can show just the followed services', async ({page}) => {
  await mockApis(page);
  await page.goto('/status/services');
  await page.locator('#ai-provider-npm .ai-follow').click();
  await page.locator('.services-filter button').nth(1).click();
  await expect(page).toHaveURL(/mine=1/);
  await expect(page.locator('#servicesGrid .ai-card')).toHaveCount(1);
  await expect(page.locator('#servicesGrid #ai-provider-npm')).toBeVisible();
  await page.locator('.services-filter button').first().click();
  await expect(page.locator('#service-group-reach')).toBeVisible();
});

test('possible upstream links show on the services page, on cards and on the home page', async ({page}) => {
  await mockApis(page);
  await page.goto('/status/services');
  const panel = page.locator('#servicesSummary .upstream-panel');
  await expect(panel.locator('.upstream-incident')).toContainText('AWS · me-central-1');
  await expect(panel.locator('.upstream-incident')).toHaveAttribute('href', /^\/incidents\/aws\//);
  await expect(panel.locator('.upstream-services li')).toHaveText(['MongoDB Atlas通报中点名该厂商或区域', 'Oracle Cloud (OCI)同时段独立探测开始失败']);
  await expect(page.locator('#ai-provider-mongodb .upstream-line')).toContainText('可能相关：AWS · me-central-1');
  await expect(page.locator('#ai-provider-slack .upstream-line')).toContainText('通报中提到 Microsoft Azure');
  // The AI page shows only links that involve AI services.
  await page.goto('/status/ai');
  await expect(page.locator('#aiUpstream .upstream-panel')).toHaveCount(0);
  await page.goto('/');
  await expect(page.locator('#cloudInfraList .upstream-home')).toHaveText('可能的上游关联：AWS ← MongoDB Atlas, Oracle Cloud (OCI)');
});
