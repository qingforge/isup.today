import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {areas, titlePlaces} from '../../public/region-classification.js';
import {siteRegionIds, subRegionIds, subRegionParent, subRegions} from '../../public/registry.js';

// Titles seen on production in November and December 2026.
test('the place a title ends with is read however it is written, and nothing else is taken for a place', () => {
  const read = title => { const places = titlePlaces(title); return places && [places.join('|'), areas(places).regions.join()]; };
  for (const [title, places, regions] of [
    ['Network Performance Issues in Asia Pacific', 'Asia Pacific', 'asia,oc'],
    ['Elevated R2 errors for buckets in APAC region', 'Asia Pacific', 'asia,oc'],
    ['Cloudflare Dashboard issues in EU region', 'Europe', 'eu'],
    ['Increased latency and errors for Workflows, Pages, and Workers Builds in WNAM', 'Western North America', 'na'],
    ['Elevated R2 latency for North America region', 'North America', 'na'],
    ['Increased Errors for Durable Objects and Downstream Services in Paris datacenter', 'Paris', 'eu'],
    ['Network Performance Issues in Washington, DC datacenter (IAD)', 'Washington, DC', 'na'],
    ['Network Performance Issues in Dallas–Fort Worth', 'Dallas–Fort Worth', 'na'],
    ['Increased HTTP 5xx Errors in Bangkok, Thailand region', 'Bangkok|Thailand', 'asia'],
    ['Network Performance Issues in Luoyang Beijiao, China', 'China', 'asia'],
    ['Network performance issues in Los Angeles (LAX) and Frankfurt (FRA) datacenters', 'Los Angeles|Frankfurt', 'na,eu'],
    ['Degraded connectivity between Europe and Asia Pacific', 'Europe|Asia Pacific', 'eu,asia,oc'],
    ['R2 elevated errors and timeouts for requests from South America', 'South America', 'sa'],
    ['Delays across London, Paris, and Berlin.', 'London|Paris|Berlin', 'eu'],
  ]) assert.deepEqual(read(title), [places, regions], title);
  for (const title of ['Workers for Platforms deploy errors in Wrangler', 'Increased errors with Cloudflare Workers and Pages Uploads',
    'Availability issues affecting Workers AI Deepgram models', 'Increased errors in Western dashboards', 'Billing issues for us',
    'Errors in Workers KV, D1', 'Elevated error rates on subset of R2 requests', '', undefined]) assert.equal(titlePlaces(title), null, String(title));
  assert.deepEqual(areas(['Asia Pacific (Mumbai)']).regions, ['asia']);
});

const sub = label => areas([label]).subregions;

test('every sub-region belongs to a site region', () => {
  for (const {id, parent} of subRegions) assert.ok(siteRegionIds.includes(parent), id);
  assert.equal(new Set(subRegionIds).size, subRegionIds.length);
});

test('provider codes and place names find their sub-region, and the sub-region its parent', () => {
  const cases = {
    cn: ['China (Beijing)', 'cn-hangzhou', 'cn-wulanchabu-gic-1', 'China North 2 Finance', 'Huhhot', 'ap-guangzhou', 'ap-shanghai-fsi', 'Zhengzhou'],
    eastasia: ['China (Hong Kong)', 'cn-hongkong', 'Asia - Hong Kong - (HKG)', 'ap-northeast-1', 'ap-east-1', 'asia-east1', 'Seoul', 'Japan (Tokyo)', 'East Asia', 'ap-taipei'],
    southasia: ['Asia - Mumbai, India - (BOM)', 'ap-south-1', 'asia-south2', 'Central India', 'ap-mumbai'],
    seasia: ['Singapore', 'ap-southeast-1', 'ap-southeast-3', 'ap-southeast-5', 'ap-southeast-7', 'Malaysia (Johor)', 'Philippines (Manila)', 'asia-southeast2', 'Southeast Asia'],
    me: ['UAE (Dubai)', 'me-central-1', 'me-south-1', 'il-central-1', 'Saudi Arabia', 'Qatar Central'],
    africa: ['af-south-1', 'africa-south1', 'Africa - Lagos, Nigeria - (LOS)', 'South Africa North'],
  };
  for (const [id, labels] of Object.entries(cases)) {
    for (const label of labels) {
      const result = areas([label]);
      assert.deepEqual(result.subregions, [id], label);
      assert.ok(result.regions.includes(subRegionParent(id)), label);
      assert.equal(result.unspecified, false, label);
    }
  }
});

test('places outside the split regions, and Oceania codes, get no sub-region', () => {
  for (const label of ['East US', 'eu-west-1', 'Frankfurt', 'ap-southeast-2', 'ap-southeast-4', 'ap-southeast-6', 'Sydney', 'sa-east-1', 'Indiana']) {
    assert.deepEqual(sub(label), [], label);
  }
  assert.deepEqual(areas(['ap-southeast-6']).regions, ['oc']);
  assert.deepEqual(sub('Middle East & Africa').sort(), ['africa', 'me']);
  assert.deepEqual(areas(['cn-hangzhou', 'Tokyo']).subregions.sort(), ['cn', 'eastasia']);
});

test('real Asian and Middle Eastern incident locations from production snapshots almost all find a sub-region', () => {
  const labels = new Set();
  const walk = value => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value.locations)) for (const label of value.locations) labels.add(label);
    Object.values(value).forEach(walk);
  };
  for (const file of ['status.json', 'region-history.json', 'maintenance.json']) {
    walk(JSON.parse(readFileSync(new URL('../fixtures/' + file, import.meta.url), 'utf8')));
  }
  const split = [...labels].filter(label => areas([label]).regions.some(id => id === 'asia' || id === 'mea'));
  const missing = split.filter(label => !sub(label).length);
  assert.ok(split.length > 50, 'the snapshots hold enough labels to judge');
  assert.ok(missing.length / split.length < 0.05, 'without a sub-region: ' + missing.join(' | '));
});

test('incident filters accept sub-regions, for new events and for archived ones without the field', async () => {
  const {matchesRegion} = await import('../../worker/region-history.mjs');
  const current = {regions: ['asia'], subregions: ['cn'], global: false, locations: ['cn-hangzhou']};
  const archived = {regions: ['asia'], global: false, locations: ['China (Hong Kong)']};
  const everywhere = {regions: [], global: true, locations: []};
  assert.deepEqual(['cn', 'eastasia', 'asia', 'me'].map(id => matchesRegion(current, id)), [true, false, true, false]);
  assert.deepEqual(['cn', 'eastasia'].map(id => matchesRegion(archived, id)), [false, true]);
  assert.ok(matchesRegion(everywhere, 'africa'), 'global events concern every sub-region');
});

// A location is in one place. A pattern that puts it in two distant site regions has matched a word it should not
// ("wales" in "New South Wales", "jersey" in "New Jersey"), which a new sub-region's patterns easily do.
test('no location lands in two site regions', () => {
  const labels = new Set(['Australia East (New South Wales)', 'Australia Southeast (Victoria)', 'Asia Pacific (Sydney)',
    'Asia Pacific (Melbourne)', 'New Jersey', 'New Mexico', 'New South Wales', 'New Caledonia', 'US East (N. Virginia)',
    'Canada (Montreal)', 'Mexico (Central)', 'South America (São Paulo)', 'Europe (Frankfurt)', 'Europe (Zurich)',
    'Middle East (UAE)', 'Israel (Tel Aviv)', 'Africa (Cape Town)', 'Asia Pacific (Jakarta)', 'Asia Pacific (Hong Kong)']);
  const collect = value => {
    if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === 'object') {
      for (const [field, inner] of Object.entries(value)) {
        if (field === 'locations') [].concat(inner).forEach(label => typeof label === 'string' && labels.add(label));
        collect(inner);
      }
    }
  };
  for (const name of ['status.json', 'ai-status.json', 'region-history.json', 'maintenance.json']) {
    collect(JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8')));
  }
  assert.ok(labels.size > 100, 'fixtures still carry locations');
  for (const label of labels) {
    const {regions, subregions} = areas([label]);
    assert.ok(regions.length <= 1, `${label}: ${regions.join(' + ')}`);
    for (const id of subregions) assert.ok(regions.includes(subRegionParent(id)), `${label}: ${id} outside ${regions}`);
  }
});
