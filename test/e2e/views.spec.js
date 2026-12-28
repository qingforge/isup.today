import {expect, test} from '@playwright/test';
import {mockApis} from './helpers.js';

test.beforeEach(async ({page}) => { await mockApis(page); });

test('the header keeps the status sources behind an info button', async ({page}) => {
  await page.goto('/');
  const info = page.locator('#statusInfo');
  await expect(info).toHaveAttribute('aria-label', /\d+\/\d+/);
  await expect(page.locator('#statusPopover')).toBeHidden();
  await info.click();
  await expect(page.locator('#statusPopover')).toBeVisible();
  await expect(info).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#statusPopover a[href="/about"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#statusPopover')).toBeHidden();
  await expect(info).toBeFocused();
});

test('a single-service check lists every service in one row, and rules export is gone', async ({page}) => {
  await page.goto('/#network/claude');
  const picker = page.locator('#servicePicker');
  await expect(picker).toBeVisible();
  await expect(picker.locator('a')).toHaveCount(7);
  await expect(picker.locator('a[aria-current="page"]')).toHaveAttribute('href', '/check/claude');
  await picker.locator('a[href="/check/chatgpt"]').click();
  await expect(picker.locator('a[aria-current="page"]')).toHaveAttribute('href', '/check/chatgpt');
  await expect(page.locator('#rulesPane')).toHaveCount(0);
  await page.goto('/#network/rules');
  await expect(page.locator('#overviewPane')).toBeVisible();
  await expect(picker).toBeHidden();
});

const traceHops = [
  ['192.168.1.1', [1.2]], ['61.152.1.1', [6.4]], ['154.54.1.1', [132.5]], ['62.115.212.212', [140.1]], [null, []], ['1.1.1.1', [150.4]],
];
const hopRecords = {
  '61.152.1.1': {geo: {cc: 'CN', city: 'Shanghai', lat: 31.23, lon: 121.47}, routing: {origins: [{asn: 4812, org: 'China Telecom'}]}},
  '154.54.1.1': {geo: {cc: 'US', city: 'Los Angeles', lat: 34.05, lon: -118.24}, routing: {origins: [{asn: 174, org: 'Cogent'}]}},
  // Only the registry's country is known: that is where the owner is registered, not where the router stands.
  '62.115.212.212': {geo: {level: 'country', cc: 'SE', rule: 'registry', confidence: 0.3}, routing: {origins: [{asn: 1299, org: 'Arelion'}]}},
  '1.1.1.1': {geo: {level: 'anycast', cc: 'AU'}, routing: {origins: [{asn: 13335, org: 'Cloudflare'}]}},
};

test('route tracing names each hop\'s operator and place and draws the located path', async ({page}) => {
  let looked = [];
  await page.route('**/api/tools/probes', route => route.fulfill({json: {id: 'trace1'}}));
  await page.route('**/api/tools/probes/trace1', route => route.fulfill({json: {
    // Traceroute runs as MTR (30 hops rather than traceroute's 20).
    id: 'trace1', type: 'mtr', status: 'finished', target: '1.1.1.1',
    createdAt: '2026-11-26T05:00:00Z', updatedAt: '2026-11-26T05:00:04Z', measurementOptions: {},
    results: [{probe: {city: 'Shanghai', country: 'CN', latitude: 31.2, longitude: 121.5, network: 'China Telecom', asn: 4812},
      result: {status: 'finished', resolvedAddress: '1.1.1.1', rawOutput: 'raw',
        hops: traceHops.map(([ip, rtts]) => ({resolvedAddress: ip, resolvedHostname: ip, asn: [], timings: rtts.map(rtt => ({rtt})),
          stats: {min: rtts[0] ?? 0, avg: rtts[0] ?? 0, max: rtts[0] ?? 0, total: 3, rcv: rtts.length ? 3 : 0, drop: rtts.length ? 0 : 3, loss: rtts.length ? 0 : 100}}))}}],
  }}));
  await page.route('**/api/ip/bulk', route => {
    const {ips} = JSON.parse(route.request().postData());
    looked = looked.concat(ips);
    route.fulfill({json: {results: Object.fromEntries(ips.map(ip => [ip, {ip, ...hopRecords[ip]}]))}});
  });
  await page.goto('/#tools/trace');
  await page.fill('#toolTarget', '1.1.1.1');
  await page.click('#measureSubmit');
  const rows = page.locator('.probe-single-path .probe-table tbody tr');
  await expect(rows).toHaveCount(6, {timeout: 15000});
  await expect(rows.nth(0)).toContainText('内网地址');
  await expect(rows.nth(1)).toContainText('AS4812 · China Telecom');
  await expect(rows.nth(1)).toContainText('Shanghai · CN');
  await expect(rows.nth(2)).toContainText('Los Angeles · US');
  await expect(rows.nth(3)).toContainText('AS1299 · Arelion');
  await expect(rows.nth(3).locator('.probe-hop-place')).toHaveText('—');
  await expect(rows.nth(5)).toContainText('Anycast');
  // Private addresses never leave the browser.
  expect(looked.sort()).toEqual(['1.1.1.1', '154.54.1.1', '61.152.1.1', '62.115.212.212']);
  // The Shanghai hop shares the probe's stop; the anycast destination has no place on the map.
  await expect(page.locator('.probe-route-map .probe-route g')).toHaveCount(2);
  await expect(page.locator('.probe-route-map figcaption')).toContainText('已定位 2 处跳点');
});

test('an MTR hop the round trip rules out has no place, and on a phone loss and latency stay on screen', async ({page}) => {
  const hop = (ip, min) => ({resolvedAddress: ip, resolvedHostname: ip, asn: [], timings: [{rtt: min}],
    stats: {min, avg: min + 1, max: min + 3, stDev: 0.4, total: 10, rcv: 9, drop: 1, loss: 10}});
  await page.route('**/api/tools/probes', route => route.fulfill({json: {id: 'mtr1'}}));
  await page.route('**/api/tools/probes/mtr1', route => route.fulfill({json: {
    id: 'mtr1', type: 'mtr', status: 'finished', target: '1.1.1.1', createdAt: '2026-11-26T05:00:00Z', updatedAt: '2026-11-26T05:00:04Z',
    measurementOptions: {packets: 10}, results: [{probe: {city: 'Buffalo', country: 'US', latitude: 42.89, longitude: -78.88},
      result: {status: 'finished', resolvedAddress: '1.1.1.1', rawOutput: 'raw', hops: [hop('154.54.1.1', 0.8), hop('154.54.1.2', 64), hop('1.1.1.1', 65)]}}]}}));
  const asked = new Map();
  await page.route('**/api/ip/bulk', route => {
    const {ips} = JSON.parse(route.request().postData());
    // The first answer defers the destination, as a cold database does.
    route.fulfill({json: {results: Object.fromEntries(ips.map(ip => {
      asked.set(ip, (asked.get(ip) || 0) + 1);
      return [ip, ip === '1.1.1.1' && asked.get(ip) === 1 ? {ip, deferred: true} : {ip, ...hopRecords[ip.replace('1.2', '1.1')]}];
    }))}});
  });
  await page.goto('/#tools/mtr');
  await page.fill('#toolTarget', '1.1.1.1');
  await page.click('#measureSubmit');
  const rows = page.locator('.probe-mtr-table tbody tr');
  await expect(rows).toHaveCount(3, {timeout: 15000});
  await expect(rows.nth(0).locator('.probe-hop-place')).toHaveText('位置不符');
  await expect(rows.nth(0).locator('.probe-hop-place')).toHaveAttribute('title', /Los Angeles · US.*Buffalo/);
  await expect(rows.nth(1).locator('.probe-hop-place')).toHaveText('Los Angeles · US');
  await expect(rows.nth(2)).toContainText('AS13335 · Cloudflare');
  await expect(page.locator('.probe-route-map figcaption')).toContainText('另有 1 处');
  await expect(rows.nth(0).locator('.probe-loss')).toBeVisible();
  const width = page.viewportSize().width;
  if (width <= 640) for (const cell of await rows.nth(0).locator('td:visible').all()) {
    const box = await cell.boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
});

test('BGP draws sampled paths as a graph and WHOIS shows the registration term', async ({page}) => {
  await page.route('**/api/tools/bgp?*', route => route.fulfill({json: {resource: '1.1.1.0/24', prefix: '1.1.1.0/24', origins: [13335],
    originInfo: [{asn: 13335, holder: 'CLOUDFLARENET', rpki: 'valid', upstreams: [174]}], visibility: {v4: {seen: 330, total: 333}},
    paths: [{path: [3333, 1299, 13335], count: 40}, {path: [6939, 6939, 13335], count: 30}]}}));
  await page.goto('/#tools/bgp?target=1.1.1.0%2F24');
  const graph = page.locator('.bgp-graph');
  await expect(graph).toBeVisible({timeout: 15000});
  // Prepending (6939 6939) is one node; the origin is marked.
  await expect(graph.locator('.bgp-node')).toHaveCount(4);
  await expect(graph.locator('.bgp-node[data-origin="true"]')).toHaveAttribute('href', '/tools/bgp#target=AS13335');

  await page.route('**/api/tools/rdap?*', route => route.fulfill({json: {source: 'https://rdap.verisign.com/com/v1/',
    target: 'https://rdap.verisign.com/com/v1/domain/example.com', record: {ldhName: 'EXAMPLE.COM', entities: [],
      events: [{eventAction: 'registration', eventDate: '2016-06-01T00:00:00Z'}, {eventAction: 'expiration', eventDate: '2026-12-16T00:00:00Z'}]}}}));
  await page.goto('/#tools/whois?target=example.com');
  const term = page.locator('.registry-lifecycle');
  await expect(term).toBeVisible({timeout: 15000});
  await expect(term).toHaveAttribute('data-state', 'soon');
  await expect(term).toContainText('已注册 10 年');
});

test('the IP tool places the database location on a map', async ({page}) => {
  await page.route(/stat\.ripe\.net|cloudflare-dns\.com|rdap\./, route => route.abort());
  await page.route('**/api/ip-lists?*', route => route.fulfill({json: {ip: '8.8.8.8', findings: []}}));
  await page.route('**/api/tools/geofeed?*', route => route.fulfill({json: {ip: '8.8.8.8', status: 'none'}}));
  await page.route('**/api/ip/bulk', route => route.fulfill({json: {results: {'8.8.8.8': {ip: '8.8.8.8', registry: {rir: 'arin', cc: 'US'},
    geo: {cc: 'US', city: 'Mountain View', lat: 37.42, lon: -122.08, radiusKm: 100}, network: null,
    routing: {prefix: '8.8.8.0/24', visibility: 1, origins: [{asn: 15169, org: 'Google LLC', rov: 'valid'}]}}}}}));
  await page.route('**/api/ip/8.8.8.8?live=1', route => route.fulfill({json: {ip: '8.8.8.8'}}));
  await page.goto('/#tools/ip?target=8.8.8.8');
  const map = page.locator('.ip-location-map');
  await expect(map).toBeVisible({timeout: 20000});
  await expect(map.locator('svg')).toHaveAttribute('aria-label', /Mountain View/);
  await expect(map).toContainText('±100 km');
});

test('the IP tool says so when the IP database cannot be read', async ({page}) => {
  await page.route(/cloudflare-dns\.com|rdap\./, route => route.abort());
  await page.route('**/stat.ripe.net/data/network-info/**', route => route.fulfill({json: {data: {asns: ['15169'], prefix: '8.8.4.0/24'}}}));
  await page.route(/stat\.ripe\.net\/data\/(?!network-info)/, route => route.abort());
  await page.route('**/api/ip-lists?*', route => route.fulfill({json: {ip: '8.8.4.4', findings: []}}));
  await page.route('**/api/tools/**', route => route.fulfill({json: {ip: '8.8.4.4', status: 'none'}}));
  await page.route(/\/api\/ip\//, route => route.fulfill({status: 503, json: {error: 'ipdbUnavailable'}}));
  await page.goto('/#tools/ip?target=8.8.4.4');
  await expect(page.locator('.ip-ownership-result')).toContainText('AS15169', {timeout: 20000});
  await expect(page.locator('.ip-database-missing')).toContainText('本站 IP 库暂时无法读取');
});

test('global DNS lists the nodes each region resolves to, with their operator and place', async ({page}) => {
  const probes = [['Tokyo', 'JP', '104.16.1.1'], ['Singapore', 'SG', '104.16.1.1'], ['Frankfurt', 'DE', '104.16.2.2']];
  await page.route('**/api/tools/probes', route => route.fulfill({json: {id: 'dns1'}}));
  await page.route('**/api/tools/probes/dns1', route => route.fulfill({json: {
    id: 'dns1', type: 'dns', status: 'finished', target: 'example.com', createdAt: '2026-11-26T05:00:00Z', updatedAt: '2026-11-26T05:00:02Z',
    measurementOptions: {query: {type: 'A'}},
    results: probes.map(([city, country, ip]) => ({probe: {city, country, latitude: 10, longitude: 10},
      result: {status: 'finished', statusCode: 0, timings: {total: 20}, answers: [{type: 'A', value: ip, ttl: 300}]}})),
  }}));
  await page.route('**/api/ip/bulk', route => {
    const {ips} = JSON.parse(route.request().postData());
    route.fulfill({json: {results: Object.fromEntries(ips.map(ip => [ip, {ip,
      geo: {cc: ip.endsWith('1.1') ? 'JP' : 'DE', city: ip.endsWith('1.1') ? 'Tokyo' : 'Frankfurt', lat: 1, lon: 1},
      routing: {origins: [{asn: 13335, org: 'Cloudflare'}]}}]))}});
  });
  await page.goto('/#tools/gdns');
  await page.fill('#toolTarget', 'example.com');
  await page.click('#measureSubmit');
  const nodes = page.locator('.probe-nodes li');
  await expect(nodes).toHaveCount(2, {timeout: 15000});
  // The address most probes got comes first.
  await expect(nodes.first()).toContainText('104.16.1.1');
  await expect(nodes.first()).toContainText('AS13335 · Cloudflare');
  await expect(nodes.first()).toContainText('Tokyo · JP');
  await expect(nodes.first()).toContainText('JP SG');
});

test('global DNS marks places only databases name, and draws no line to one that several continents were given', async ({page}) => {
  const probes = [['Tokyo', 'JP', 'AS', '104.16.1.1'], ['Berlin', 'DE', 'EU', '104.16.1.1'], ['Paris', 'FR', 'EU', '104.16.2.2'],
    ['Sydney', 'AU', 'OC', '104.16.3.3'], ['Montreal', 'CA', 'NA', '104.16.3.3']];
  const geo = {
    '104.16.1.1': {level: 'city', cc: 'US', city: 'San Francisco', lat: 37.77, lon: -122.42, rule: 'db-agree'},
    '104.16.2.2': {level: 'city', cc: 'DE', city: 'Frankfurt', lat: 50.11, lon: 8.68, rule: 'db-agree'},
    '104.16.3.3': {level: 'city', cc: 'US', city: 'Ashburn', lat: 39.04, lon: -77.49, rule: 'cloud-region'},
  };
  await page.route('**/api/tools/probes', route => route.fulfill({json: {id: 'dns1'}}));
  await page.route('**/api/tools/probes/dns1', route => route.fulfill({json: {
    id: 'dns1', type: 'dns', status: 'finished', target: 'example.com', createdAt: '2026-11-26T05:00:00Z', updatedAt: '2026-11-26T05:00:02Z',
    measurementOptions: {query: {type: 'A'}},
    results: probes.map(([city, country, continent, ip]) => ({probe: {city, country, continent, latitude: 10, longitude: 10},
      result: {status: 'finished', statusCode: 0, timings: {total: 20}, answers: [{type: 'A', value: ip, ttl: 300}]}})),
  }}));
  await page.route('**/api/ip/bulk', route => {
    const {ips} = JSON.parse(route.request().postData());
    route.fulfill({json: {results: Object.fromEntries(ips.map(ip => [ip, {ip, geo: geo[ip], routing: null}]))}});
  });
  await page.goto('/#tools/gdns');
  await page.fill('#toolTarget', 'example.com');
  await page.click('#measureSubmit');
  const place = ip => page.locator('.probe-nodes li').filter({hasText: ip}).locator('.probe-hop-place');
  await expect(place('104.16.1.1')).toHaveText('San Francisco · US数据库推测', {timeout: 15000});
  await expect(place('104.16.2.2')).toHaveText('Frankfurt · DE数据库推测');
  await expect(place('104.16.3.3')).toHaveText('Ashburn · US');
  await expect(page.locator('.probe-nodes .tool-result-note')).toContainText('地图不画连线');
  // One line from Paris to Frankfurt and two to the cloud region; none to the address Tokyo and Berlin share.
  await expect(page.locator('.probe-map .probe-route-line')).toHaveCount(3);
  expect(await page.locator('.probe-map .probe-target').evaluateAll(list => list.map(dot => dot.dataset.ip).sort()))
    .toEqual(['104.16.2.2', '104.16.3.3']);
});

const webProbes = [['Los Angeles', 'US', 34.05, -118.24, 'LAX', [2, 2, 6, 20, 4]], ['Tokyo', 'JP', 35.7, 139.7, 'NRT', [8, 104, 106, 110, 14]],
  ['Johannesburg', 'ZA', -26.2, 28, 'JNB', null]];
const webMeasurement = method => ({id: 'w1', type: 'http', status: 'finished', target: 'example.com',
  // Globalping's result does not echo the request options for HTTP measurements; the CDN mock leaves them out as it does.
  createdAt: '2026-11-26T05:00:00Z', updatedAt: '2026-11-26T05:00:05Z',
  ...(method === 'GET' ? {measurementOptions: {protocol: 'HTTPS', request: {method, path: '/'}}} : {}),
  results: webProbes.map(([city, country, latitude, longitude, code, p]) => ({probe: {city, country, latitude, longitude, network: 'ISP', asn: 64500},
    result: p ? {status: 'finished', statusCode: 200, statusCodeName: 'OK', resolvedAddress: '104.16.1.1',
      headers: {'cf-ray': '8f1c2a3b4c5d6e7f-' + code, server: 'cloudflare'},
      timings: {dns: p[0], tcp: p[1], tls: p[2], firstByte: p[3], download: p[4], total: p.reduce((a, b) => a + b, 0)}}
      : {status: 'failed', rawOutput: 'TLS timeout', timings: {}}}))});

async function mockWeb(page, method) {
  let sent;
  await page.route('**/api/tools/probes', route => { sent = JSON.parse(route.request().postData()); route.fulfill({json: {id: 'w1'}}); });
  await page.route('**/api/tools/probes/w1', route => route.fulfill({json: webMeasurement(method)}));
  await page.route('**/api/ip/bulk', route => {
    const {ips} = JSON.parse(route.request().postData());
    route.fulfill({json: {results: Object.fromEntries(ips.map(ip => [ip, {ip, geo: {level: 'anycast', cc: 'US'}}]))}});
  });
  return () => sent;
}

test('global HTTP compares each region\'s timing phases on one axis', async ({page}) => {
  const sent = await mockWeb(page, 'GET');
  await page.goto('/#tools/ghttp');
  await page.fill('#toolTarget', 'https://example.com/');
  await page.click('#measureSubmit');
  const rows = page.locator('.probe-web-rows li');
  await expect(rows).toHaveCount(3, {timeout: 15000});
  expect(sent()).toMatchObject({kind: 'ghttp'});
  // Fastest first; the probe that got no answer goes last.
  await expect(rows.first()).toContainText('Los Angeles');
  await expect(rows.first().locator('.probe-web-code')).toHaveText('200');
  await expect(rows.last().locator('.probe-web-code')).toHaveAttribute('data-state', 'none');
  await expect(rows.first().locator('.http-fill')).toHaveCount(5);
  await expect(page).toHaveURL(/\/tools\/ghttp#target=.*measurement=w1/);
});

test('CDN nodes reads the edge location each region is served from', async ({page}) => {
  await mockWeb(page, 'HEAD');
  await page.goto('/#tools/cdn');
  await page.fill('#toolTarget', 'example.com');
  await page.click('#measureSubmit');
  const table = page.locator('.probe-table tbody tr');
  await expect(table).toHaveCount(3, {timeout: 15000});
  await expect(table.first()).toContainText('Cloudflare');
  await expect(table.filter({hasText: 'Tokyo'})).toContainText('NRT');
  await expect(table.filter({hasText: 'Los Angeles'})).toContainText('LAX');
});

test('ASN distribution maps an operator\'s announced prefixes by place', async ({page}) => {
  await page.route(/stat\.ripe\.net\/data\/maxmind-geo-lite-announced-by-as/, route => route.fulfill({json: {status: 'ok', data: {located_resources: [
    {resource: '1.1.1.0/24', locations: [{country: 'US', city: 'San Francisco', latitude: 37.77, longitude: -122.4, covered_percentage: 100}]},
    {resource: '104.16.0.0/13', locations: [{country: 'US', city: 'San Francisco', latitude: 37.77, longitude: -122.4, covered_percentage: 80},
      {country: 'DE', city: 'Frankfurt', latitude: 50.1, longitude: 8.7, covered_percentage: 20}]},
    {resource: '2606:4700::/32', locations: [{country: 'US', city: 'San Francisco', latitude: 37.77, longitude: -122.4, covered_percentage: 100}]},
    // One city, two coordinates; and a second city of the same name.
    {resource: '5.101.96.0/20', locations: [{country: 'US', city: 'Portland', latitude: 45.52, longitude: -122.68, covered_percentage: 50},
      {country: 'US', city: 'Portland', latitude: 45.48, longitude: -122.61, covered_percentage: 25},
      {country: 'US', city: 'Portland', latitude: 43.66, longitude: -70.26, covered_percentage: 25}]},
    // GeoLite leaves some prefixes unplaced.
    {resource: '1.0.0.0/24', locations: [{country: '?', city: '', latitude: 0, longitude: 0, covered_percentage: 0.02}]}]}}}));
  await page.route(/stat\.ripe\.net\/data\/as-overview/, route => route.fulfill({json: {status: 'ok', data: {holder: 'CLOUDFLARENET - Cloudflare, Inc.'}}}));
  await page.goto('/#tools/asn?target=13335');
  const map = page.locator('.asn-map');
  await expect(map).toBeVisible({timeout: 15000});
  await expect(map.locator('circle.asn-bubble')).toHaveCount(4);
  await expect(page.locator('.tool-workbench')).toContainText('CLOUDFLARENET');
  await expect(page.locator('.asn-city-list li').first()).toContainText('San Francisco');
  const portland = page.locator('.asn-city-list li', {hasText: 'Portland'});
  await expect(portland).toHaveCount(2);
  await expect(portland.first()).toContainText('1 个前缀');
  await expect(portland.first().locator('code')).toHaveText('5.101.96.0/20');
});

test('DNS lookup draws the CNAME chain to the addresses', async ({page}) => {
  await page.route(/cloudflare-dns\.com/, route => {
    const type = new URL(route.request().url()).searchParams.get('type');
    const Answer = type === 'A' ? [{name: 'www.example.com', type: 5, TTL: 3600, data: 'edge.example.net.'},
      {name: 'edge.example.net', type: 5, TTL: 300, data: 'e1.cdn.example.net.'},
      {name: 'e1.cdn.example.net', type: 1, TTL: 60, data: '192.0.2.10'}, {name: 'e1.cdn.example.net', type: 1, TTL: 60, data: '192.0.2.11'}] : [];
    route.fulfill({json: {Status: 0, AD: false, Answer}});
  });
  await page.goto('/#tools/dns');
  await page.fill('#toolTarget', 'www.example.com');
  await page.click('#measureSubmit');
  const steps = page.locator('.dns-chain li');
  await expect(steps).toHaveCount(4, {timeout: 15000});
  await expect(page.locator('.dns-chain h3')).toContainText('2');
  await expect(steps.nth(1)).toContainText('edge.example.net');
  await expect(steps.last()).toHaveAttribute('data-step', 'answer');
  await expect(steps.last()).toContainText('192.0.2.11');
});

test('global DNS draws a line from each probe to where its answer sits', async ({page}) => {
  await page.route('**/api/tools/probes', route => route.fulfill({json: {id: 'dns2'}}));
  await page.route('**/api/tools/probes/dns2', route => route.fulfill({json: {
    id: 'dns2', type: 'dns', status: 'finished', target: 'example.com', createdAt: '2026-11-26T05:00:00Z', updatedAt: '2026-11-26T05:00:02Z',
    results: [['Tokyo', 'JP', 35.7, 139.7, '23.35.1.1'], ['Frankfurt', 'DE', 50.1, 8.7, '2.22.1.1']].map(([city, country, latitude, longitude, ip]) =>
      ({probe: {city, country, latitude, longitude}, result: {status: 'finished', statusCode: 0, timings: {total: 5}, answers: [{type: 'A', value: ip, ttl: 20}]}})),
  }}));
  await page.route('**/api/ip/bulk', route => {
    const {ips} = JSON.parse(route.request().postData());
    route.fulfill({json: {results: Object.fromEntries(ips.map(ip => [ip, {ip,
      geo: ip.startsWith('23.') ? {cc: 'JP', city: 'Osaka', lat: 34.7, lon: 135.5} : {cc: 'NL', city: 'Amsterdam', lat: 52.4, lon: 4.9}}]))}});
  });
  await page.goto('/#tools/gdns');
  await page.fill('#toolTarget', 'example.com');
  await page.click('#measureSubmit');
  const figure = page.locator('.probe-map');
  await expect(figure).toHaveAttribute('data-linked', '2', {timeout: 15000});
  await expect(figure.locator('path.probe-route-line')).toHaveCount(2);
  await expect(figure.locator('circle.probe-target')).toHaveCount(2);
});

test('a port check across regions maps each probe and counts the connections', async ({page}) => {
  let sent;
  await page.route('**/api/tools/probes', route => { sent = JSON.parse(route.request().postData()); route.fulfill({json: {id: 'tcp1'}}); });
  await page.route('**/api/tools/probes/tcp1', route => route.fulfill({json: {
    id: 'tcp1', type: 'ping', status: 'finished', target: 'example.com', createdAt: '2026-11-26T05:00:00Z', updatedAt: '2026-11-26T05:00:02Z',
    measurementOptions: {protocol: 'TCP', port: 443, packets: 3},
    results: [['Tokyo', 'JP', 35.7, 139.7, 3], ['Frankfurt', 'DE', 50.1, 8.7, 3], ['Lagos', 'NG', 6.5, 3.4, 0]].map(([city, country, latitude, longitude, rcv]) =>
      ({probe: {city, country, latitude, longitude}, result: {status: 'finished', resolvedAddress: '93.184.215.14', rawOutput: rcv ? 'ok' : 'timeout',
        stats: {min: 2, avg: rcv ? 3 : null, max: 4, total: 3, rcv, drop: 3 - rcv, loss: rcv ? 0 : 100}, timings: rcv ? [{rtt: 2}, {rtt: 3}, {rtt: 4}] : []}})),
  }}));
  await page.goto('/#tools/port');
  await page.fill('#toolTarget', 'example.com');
  await page.selectOption('#probeRegion', 'world');
  await page.click('#measureSubmit');
  await expect(page.locator('.tcp-result-grid .tcp-result')).toHaveCount(3, {timeout: 15000});
  expect(sent).toMatchObject({kind: 'port', scope: 'world', port: 443});
  await expect(page.locator('.probe-map g')).toHaveCount(3);
  await expect(page.locator('.probe-stats').first()).toContainText('2 / 3');
  await expect(page).toHaveURL(/scope=world/);
});

test('vendors show their official logo, never a broken image', async ({page}) => {
  const missing = [];
  page.on('response', response => { if (/\/media\//.test(response.url()) && response.status() >= 400) missing.push(response.url()); });
  await page.goto('/');
  const clouds = page.locator('.provider-logo.vendor-logo');
  await expect(clouds.first()).toBeVisible({timeout: 15000});
  await expect(page.locator('.provider-logo.vendor-logo[data-vendor="oracle"] img')).toHaveAttribute('src', '/media/logos/oracle.png');
  await expect(page.locator('.provider-logo.vendor-logo[data-text]')).toHaveCount(0);
  await page.goto('/#services');
  await page.getByText(/显示全部/).first().click();
  const marks = page.locator('.ai-mark.vendor-logo');
  await expect(marks.first()).toBeVisible();
  await expect(page.locator('.ai-mark.vendor-logo[data-text]')).toHaveCount(0);
  await expect(page.locator('.ai-mark[data-vendor="github"] img')).toHaveAttribute('src', '/media/logos/github.svg');
  const images = page.locator('.ai-mark.vendor-logo img');
  for (const image of await images.all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate(element => element.complete && element.naturalWidth > 0)).toBe(true);
  }
  // The routing check's sites carry their logos too.
  await page.goto('/#split/major');
  const cards = page.locator('.split-card');
  await expect(cards.first()).toBeVisible({timeout: 15000});
  await expect(page.locator('.split-card:not(:has(.split-logo))')).toHaveCount(0);
  await expect(page.locator('.split-card:has-text("Netflix") .split-logo img')).toHaveAttribute('src', '/media/logos/netflix.svg');
  // So do the country check's local sites.
  await page.goto('/#split/country');
  await expect(page.locator('.split-card').first()).toBeVisible({timeout: 15000});
  await expect(page.locator('.split-card:not(:has(.split-logo))')).toHaveCount(0);
  await expect(page.locator('.split-logo[data-text]')).toHaveCount(0);
  await expect(page.locator('.split-card:has-text("novayagazeta.ru") .split-logo img')).toHaveAttribute('src', '/media/sites/novayagazeta.ru.png');
  await expect(page.locator('.split-card:has-text("www.pixiv.net") .split-logo img')).toHaveAttribute('src', '/media/sites/www.pixiv.net.svg');
  expect(missing).toEqual([]);
});
