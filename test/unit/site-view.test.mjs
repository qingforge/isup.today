import assert from 'node:assert/strict';
import test from 'node:test';
import {exitCountry, siteViewRows} from '../../public/site-view.js';

const state = (result, key) => result.rows.find(row=>row.key === key).state;
const exits = [{ip:'45.88.97.9', countryCode:'DE'}, {ip:'2003:e0::9', countryCode:'DE'}];

test('nothing is compared before the probes run', () => {
  const result = siteViewRows({});
  assert.deepEqual(result.rows.map(row=>[row.key, row.state]), [
    ['exit','unchecked'], ['dns','unchecked'], ['rtc','unchecked'], ['zone','unknown'], ['language','unknown'],
  ]);
  assert.equal(result.country, undefined);
});

test('one exit country is the reference for every comparison', () => {
  const result = siteViewRows({exits,
    dns:[{ip:'1.1.1.1', country:'DE'}, {ip:'8.8.8.8', anycast:true}],
    rtc:['45.88.97.9'],
    zone:{name:'Europe/Berlin', countries:['DE']},
    language:{tag:'de-DE', base:'de', spoken:['de']}});
  assert.equal(result.country, 'DE');
  for (const key of ['dns','rtc','zone','language']) assert.equal(state(result, key), 'match', key);
  assert.deepEqual(result.rows[1].values, {countries:['DE'], anycast:1, total:2});
});

test('signals that point elsewhere are marked as differing', () => {
  const result = siteViewRows({exits,
    dns:[{ip:'114.114.114.114', country:'CN'}],
    rtc:['203.0.113.7'],
    zone:{name:'Asia/Shanghai', countries:['CN']},
    language:{tag:'zh-CN', base:'zh', spoken:['de']}});
  for (const key of ['dns','rtc','zone','language']) assert.equal(state(result, key), 'differs', key);
  assert.deepEqual(result.rows[2].values.other, ['203.0.113.7']);
});

test('without one exit country nothing is claimed to match or differ', () => {
  const split = [{ip:'45.88.97.9', countryCode:'DE'}, {ip:'2003:e0::9', countryCode:'NL'}];
  assert.equal(exitCountry(split), undefined);
  const result = siteViewRows({exits:split, dns:[{ip:'1.1.1.1', country:'DE'}], zone:{name:'Europe/Berlin', countries:['DE']}});
  assert.equal(state(result, 'dns'), 'unknown');
  assert.equal(state(result, 'zone'), 'unknown');
  assert.deepEqual(result.rows[0].values.countries, ['DE','NL']);
});

test('WebRTC: no answer proves nothing, and only same-family addresses are compared', () => {
  assert.equal(state(siteViewRows({exits, rtc:[]}), 'rtc'), 'unknown');
  const v4only = [{ip:'45.88.97.9', countryCode:'DE'}];
  assert.equal(state(siteViewRows({exits:v4only, rtc:['2003:e0::1']}), 'rtc'), 'unknown');
});

test('only anycast resolvers leave the DNS location unknown', () => {
  assert.equal(state(siteViewRows({exits, dns:[{ip:'1.1.1.1', anycast:true}]}), 'dns'), 'unknown');
  assert.equal(state(siteViewRows({exits, dns:[]}), 'dns'), 'unknown');
});
