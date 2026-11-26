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
