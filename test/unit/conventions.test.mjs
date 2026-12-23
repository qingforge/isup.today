// Repository conventions that used to live in prose. Each test names the rule it holds.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {serviceCatalog, probeOnlyCatalog, reachTargets} from '../../public/service-catalog.js';
import {cloudIds, siteRegionIds, subRegionIds, languageIds} from '../../public/registry.js';
import {sitemapPaths} from '../../worker/pages.mjs';

// Ids appear in watch keys ("ai:<id>"), badges, feeds, share links and alert history stored by visitors, so an id that
// shipped is never renamed or removed. Add new ids freely; moving a service between the official and probe-only
// catalogs keeps its id.
const shipped = {
  services: ['anthropic', 'openai', 'google', 'deepseek', 'bedrock', 'mistral', 'cohere', 'groq', 'perplexity', 'together',
    'huggingface', 'digitalocean', 'linode', 'ovhcloud', 'scaleway', 'hetzner', 'ibm', 'oracle', 'huawei', 'coreweave', 'nebius',
    'lambda', 'github', 'gitlab', 'bitbucket', 'npm', 'pypi', 'docker', 'vercel', 'netlify', 'render', 'flyio', 'heroku', 'supabase',
    'mongodb', 'akamai', 'letsencrypt', 'wasabi', 'cloudinary', 'sentry', 'grafana', 'newrelic', 'slack', 'zoom', 'discord', 'twilio',
    'volcengine', 'baidu', 'kingsoft', 'fastly', 'vultr', 'datadog', 'stripe',
    'aws', 'azure', 'gcp', 'cloudflare', 'alibaba', 'tencent', 'apple', 'microsoft365', 'googleworkspace', 'notion', 'figma', 'jira',
    'dropbox', 'canva', 'salesforce', 'wikipedia', 'reddit', 'spotify', 'twitch', 'meta', 'paypal', 'shopify', 'square', 'coinbase',
    'playstation', 'xbox', 'epicgames', 'roblox', 'googlesearch', 'baidusearch', 'adobe', 'youtube', 'x', 'facebook', 'instagram',
    'whatsapp', 'telegram', 'tiktok', 'netflix', 'wechat', 'bilibili', 'amazon', 'taobao', 'alipay', 'steam'],
  reachTargets: ['github', 'github-raw', 'npm', 'pypi', 'docker', 'huggingface', 'openai', 'anthropic', 'google', 'gitlab', 'vercel'],
  clouds: ['aws', 'azure', 'gcp', 'cloudflare', 'alibaba', 'tencent', 'oracle', 'huawei', 'digitalocean', 'linode', 'ovhcloud'],
  regions: ['na', 'sa', 'eu', 'mea', 'asia', 'oc'],
  subRegions: ['cn', 'eastasia', 'southasia', 'seasia', 'me', 'africa'],
  languages: ['en', 'zh', 'es'],
};
const current = {
  services: [...Object.keys(serviceCatalog), ...Object.keys(probeOnlyCatalog)],
  reachTargets: Object.keys(reachTargets),
  clouds: cloudIds,
  regions: siteRegionIds,
  subRegions: subRegionIds,
  languages: languageIds,
};

test('shipped ids are never renamed or removed', () => {
  for (const [kind, ids] of Object.entries(shipped)) {
    const missing = ids.filter(id => !current[kind].includes(id));
    assert.deepEqual(missing, [], `${kind}: ${missing.join(', ')} shipped and must keep its id`);
  }
  const both = Object.keys(serviceCatalog).filter(id => Object.hasOwn(probeOnlyCatalog, id));
  assert.deepEqual(both, [], 'a service is either officially tracked or probe-only, not both');
});

test('every server page also renders in the browser (pages are added to public/routes.js and worker/pages.mjs together)', async () => {
  globalThis.location = new URL('https://isup.today/');
  const {route} = await import('../../public/routes.js');
  for (const path of sitemapPaths) {
    globalThis.location = new URL(path, 'https://isup.today');
    assert.notDeepEqual(route().parts, ['notfound'], `${path} is in the sitemap but public/routes.js does not know it`);
  }
});

test('D1 migrations are numbered in sequence, and the deploy applies them only from a manual run', () => {
  const files = readdirSync(new URL('../../migrations/', import.meta.url)).filter(name => name.endsWith('.sql')).sort();
  files.forEach((name, index) => assert.match(name, new RegExp(`^${String(index + 1).padStart(4, '0')}_[a-z0-9_]+\\.sql$`), name));
  // Some migrations are not idempotent, so a push to main must never apply them.
  const deploy = readFileSync(new URL('../../.github/workflows/deploy.yml', import.meta.url), 'utf8');
  const steps = deploy.split(/\n\s*- name: /).filter(step => /d1 migrations apply/.test(step));
  assert.ok(steps.length, 'deploy.yml has a migration step');
  for (const step of steps) assert.match(step, /if: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.apply_migrations \}\}/);
});

test('links use the real page paths, so they can be opened, copied and indexed', () => {
  const root = new URL('../../public/', import.meta.url);
  const views = '(?:cloud|incidents|maint|services|ai|observe|region|network|split|mine|tools|watch|about)';
  assert.doesNotMatch(readFileSync(new URL('index.html', root), 'utf8'), new RegExp(`<a[^>]*href="#${views}[/?"]`));
  for (const name of readdirSync(root).filter(name => name.endsWith('.js') && name !== 'routes.js')) {
    const code = readFileSync(new URL(name, root), 'utf8');
    assert.doesNotMatch(code, new RegExp(`(?:href|hash)['"]?\\s*[=,(]\\s*['"\`]#?${views}[/?'"\`]`), `${name}: use viewHref (public/routes.js)`);
    assert.doesNotMatch(code, /location\.hash\s*=[^=]|addEventListener\('hashchange'/, `${name}: use navigate and onRoute (public/navigation.js)`);
  }
});

test('a push notification opens the page its alert is about', () => {
  const code = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
  const alertUrl = new Function('self', code.match(/function alertUrl[\s\S]*?\n}/)[0] + '; return alertUrl;')({location: {origin: 'https://isup.today'}});
  for (const path of ['/status/services?provider=npm', '/status/incidents?vendor=aws&event=aws%3A1', '/status/observe']) {
    assert.equal(alertUrl(path), 'https://isup.today' + path);
  }
  assert.equal(alertUrl('https://elsewhere.example/status/services'), 'https://isup.today/watch');
});
