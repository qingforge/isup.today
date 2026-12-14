import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultOrigin, siteOrigin} from '../../worker/site.mjs';
import {robots, sitemap} from '../../worker/pages.mjs';

test('the site origin comes from SITE_ORIGIN, as an origin only, and defaults to isup.today', () => {
  assert.equal(siteOrigin({}), defaultOrigin);
  assert.equal(siteOrigin({SITE_ORIGIN: 'https://status.example.org/some/path?x=1'}), 'https://status.example.org');
  assert.equal(siteOrigin({SITE_ORIGIN: 'http://status.example.org'}), defaultOrigin, 'plain HTTP is refused outside localhost');
  assert.equal(siteOrigin({SITE_ORIGIN: 'http://localhost:8787'}), 'http://localhost:8787');
  assert.equal(siteOrigin({SITE_ORIGIN: 'not a url'}), defaultOrigin);
});

test('robots and sitemap name the deployment they are served from', async () => {
  const origin = 'https://status.example.org';
  assert.match(await robots(origin).text(), /Sitemap: https:\/\/status\.example\.org\/sitemap\.xml/);
  const xml = await sitemap(origin).text();
  assert.match(xml, /<loc>https:\/\/status\.example\.org\/status\/ai<\/loc>/);
  assert.ok(!xml.includes('https://isup.today'));
});
