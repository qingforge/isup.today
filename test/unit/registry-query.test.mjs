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
