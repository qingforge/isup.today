import test from 'node:test';
import assert from 'node:assert/strict';
import {baseLanguage, cloudIds, countryName, listSeparator, localName, withNote, cloudIncidentPattern, cloudName, cloudProviders, providerColor, defaultLanguage, languageIds, pickLanguage,
  regionName, siteRegionIds} from '../../public/registry.js';
import {vendors, watchRegions} from '../../public/watch-targets.js';
import {regionIds} from '../../public/region-history.js';
import {adapters} from '../../worker/sources.mjs';
import {pageLanguage, pageRoute, sitemapPaths} from '../../worker/pages.mjs';
import {readFileSync} from 'node:fs';

test('every cloud provider in the registry has an adapter, and every consumer lists the same providers', () => {
  assert.deepEqual(Object.keys(adapters).sort(), [...cloudIds].sort());
  assert.deepEqual(Object.keys(vendors), cloudIds);
  for (const provider of cloudProviders) assert.match(provider.url, /^https:\/\//, provider.id);
  assert.ok(cloudIncidentPattern.test('aws:arn:aws:health:us-east-1::event/X'));
  assert.ok(cloudIncidentPattern.test('oracle:ocid1.oraclecloudincident.oc1.phx.x'));
  assert.ok(!cloudIncidentPattern.test('volcengine:1'), 'a provider without an adapter has no incident ids');
});

test('chart colours: at most eight own slots, each used once, the rest share "other"', () => {
  const slots = cloudProviders.map(provider => provider.series).filter(Boolean);
  assert.ok(slots.length <= 8);
  assert.deepEqual([...slots].sort((a, b) => a - b), slots.map((_, index) => index + 1), 'slots 1…n, no gaps or repeats');
  assert.equal(providerColor('aws'), 'var(--series-4)');
  assert.equal(providerColor('ovhcloud'), 'var(--series-other)');
  const theme = readFileSync(new URL('../../public/theme.css', import.meta.url), 'utf8');
  for (const slot of [...slots, 'other']) assert.equal(theme.split('--series-' + slot + ':').length - 1, 3, 'light, dark and system-dark step for ' + slot);
});

test('provider and region names come in each language with a fallback', () => {
  assert.equal(cloudName('alibaba', 'zh-CN'), '阿里云');
  assert.equal(cloudName('alibaba', 'en'), 'Alibaba Cloud');
  assert.equal(cloudName('gcp', 'zh'), 'Google Cloud');
  assert.equal(cloudName('gcp', 'en', {short: true}), 'GCP');
  assert.equal(regionName('mea', 'zh'), '中东与非洲');
  assert.equal(regionName('mea', 'fr'), 'Middle East & Africa');
  assert.deepEqual(Object.keys(watchRegions), siteRegionIds);
  assert.deepEqual(regionIds.slice(0, siteRegionIds.length), siteRegionIds);
});

test('one name per region and language everywhere', () => {
  for (const lang of languageIds) {
    const dictionary = JSON.parse(readFileSync(new URL('../../public/i18n/' + lang + '.json', import.meta.url), 'utf8'));
    for (const id of siteRegionIds) assert.equal(dictionary['navRegion_' + id], regionName(id, lang), lang + ' ' + id);
    assert.equal(dictionary.mea, regionName('mea', lang), lang);
  }
  for (const id of siteRegionIds) assert.equal(watchRegions[id][1], regionName(id, 'en'), id);
});

test('languages are picked from browser preferences, defaulting to English', () => {
  assert.equal(defaultLanguage, 'en');
  assert.ok(languageIds.includes('zh'));
  assert.equal(baseLanguage('zh-Hant-TW'), 'zh');
  assert.equal(baseLanguage('de-DE'), null);
  assert.equal(pickLanguage(['de-DE', 'zh-CN', 'en']), 'zh');
  assert.equal(pickLanguage(['ja']), 'en');
  assert.equal(pickLanguage(['es-MX', 'en']), 'es');
  assert.equal(regionName('sa', 'es-AR'), 'Sudamérica');
  const url = path => new URL('https://isup.today' + path);
  assert.equal(pageLanguage(url('/'), 'fr-FR,zh-TW;q=0.8,en;q=0.5'), 'zh');
  assert.equal(pageLanguage(url('/'), 'ja,ko;q=0.9'), 'en');
  assert.equal(pageLanguage(url('/?lang=zh'), 'en'), 'zh');
  assert.equal(pageLanguage(url('/'), 'es-ES,es;q=0.9'), 'es');
  assert.equal(pageLanguage(url('/?lang=es'), 'zh-CN'), 'es');
  assert.equal(pageLanguage(url('/?lang=xx'), 'en'), 'en');
});

test('every indexed page has a title and description in every language', () => {
  for (const path of sitemapPaths) {
    const {meta} = pageRoute(path);
    for (const lang of languageIds) {
      assert.ok(meta[lang]?.title && meta[lang]?.description, path + ' ' + lang);
    }
  }
});

test('lists and country names follow the interface language, not just English or Chinese', () => {
  assert.equal(listSeparator('zh-CN'), '、');
  assert.equal(listSeparator('es'), ', ');
  assert.equal(listSeparator('en'), ', ');
  assert.equal(countryName('DE', 'es'), 'Alemania');
  assert.equal(countryName('DE', 'zh-CN'), '德国');
  assert.equal(countryName('DE', 'en'), 'Germany');
  assert.equal(countryName('global', 'en'), '');
});

test('names, lists and notes follow each language as data', () => {
  const names = {en: 'Huawei Cloud', zh: '华为云'};
  assert.equal(localName(names, 'zh-TW'), '华为云');
  assert.equal(localName(names, 'es'), 'Huawei Cloud', 'a language without its own name gets English');
  assert.equal(localName({zh: '火山引擎'}, 'es', 'Volcengine'), 'Volcengine');
  assert.equal(localName(undefined, 'en', 'x'), 'x');
  assert.deepEqual(['en', 'zh', 'es'].map(listSeparator), [', ', '、', ', ']);
  assert.deepEqual(['en', 'zh', 'es'].map(lang => withNote('Japan', 'JP', lang)), ['Japan (JP)', 'Japan（JP）', 'Japan (JP)']);
});
