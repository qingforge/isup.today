import {expect, test} from '@playwright/test';
import {mockApis} from './helpers.js';

test.beforeEach(async ({page}) => { await mockApis(page); });

test('the world map leads the status page and the outage answer follows it directly', async ({page}) => {
  await page.goto('/');
  await expect(page.locator('#activeOutages')).not.toHaveText('—');
  const answer = await page.locator('.active-box').boundingBox();
  const map = await page.locator('.cloud-geo').boundingBox();
  expect(map.y).toBeLessThan(answer.y);
  // Nothing sits between the map section and the answer.
  expect(answer.y - (map.y + map.height)).toBeLessThan(40);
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
