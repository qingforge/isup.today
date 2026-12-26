import test from 'node:test';
import assert from 'node:assert/strict';
import {candidates} from '../../public/provider-candidates.js';
import {probeOnlyCatalog, serviceCatalog} from '../../public/service-catalog.js';
import {cloudProviders} from '../../public/registry.js';
import {providerVotes} from '../../worker/provider-votes.mjs';

test('nobody is asked to vote for a provider the site already tracks', () => {
  const tracked = [...Object.entries(serviceCatalog), ...Object.entries(probeOnlyCatalog), ...cloudProviders.map(provider => [provider.id, provider])];
  const names = new Set(tracked.flatMap(([id, {name}]) => [id, name.toLowerCase()]));
  for (const [id, {name}] of Object.entries(candidates)) {
    assert.ok(!names.has(id) && !names.has(name.toLowerCase()),
      `${name} is in the service directory: remove it from public/provider-candidates.js`);
  }
});

test('votes for providers that left the list are neither returned nor taken', async () => {
  const voter = 'a'.repeat(32);
  let batches = 0;
  const env = {
    OBSERVATIONS: {
      prepare: sql => ({sql, bind() { return this; }}),
      async batch() { batches++; return [{results: [{vendor: 'stripe', count: 4}]}, {results: [{vendor: 'stripe'}]}]; },
    },
    VOTE_WRITE: {async limit() { return {success: true}; }},
  };
  const read = await providerVotes(new Request('https://isup.today/api/provider-votes', {headers: {'x-isup-voter': voter}}), env);
  const {totals, selected} = await read.json();
  assert.deepEqual([Object.hasOwn(totals, 'stripe'), selected], [false, []]);
  const write = await providerVotes(new Request('https://isup.today/api/provider-votes', {method: 'POST',
    headers: {'x-isup-voter': voter, 'Content-Type': 'application/json'}, body: JSON.stringify({vendor: 'stripe', selected: true})}), env);
  assert.equal(write.status, 400);
  assert.equal(batches, 1, 'a refused vote never reaches the database');
});
