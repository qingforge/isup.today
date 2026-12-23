import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pageRoute, sectionPreloads} from '../../worker/pages.mjs';
import {sectionModules} from '../../public/section-modules.js';

// routes.js reads window.location; give it a minimal stand-in.
globalThis.location = new URL('https://isup.today/');
const {canonicalHref, mineTabs, route, sectionsOf, toolIds, viewHref} = await import('../../public/routes.js');
const at = href => { globalThis.location = new URL(href, 'https://isup.today'); return route(); };

test('path and hash routes map to views', () => {
  assert.deepEqual(at('/').parts, ['cloud']);
  // AI services are a category of the services directory, by path and by the older hash.
  assert.deepEqual(at('/status/ai').parts, ['services']);
  assert.equal(at('/status/ai').params.get('category'), 'ai');
  assert.equal(at('/#ai').params.get('category'), 'ai');
  assert.deepEqual([at('/#ai?provider=openai').parts, at('/#ai?provider=openai').params.get('category')], [['services'], null]);
  assert.deepEqual(at('/status/services').parts, ['services']);
  assert.deepEqual(at('/tools/ping').parts, ['tools', 'gping']);
  assert.deepEqual(at('/#tools/ping').parts, ['tools', 'gping']);
  assert.deepEqual(at('/me/leak').parts, ['mine', 'leak']);
  assert.deepEqual(at('/status/region/asia/cn').parts, ['region', 'asia', 'cn']);
  assert.deepEqual(at('/#region/mea/africa').parts, ['region', 'mea', 'africa']);
});

test('incident permalinks select the event', () => {
  for (const href of ['/incidents/cloudflare/abc', '/incidents/cloudflare%3Aabc']) {
    const {parts, params} = at(href);
    assert.deepEqual(parts, ['incidents']);
    assert.equal(params.get('event'), 'cloudflare:abc');
    assert.equal(params.get('vendor'), 'cloudflare');
  }
});

test('unknown paths render the not-found view instead of the homepage', () => {
  assert.deepEqual(at('/does/not/exist').parts, ['notfound']);
});

test('the browser and the server agree on which pages exist', () => {
  const pages = [...toolIds.map(id => '/tools/' + id), ...mineTabs.map(id => '/me/' + id), '/', '/tools', '/tools/ping', '/me', '/check',
    '/check/claude', '/check/hosts', '/check/checks', '/check/split/major', '/status/region/asia', '/status/region/asia/cn',
    '/status/region/global', '/status/region/unspecified', '/status/observe', '/about/api', '/watch', '/incidents/aws/x'];
  const missing = ['/tools/nothing', '/tools/dns/x', '/check/nothing', '/check/claude/x', '/check/constructor', '/me/nothing', '/status/region/zz',
    '/status/region/asia/zz', '/status/region/eu/cn', '/check/split/x', '/about/x', '/status/x'];
  for (const path of pages) assert.ok(at(path).parts[0] !== 'notfound' && pageRoute(path), path);
  for (const path of missing) assert.ok(at(path).parts[0] === 'notfound' && !pageRoute(path), path);
});

test('viewHref and route are each other\'s inverse', () => {
  for (const [view, params, address] of [
    ['cloud', {region: 'asia'}, '/?region=asia'], ['incidents', {vendor: 'aws', scope: 'active'}, '/status/incidents?vendor=aws&scope=active'],
    ['maint', {}, '/status/maintenance'], ['services', {provider: 'npm'}, '/status/services?provider=npm'], ['region/asia/cn', {}, '/status/region/asia/cn'],
    ['network/claude', {}, '/check/claude'], ['split/major', {}, '/check/split/major'], ['watch', {tab: 'badge'}, '/watch?tab=badge'],
    ['about/api', {}, '/about/api'], ['mine/dir', {q: '8.8.8.8'}, '/me/dir#q=8.8.8.8'], ['tools/bgp', {target: '1.1.1.0/24'}, '/tools/bgp#target=1.1.1.0%2F24'],
  ]) {
    assert.equal(viewHref(view, params), address);
    const {parts, params: read} = at(address);
    assert.deepEqual([parts.join('/'), Object.fromEntries(read)], [view, params], address);
    assert.equal(canonicalHref(), null, address);
  }
  assert.equal(viewHref('mine/exit'), '/me');
});

test('older addresses move to the current form, and an address being checked leaves the query', () => {
  const modern = href => { at(href); return canonicalHref(); };
  assert.equal(modern('/#incidents?vendor=aws'), '/status/incidents?vendor=aws');
  assert.equal(modern('/check#split/major'), '/check/split/major');
  assert.equal(modern('/#tools/ping?target=isup.today'), '/tools/gping#target=isup.today');
  assert.equal(modern('/#ai?provider=openai'), '/status/services?provider=openai');
  assert.equal(modern('/#network/rules'), '/check');
  // Reloading "/tools/ip?target=…" would send the address to the server again; the fragment never leaves the browser.
  assert.equal(modern('/tools/ip?target=8.8.8.8&lang=en'), '/tools/ip#target=8.8.8.8');
  for (const href of ['/', '/tools/ip', '/tools/ip?lang=en', '/status/ai', '/#', '/status/incidents?vendor=aws', '/observe']) assert.equal(modern(href), null, href);
});

test('every page announces exactly the modules it needs beyond the shared ones', () => {
  const at = path => sectionPreloads(new URL('https://isup.today' + path));
  assert.equal(at('/watch'), '');
  assert.match(at('/'), /href="\/provider-votes\.js"/);
  assert.doesNotMatch(at('/'), /check\.js|toolbox\.js/);
  assert.match(at('/tools/dns'), /href="\/toolbox\.js"/);
  assert.doesNotMatch(at('/tools/dns'), /\/check\.js/);
  assert.match(at('/check/claude'), /href="\/check\.js"/);
  const announced = at('/me/speed').match(/href="[^"]+"/g);
  assert.ok(announced.includes('href="/check.js"') && announced.includes('href="/speed.js"'));
  assert.equal(new Set(announced).size, announced.length, 'a module two sections share is announced once');
});
test('the browser can load every section a page names', () => {
  const loader = readFileSync(new URL('../../public/sections.js', import.meta.url), 'utf8');
  const loadable = [...loader.matchAll(/'([\w-]+\.js)': \(\) => import\('\.\/\1'\)/g)].map(match => match[1]);
  assert.deepEqual(loadable.sort(), Object.keys(sectionModules).sort());
  for (const page of [['cloud'], ['region'], ['network'], ['split'], ['mine'], ['mine', 'speed'], ['tools']]) {
    assert.ok(sectionsOf(page).length);
    for (const section of sectionsOf(page)) assert.ok(loadable.includes(section), section);
  }
});
