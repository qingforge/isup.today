import {test} from 'node:test';
import assert from 'node:assert/strict';
import {incidentIdFromPath, incidentPath} from '../../public/incident-path.js';
import {headTags, pageLanguage, pageResponse, pageRoute, robots, sitemap, sitemapPaths} from '../../worker/pages.mjs';

test('incident permalinks never contain a colon and round-trip', () => {
  const arn = 'aws:arn:aws:health:me-central-1::event/MULTIPLE_SERVICES/AWS_MULTIPLE_SERVICES_OPERATIONAL_ISSUE/X_5E6B8_EF2498889B5';
  for (const id of ['cloudflare:0ocqieaifg7h', 'ai:anthropic:abc123', 'alibaba:alibaba-2279-1794672000000', arn, 'tencent:事件 1']) {
    const path = incidentPath(id);
    // Only unreserved characters: no colons, percent-escapes or empty segments that edges may normalise.
    assert.match(path, /^\/incidents(\/[A-Za-z0-9_.~-]+)+$/, path);
    assert.equal(incidentIdFromPath(path), id);
  }
});

test('legacy incident permalinks are still understood', () => {
  assert.equal(incidentIdFromPath('/incidents/cloudflare%3A0ocqieaifg7h'), 'cloudflare:0ocqieaifg7h');
  assert.equal(incidentIdFromPath('/incidents/cloudflare:0ocqieaifg7h'), 'cloudflare:0ocqieaifg7h');
  assert.equal(incidentIdFromPath('/incidents/' + encodeURIComponent('aws:arn:aws:health:x::event/A/B')), 'aws:arn:aws:health:x::event/A/B');
  assert.equal(incidentPath('cloudflare:abc'), '/incidents/cloudflare/abc');
  assert.equal(incidentIdFromPath('/incidents/onlyvendor'), null);
  assert.equal(incidentIdFromPath('/incidents/aws/~!!!'), null);
  assert.equal(incidentIdFromPath('/incidents/%E0%A4%A'), null);
  assert.equal(incidentIdFromPath('/status/incidents'), null);
});

test('known page routes resolve, unknown ones do not', () => {
  for (const path of ['/', '/status/ai', '/status/services', '/status/region/asia', '/status/region/asia/cn', '/status/region/mea/africa', '/check', '/check/claude', '/check/split/major', '/me/leak',
    '/tools/dns', '/tools/ping', '/about/api', '/watch', '/incidents/cloudflare/abc', '/status/incidents/']) {
    assert.ok(pageRoute(path), path);
  }
  for (const path of ['/does/not/exist', '/status/region/mars', '/status/region/eu/cn', '/status/region/asia/mars', '/check/unknown-service', '/tools/nmap', '/me/secret', '/about/x']) {
    assert.equal(pageRoute(path), null, path);
  }
  assert.equal(pageRoute('/r/abc').indexable, false);
  assert.match(pageRoute('/check/claude').meta.zh.title, /Claude/);
});

test('the retired rule export redirects to the service overview and leaves the sitemap', async () => {
  assert.equal(pageRoute('/check/rules'), null);
  assert.ok(!sitemapPaths.includes('/check/rules'));
  for (const path of ['/check/rules', '/check/rules/']) {
    const response = await pageResponse(new Request('https://isup.today' + path + '?lang=zh'), {});
    assert.equal(response.status, 301, path);
    assert.equal(response.headers.get('Location'), 'https://isup.today/check?lang=zh');
  }
});

test('every sitemap path is a known, indexable page', () => {
  assert.equal(new Set(sitemapPaths).size, sitemapPaths.length);
  for (const path of sitemapPaths) assert.ok(pageRoute(path)?.indexable, path);
});

test('robots and sitemap responses', async () => {
  const text = await robots().text();
  assert.match(text, /Disallow: \/api\//);
  assert.match(text, /Sitemap: https:\/\/isup\.today\/sitemap\.xml/);
  const xml = await sitemap().text();
  assert.match(xml, /<loc>https:\/\/isup\.today\/status\/ai<\/loc>/);
});

test('head tags escape untrusted titles', () => {
  const html = headTags({title: '"><script>x</script>', description: 'a&b', canonical: 'https://isup.today/x',
    locale: 'zh_CN', indexable: true, image: 'https://isup.today/i.png'});
  assert.ok(!html.includes('<script>'));
  assert.match(html, /&quot;&gt;&lt;script&gt;/);
  assert.match(html, /hreflang="en" href="https:\/\/isup\.today\/x"/);
  assert.match(html, /hreflang="zh-CN" href="https:\/\/isup\.today\/x\?lang=zh"/);
  assert.match(headTags({title: 't', description: 'd', canonical: 'c', locale: 'x', indexable: false, image: 'i'}), /noindex/);
});

test('pages default to English and serve Chinese when asked for or preferred', () => {
  const at = path => new URL(path, 'https://isup.today');
  assert.equal(pageLanguage(at('/'), ''), 'en');
  assert.equal(pageLanguage(at('/'), 'fr-FR,fr;q=0.9'), 'en');
  assert.equal(pageLanguage(at('/'), 'zh-CN,zh;q=0.9,en;q=0.8'), 'zh');
  assert.equal(pageLanguage(at('/'), 'en-US,en;q=0.9,zh;q=0.8'), 'en');
  assert.equal(pageLanguage(at('/'), 'de;q=1,zh-TW;q=0.7,en;q=0.5'), 'zh');
  assert.equal(pageLanguage(at('/?lang=zh'), 'en-US'), 'zh');
  assert.equal(pageLanguage(at('/?lang=en'), 'zh-CN'), 'en');
  assert.equal(pageLanguage(at('/?lang=xx'), 'zh-CN'), 'zh');
});
