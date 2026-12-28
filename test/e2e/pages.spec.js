import {expect, test} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {mockApis} from './helpers.js';

const announced = () => JSON.parse(readFileSync(new URL('../fixtures/maintenance.json', import.meta.url), 'utf8')).sources;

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

test('the maintenance page lists every announced window and names the providers it cannot show', async ({page}) => {
  const total = announced().reduce((sum, source) => sum + source.events.length, 0);
  await page.goto('/status/maintenance');
  await expect(page.locator('#maintCoverage')).toContainText('覆盖 11 家云厂商中的 2 家');
  await expect(page.locator('#maintCoverage')).toContainText('Google Cloud');
  await expect(page.locator('#maintCoverage')).not.toContainText('阿里云');
  const soon = await page.locator('#maintList .maint-row').count();
  await expect(page.locator('#maintLaterTitle')).toHaveText('7 天之后 · ' + (total - soon));
  await expect(page.locator('#maintLaterList .maint-row').first()).toBeHidden();
  await page.click('#maintLaterTitle');
  await expect(page.locator('#maintLaterList .maint-row')).toHaveCount(total - soon);
  await expect(page.locator('#maintLaterList .maint-row').last()).toContainText('ApsaraMQ');
  // A day of the calendar shows that day alone: its one window and the notice that spans the month.
  await page.locator('#maintCalendar .maint-day-head').nth(1).click();
  await expect(page.locator('#maintLater')).toBeHidden();
  await expect(page.locator('#maintList .maint-row')).toHaveCount(2);
});

test('a link to a later maintenance window opens it, and later windows stand in when the next seven days are empty', async ({page}) => {
  const later = announced().map(source => ({...source, events: source.events.filter(event => event.scheduledFor > '2026-12-07')}));
  const places = Array.from({length: 31}, (_, index) => 'SITE' + index);
  later.push({id: 'ovhcloud', fetchedAt: '2026-11-26T05:30:00.000Z', availability: 'fresh', events: [{id: 'wzctp13wn5z4', title: '[EU/CA/US][Compute] - image end of life',
    status: 'scheduled', scheduledFor: '2026-12-11T10:00:00.000Z', scheduledUntil: '2026-12-11T12:00:00.000Z', updatedAt: null, regions: ['eu', 'na'],
    global: false, unspecified: false, locations: places, url: 'https://public-cloud.status-ovhcloud.com/incidents/wzctp13wn5z4', summary: 'The image will be retired.'}]});
  await page.route('**/api/maintenance', route => route.fulfill({json: {sources: later}}));
  await page.goto('/');
  await expect(page.locator('#cloudMaintList .incident-preview')).toHaveCount(3);
  await page.goto('/status/maintenance');
  await expect(page.locator('#maintList')).toHaveText('未来 7 天没有已公布的维护窗口');
  await expect(page.locator('#maintLaterList .maint-row').first()).toBeVisible();
  await page.click('#maintLaterTitle');
  await expect(page.locator('#maintLaterList .maint-row').first()).toBeHidden();
  await page.goto('/status/maintenance?event=wzctp13wn5z4');
  const row = page.locator('#maintenance-wzctp13wn5z4');
  await expect(row).toBeFocused();
  await expect(row.locator('.maint-meta')).toContainText('SITE5 · +25');
  await expect(row.locator('.maint-meta')).not.toContainText('SITE6');
  await expect(row.locator('details')).toContainText('SITE30');
});

test('maintenance durations use compound units', async ({page}) => {
  await page.goto('/status/maintenance');
  await expect(page.locator('#maintList')).not.toContainText(/\b\d{3,} ?分钟/);
});

test('the leak page can run all three self-checks at once', async ({page}) => {
  await page.goto('/me/leak');
  await expect(page.locator('#runAllProbes')).toBeVisible();
});
