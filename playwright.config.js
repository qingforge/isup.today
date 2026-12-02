import {defineConfig, devices} from '@playwright/test';

const port = Number(process.env.E2E_PORT || 8787);
// E2E_BASE_URL lets the same suite run against a preview or production deployment.
const baseURL = process.env.E2E_BASE_URL || `http://localhost:${port}`;

export default defineConfig({
  testDir: 'test/e2e',
  timeout: 45_000,
  expect: {timeout: 10_000},
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  // Status APIs come from fixtures through page.route, which does not see requests a service worker makes; once the
  // site's worker took control mid-test, a page could read the live local server instead of its fixture.
  use: {baseURL, locale: 'zh-CN', trace: 'off', serviceWorkers: 'block'},
  projects: [
    {name: 'desktop', use: {viewport: {width: 1440, height: 900}}},
    {name: 'mobile', use: {...devices['iPhone 13'], browserName: 'chromium'}},
  ],
  webServer: process.env.E2E_BASE_URL ? undefined : {
    command: `npx wrangler d1 migrations apply OBSERVATIONS --local && npx wrangler dev --local --port ${port}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
