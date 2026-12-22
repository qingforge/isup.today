import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assessmentDeductions, assessmentRows, trustScore, trustGrade} from '../../public/egress-assessment.js';

const rows = flags => Object.entries(assessmentDeductions).map(([key, points]) => [key, points, flags[key] ?? false]);

test('two or more exits zero the trust score whatever else is found', () => {
  assert.deepEqual(trustScore(rows({}), true), {score: 0, evaluated: 6, grade: 'scoreRisk'});
  assert.equal(trustScore(rows({}).map(([key, points]) => [key, points, null]), true).score, 0);
});

test('an exit IP outside the service\'s supported regions zeroes the score, however clean the rest', () => {
  assert.deepEqual(trustScore(rows({}), false, true), {score: 0, evaluated: 6, grade: 'scoreRisk'});
  assert.equal(trustScore(rows({}), false, false).score, 100);
});

test('each finding deducts its points from 100', () => {
  assert.deepEqual(assessmentDeductions, {hosting: 25, rtc: 15, timezone: 10, dns: 10, language: 5, relay: 30});
  assert.deepEqual(trustScore(rows({}), false), {score: 100, evaluated: 6, grade: 'scoreClean'});
  assert.equal(trustScore(rows({hosting: true}), false).score, 75);
  assert.equal(trustScore(rows({hosting: true, rtc: true, timezone: true, dns: true, language: true, relay: true}), false).score, 5);
  assert.equal(trustScore(rows({hosting: true, relay: true, rtc: true, timezone: true, dns: true}).concat([['extra', 40, true]]), false).score, 0, 'never below 0');
});

test('unevaluated factors deduct nothing and withhold the grade', () => {
  const partial = rows({hosting: true}).map((row, index) => index > 2 ? [row[0], row[1], null] : row);
  assert.deepEqual(trustScore(partial, false), {score: 75, evaluated: 3, grade: null});
  assert.deepEqual(trustScore(rows({}).map(([key, points]) => [key, points, null]), false), {score: null, evaluated: 0, grade: null});
});

test('grades: 85 clean, 70 good, 50 fair, below that risk', () => {
  assert.deepEqual([100, 85, 84, 70, 69, 50, 49, 0].map(trustGrade),
    ['scoreClean', 'scoreClean', 'scoreGood', 'scoreGood', 'scoreFair', 'scoreFair', 'scoreRisk', 'scoreRisk']);
});

test('assessment compares WebRTC addresses only within the exit\'s address family', () => {
  const flag = (input, key) => assessmentRows({ip: '203.0.113.7', ...input}).find(([name]) => name === key)[2];
  assert.equal(flag({rtc: ['2001:db8::1']}, 'rtc'), null);
  assert.equal(flag({rtc: ['203.0.113.7']}, 'rtc'), false);
  assert.equal(flag({rtc: ['198.51.100.2']}, 'rtc'), true);
  assert.equal(flag({country: 'DE', zones: ['DE', 'AT']}, 'timezone'), false);
  assert.equal(flag({country: 'US', zones: ['DE']}, 'timezone'), true);
});
