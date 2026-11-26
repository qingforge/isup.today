import {expect, test} from '@playwright/test';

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
  const html = await (await request.get('/status/ai')).text();
  expect(html).toContain('<title>AI 服务官方状态 · isup.today</title>');
  expect(html).toContain('<link rel="canonical" href="https://isup.today/status/ai">');
  expect(html).toContain('property="og:title"');
  const en = await (await request.get('/status/ai?lang=en')).text();
  expect(en).toContain('<html lang="en"');
  expect(en).toContain('<title>AI service status · isup.today</title>');
});

test('robots.txt and sitemap.xml are real files', async ({request}) => {
  const robots = await request.get('/robots.txt');
  expect(robots.headers()['content-type']).toContain('text/plain');
  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.headers()['content-type']).toContain('xml');
});
