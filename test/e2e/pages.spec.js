import {expect, test} from '@playwright/test';
import {mockApis} from './helpers.js';

test.beforeEach(async ({page}) => { await mockApis(page); });

test('resolved incidents are compact rows that expand, and the list is paged', async ({page}) => {
  await page.goto('/status/incidents');
  const firstCompact = page.locator('.incident-item[data-compact]').first();
  await expect(firstCompact).toBeVisible();
  // Pin the row by id: once expanded it is no longer matched by [data-compact].
  const resolved = page.locator(`.incident-item[data-event-id="${await firstCompact.getAttribute('data-event-id')}"]`);
  await expect(resolved.locator('.incident-card-facts')).toBeHidden();
  await resolved.locator('summary').click();
  await expect(resolved).not.toHaveAttribute('data-compact', '');
  await expect(resolved.locator('.incident-card-facts')).toBeVisible();
  const more = page.locator('.incident-more');
  await expect(more).toBeVisible();
  const before = await page.locator('.incident-item').count();
  await more.click();
  await expect.poll(() => page.locator('.incident-item').count()).toBeGreaterThan(before);
});

test('long-running incidents use the amber long-running status', async ({page}) => {
  await page.goto('/status/incidents?scope=active');
  await expect(page.locator('.incident-item[data-chronic] .service-status.long-running').first()).toBeVisible();
});

test('maintenance notices longer than three days are listed once, outside the day tiles', async ({page}) => {
  await page.goto('/status/maintenance');
  const strip = page.locator('#maintLongWindows');
  await expect(strip).toBeVisible();
  await expect(strip.locator('.maint-long-item').first()).toContainText('Hologres');
  await expect(page.locator('#maintCalendar .maint-calendar-item', {hasText: 'Hologres'})).toHaveCount(0);
});

test('maintenance durations use compound units', async ({page}) => {
  await page.goto('/status/maintenance');
  await expect(page.locator('#maintList')).not.toContainText(/\b\d{3,} ?分钟/);
});

test('the leak page can run all three self-checks at once', async ({page}) => {
  await page.goto('/me/leak');
  await expect(page.locator('#runAllProbes')).toBeVisible();
});
