import {readFileSync} from 'node:fs';
import {expect, test} from '@playwright/test';
import {fixtureTime, mockApis} from './helpers.js';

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

test('the incident search reads the notices, not only their titles', async ({page}) => {
  await mockApis(page);
  await page.goto('/status/incidents');
  await expect(page.locator('#incidentsList details').first()).toBeVisible();
  // AWS titles this notice "Region Availability" and lists me-south-1; only its text says Bahrain.
  await page.fill('#incidentQuery', 'bahrain');
  await expect(page.locator('#incidentsList details')).toHaveCount(1);
  await expect(page.locator('#incidentsList details')).toContainText('me-south-1');
  await expect(page.locator('#incidentsList .incident-card-excerpt')).toContainText('Bahrain');
});

test.describe('a link to an incident whose official list arrives after the archive', () => {
  // The archive has this one far down among November's incidents; the official list moves it up to the ongoing ones.
  const open = async page => {
    await mockApis(page, {'/api/status': {delay: 2500}});
    await page.goto('/incidents/cloudflare/0ocqieaifg7h');
    const card = page.locator('.incident-item[data-event-id="cloudflare:0ocqieaifg7h"]');
    await expect(card.locator('details')).toHaveAttribute('open', '');
    await expect(card).not.toHaveAttribute('data-chronic', 'true');
    return {card, top: () => card.evaluate(element => Math.round(element.getBoundingClientRect().top))};
  };

  test('stays at the incident, and leaves the page alone once both are in', async ({page}) => {
    const {card, top} = await open(page);
    await expect(card).toHaveAttribute('data-chronic', 'true');
    await expect.poll(top).toBeLessThan(200);
    expect(await top()).toBeGreaterThan(0);
    // A scrollbar, or a tap on the phone's status bar, scrolls without an event that says it was the reader.
    await page.evaluate(() => window.scrollBy(0, 600));
    const position = await page.evaluate(() => scrollY);
    const before = await card.elementHandle();
    await page.evaluate(() => {
      document.documentElement.lang = 'en';
      document.dispatchEvent(new Event('isup-settings'));
    });
    await expect.poll(() => before.evaluate(element => element.isConnected)).toBe(false);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => scrollY)).toBe(position);
  });

  test('does not pull back a reader who has scrolled on meanwhile', async ({page}) => {
    const {card, top} = await open(page);
    await expect.poll(top).toBeLessThan(200);
    await card.locator('summary').hover();
    await page.mouse.wheel(0, 600);
    await expect.poll(top).toBeLessThan(0);
    await expect(card).toHaveAttribute('data-chronic', 'true');
    await page.waitForTimeout(200);
    expect(await top()).toBeLessThan(0);
  });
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

test('the services directory lists problems first, and the home page counts them', async ({page}) => {
  await mockApis(page);
  await page.goto('/status/services');
  await expect(page.locator('#servicesTitle')).toHaveText('服务状态');
  const rows = page.locator('#servicesGrid .dir-row');
  await expect(rows.first()).toHaveAttribute('id', 'service-row-npm');
  await expect(rows.nth(1)).toHaveAttribute('id', 'service-row-anthropic');
  await expect(page.locator('#servicesGrid .dir-row[data-issue]')).toHaveCount(3);
  await expect(page.locator('#service-row-npm .dir-official .service-status')).toHaveText('轻微故障');
  await expect(page.locator('#service-row-npm .dir-probe')).toContainText('不可达');
  // Sources that only publish incidents say that none is public, not that the service works.
  await expect(page.locator('#service-row-hetzner .dir-official .service-status')).toHaveText('无公开事件');
  await expect(page.locator('#service-row-hetzner .dir-official .service-status')).toHaveClass(/operational/);
  await expect(page.locator('#service-row-hetzner .dir-official .service-status')).toHaveAttribute('title', /只公开事件/);
  await expect(rows).toHaveCount(24);
  await page.getByRole('button', {name: '显示全部 98 项'}).click();
  await expect(rows).toHaveCount(98);
  await expect(page.locator('.services-summary')).toContainText('98 项服务中有 3 项正在通报问题');

  await page.goto('/');
  await expect(page.locator('#cloudServiceList a.ai-component:not(.upstream-home)')).toHaveCount(3);
  await expect(page.locator('#serviceOutages')).toHaveText('另有 3 项服务报告问题 →');
  await expect(page.locator('#serviceOutages')).toHaveAttribute('href', '/status/services?problems=1');
});

test('the overview asks for votes only while there is a provider to vote for', async ({page}) => {
  const asked = [], loaded = new Set();
  page.on('request', request => {
    if (request.url().endsWith('/api/provider-votes')) asked.push(request.method());
    loaded.add(new URL(request.url()).pathname);
  });
  await mockApis(page, {'/api/provider-votes': {json: {totals: {example: 3}, selected: [], session: false}}});
  await page.goto('/');
  await expect.poll(() => loaded.has('/provider-votes.js')).toBe(true);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('.cloud-candidates')).toBeHidden();
  const [sources, row] = await Promise.all(['.cloud-sources', '.cloud-footer-row'].map(selector => page.locator(selector).boundingBox()));
  expect(Math.round(sources.width)).toBe(Math.round(row.width));
  expect(asked).toEqual([]);
  // With a provider on the list the card is back, and a vote is sent.
  await page.route('**/provider-candidates.js', route => route.fulfill({contentType: 'text/javascript',
    body: "export const candidates={example:{name:'Example Cloud',url:'https://example.com/'}};export const voterFormat=/^[a-f0-9]{32}$/;"}));
  await page.reload();
  const card = page.locator('#cloudCandidates article');
  await expect(card).toContainText('Example Cloud');
  await expect(card).toContainText('3 票');
  await card.getByRole('button').click();
  await expect.poll(() => asked).toEqual(['GET', 'POST']);
});

test('the directory filters by category, problems and search, and deep links open a service', async ({page}) => {
  await mockApis(page);
  await page.goto('/status/services');
  await page.locator('.dir-chip', {hasText: '代码托管与软件包'}).click();
  await expect(page).toHaveURL(/category=dev/);
  await expect(page.locator('#servicesTitle')).toHaveText('代码托管与软件包');
  await expect(page.locator('#servicesGrid .dir-row')).toHaveCount(6);
  await page.locator('.dir-chip', {hasText: '代码托管与软件包'}).click();
  await page.fill('#directorySearch', 'docker.io');
  await expect(page.locator('#servicesGrid .dir-row')).toHaveCount(1);
  await expect(page.locator('#directorySearch')).toBeFocused();
  await page.fill('#directorySearch', '');
  await page.locator('.dir-chip', {hasText: '仅看异常'}).click();
  await expect(page.locator('#servicesGrid .dir-row')).toHaveCount(3);

  await page.goto('/status/ai');
  await expect(page.locator('#servicesTitle')).toHaveText('AI 与模型');
  await expect(page.locator('#servicesGrid .dir-row')).toHaveCount(11);

  await page.goto('/#services?provider=docker');
  await expect(page.locator('#ai-provider-docker')).toBeVisible();
  await expect(page.locator('#service-row-docker .dir-toggle')).toHaveAttribute('aria-expanded', 'true');
  // Older AI-page links open the same directory.
  await page.goto('/#ai?provider=github');
  await expect(page.locator('#servicesView')).toBeVisible();
  await expect(page.locator('#ai-provider-github')).toBeVisible();
});

test('opening a row shows its probes, reachability and upstream links', async ({page}) => {
  await mockApis(page);
  await page.goto('/status/services?problems=1');
  await page.locator('#service-row-npm .dir-toggle').click();
  const npm = page.locator('#ai-provider-npm');
  await expect(npm.locator('.probe-alert')).toHaveText('官方已通报，独立探测也确认无法访问。');
  await expect(npm.locator('.probe-line:not(.reach-line) .probe-detail')).toContainText('连续 3 次失败：HTTP 503');
  await page.goto('/#services?provider=docker');
  await expect(page.locator('#ai-provider-docker .probe-line:not(.reach-line) .probe-detail')).toHaveText('响应 87 ms · 入口有响应（HTTP 401），未检查具体功能 · 近 20 次 100% 可达');
  await expect(page.locator('#ai-provider-docker .reach-line .probe-detail')).toHaveText('中国大陆无法访问');
  await expect(page.locator('#service-row-docker .dir-reach')).toHaveText('中国大陆受限');
  await page.goto('/#services?provider=huawei');
  await expect(page.locator('#ai-provider-huawei h3')).toHaveText('华为云');
  await expect(page.locator('#ai-provider-huawei .probe-detail')).toContainText('最近一次失败：超时');
  // Huawei Cloud's official status now comes from its cloud feed, not "no official status".
  await expect(page.locator('#service-row-huawei .dir-official')).not.toHaveText('无官方状态');
  await page.goto('/#services?provider=mongodb');
  await expect(page.locator('#ai-provider-mongodb .upstream-line')).toContainText('可能相关：AWS · me-central-1');
  await page.goto('/#services?provider=slack');
  await expect(page.locator('#ai-provider-slack .upstream-line')).toContainText('通报中提到 Microsoft Azure');
  await page.goto('/#services?provider=anthropic');
  await expect(page.locator('#ai-provider-anthropic .reach-line .probe-detail')).toHaveText('中国大陆返回 HTTP 403，可能受地区限制');
});

test('reachability by region shows a host-by-region matrix', async ({page}) => {
  await mockApis(page);
  await page.goto('/status/services?group=reach');
  const table = page.locator('#service-group-reach .reach-table');
  await expect(table.locator('thead th')).toHaveText(['地址', '北美', '南美', '欧洲', '中东与非洲', '亚洲', '大洋洲', '中国大陆']);
  await expect(table.locator('tbody tr')).toHaveCount(11);
  const docker = table.locator('tbody tr').filter({hasText: 'registry-1.docker.io'});
  await expect(docker.locator('td[data-state=blocked]')).toHaveCount(1);
  await expect(docker.locator('td button').last()).toHaveAttribute('aria-label', 'registry-1.docker.io · 中国大陆: 无法访问');
  await expect(docker.locator('td[data-state=reachable]')).toHaveCount(6);
  await expect(table.locator('tbody tr').filter({hasText: 'pypi.org'}).locator('td[data-state=waiting]')).toHaveCount(7);
  // Links to the section this replaced still land on it.
  await page.goto('/#services?group=china');
  await expect(page.locator('#service-group-reach')).toBeInViewport();
});

test('a reachability cell lists the city, network and answer of each of its probes', async ({page}) => {
  const json = JSON.parse(readFileSync(new URL('../fixtures/ai-status.json', import.meta.url), 'utf8'));
  const cell = json.reach.find(entry => entry.host === 'registry-1.docker.io').regions.cn;
  cell.results = [
    {region: 'cn', city: 'Chengdu', country: 'CN', network: 'Hangzhou Alibaba Advertising', ok: false, status: null, ms: 15000, error: 'read ECONNRESET'},
    {region: 'cn', city: 'Guangzhou', country: 'CN', network: 'Shenzhen Tencent', ok: false, status: 200, ms: 90, certificate: 'ERR_TLS_CERT_ALTNAME_INVALID'},
  ];
  const views = [];
  page.on('request', request => { if (request.url().includes('/api/ai-status')) views.push(new URL(request.url()).search); });
  await mockApis(page, {'/api/ai-status': {json}});
  await page.goto('/status/services?group=reach&lang=en');
  const button = page.locator('#service-group-reach [data-cell="docker:cn"]');
  const detail = page.locator('#reachDetail');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(views).toEqual(['?view=summary']);
  await button.click();
  // The probes come with the full payload, loaded now rather than with the next refresh.
  await expect(detail.locator('li')).toHaveText([/^Chengdu · China Hangzhou Alibaba Advertising\s*read ECONNRESET$/,
    /^Guangzhou · China Shenzhen Tencent\s*HTTP 200 · Certificate: issued for another name · 90 ms$/]);
  await expect(detail).toContainText('Mainland China → registry-1.docker.io');
  await expect(detail).toBeInViewport();
  expect(views).toEqual(['?view=summary', '']);
  // The next refresh rebuilds the table around the reader.
  await page.clock.runFor(61000);
  await expect.poll(() => views.length).toBe(3);
  await expect(button).toBeFocused();
  await expect(detail).toBeInViewport();
  await page.locator('#service-group-reach [data-cell="github:na"]').click();
  await expect(detail).toContainText('North America → github.com');
  await page.keyboard.press('Enter');
  await expect(detail).toHaveCount(0);
});

test('a reachability cell says so when the details of its probes cannot be loaded', async ({page}) => {
  await mockApis(page);
  await page.route(url => url.pathname === '/api/ai-status' && !url.search, route => route.fulfill({status: 503, json: {}}));
  await page.goto('/status/services?group=reach&lang=en');
  await page.locator('#service-group-reach [data-cell="docker:cn"]').click();
  await expect(page.locator('#reachDetail')).toContainText('0 of 2 probes reached it');
  await expect(page.locator('#reachDetail p')).toHaveText('Details are temporarily unavailable. Try again.');
});

test('the status menu and search cover every service group and service', async ({page}) => {
  await mockApis(page);
  await page.goto('/');
  // Phones have no mega menu; search covers the same entries there.
  const opener = page.locator('button[data-menu="status"]');
  if (await opener.isVisible()) {
    await opener.click();
    const menu = page.locator('#megaMenu');
    await expect(menu.getByRole('link', {name: '代码托管与软件包'})).toHaveAttribute('href', '/status/services?category=dev');
    await expect(menu.getByRole('link', {name: '仅独立探测'})).toHaveAttribute('href', '/status/services?category=probe');
    await page.keyboard.press('Escape');
  }
  await expect(page.locator('#activeOutages')).not.toHaveText('—');
  await page.keyboard.press('Control+k');
  await page.fill('#paletteQuery', '华为');
  // Huawei Cloud is both a cloud provider (its incidents) and a service (its status card).
  await expect(page.locator('#paletteResults .palette-option[href="/status/incidents?vendor=huawei"]')).toBeVisible();
  await expect(page.locator('#paletteResults .palette-option[href="/status/services?provider=huawei"]')).toBeVisible();
});

test('the directory can show just the followed services', async ({page}) => {
  await mockApis(page);
  await page.goto('/status/services');
  await page.locator('#service-row-npm .dir-follow').click();
  await page.locator('.dir-chip', {hasText: '我关注的（1）'}).click();
  await expect(page).toHaveURL(/mine=1/);
  await expect(page.locator('#servicesGrid .dir-row')).toHaveCount(1);
  await expect(page.locator('#service-row-npm')).toBeVisible();
  await page.locator('.dir-chip', {hasText: '我关注的（1）'}).click();
  await expect(page.locator('#service-group-reach')).toBeVisible();
});

test('possible upstream links fold into one line and show on the home page', async ({page}) => {
  await mockApis(page);
  await page.goto('/status/services');
  const fold = page.locator('#servicesSummary .upstream-fold');
  await expect(fold.locator('summary')).toHaveText('可能的上游关联（1）');
  // A link whose problem began within a day starts open.
  await expect(fold.locator('.upstream-incident')).toContainText('AWS · me-central-1');
  await expect(fold.locator('.upstream-incident')).toHaveAttribute('href', /^\/incidents\/aws\//);
  await expect(fold.locator('.upstream-services li')).toHaveText(['MongoDB Atlas通报中点名该厂商或区域', 'Oracle Cloud (OCI)同时段独立探测开始失败']);
  await page.goto('/');
  await expect(page.locator('#cloudServiceList .upstream-home')).toHaveText('可能的上游关联：AWS ← MongoDB Atlas, Oracle Cloud (OCI)');
});

test('a broken service stays broken while its status feed is late, and says when that was read', async ({page}) => {
  const json = JSON.parse(readFileSync(new URL('../fixtures/ai-status.json', import.meta.url), 'utf8'));
  const readAt = new Date(fixtureTime.getTime() - 40 * 60000).toISOString();
  Object.assign(json.services.find(service => service.id === 'openai'), {state: 'critical', availability: 'stale', fetchedAt: readAt});
  Object.assign(json.services.find(service => service.id === 'github'), {state: 'none', availability: 'stale', fetchedAt: readAt});
  await mockApis(page, {'/api/ai-status': {json}});
  await page.addInitScript(() => localStorage.setItem('isup-watch', '["ai:openai","ai:github"]'));
  await page.goto('/status/services');
  const broken = page.locator('#service-row-openai .dir-official');
  await expect(broken.locator('.service-status')).toHaveText('严重故障');
  await expect(broken.locator('.service-status')).toHaveClass(/degraded/);
  await expect(broken).toContainText(/截至 .*\d\d:\d\d/);
  await expect(page.locator('.dir-row').first()).toHaveAttribute('id', 'service-row-openai');
  // An old "operational" is shown with its time too, but no longer in green.
  await page.fill('#directorySearch', 'github');
  const quiet = page.locator('#service-row-github .dir-official');
  await expect(quiet.locator('.service-status')).toHaveClass(/unknown/);
  await expect(quiet).toContainText(/正常.*截至/);
  await page.goto('/');
  await expect(page.locator('#cloudServiceList a', {hasText: 'OpenAI'})).toContainText(/严重故障.*截至/);
  await page.goto('/watch');
  await expect(page.locator('#watchList li', {hasText: 'OpenAI'}).locator('.service-status')).toHaveClass(/degraded/);
  await expect(page.locator('#watchList li', {hasText: 'OpenAI'})).toContainText('截至');
});

test('the list loads the status summary and fetches details only when a service is opened', async ({page}) => {
  const requests = [];
  page.on('request', request => { if (request.url().includes('/api/ai-status')) requests.push(new URL(request.url()).search); });
  await mockApis(page);
  await page.goto('/status/services');
  await expect(page.locator('#service-row-npm')).toBeVisible();
  expect(requests).toEqual(['?view=summary']);
  await page.locator('#service-row-npm .dir-toggle').click();
  await expect(page.locator('#ai-provider-npm .ai-component').first()).toBeVisible();
  expect(requests).toEqual(['?view=summary', '']);
});

test('a region page narrows to a sub-region, and search finds sub-regions', async ({page}) => {
  await page.goto('/status/region/asia/cn');
  await expect(page.locator('#regionTitle')).toHaveText('中国大陆');
  const parts = page.locator('#regionSubTabs');
  await expect(parts).toBeVisible();
  await expect(parts.locator('[aria-current="page"]')).toHaveText('中国大陆');
  await expect(page.locator('#regionFollow')).toBeHidden();
  // Only mainland places are listed; Hong Kong and Tokyo belong to East Asia.
  const places = page.locator('#regionLocations');
  await expect(places).not.toContainText('Hong Kong');
  await expect(places).not.toContainText('Tokyo');
  await parts.getByRole('link', {name: '东亚'}).click();
  await expect(page.locator('#regionTitle')).toHaveText('东亚');
  await expect(places).not.toContainText('Beijing');
  await parts.getByRole('link', {name: '整个区域'}).click();
  await expect(page.locator('#regionTitle')).toHaveText('亚洲');
  await expect(page.locator('#regionFollow')).toBeVisible();
  // A region without sub-regions shows no second row.
  await page.goto('/status/region/eu');
  await expect(page.locator('#regionTitle')).toHaveText('欧洲');
  await expect(page.locator('#regionSubTabs')).toBeHidden();
  await page.keyboard.press('Control+k');
  await page.fill('#paletteQuery', '东京');
  await expect(page.locator('#paletteResults .palette-option', {hasText: '东亚'}).first()).toBeVisible();
  await page.fill('#paletteQuery', 'ap-south-1');
  await expect(page.locator('#paletteResults .palette-option', {hasText: '南亚'}).first()).toBeVisible();
});

test('a sub-region says how many of its region\'s incidents name no more specific place', async ({page}) => {
  const event = (id, locations, regions = ['asia']) => ({id: 'gcp:' + id, provider: 'gcp', title: 'Issue ' + id,
    startedAt: '2026-11-20T06:00:00.000Z', updatedAt: '2026-11-20T08:00:00.000Z', endedAt: '2026-11-20T08:00:00.000Z',
    active: false, kind: 'incident', dateOnly: false, regions, global: false, unspecified: false, locations, services: []});
  const json = {region: 'asia', providers: [{id: 'gcp', coverageStart: 0, sampledAt: Date.parse('2026-11-26T05:29:00Z'),
    events: [event('tokyo', ['asia-northeast1']), event('vague', ['Asia Pacific'])]}]};
  await mockApis(page, {'/api/region-history': {json}});
  await page.goto('/status/region/asia/eastasia?lang=en');
  await expect(page.locator('#regionTitle')).toHaveText('East Asia');
  await expect(page.locator('#regionLocations')).toContainText('asia-northeast1');
  await expect(page.locator('#regionHistoryNote')).toContainText('1 more incident in Asia in the last 30 days names no more specific place');
});

test('a region\'s figures agree with its table, with the overview and with the incident list', async ({page}) => {
  // Two incidents open for months and last updated long ago, one that ended this week, one that ended before it.
  const event = (id, startedAt, endedAt) => ({id: 'aws:' + id, provider: 'aws', title: 'Issue ' + id, startedAt, endedAt, updatedAt: endedAt || startedAt,
    active: !endedAt, kind: 'incident', dateOnly: false, regions: ['mea'], subregions: ['me'], global: false, unspecified: false, locations: ['me-central-1'], services: [], summary: ''});
  const status = JSON.parse(readFileSync(new URL('../fixtures/status.json', import.meta.url), 'utf8'));
  for (const provider of status.providers) provider.incidents = provider.id !== 'aws' ? [] : [event('one', '2026-03-01T00:00:00.000Z'), event('two', '2026-03-02T00:00:00.000Z'),
    event('week', '2026-11-22T00:00:00.000Z', '2026-11-23T00:00:00.000Z'), event('month', '2026-11-10T00:00:00.000Z', '2026-11-11T00:00:00.000Z')];
  const sampledAt = fixtureTime.getTime();
  const archive = {region: 'mea', providers: status.providers.map(({id}) => ({id, coverageStart: Date.parse('2026-11-12T08:00:00Z'), sampledAt, events: []}))};
  await mockApis(page, {'/api/status': {json: status}, '/api/region-history': {json: archive}});
  await page.goto('/status/region/mea?lang=en');
  await expect(page.locator('#regionMetrics > div')).toHaveText([/^0Ongoing/, '3Last 7 days', '4Last 30 days', /^0\/\d+Providers with ongoing incidentsPlus 1 with a long-running incident$/]);
  const cells = page.locator('#regionTrendTable tbody tr');
  const counts = await cells.locator('td:last-child').evaluateAll(all => all.map(cell => Number(cell.lastChild.textContent)));
  expect(counts.reduce((sum, value) => sum + value, 0)).toBe(4);
  // The estimate names its first possible day; a provider with incidents open for months gets none.
  await expect(cells.filter({has: page.locator('[data-vendor=azure]')}).locator('td').nth(2)).toContainText(/from Dec 1[12]/);
  await expect(cells.filter({has: page.locator('[data-vendor=aws]')}).locator('td').nth(2)).toContainText('—');
  await expect(page.locator('#regionHistoryNote')).toContainText('No estimate (—) where an incident lasted more than 14 days');
  await page.goto('/?lang=en');
  await expect(page.locator('#cloudRegionList a[href$="/region/mea"]')).toContainText('7 days 3 · 30 days 4');
  await page.goto('/status/incidents?region=mea&scope=week&lang=en');
  await expect(page.locator('#incidentsTitle')).toContainText('3');
});

test('a service check page lays out each source with where it was observed, without a verdict', async ({page}) => {
  await mockApis(page);
  await page.goto('/check/claude');
  const panel = page.locator('#serviceDiagnosis');
  await expect(panel.locator('h2')).toHaveText('连不上 Claude？各来源分别看到了什么');
  await expect(panel.locator('.diagnosis-note')).toContainText('请分别看待');
  const rows = panel.locator('.diagnosis-row');
  await expect(rows).toHaveCount(4);
  await expect(rows.locator('.diagnosis-place')).toHaveText([
    '服务商自报 · status.claude.com', '来自某个 Cloudflare 机房 · api.anthropic.com',
    '最多七个地区的 Globalping 探针 · api.anthropic.com', '来自本设备，经过它当前的网络、代理或 VPN']);
  await expect(panel.locator('[data-row=official] .diagnosis-time')).toContainText('观测于');
  // The fixture has no edge probe for Anthropic: the row says so instead of showing a placeholder.
  await expect(panel.locator('[data-row=edge] .diagnosis-reading')).toHaveText('无数据');
  // Every mainland answer was HTTP 403: a likely regional restriction, not "unreachable".
  const reach = panel.locator('[data-row=reach]');
  await expect(reach).toContainText('中国大陆返回 HTTP 403，可能受地区限制');
  await expect(reach).toContainText('中国大陆 · 2 个探针都有响应，均为 HTTP 403');
  await expect(panel.locator('[data-row=browser] .service-status')).toHaveText('尚未检测');
});

test('the evidence panel says loading, not "no data", until the status API answers', async ({page}) => {
  await mockApis(page, {'/api/ai-status': {delay: 1500}});
  await page.goto('/check/claude');
  const edge = page.locator('#serviceDiagnosis [data-row=edge] .diagnosis-reading');
  await expect(edge).toHaveText('读取中…');
  await expect(edge).toHaveText('无数据');
});

test('an archived incident its provider dropped without closing it is called delisted, not still open', async ({page}) => {
  const event = {id: 'azure:gone', provider: 'azure', title: 'Active - Azure DNS', startedAt: '2026-11-20T10:00:00.000Z', updatedAt: '2026-11-20T11:00:00.000Z',
    active: true, kind: 'incident', dateOnly: false, regions: ['eu'], subregions: [], global: false, unspecified: false, locations: ['West Europe'],
    services: [], summary: '', url: 'https://azure.status.microsoft/', archivedSeenAt: Date.parse('2026-11-20T12:00:00Z')};
  const history = {region: 'all', providers: [{id: 'azure', coverageStart: 1, sampledAt: fixtureTime.getTime(), events: [event]}]};
  await mockApis(page, {'/api/region-history': {json: history}});
  await page.goto('/status/incidents?vendor=azure&scope=');
  const card = page.locator('.incident-item[data-event-id="azure:gone"]');
  await expect(card.locator('.incident-card-top')).toContainText('厂商已不再列出');
  await card.locator('summary').click();
  await expect(card.locator('.event-timeline li').last()).toContainText('最后一次在列表中');
});

test('a sub-region page keeps to its own place: maintenance, links and the incident list', async ({page}) => {
  await mockApis(page);
  await page.goto('/status/region/asia');
  await expect(page.locator('#regionMaintList')).toContainText('JAI');
  await page.goto('/status/region/asia/cn');
  await expect(page.locator('#regionMaintList')).toContainText('ApsaraMQ');
  await expect(page.locator('#regionMaintList')).not.toContainText('JAI');
  await expect(page.locator('#regionMaintLink')).toHaveAttribute('href', '/status/maintenance?region=cn');
  await expect(page.locator('#regionTrendTable [data-vendor=aws]')).toHaveAttribute('href', '/status/incidents?vendor=aws&region=cn');
  await page.click('#regionEvents');
  await expect(page).toHaveURL(/\/status\/incidents\?region=cn$/);
  await expect(page.locator('#eventScope')).toContainText('中国大陆');
  await expect(page.locator('#eventScope')).not.toContainText('全球');
  await expect(page.locator('[data-filter=region][data-value=cn]')).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/status/maintenance?region=cn');
  await expect(page.locator('#maintListTitle')).toContainText('中国大陆');
  await expect(page.locator('#maintList')).not.toContainText('JAI');
});

test('long-running incidents are amber on the region page, the followed list and the overview\'s recent events', async ({page}) => {
  // Both AWS incidents have been open since March; an update today puts them among the most recent events.
  const json = JSON.parse(readFileSync(new URL('../fixtures/status.json', import.meta.url), 'utf8'));
  for (const event of json.providers.find(provider => provider.id === 'aws').incidents) if (event.active) event.updatedAt = '2026-11-26T05:00:00.000Z';
  await mockApis(page, {'/api/status': {json}});
  await page.addInitScript(() => localStorage.setItem('isup-watch', '["aws"]'));
  await page.goto('/status/region/mea');
  const aws = page.locator('#regionTrendTable tr', {has: page.locator('[data-vendor=aws]')}).locator('.service-status');
  await expect(aws).toHaveText('2 起长期事件');
  await expect(aws).toHaveClass(/long-running/);
  await expect(page.locator('#regionMetrics > div').first()).toHaveText('0正在进行另有 2 起长期事件');
  // No current outage, so no affected provider either: the one with old incidents is counted apart, like the incidents.
  await expect(page.locator('#regionMetrics > div').last()).toHaveText(/^0\/\d+有故障的厂商另有 1 家有长期事件$/);
  await page.goto('/watch');
  await expect(page.locator('#watchList .service-status')).toHaveText('2 起长期事件');
  await expect(page.locator('#watchList .service-status')).toHaveClass(/long-running/);
  await page.goto('/');
  const recent = page.locator('#recentEvents .service-status', {hasText: '长期事件'});
  await expect(recent).toHaveCount(2);
  for (const pill of await recent.all()) await expect(pill).toHaveClass(/long-running/);
});

test('a minor problem is amber in the services directory', async ({page}) => {
  await mockApis(page);
  await page.goto('/status/services?problems=1');
  await expect(page.locator('#service-row-anthropic .dir-official .service-status')).toHaveClass(/minor/);
  await expect(page.locator('#service-row-anthropic')).toHaveAttribute('data-issue', 'minor');
  // Its probe fails too, so this row is an outage.
  await expect(page.locator('#service-row-npm')).toHaveAttribute('data-issue', 'outage');
});
