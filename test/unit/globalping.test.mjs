import {test} from 'node:test';
import assert from 'node:assert/strict';
import {measurementBody} from '../../worker/globalping.mjs';

test('automatic single-probe tools use the visitor continent', () => {
  const body = measurementBody({kind: 'trace', target: 'example.com'}, 'EU');
  assert.deepEqual(body.locations, [{continent: 'EU', limit: 1}]);
  assert.equal(body.limit, undefined);
});

test('an unknown continent falls back to any probe', () => {
  assert.equal(measurementBody({kind: 'trace', target: 'example.com'}, 'XX').limit, 1);
  assert.equal(measurementBody({kind: 'trace', target: 'example.com'}).limit, 1);
});

test('an explicit country wins over the visitor continent', () => {
  assert.deepEqual(measurementBody({kind: 'port', target: 'example.com', port: 443, scope: 'DE'}, 'NA').locations, [{country: 'DE', limit: 1}]);
});

test('private, loopback and malformed targets are rejected', () => {
  for (const target of ['127.0.0.1', '10.0.0.1', '192.168.1.1', 'localhost', '', 'a b']) {
    assert.equal(measurementBody({kind: 'gping', target}, 'NA'), null, target);
  }
  assert.equal(measurementBody({kind: 'port', target: 'example.com', port: 70000}), null);
  assert.equal(measurementBody({kind: 'nmap', target: 'example.com'}), null);
});

test('global HTTP and CDN checks ask one probe per area; CDN only needs headers', () => {
  const web = measurementBody({kind: 'ghttp', target: 'https://example.com/a'}, 'EU');
  assert.equal(web.type, 'http');
  assert.equal(web.measurementOptions.request.method, 'GET');
  assert.equal(web.measurementOptions.request.path, '/a');
  assert.ok(web.locations.length > 3 && web.locations.every(location => location.limit === 1));
  const edge = measurementBody({kind: 'cdn', target: 'example.com', scope: 'asia'});
  assert.equal(edge.measurementOptions.request.method, 'HEAD');
  assert.deepEqual(edge.locations, [{continent: 'AS', limit: 1}]);
  assert.equal(measurementBody({kind: 'ghttp', target: 'http://localhost/'}), null);
  assert.equal(measurementBody({kind: 'cdn', target: 'example.com', scope: 'mars'}), null);
});

test('the port check asks one probe per region when given an area', () => {
  const body = measurementBody({kind: 'port', target: 'example.com', port: 443, scope: 'world'}, 'NA');
  assert.deepEqual(body.measurementOptions, {protocol: 'TCP', packets: 3, port: 443});
  assert.ok(body.locations.length > 1);
  assert.ok(body.locations.every(location => location.limit === 1));
  assert.deepEqual(measurementBody({kind: 'port', target: 'example.com', port: 443, scope: 'DE'}, 'NA').locations, [{country: 'DE', limit: 1}]);
  assert.equal(measurementBody({kind: 'port', target: 'example.com', port: 443, scope: 'mars'}), null);
});

test('traceroute runs as MTR with three packets a hop, for up to 30 hops', () => {
  const body = measurementBody({kind: 'trace', target: 'example.com'}, 'EU');
  assert.equal(body.type, 'mtr');
  assert.equal(body.measurementOptions.packets, 3);
  assert.equal(measurementBody({kind: 'mtr', target: 'example.com'}, 'EU').measurementOptions.packets, 10);
});

test('a single-probe check runs from any one country, and nothing else passes as a scope', () => {
  assert.deepEqual(measurementBody({kind: 'trace', target: 'example.com', scope: 'BR'}, 'NA').locations, [{country: 'BR', limit: 1}]);
  assert.deepEqual(measurementBody({kind: 'port', target: 'example.com', port: 443, scope: 'ZA'}, 'NA').locations, [{country: 'ZA', limit: 1}]);
  for (const scope of ['br', 'BRA', 'B', '{"continent":"EU"}']) assert.equal(measurementBody({kind: 'trace', target: 'example.com', scope}, 'NA'), null, scope);
});
