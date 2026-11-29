import {test} from 'node:test';
import assert from 'node:assert/strict';

// routes.js reads window.location; give it a minimal stand-in.
globalThis.location = new URL('https://isup.today/');
const {route} = await import('../../public/routes.js');
const at = href => { globalThis.location = new URL(href, 'https://isup.today'); return route(); };

test('path and hash routes map to views', () => {
  assert.deepEqual(at('/').parts, ['cloud']);
  assert.deepEqual(at('/status/ai').parts, ['ai']);
  assert.deepEqual(at('/status/services').parts, ['services']);
  assert.deepEqual(at('/tools/ping').parts, ['tools', 'gping']);
  assert.deepEqual(at('/#tools/ping').parts, ['tools', 'gping']);
  assert.deepEqual(at('/me/leak').parts, ['mine', 'leak']);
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
