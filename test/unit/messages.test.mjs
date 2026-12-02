import test from 'node:test';
import assert from 'node:assert/strict';
import {languageIds} from '../../public/registry.js';
import {translate} from '../../public/translate.js';
import {dictionaries, fromRegion, message} from '../../worker/messages.mjs';
import {reachRegions} from '../../public/service-catalog.js';

test('the Worker has a dictionary for every interface language', () => {
  assert.deepEqual(Object.keys(dictionaries).sort(), [...languageIds].sort());
});

test('plural forms come from the language that supplies the string, never from the fallback', () => {
  const en = {exit: '{n} egress IPs', exit_one: '{n} egress IP', onlyEnglish: '{n} things', onlyEnglish_one: '{n} thing'};
  const zh = {exit: '{n} 个出口 IP'};
  const ru = {file: '{n} файла', file_one: '{n} файл', file_many: '{n} файлов'};
  const zhDict = {dictionary: zh, lang: 'zh', fallback: en, fallbackLang: 'en'};
  assert.equal(translate(zhDict, 'exit', {n: 1}), '1 个出口 IP');
  assert.equal(translate(zhDict, 'onlyEnglish', {n: 1}), '1 thing', 'a missing string falls back with its own plural forms');
  const ruDict = {dictionary: ru, lang: 'ru', fallback: en, fallbackLang: 'en'};
  assert.deepEqual([1, 3, 5, 21].map(n => translate(ruDict, 'file', {n})), ['1 файл', '3 файла', '5 файлов', '21 файл']);
  assert.equal(translate(zhDict, 'missing'), 'missing');
});

test('alert messages read naturally in every language, regions included', () => {
  for (const lang of languageIds) {
    for (const region of reachRegions) assert.doesNotMatch(fromRegion(lang, region), /^alertFrom/, lang + ' ' + region);
    const text = message(lang, 'alertRegionUnreachable', {host: 'a.example', service: 'A', where: fromRegion(lang, 'cn')});
    assert.doesNotMatch(text, /\{|alertFrom/);
  }
  assert.equal(message('zh', 'alertRegionUnreachable', {host: 'a.example', service: 'A', where: fromRegion('zh', 'cn')}), 'a.example（A）在中国大陆无法访问');
  assert.equal(message('es-MX', 'alertReasonNew'), 'Nuevo incidente', 'a regional variant uses its base language');
  assert.equal(message('fr', 'alertReasonNew'), 'New incident', 'an unsupported language gets English');
});
