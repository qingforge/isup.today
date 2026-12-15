import test from 'node:test';
import assert from 'node:assert/strict';
import {dnsFacts, followUps, probeOutcome, reachFindings} from '../../public/reach-check.js';

const probe = (country, city, statusCode, continent = 'EU') => ({probe: {country, city, continent, network: 'Example', asn: 64500},
  result: statusCode === null ? {status: 'failed', statusCode: null} : {status: 'finished', statusCode, timings: {total: 120}}});

test('a probe answer is any status; 403 and 5xx are told apart, and no status is no answer', () => {
  assert.equal(probeOutcome(probe('DE', 'Frankfurt', 200)).state, 'answered');
  assert.equal(probeOutcome(probe('DE', 'Frankfurt', 404)).state, 'answered');
  assert.equal(probeOutcome(probe('DE', 'Frankfurt', 403)).state, 'refused');
  assert.equal(probeOutcome(probe('DE', 'Frankfurt', 503)).state, 'server-error');
  assert.equal(probeOutcome(probe('DE', 'Frankfurt', null)).state, 'none');
});

test('only the browser failing reads as "only you", and every line names where it was seen', () => {
  const probes = [probe('US', 'Ashburn', 200, 'NA'), probe('DE', 'Frankfurt', 200), probe('JP', 'Tokyo', 200, 'AS')];
  const result = reachFindings({host: 'example.com', browser: {state: 'failed'}, probes});
  assert.equal(result.tone, 'caution');
  assert.deepEqual(result.lines, [{key: 'reachOnlyYou', values: {host: 'example.com', n: 3}}]);
  assert.equal(reachFindings({host: 'example.com', browser: {state: 'answered'}, probes}).lines[0].key, 'reachAllAnswered');
  assert.equal(reachFindings({host: 'example.com', browser: {state: 'skipped'}, probes}).lines[0].key, 'reachProbesAnswered');
});

test('some regions silent: the places are listed, and the browser line is separate', () => {
  const probes = [probe('US', 'Ashburn', 200, 'NA'), probe('DE', 'Frankfurt', null), probe('BR', 'São Paulo', null, 'SA')];
  const result = reachFindings({host: 'example.com', browser: {state: 'answered'}, probes, countryName: code => '[' + code + ']'});
  assert.deepEqual(result.lines, [
    {key: 'reachSomeNone', values: {host: 'example.com', places: 'Frankfurt · [DE], São Paulo · [BR]', n: 1, total: 3}},
    {key: 'reachBrowserAnswered', values: {host: 'example.com'}},
  ]);
});

test('all answers HTTP 403 are a likely regional refusal, not an outage', () => {
  const probes = [probe('US', 'Ashburn', 200, 'NA'), probe('CN', 'Shanghai', 403, 'AS')];
  const result = reachFindings({host: 'example.com', browser: {state: 'answered'}, probes});
  assert.equal(result.tone, 'good');
  assert.deepEqual(result.lines.map(line => line.key), ['reachAllAnswered', 'reachRefused']);
  assert.equal(result.lines[1].values.places, 'Shanghai · CN');
});

test('nobody got an answer, or only the browser did', () => {
  const silent = [probe('US', 'Ashburn', null, 'NA'), probe('DE', 'Frankfurt', null)];
  assert.equal(reachFindings({host: 'h', browser: {state: 'timeout'}, probes: silent}).lines[0].key, 'reachNobody');
  assert.equal(reachFindings({host: 'h', browser: {state: 'answered'}, probes: silent}).lines[0].key, 'reachOnlyBrowser');
  assert.equal(reachFindings({host: 'h', browser: {state: 'failed'}, probes: []}).lines[0].key, 'reachBrowserFailedNoProbes');
});

test('follow-ups: at most two measurements, from the first silent probe\'s country', () => {
  const probes = [probe('US', 'Ashburn', 200, 'NA'), probe('DE', 'Frankfurt', null), probe('BR', 'São Paulo', null, 'SA')];
  const plan = followUps({browser: {state: 'answered'}, probes, port: 443});
  assert.deepEqual(plan.map(({kind, scope, port}) => ({kind, scope, port})), [
    {kind: 'port', scope: 'DE', port: 443}, {kind: 'trace', scope: 'DE', port: undefined}]);
  // Only the browser failed: one route from a probe on the visitor's continent.
  const answered = [probe('US', 'Ashburn', 200, 'NA'), probe('DE', 'Frankfurt', 503)];
  assert.deepEqual(followUps({browser: {state: 'failed'}, probes: answered, port: 443}).map(item => [item.kind, item.scope]), [['trace', '']]);
  // Everything answered, or only server errors: nothing to follow up on the network.
  assert.deepEqual(followUps({browser: {state: 'answered'}, probes: answered, port: 443}), []);
  assert.deepEqual(followUps({browser: {state: 'failed'}, probes: [], port: 443}), []);
});

test('DNS from the browser: addresses, NXDOMAIN, other errors and no answer are kept apart', () => {
  assert.deepEqual(dnsFacts([{Status: 0, Answer: [{type: 5, data: 'x.example.'}, {type: 1, data: '192.0.2.1'}]}, {Status: 0, Answer: [{type: 28, data: '2001:db8::1'}]}]),
    {state: 'resolved', addresses: ['192.0.2.1', '2001:db8::1']});
  assert.deepEqual(dnsFacts([{Status: 3}, {Status: 3}]), {state: 'nxdomain', addresses: []});
  assert.deepEqual(dnsFacts([{Status: 2}, null]), {state: 'error', code: 2, addresses: []});
  assert.deepEqual(dnsFacts([{Status: 0}, {Status: 0}]), {state: 'empty', addresses: []});
  assert.deepEqual(dnsFacts([null, null]), {state: 'failed', addresses: []});
});
