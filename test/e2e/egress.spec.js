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
