import {expect, test} from '@playwright/test';
import {mockApis} from './helpers.js';

test.beforeEach(async ({page}) => { await mockApis(page); });

test('the outage answer leads the status page and the world map follows it directly', async ({page}) => {
  await page.goto('/');
  await expect(page.locator('#activeOutages')).not.toHaveText('—');
  const answer = await page.locator('.active-box').boundingBox();
  const map = await page.locator('.cloud-geo').boundingBox();
  // The number is on the first screen, phones included.
  const total = await page.locator('#activeOutages').boundingBox();
  expect(total.y + total.height).toBeLessThan(page.viewportSize().height);
  expect(answer.y).toBeLessThan(map.y);
  // Nothing sits between the answer and the map section.
  expect(map.y - (answer.y + answer.height)).toBeLessThan(40);
});

test('the home page keeps its place while the first status answers arrive', async ({page}) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  for (const path of ['**/api/status', '**/api/ai-status*']) {
    await page.route(path, async route => { await held; await route.fallback(); });
  }
  await page.goto('/');
  await expect(page.locator('#activeOutageLabel')).toBeVisible();
  await expect(page.locator('#mapRegions button').first()).toBeAttached();
  const place = () => page.evaluate(() => ['.cloud-geo', '.cloud-main'].map(part => document.querySelector(part).offsetTop));
  const before = await place();
  release();
  await expect(page.locator('#activeOutages')).not.toHaveText('—');
  await expect(page.locator('#serviceOutages')).toBeVisible();
  const after = await place();
  for (const [index, top] of after.entries()) expect(Math.abs(top - before[index])).toBeLessThan(24);
});

test('phones collapse provider and region filters until used', async ({page, isMobile}) => {
  test.skip(!isMobile, 'mobile layout only');
  await page.goto('/status/incidents');
  const drawer = page.locator('#incidentMoreFilters');
  await expect(drawer).not.toHaveAttribute('open', '');
  await expect(page.locator('#incidentFilterSummary')).toHaveText('全部');
  await page.goto('/status/incidents?vendor=aws');
  await expect(drawer).toHaveAttribute('open', '');
  await expect(page.locator('#incidentFilterSummary')).toHaveText('AWS');
});

test('desktop keeps all incident filters visible', async ({page, isMobile}) => {
  test.skip(isMobile, 'desktop layout only');
  await page.goto('/status/incidents');
  await expect(page.locator('#incidentMoreFilters')).toHaveAttribute('open', '');
  await expect(page.locator('[data-filter=vendor][data-value=aws]')).toBeVisible();
});

test('an unconfigured observation feature is hidden', async ({page}) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-observe-off', '');
  await expect(page.locator('.cloud-observe')).toBeHidden();
});

test('pages never scroll sideways', async ({page}) => {
  for (const path of ['/', '/status/incidents', '/status/services', '/check', '/tools/dns', '/me', '/watch', '/about']) {
    await page.goto(path);
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test('only the active language pack blocks start-up, and switching language still works', async ({page}) => {
  const packs = [];
  page.on('request', request => { if (request.url().includes('/i18n/')) packs.push(new URL(request.url()).pathname); });
  await page.goto('/');
  await expect(page.locator('#cloudTitle')).toHaveText('全球云服务状态');
  expect(packs[0]).toBe('/i18n/zh.json');
  // Settings handlers are attached before the shell renders the sub-navigation.
  await expect(page.locator('#subNav a').first()).toBeVisible();
  await page.click('#openSettings');
  await expect(page.locator('#settings')).toBeVisible();
  await page.locator('#settings input[name=language][value=en]').check({force: true});
  await expect(page.locator('#cloudTitle')).toHaveText('Global cloud status');
});

test('English is the default UI; Chinese and Spanish browsers get their language', async ({browser}) => {
  for (const [locale, title] of [['en-US', 'Global cloud status'], ['fr-FR', 'Global cloud status'], ['zh-CN', '全球云服务状态'],
    ['es-MX', 'Estado global de la nube']]) {
    const context = await browser.newContext({locale});
    const page = await context.newPage();
    await mockApis(page);
    await page.goto('/');
    await expect(page.locator('#cloudTitle')).toHaveText(title);
    await context.close();
  }
});

test('without scheduled observation no page links to it, whether or not the page asked', async ({page}) => {
  await mockApis(page);
  await page.goto('/status/incidents');
  await expect(page.locator('#subNav a').first()).toBeVisible();
  await expect(page.locator('#subNav a[href="/status/observe"]')).toBeHidden();
});

test('on a phone the button that starts a check is on the first screen', async ({page, isMobile}) => {
  test.skip(!isMobile, 'one-column layout');
  await mockApis(page);
  for (const [path, button, evidence] of [['/check/claude', '#runAll', '#serviceDiagnosis'], ['/me/speed', '#startSpeed', '#speedMetrics']]) {
    await page.goto(path);
    await expect(page.locator(evidence)).toBeVisible();
    const box = await page.locator(button).boundingBox();
    const bar = await page.locator('#bottomNav').first().boundingBox();
    expect(box.y + box.height, path).toBeLessThan(bar.y);
  }
});

test('a link to an About section stays on it while the page above loads', async ({page}) => {
  await mockApis(page);
  // The IP database card above it fills in last, and by several hundred pixels.
  await page.route('**/api/ipdb/manifest', async route => {
    await new Promise(resolve => setTimeout(resolve, 800));
    await route.fulfill({json: {current: '20261126T0410Z', createdAt: '2026-11-26T04:10:00Z', counts: {},
      sources: Array.from({length: 20}, (_, index) => ({name: 'Source ' + index, license: 'CC0'}))}});
  });
  await page.goto('/about/api');
  const top = () => page.locator('#aboutApi').evaluate(element => Math.round(element.getBoundingClientRect().top));
  await expect(page.locator('#aboutIpdbRows')).toContainText('Source 19');
  await expect.poll(top).toBeLessThan(140);
  // The reader's own scrolling wins from then on.
  await page.mouse.wheel(0, -300);
  await expect.poll(top).toBeGreaterThan(200);
  await page.evaluate(() => { document.querySelector('#aboutSourceList').style.paddingTop = '50px'; });
  await page.waitForTimeout(200);
  expect(await top()).toBeGreaterThan(200);
});

test('alert conditions show only when there is a channel they apply to', async ({page}) => {
  await mockApis(page);
  let enabled = false;
  await page.route('**/api/alerts/*', route => route.fulfill({json: {enabled, active: false}}));
  await page.goto('/watch');
  await expect(page.locator('#emailFeedback')).toHaveText('本站暂未开放此渠道。');
  await expect(page.locator('#watchWhenPanel')).toBeHidden();
  enabled = true;
  await page.reload();
  await expect(page.locator('#watchWhenPanel')).toBeVisible();
});

test('service marks drawn in black are readable on a dark page', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('isup-settings', '{"theme":"dark"}'));
  await mockApis(page);
  await page.goto('/check/claude');
  const mark = name => page.locator('#servicePicker a', {hasText: name}).locator('img');
  for (const name of ['Claude', 'ChatGPT', 'OpenAI API', 'GitHub Copilot']) await expect(mark(name)).toHaveCSS('filter', /invert\(1\)/);
  await expect(mark('Amazon Bedrock')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(mark('Vertex AI')).toHaveCSS('filter', 'none');
});
