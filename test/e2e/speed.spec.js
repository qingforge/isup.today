import {expect, test} from '@playwright/test';
import {mockApis} from './helpers.js';

const exposed = {'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'cf-meta-ip, cf-meta-asn, cf-meta-country, cf-meta-colo, cf-meta-upload-bytes',
  'cf-meta-ip': '2003:e0::9', 'cf-meta-asn': '3320', 'cf-meta-country': 'DE', 'cf-meta-colo': 'FRA'};

test('the speed test measures latency under load and keeps each reading\'s exit', async ({page}) => {
  test.slow();
  await mockApis(page);
  // An earlier reading through another exit, so the per-exit comparison appears.
  await page.addInitScript(() => localStorage.setItem('isup-speed-history-v1', JSON.stringify([{time: Date.parse('2026-11-25T05:00:00Z'),
    download: 40, upload: 10, latency: 30, jitter: 2, loadedDownload: 90, exit: {ip: '45.88.97.9', asn: 9009, country: 'NL'}}])));
  await page.route(/speed\.cloudflare\.com\/__down/, async route => {
    const bytes = Number(new URL(route.request().url()).searchParams.get('bytes'));
    // Transfers take a while, so the empty requests beside them have time to run.
    if (bytes > 0) await new Promise(resolve => setTimeout(resolve, 350));
    await route.fulfill({status: 200, headers: exposed, body: Buffer.alloc(bytes)});
  });
  await page.route(/speed\.cloudflare\.com\/__up/, async route => {
    await new Promise(resolve => setTimeout(resolve, 350));
    await route.fulfill({status: 200, headers: {...exposed, 'cf-meta-upload-bytes': String(route.request().postDataBuffer()?.length ?? 0)}, body: ''});
  });
  await page.goto('/me/speed');
  await page.click('#startSpeed');
  await expect(page.locator('#speedState')).toHaveAttribute('data-phase', /complete|partial/, {timeout: 60000});
  await expect(page.locator('#speedLoaded')).toContainText('下载时延迟');
  await expect(page.locator('#speedLoaded')).toContainText('上传时延迟');
  await expect(page.locator('.speed-history-exit').first()).toHaveText('AS3320 · DE · 2003:e0::9');
  const byExit = page.locator('#speedByExit li');
  await expect(byExit).toHaveCount(2);
  await expect(byExit.nth(1)).toContainText('AS9009 · NL · 45.88.97.9');
});

test('cloud latency asks each regional endpoint four times, ranks the answers and marks a silent one', async ({page}) => {
  await mockApis(page);
  const counts = new Map();
  await page.route(/amazonaws\.com|oraclecloud\.com|aliyuncs\.com/, async route => {
    const host = new URL(route.request().url()).hostname;
    counts.set(host, (counts.get(host) || 0) + 1);
    if (host === 'dynamodb.af-south-1.amazonaws.com') return route.abort('timedout');
    await new Promise(resolve => setTimeout(resolve, 5));
    return route.fulfill({status: 200, headers: {'Access-Control-Allow-Origin': '*'}, body: 'healthy'});
  });
  await page.goto('/me/cloud');
  await expect(page.locator('#cloudLatencyStatus')).toContainText('26 个区域');
  await page.click('#startCloudLatency');
  await expect(page.locator('#cloudLatencyStatus')).toHaveText('26 个区域中有 25 个应答', {timeout: 30000});
  const rows = page.locator('#cloudLatencyResults li');
  await expect(rows).toHaveCount(26);
  await expect(rows.last()).toContainText('af-south-1');
  await expect(rows.last()).toContainText('无应答');
  await expect(rows.last()).toHaveAttribute('data-band', 'none');
  expect(counts.get('dynamodb.us-east-1.amazonaws.com')).toBe(4);
  expect(counts.get('dynamodb.af-south-1.amazonaws.com')).toBe(1);
  expect([...counts.keys()].some(host => host.endsWith('googleapis.com'))).toBe(false);
});
