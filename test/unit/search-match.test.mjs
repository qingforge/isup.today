import test from 'node:test';
import assert from 'node:assert/strict';
import {askedAbout, relevance} from '../../public/search-match.js';

const ping = {names: ['Global Ping', '全球 Ping', 'Ping global'], words: ['gping'], about: ['Network tools']};
const shop = {names: ['Shopify', 'Shopify'], words: ['shopify shopify.com'], about: ['Payments & shopping', '支付与购物', 'Pagos y compras']};

test('a name beats the words listed for an entry, and those beat a match inside a word', () => {
  assert.equal(relevance('global ping', ping), 5);
  assert.equal(relevance('Ping', ping), 4);
  assert.equal(relevance('support', {names: ['Xbox'], words: ['xbox support.xbox.com']}), 3);
  assert.equal(relevance('port', {names: ['Xbox'], words: ['xbox support.xbox.com']}), 2);
  assert.equal(relevance('hub', {names: ['GitHub']}), 2);
});

test('a description or group title counts from the start of a word only', () => {
  assert.equal(relevance('shopping', shop), 1);
  assert.equal(relevance('pay', shop), 1);
  assert.equal(relevance('ping', shop), 0);
  assert.equal(relevance('zzz', shop), 0);
});

test('in a script without spaces any character can start a word', () => {
  assert.equal(relevance('路由', {names: ['全球路由追踪']}), 4);
  assert.equal(relevance('购物', shop), 1);
  // Nor does a Chinese character before it keep a Latin word from starting.
  assert.equal(relevance('ping', {names: ['全球ping']}), 4);
});

test('a question asks about its subject', () => {
  for (const question of ['is github down?', 'is github down right now', 'github down', 'github is down', 'github status', 'github outage today',
    'github 挂了吗？', 'github是不是挂了', 'github 状态', '¿está caído github?', 'github está caído', 'estado de github']) {
    assert.equal(askedAbout(question), 'github', question);
  }
  assert.equal(askedAbout('微信崩了'), '微信');
  // Not a question; and nothing left to look for.
  assert.equal(askedAbout('global ping'), '');
  assert.equal(askedAbout('挂了'), '');
});
