import {expect, test} from '@playwright/test';
import {mockApis} from './helpers.js';

// Every /cdn-cgi/trace echo returns a different address from one /24, as a rotating NAT pool does.
async function mockTraces(page, addressFor) {
  let n = 0;
  await page.route(/\/cdn-cgi\/trace/, route => {
    const host = new URL(route.request().url()).hostname;
    route.fulfill({status: 200, headers: {'access-control-allow-origin': '*'},
      body: `fl=1\nh=${host}\nip=${addressFor(n++)}\nts=1\nvisit_scheme=https\nuag=x\ncolo=IAD\nhttp=http/2\nloc=US\ntls=TLSv1.3\nsni=plaintext\nwarp=off\n`});
  });
}

test('a rotating pool in one /24 is reported as consistent', async ({page}) => {
  await mockApis(page);
  await mockTraces(page, n => '160.79.106.' + (16 + (n % 21)));
  await page.goto('/check');
  await page.click('#runOverview');
  await expect(page.locator('#egressVerdict')).toContainText('160.79.106.0/24', {timeout: 30000});
  await expect(page.locator('#egressVerdict')).not.toHaveAttribute('data-state', 'different');
});

test('exits in different networks are still reported as different', async ({page}) => {
  await mockApis(page);
  await mockTraces(page, n => (n % 2 ? '160.79.106.16' : '104.28.1.9'));
  await page.goto('/check');
  await page.click('#runOverview');
  await expect(page.locator('#egressVerdict')).toHaveAttribute('data-state', 'different', {timeout: 30000});
});

test('an egress on a CDN that Apple lists is reported as iCloud Private Relay with high confidence', async ({page}) => {
  const ip = '2a04:4e40:dc00:0:68:31c9:1564:5571';
  await mockApis(page);
  await mockTraces(page, () => ip);
  await page.route('**/api/diagnostics/relays', route => route.fulfill({json: {lists: [
    {kind: 'relay', entries: ['2a04:4e40:dc00::/48'], availability: 'fresh'}, {kind: 'tor', entries: ['185.220.101.1'], availability: 'fresh'}]}}));
  await page.route('**/api/tools/asn*', route => route.fulfill({json: {asn: 54113, source: 'peeringdb', name: 'Fastly', infoType: 'Content'}}));
  await page.route(/stat\.ripe\.net\/data\/([a-z-]+)\/data\.json/, route => {
    const endpoint = new URL(route.request().url()).pathname.split('/')[2];
    const data = endpoint === 'network-info' ? {asns: ['54113'], prefix: '2a04:4e40:dc00::/48'}
      : endpoint === 'as-overview' ? {holder: 'FASTLY - Fastly, Inc.'} : {located_resources: [{locations: [{country: 'US', city: 'Los Angeles'}]}]};
    route.fulfill({json: {status: 'ok', data}});
  });
  await page.route(/cloudflare-dns\.com/, route => route.fulfill({json: {Status: 3, Answer: []}}));
  await page.goto('/check');
  await page.click('#runOverview');
  const verdict = page.locator('#egressGroups .network-verdict').first();
  await expect(verdict).toHaveAttribute('data-category', 'relay', {timeout: 30000});
  await expect(verdict.locator('.category-chip')).toHaveText('隐私转送');
  await expect(verdict.locator('.confidence')).toHaveAttribute('data-level', 'high');
  await expect(verdict.locator('.verdict-name')).toHaveText('Apple iCloud Private Relay · Fastly');
});
