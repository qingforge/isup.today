import {expect, test} from '@playwright/test';
import {mockApis} from './helpers.js';

test.beforeEach(async ({page}) => { await mockApis(page); });

test('WHOIS sends an IP address to the IP ownership tool', async ({page}) => {
  await page.route(/stat\.ripe\.net|cloudflare-dns\.com|rdap\./, route => route.abort());
  await page.goto('/#tools/whois');
  await page.fill('#toolTarget', '8.8.8.8');
  await page.click('#measureSubmit');
  await expect(page).toHaveURL(/#tools\/ip\?target=8\.8\.8\.8/);
  await expect(page.locator('#lookupAddress')).toHaveValue('8.8.8.8');
});

test('WHOIS sends an ASN to the BGP tool', async ({page}) => {
  await page.route('**/api/tools/bgp*', route => route.fulfill({json: {resource: 'AS13335', prefix: null, origins: ['13335'],
    originInfo: [{asn: '13335', holder: 'CLOUDFLARENET', upstreams: ['174'], announcements: {ipv4: {count: 2735}}}], visibility: {}, paths: [], errors: []}}));
  await page.goto('/#tools/whois');
  await page.fill('#toolTarget', 'AS13335');
  await page.click('#measureSubmit');
  await expect(page).toHaveURL(/#tools\/bgp\?target=AS13335/);
  await expect(page.locator('#measureResult')).toContainText('CLOUDFLARENET');
  // Prefix-only rows are not shown for an ASN.
  await expect(page.locator('#measureResult dt', {hasText: '可见度'})).toHaveCount(0);
  await expect(page.locator('#measureResult dt', {hasText: '典型路径'})).toHaveCount(0);
});

test('probe tools explain loopback and private targets without calling the API', async ({page}) => {
  let called = false;
  await page.route('**/api/tools/probes', route => { called = true; route.abort(); });
  await page.goto('/#tools/http');
  await page.fill('#toolTarget', 'http://127.0.0.1/');
  await page.click('#measureSubmit');
  await expect(page.locator('#measureStatus')).toContainText('回环');
  await page.goto('/#tools/port');
  await page.fill('#toolTarget', '10.0.0.1');
  await page.click('#measureSubmit');
  await expect(page.locator('#measureStatus')).toContainText('内网');
  expect(called).toBe(false);
});

test('the IP tool shows invalid input inline', async ({page}) => {
  await page.goto('/#tools/ip');
  await page.fill('#lookupAddress', '192.168.1.1');
  await page.click('#ipLookup button[type=submit]');
  await expect(page.locator('#toolsView')).toContainText('内网或保留地址');
  await expect(page.locator('#lookupAddress')).toHaveAttribute('aria-invalid', 'true');
});

test('search finds regions by Chinese place name and cloud region code', async ({page}) => {
  await page.goto('/');
  // The shortcut handler is attached before the shell renders the sub-navigation, so wait for that.
  await expect(page.locator('#subNav a').first()).toBeVisible();
  for (const [query, region] of [['东京', '亚洲'], ['法兰克福', '欧洲'], ['us-east-1', '北美']]) {
    await page.keyboard.press('Control+k');
    await expect(page.locator('#palette')).toBeVisible();
    await page.fill('#paletteQuery', query);
    await expect(page.locator('#paletteResults .palette-option', {hasText: region}).first()).toBeVisible();
    await page.keyboard.press('Escape');
  }
});

test('IP lookup matches public lists on the server instead of downloading them', async ({page}) => {
  const requested = [];
  page.on('request', request => requested.push(new URL(request.url()).pathname));
  await page.route(/stat\.ripe\.net|cloudflare-dns\.com|rdap\.|ip-api|ipinfo|ipapi/, route => route.abort());
  await page.route('**/api/ip-lists?*', route => route.fulfill({json: {ip: '8.8.8.8', findings: [
    {kind: 'tor', availability: 'fresh', checkedAt: '2026-11-26T05:00:00Z', match: false, range: null}]}}));
  await page.goto('/#tools/ip?target=8.8.8.8');
  await expect.poll(() => requested.includes('/api/ip-lists')).toBe(true);
  expect(requested).not.toContain('/api/diagnostics/relays');
});
