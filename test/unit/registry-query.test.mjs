import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registryQuery} from '../../worker/registry.mjs';

const en = JSON.parse(readFileSync(new URL('../../public/i18n/en.json', import.meta.url), 'utf8'));

// The toolbox shows these errors through t(); a code without a string reached visitors as a bare key.
test('every error the WHOIS and BGP endpoints return is a translated message', async () => {
  const source = readFileSync(new URL('../../worker/registry.mjs', import.meta.url), 'utf8');
  const calls = [...source.matchAll(/failure\(\d+,(.*)$/gm)].map(match => match[1]);
  const keys = new Set(calls.flatMap(rest => [...rest.matchAll(/'(\w+)'/g)].map(match => match[1])));
  assert.ok(keys.has('registryUseNetworkTool') && keys.has('registryInvalidTarget'), [...keys].join());
  for (const key of keys) assert.ok(Object.hasOwn(en, key), key);
  for (const target of ['8.8.8.8', '1.1.1.0/24', 'AS13335']) {
    const response = await registryQuery(new Request('https://isup.today/api/tools/rdap?target=' + encodeURIComponent(target)), 'rdap');
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {error: 'registryUseNetworkTool'}, target);
  }
});

// Runs one WHOIS lookup against registries that hold `records` (name → record, or a status code to refuse with).
async function whois(target, records) {
  const asked = [];
  const original = globalThis.fetch;
  globalThis.fetch = async url => {
    asked.push(String(url));
    const answer = records[String(url).split('/domain/')[1]] ?? 404;
    return typeof answer === 'number' ? new Response('', {status: answer}) : Response.json(answer);
  };
  try {
    const response = await registryQuery(new Request('https://isup.today/api/tools/rdap?target=' + target), 'rdap');
    return {status: response.status, body: await response.json(), asked};
  } finally { globalThis.fetch = original; }
}
const record = (ldhName, more = {status: ['active']}) => ({objectClassName: 'domain', ldhName, ...more});

test('a name below a registered domain gets that domain\'s record, and says so', async () => {
  const {status, body, asked} = await whois('www.github.com', {'github.com': record('GITHUB.COM')});
  assert.equal(status, 200);
  assert.equal(body.record.ldhName, 'GITHUB.COM');
  assert.equal(body.asked, 'www.github.com');
  assert.deepEqual(asked.map(url => url.split('/domain/')[1]), ['www.github.com', 'github.com']);
  // The domain itself is its own answer.
  const own = await whois('github.com', {'github.com': record('GITHUB.COM')});
  assert.equal(own.body.asked, undefined);
  assert.equal(own.asked.length, 1);
  // .ch calls a longer name malformed; .br answers with the registered domain at once.
  assert.equal((await whois('www.switch.ch', {'www.switch.ch': 400, 'switch.ch': record('switch.ch')})).body.asked, 'www.switch.ch');
  const brazil = await whois('www.globo.com.br', {'www.globo.com.br': record('globo.com.br')});
  assert.equal(brazil.body.asked, 'www.globo.com.br');
  assert.equal(brazil.asked.length, 1);
});

test('a WHOIS lookup asks registries at most three times', async () => {
  const deep = await whois('a.b.c.d.example.com', {});
  assert.equal(deep.status, 404);
  assert.deepEqual(deep.body, {error: 'registryNotFound'});
  assert.deepEqual(deep.asked.map(url => url.split('/domain/')[1]), ['a.b.c.d.example.com', 'd.example.com', 'example.com']);
});

test('an unregistered name is not passed off as a part of its registry\'s suffix', async () => {
  const free = await whois('not-registered.co.uk', {'co.uk': record('co.uk')});
  assert.equal(free.status, 404);
  assert.deepEqual(free.body, {error: 'registryNotFound', parent: 'co.uk'});
  assert.equal(free.asked.length, 1);
  assert.equal((await whois('www.bbc.co.uk', {'bbc.co.uk': record('bbc.co.uk')})).body.record.ldhName, 'bbc.co.uk');
  // .bw answers for a name nobody may register with a record that holds nothing.
  assert.equal((await whois('not-registered.bw', {'not-registered.bw': record('not-registered.bw', {notices: []})})).status, 404);
});

test('registries IANA does not list, or lists by http only, are asked over https; a suffix without one is said to have none', async () => {
  const bases = {'google.de': 'https://rdap.denic.de/', 'github.io': 'https://rdap.identitydigital.services/rdap/',
    'google.com.co': 'https://rdap.registry.co/com.co/', 't.co': 'https://rdap.registry.co/co/', 'google.us': 'https://rdap.nic.us/',
    'google.kg': 'https://rdap.cctld.kg/', 'google.mg': 'https://rdap.nic.mg/'};
  for (const [name, base] of Object.entries(bases)) {
    const {status, asked} = await whois(name, {[name]: record(name)});
    assert.equal(status, 200, name);
    assert.deepEqual(asked, [base + 'domain/' + name]);
  }
  const {status, body, asked} = await whois('www.example.jp', {});
  assert.equal(status, 404);
  assert.deepEqual(body, {error: 'registryUnsupported'});
  assert.deepEqual(asked, []);
});

test('a registry that is busy or down is not reported as an unregistered name', async () => {
  assert.deepEqual((await whois('www.github.com', {'www.github.com': 429})).body, {error: 'registryLimit'});
  assert.deepEqual((await whois('www.github.com', {'www.github.com': 503, 'github.com': record('github.com')})).body, {error: 'registryUnavailable'});
  assert.deepEqual((await whois('example.ch', {'example.ch': 400})).body, {error: 'registryUnavailable'});
});
