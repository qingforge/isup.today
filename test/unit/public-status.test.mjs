import test from 'node:test';
import assert from 'node:assert/strict';
import {statusBadge} from '../../worker/public-status.mjs';

const quiet = async id => ({id, availability: 'fresh', incidents: []});
const badge = async query => (await statusBadge(new URL('https://isup.today/badge/v/alibaba.svg' + query), quiet, quiet)).text();

test('badges are written in any interface language, with the provider name in that language', async () => {
  assert.match(await badge('?lang=en'), /aria-label="Alibaba Cloud · No incidents reported"/);
  assert.match(await badge('?lang=zh'), /aria-label="阿里云 · 无公开事件"/);
  assert.match(await badge('?lang=es-MX'), /aria-label="Alibaba Cloud · Sin incidentes informados"/);
  assert.match(await badge('?lang=xx'), /No incidents reported/, 'an unknown language gets English');
});

test('a feed says what it holds: AI services only when subscribed to', async () => {
  const {statusFeed} = await import('../../worker/public-status.mjs');
  const source = {availability: 'fresh', incidents: []};
  const describe = async query => /<description>([^<]*)</.exec(await (await statusFeed(new URL('https://isup.today/feed.xml' + query), async () => source, async () => source)).text())[1];
  assert.equal(await describe(''), 'Official cloud incidents.');
  assert.equal(await describe('?w=v-aws'), 'Official incidents of the subscribed providers, regions and services.');
});
