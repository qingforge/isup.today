import {expect, test} from '@playwright/test';
import {mockApis} from './helpers.js';

test('unknown paths return 404 with the not-found view', async ({page}) => {
  const response = await page.goto('/does/not/exist');
  expect(response.status()).toBe(404);
  await expect(page.locator('#notfoundView')).toBeVisible();
  await expect(page.locator('#cloudView')).toBeHidden();
});

test('unknown hash routes show the not-found view', async ({page}) => {
  await page.goto('/#nonsense-route');
  await expect(page.locator('#notfoundView')).toBeVisible();
});

test('a shared result opens from its link', async ({page, request}) => {
  const created = await request.post('/api/shares', {data: {kind: 'egress', service: 'claude', checked: 3, total: 3, masked: true,
    exits: [{ip: '203.0.113.9', asn: 'AS64500', country: 'DE', hosts: 3}]}});
  expect(created.status(), await created.text()).toBe(201);
  const {path} = await created.json();
  const response = await page.goto(path + '?lang=en');
  expect(response.status()).toBe(200);
  await expect(page.locator('#sharedView')).toBeVisible();
  await expect(page.locator('#sharedContent')).toContainText('AS64500');
});

test('unknown API paths return JSON 404', async ({request}) => {
  const response = await request.get('/api/nonexistent');
  expect(response.status()).toBe(404);
  expect(await response.json()).toEqual({error: 'notFound'});
});

test('legacy incident permalinks redirect once to a colon-free URL', async ({page}) => {
  const response = await page.goto('/incidents/cloudflare%3Aabc');
  expect(response.status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe('/incidents/cloudflare/abc');
  await expect(page.locator('#incidentsView')).toBeVisible();
});

test('routes get their own server-rendered title, canonical and Open Graph tags', async ({request}) => {
  // English is the default.
  const html = await (await request.get('/status/ai', {headers: {'Accept-Language': 'en-US'}})).text();
  expect(html).toContain('<html lang="en"');
  expect(html).toContain('<title>AI service status · isup.today</title>');
  expect(html).toContain('<link rel="canonical" href="https://isup.today/status/ai">');
  expect(html).toContain('property="og:title"');
  // Chinese for ?lang=zh or a browser that prefers Chinese.
  for (const [path, headers] of [['/status/ai?lang=zh', {}], ['/status/ai', {'Accept-Language': 'zh-CN,zh;q=0.9'}]]) {
    const zh = await (await request.get(path, {headers})).text();
    expect(zh).toContain('<html lang="zh-CN"');
    expect(zh).toContain('<title>AI 服务官方状态 · isup.today</title>');
    expect(zh).toContain('<link rel="canonical" href="https://isup.today/status/ai?lang=zh">');
  }
});

test('the shell is written in the language it is served in, before any script runs', async ({request, browser}) => {
  for (const [lang, label] of [['en', 'Network tools'], ['es', 'Herramientas de red'], ['zh', '网络工具']]) {
    const html = await (await request.get('/?lang=' + lang)).text();
    expect(html).toContain(`data-copy="tools">${label}<`);
    if (lang !== 'zh') expect(html).not.toMatch(/\p{Script=Han}/u);
  }
  // Without JavaScript the page still reads in the visitor's language.
  const context = await browser.newContext({javaScriptEnabled: false, locale: 'es-ES', extraHTTPHeaders: {'Accept-Language': 'es-ES,es;q=0.9'}});
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.locator('#watchLink')).toHaveAttribute('aria-label', /Seguimiento/);
  await context.close();
});

test('robots.txt and sitemap.xml are real files', async ({request}) => {
  const robots = await request.get('/robots.txt');
  expect(robots.headers()['content-type']).toContain('text/plain');
  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.headers()['content-type']).toContain('xml');
});

test('moving between pages changes the path, the title and the canonical address together', async ({page}) => {
  await mockApis(page);
  await page.goto('/check?lang=en');
  const loads = [];
  page.on('request', request => { if (request.isNavigationRequest()) loads.push(request.url()); });
  await page.locator('#subNav a[href="/check/split/major"]').click();
  await expect(page).toHaveURL(/\/check\/split\/major\?lang=en$/);
  await expect(page).toHaveTitle(/^Global egress for major services/);
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', /\/check\/split\/major$/);
  await expect(page.locator('link[hreflang="zh-CN"]')).toHaveAttribute('href', /\/check\/split\/major\?lang=zh$/);
  await expect(page.locator('#splitView')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/check\?lang=en$/);
  await expect(page.locator('#networkView')).toBeVisible();
  expect(loads).toEqual([]);
});

test('an address typed into a tool stays in the browser, also after a reload', async ({page}) => {
  await mockApis(page);
  const pages = [];
  page.on('request', request => { if (request.isNavigationRequest()) pages.push(request.url()); });
  await page.goto('/tools/cidr');
  await page.locator('#cidrTarget').fill('198.51.100.0/24');
  await page.locator('#cidrTarget').press('Enter');
  await expect(page).toHaveURL(/\/tools\/cidr#target=198\.51\.100\.0%2F24$/);
  await page.reload();
  await expect(page.locator('#cidrTarget')).toHaveValue('198.51.100.0/24');
  expect(pages.filter(url => new URL(url).search.includes('198.51'))).toEqual([]);
  // Referrer and server see the path only.
  await expect(page).toHaveTitle(/^子网计算/);
});

test('links from before pages had paths open the same page under its path', async ({page}) => {
  await mockApis(page);
  await page.goto('/#incidents?vendor=aws');
  await expect(page).toHaveURL(/\/status\/incidents\?vendor=aws$/);
  await expect(page.locator('#incidentsView')).toBeVisible();
});

test('a page loads its own modules only, and the next page brings the rest', async ({page}) => {
  await mockApis(page);
  const modules = new Set();
  page.on('request', request => modules.add(new URL(request.url()).pathname));
  await page.goto('/?lang=en');
  await expect(page.locator('#activeOutages')).toBeVisible();
  await expect.poll(() => modules.has('/provider-votes.js')).toBe(true);
  expect([...modules].filter(path => ['/check.js', '/toolbox.js', '/region-detail.js', '/speed.js'].includes(path))).toEqual([]);
  await page.evaluate(() => { window.samePage = true; });
  await page.locator('.site-header a[href^="/tools"]').first().evaluate(link => link.click());
  await expect(page.locator('#toolsView')).toBeVisible();
  await expect.poll(() => modules.has('/toolbox.js')).toBe(true);
  expect(modules.has('/check.js')).toBe(false);
  expect(await page.evaluate(() => window.samePage)).toBe(true);
});

test('a page whose modules no longer match the server reloads once', async ({page}) => {
  await mockApis(page);
  await page.goto('/watch?lang=en');
  await expect(page.locator('#watchView')).toBeVisible();
  let failures = 0;
  await page.route('**/toolbox.js', route => failures++ ? route.continue() : route.fulfill({contentType: 'text/javascript', body: 'import {gone} from "./shell.js";'}));
  await page.locator('.site-header a[href^="/tools"]').first().evaluate(link => link.click());
  await expect.poll(() => failures).toBeGreaterThan(1);
  await expect(page.locator('#toolsView')).toBeVisible();
  await expect(page.locator('#lookupAddress')).toBeVisible();
});

test('what is typed and submitted before a tool has loaded runs once it has, and never reaches the server', async ({page}) => {
  await mockApis(page);
  const pages = [];
  page.on('request', request => { if (request.isNavigationRequest()) pages.push(request.url()); });
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/toolbox.js', async route => { await held; await route.continue(); });
  await page.goto('/tools/ip?lang=en', {waitUntil: 'commit'});
  await page.locator('html:not([data-hydrating])').waitFor({state: 'attached'});
  await page.locator('#lookupAddress').fill('192.168.1.1');
  await page.locator('#lookupAddress').press('Enter');
  await expect(page.locator('#measureStatus')).toHaveText('');
  release();
  await expect(page.locator('#lookupAddress')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#lookupAddress')).toHaveValue('192.168.1.1');
  expect(pages).toHaveLength(1);
});

test('an unknown page inside a section is not found, in the browser as on the server', async ({page}) => {
  await mockApis(page);
  const response = await page.goto('/tools/nothing');
  expect(response.status()).toBe(404);
  await expect(page.locator('#notfoundView')).toBeVisible();
  await expect(page.locator('#toolsView')).toBeHidden();
});

test('a link to an incident nobody knows says so', async ({page}) => {
  await mockApis(page, {'/api/region-history': {status: 404}});
  await page.goto('/incidents/aws/nothing');
  await expect(page.locator('#incidentMissing')).toBeVisible();
  await page.locator('#incidentVendorFilters button').first().click();
  await expect(page.locator('#incidentMissing')).toBeHidden();
});

test.describe('offline', () => {
  test.use({serviceWorkers: 'allow'});
  test('one visit is enough to open the site offline', async ({page, context}) => {
    await page.goto('/about');
    await expect.poll(() => page.evaluate(async () => {
      if (!navigator.serviceWorker.controller) return false;
      const cached = await Promise.all((await caches.keys()).map(async key => (await caches.open(key)).match('/i18n/zh.json')));
      return cached.some(Boolean);
    })).toBe(true);
    await context.setOffline(true);
    await page.goto('/tools/cidr');
    await expect(page.locator('#toolsTitle')).toHaveText('子网计算');
    await context.setOffline(false);
  });
});
