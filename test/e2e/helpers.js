import {summarize} from '../../worker/status-summary.mjs';
import {matchesRegion} from '../../worker/region-history.mjs';
import {readFileSync} from 'node:fs';

const fixture = name => JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'));
// Fixtures were captured from production on this date; pin the browser clock so "N days ago" logic is stable.
export const fixtureTime = new Date('2026-11-26T05:30:00Z');

const routes = {
  '/api/status': () => fixture('status'),
  '/api/ai-status': () => fixture('ai-status'),
  '/api/maintenance': () => fixture('maintenance'),
  '/api/observe': () => fixture('observe'),
  '/api/provider-votes': () => fixture('provider-votes'),
  '/api/health': () => fixture('health'),
  // The fixture holds every region's archive ("all"); like production, answer for the region asked for.
  '/api/region-history': url => {
    const region = url.searchParams.get('region') || 'all';
    const archive = fixture('region-history');
    return {...archive, region, providers: archive.providers.map(source => ({...source,
      events: source.events.filter(event => matchesRegion(event, region))}))};
  },
};

/**
 * Serve status APIs from fixtures so tests do not depend on upstream status pages.
 * overrides: {'/api/status': {status: 500} | {delay: 3000} | {json: {...}}}
 */
export async function mockApis(page, overrides = {}) {
  await page.clock.install({time: fixtureTime});
  await page.route(/\/api\/(status|ai-status|maintenance|observe|provider-votes|health|region-history)(\?|$)/, async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const override = overrides[path] || {};
    if (override.delay) await new Promise(resolve => setTimeout(resolve, override.delay));
    if (override.status) return route.fulfill({status: override.status, json: {}});
    const json = override.json ?? routes[path](url);
    // Like production, the summary view leaves out components and per-probe results.
    return route.fulfill({json: path === '/api/ai-status' && url.searchParams.get('view') === 'summary' ? summarize(json) : json});
  });
}
