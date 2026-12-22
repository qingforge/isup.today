import assert from 'node:assert/strict';
import test from 'node:test';
import {countryPolicy, exitRegions, regionPolicies, regionSupport, servicePolicies} from '../../public/service-regions.js';
import {serviceProfiles} from '../../public/service-profiles.js';

const region = new Intl.DisplayNames(['en'], {type:'region'});

test('every policy is a sorted, duplicate-free list of current ISO 3166 codes with its source and date', () => {
  for (const [key, policy] of Object.entries(regionPolicies)) {
    assert.ok(['allow','deny'].includes(policy.kind), key);
    assert.match(policy.source, /^https:\/\//, key);
    assert.match(policy.checked, /^\d{4}-\d{2}-\d{2}$/, key);
    assert.deepEqual(policy.codes, [...new Set(policy.codes)].sort(), key);
    for (const code of policy.codes) {
      assert.match(code, /^[A-Z]{2}$/, `${key} ${code}`);
      assert.notEqual(region.of(code), code, `${key} ${code} is not a region`);
      assert.ok(!['UK','FX','DY','HV','TP','YU','BU','ZR'].includes(code), `${key} uses the deprecated ${code}`);
    }
  }
  // Spot checks against the published pages, read on the date in `checked`.
  assert.equal(regionPolicies.anthropic.codes.length, 185);
  assert.equal(regionPolicies.openai.codes.length, 208);
  assert.equal(regionPolicies.antigravity.codes.length, 224);
});

test('each policy is tied to a service the site checks', () => {
  for (const [service, policy] of Object.entries(servicePolicies)) {
    assert.ok(Object.hasOwn(serviceProfiles, service), service);
    assert.ok(Object.hasOwn(regionPolicies, policy), policy);
  }
});

test('listed, unlisted and the places the lists treat differently', () => {
  const {anthropic, openai, antigravity, github} = regionPolicies;
  assert.equal(countryPolicy(anthropic, 'US').state, 'listed');
  for (const policy of [anthropic, openai]) {
    for (const country of ['CN','HK','MO','RU','IR']) assert.equal(countryPolicy(policy, country).state, 'unlisted', country);
  }
  assert.equal(countryPolicy(antigravity, 'HK').state, 'listed');
  // Anthropic's territories follow the listed country; OpenAI names its own and leaves Puerto Rico out.
  assert.deepEqual(countryPolicy(anthropic, 'PR'), {state:'territory', via:'US'});
  assert.equal(countryPolicy(openai, 'PR').state, 'unlisted');
  assert.equal(countryPolicy(anthropic, 'UA').state, 'partial');
  assert.equal(countryPolicy(github, 'RU').state, 'restricted');
  assert.equal(countryPolicy(github, 'CN').state, 'clear');
  assert.equal(countryPolicy(github, 'UA').state, 'partial');
});

test('Cloudflare placeholders are not countries', () => {
  for (const country of ['XX','T1','', undefined, 'usa']) {
    assert.equal(countryPolicy(regionPolicies.anthropic, country).state, 'unknown', String(country));
  }
});

test('one country outside the policy decides the summary; unknown countries do not count', () => {
  const policy = regionPolicies.anthropic;
  assert.equal(regionSupport(policy, []).state, 'unknown');
  assert.equal(regionSupport(policy, ['XX']).state, 'unknown');
  assert.equal(regionSupport(policy, ['JP','JP','XX']).state, 'covered');
  assert.equal(regionSupport(policy, ['JP','UA']).state, 'partial');
  assert.equal(regionSupport(policy, ['JP','HK','UA']).state, 'outside');
  assert.equal(regionSupport(policy, ['JP','HK']).rows.length, 2);
  assert.equal(regionSupport(regionPolicies.github, ['US','RU']).state, 'outside');
  assert.equal(regionSupport(regionPolicies.github, ['CN']).state, 'covered');
});

test('each exit IP is placed by the service edge first and by the IP database where the edge gave nothing', () => {
  const policy = regionPolicies.anthropic;
  const result = exitRegions(policy, [
    {ip:'103.152.220.9', edge:'HK', ipdb:'HK'},
    {ip:'103.152.220.10', edge:'HK', ipdb:'HK'},
    {ip:'160.79.106.16', edge:undefined, ipdb:'US'},
  ]);
  assert.equal(result.state, 'outside');
  assert.deepEqual(result.groups.map(group=>[group.country, group.from, group.state, group.ips.length]),
    [['HK','edge','unlisted',2], ['US','ipdb','listed',1]]);
});

test('one IP placed outside the list by either source puts the service outside', () => {
  // The edge places the IP in Singapore (listed), the IP database in China (not listed): outside.
  const result = exitRegions(regionPolicies.openai, [{ip:'45.88.97.9', edge:'SG', ipdb:'CN'}]);
  assert.equal(result.state, 'outside');
  assert.deepEqual(result.groups[0], {edge:'SG', ipdb:'CN', country:'SG', from:'edge', state:'listed',
    ips:['45.88.97.9'], conflict:true, ipdbState:'unlisted', outside:true});
  assert.deepEqual(result.outside, [{ip:'45.88.97.9', country:'CN', from:'ipdb'}]);
  // Twenty listed IPs and one unlisted one: outside, naming only that one.
  const pool = Array.from({length:20}, (_, n)=>({ip:'160.79.106.' + n, edge:'US', ipdb:'US'}));
  const mixed = exitRegions(regionPolicies.anthropic, [...pool, {ip:'103.152.220.9', edge:'HK', ipdb:'HK'}]);
  assert.equal(mixed.state, 'outside');
  assert.deepEqual(mixed.outside, [{ip:'103.152.220.9', country:'HK', from:'edge'}]);
  // Two countries that both sit on the list are no conflict and stay covered.
  const agreed = exitRegions(regionPolicies.openai, [{ip:'45.88.97.9', edge:'SG', ipdb:'MY'}]);
  assert.equal(agreed.groups[0].conflict, false);
  assert.equal(agreed.state, 'covered');
  assert.deepEqual(agreed.outside, []);
});

test('an exit placed by neither source is listed and leaves the summary unknown', () => {
  const result = exitRegions(regionPolicies.anthropic, [{ip:'45.88.97.9', edge:'XX'}]);
  assert.equal(result.state, 'unknown');
  assert.equal(result.groups[0].state, 'unknown');
});
