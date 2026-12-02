import {test} from 'node:test';
import assert from 'node:assert/strict';

// routes.js reads window.location; give it a minimal stand-in.
globalThis.location = new URL('https://isup.today/');
const {route} = await import('../../public/routes.js');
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
