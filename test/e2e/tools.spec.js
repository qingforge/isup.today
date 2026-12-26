import {expect, test} from '@playwright/test';
import {mockApis} from './helpers.js';

test.beforeEach(async ({page}) => { await mockApis(page); });

test('WHOIS sends an IP address to the IP ownership tool', async ({page}) => {
  await page.route(/stat\.ripe\.net|cloudflare-dns\.com|rdap\./, route => route.abort());
  await page.goto('/#tools/whois');
  await page.fill('#toolTarget', '8.8.8.8');
  await page.click('#measureSubmit');
  await expect(page).toHaveURL(/\/tools\/ip#target=8\.8\.8\.8/);
  await expect(page.locator('#lookupAddress')).toHaveValue('8.8.8.8');
});

test('a WHOIS link for an IP address lands on the IP ownership tool instead of an error', async ({page}) => {
  await page.route(/stat\.ripe\.net|cloudflare-dns\.com|rdap\./, route => route.abort());
  let asked = false;
  await page.route('**/api/tools/rdap*', route => { asked = true; route.abort(); });
  await page.goto('/#tools/whois?target=8.8.8.8');
  await expect(page).toHaveURL(/\/tools\/ip#target=8\.8\.8\.8/);
  await expect(page.locator('#lookupAddress')).toHaveValue('8.8.8.8');
  await expect(page.locator('#toolsView')).not.toContainText('registryUseNetworkTool');
  expect(asked).toBe(false);
});

test('a DNS link runs the lookup in the browser', async ({page}) => {
  await page.route(/cloudflare-dns\.com/, route => {
    const type = new URL(route.request().url()).searchParams.get('type');
    route.fulfill({json: {Status: 0, AD: false, Answer: type === 'A' ? [{name: 'isup.today.', type: 1, TTL: 300, data: '104.21.55.177'},
      {name: 'isup.today.', type: 46, TTL: 300, data: 'a 13 2 300 1798000000 1797800000 34505 isup.today. c2lnbmF0dXJl'}] : []}});
  });
  await page.goto('/#tools/dns?target=isup.today&type=A');
  await expect(page.locator('#measureResult')).toContainText('104.21.55.177');
  // The signature that comes with DNSSEC data is not one of the records asked for.
  await expect(page.locator('#measureResult ul')).not.toContainText('c2lnbmF0dXJl');
});

test('a DNS lookup of an address asks for its PTR record', async ({page}) => {
  const asked = [];
  const names = {'1.1.1.1.in-addr.arpa': 'one.one.one.one.',
    '1.1.1.1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.7.4.0.0.7.4.6.0.6.2.ip6.arpa': 'six.one.one.one.'};
  await page.route(/cloudflare-dns\.com/, route => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(query.get('type') + ' ' + query.get('name'));
    const name = names[query.get('name')];
    route.fulfill({json: name ? {Status: 0, Answer: [{name: query.get('name'), type: 12, TTL: 300, data: name}]} : {Status: 3}});
  });
  const result = page.locator('#measureResult');
  await page.goto('/#tools/dns?target=1.1.1.1');
  await expect(result).toContainText('one.one.one.one.');
  await expect(result).toContainText('1.1.1.1.in-addr.arpa');
  await page.fill('#toolTarget', '2606:4700:4700::1111');
  await page.click('#measureSubmit');
  await expect(result).toContainText('six.one.one.one.');
  await page.fill('#toolTarget', '9.9.9.7');
  await page.click('#measureSubmit');
  await expect(result).toContainText('没有 PTR 记录');
  expect(asked).toEqual([...Object.keys(names), '7.9.9.9.in-addr.arpa'].map(name => 'PTR ' + name));
  // A public resolver cannot know a private address, so it is not asked.
  await page.fill('#toolTarget', '192.168.1.1');
  await page.click('#measureSubmit');
  await expect(page.locator('#measureStatus')).toContainText('内网或保留地址');
  expect(asked.length).toBe(3);
});

test('WHOIS shows the registered domain for a name below it, and where to look for a registry without RDAP', async ({page}) => {
  const answers = {
    'www.github.com': {status: 200, json: {asked: 'www.github.com', source: 'https://rdap.verisign.com', target: 'https://rdap.verisign.com/com/v1/domain/github.com',
      record: {objectClassName: 'domain', ldhName: 'GITHUB.COM', status: ['active'], nameservers: [{ldhName: 'DNS1.P08.NSONE.NET.'}]}}},
    'www.web.de': {status: 404, json: {error: 'registryNotFound', parent: 'web.de'}},
    'example.jp': {status: 404, json: {error: 'registryUnsupported'}},
  };
  await page.route('**/api/tools/rdap?*', route => route.fulfill(answers[new URL(route.request().url()).searchParams.get('target')]));
  const status = page.locator('#measureStatus'), result = page.locator('#measureResult');
  await page.goto('/#tools/whois?target=www.github.com');
  await expect(result.locator('h3')).toHaveText('github.com');
  await expect(result).toContainText('注册局没有 www.github.com 的单独记录');
  await expect(page.locator('#toolShare')).toBeVisible();
  await expect(result.locator('.registry-rows')).toContainText('dns1.p08.nsone.net');
  await expect(result.locator('.registry-rows')).not.toContainText('nsone.net.');
  await expect(result.locator('.registry-rows > div').first()).toContainText('注册局未提供');
  await page.fill('#toolTarget', 'www.web.de');
  await page.click('#measureSubmit');
  await expect(status).toContainText('登记来源未返回此域名');
  await expect(result.locator('a')).toHaveAttribute('href', '/tools/whois#target=web.de');
  // Without a source the page does not say that the domain is free, and there is no result to share.
  await page.fill('#toolTarget', 'example.jp');
  await page.click('#measureSubmit');
  await expect(status).toContainText('.jp 的注册局没有提供');
  await expect(result.locator('a').first()).toHaveAttribute('href', 'https://www.iana.org/domains/root/db/jp.html');
  await expect(result.locator('a').last()).toHaveAttribute('href', '/tools/dns#target=example.jp');
  await expect(page.locator('#toolShare')).toBeHidden();
});

test('ASN distribution places a selection of the prefixes itself when RIPEstat cannot', async ({page}) => {
  let resolution;
  const batches = [];
  const prefixes = (count, name) => Array.from({length: count}, (_, i) => name(i));
  await page.route('**/api/asn/*', route => route.fulfill({status: 404, json: {}}));
  await page.route(/stat\.ripe\.net\/data\/as-overview\//, route => route.fulfill({json: {status: 'ok', data: {holder: 'BIG-NET'}}}));
  await page.route(/stat\.ripe\.net\/data\/maxmind-geo-lite-announced-by-as\//, route => {
    resolution = new URL(route.request().url()).searchParams.get('resolution');
    route.fulfill({status: 500, json: {status: 'error'}});
  });
  await page.route(/stat\.ripe\.net\/data\/ris-prefixes\//, route => route.fulfill({json: {status: 'ok', data: {prefixes: {
    v4: {originating: prefixes(180, i => `8.${i}.0.0/16`)}, v6: {originating: prefixes(20, i => `2606:${(i + 16).toString(16)}::/32`)}}}}}));
  await page.route('**/api/ip/bulk', route => {
    const {ips} = route.request().postDataJSON();
    batches.push(ips);
    const place = ip => ip.includes(':') ? {level: 'country', cc: 'US', city: null, lat: null, lon: null} : Number(ip.split('.')[1]) < 120
      ? {level: 'anycast', anycast: true} : {level: 'city', cc: 'DE', city: 'Falkenstein', lat: 50.48, lon: 12.37};
    route.fulfill({json: {build: {version: 'v1'}, results: Object.fromEntries(ips.map(ip => [ip, {ip, geo: place(ip)}]))}});
  });
  await page.goto('/#tools/asn?target=AS64500');
  const result = page.locator('#measureResult');
  await expect(result).toContainText('200 个前缀中均匀选取并定位了 50 个', {timeout: 15000});
  // 180 of the 200 are IPv4 and two thirds of those anycast: an even selection keeps the proportions.
  await expect(result).toContainText('30 个是 Anycast');
  await expect(result).toContainText('5 个只能确定国家或地区');
  await expect(result.locator('.asn-city-list li')).toHaveText([/没有单一位置.*30 个前缀/, /Falkenstein.*15 个前缀/]);
  await expect(result.locator('circle.asn-bubble')).toHaveCount(1);
  await expect(result.locator('.probe-stats')).toContainText('180');
  expect(resolution).toBe('city');
  expect(batches.flat().length).toBe(50);
  expect(batches.every(ips => ips.length <= 10)).toBe(true);
});

test('an ASN lookup keeps the known facts and says the city view failed', async ({page}) => {
  await page.route('**/api/asn/13335', route => route.fulfill({json: {asn: 13335, name: 'CLOUDFLARENET', prefixes: {v4: 2735, v6: 3000}, upstreams: []}}));
  await page.route(/stat\.ripe\.net/, async route => { await new Promise(resolve => setTimeout(resolve, 1500)); await route.fulfill({status: 500, json: {}}); });
  await page.goto('/#tools/asn?target=AS13335');
  const result = page.locator('#measureResult');
  await expect(result).toContainText('正在按城市定位');
  await expect(result).toContainText('没有取到按城市的分布', {timeout: 15000});
  await expect(result).toContainText('CLOUDFLARENET');
  await expect(result).not.toContainText('正在按城市定位');
});

test('WHOIS sends an ASN to the BGP tool', async ({page}) => {
  await page.route('**/api/tools/bgp*', route => route.fulfill({json: {resource: 'AS13335', prefix: null, origins: ['13335'],
    originInfo: [{asn: '13335', holder: 'CLOUDFLARENET', upstreams: ['174'], announcements: {ipv4: {count: 2735}}}], visibility: {}, paths: [], errors: []}}));
  await page.goto('/#tools/whois');
  await page.fill('#toolTarget', 'AS13335');
  await page.click('#measureSubmit');
  await expect(page).toHaveURL(/\/tools\/bgp#target=AS13335/);
  await expect(page.locator('#measureResult')).toContainText('CLOUDFLARENET');
  // Prefix-only rows are not shown for an ASN.
  await expect(page.locator('#measureResult dt', {hasText: '可见度'})).toHaveCount(0);
  await expect(page.locator('#measureResult dt', {hasText: '典型路径'})).toHaveCount(0);
});

test('probe tools explain loopback and private targets without calling the API', async ({page}) => {
  let called = false;
  await page.route('**/api/tools/probes', route => { called = true; route.abort(); });
  await page.goto('/#tools/http');
  await page.fill('#toolTarget', 'http://127.0.0.1/');
  await page.click('#measureSubmit');
  await expect(page.locator('#measureStatus')).toContainText('回环');
  await page.goto('/#tools/port');
  await page.fill('#toolTarget', '10.0.0.1');
  await page.click('#measureSubmit');
  await expect(page.locator('#measureStatus')).toContainText('内网');
  expect(called).toBe(false);
});

test('the IP tool shows invalid input inline', async ({page}) => {
  await page.goto('/#tools/ip');
  await page.fill('#lookupAddress', '192.168.1.1');
  await page.click('#ipLookup button[type=submit]');
  await expect(page.locator('#toolsView')).toContainText('内网或保留地址');
  await expect(page.locator('#lookupAddress')).toHaveAttribute('aria-invalid', 'true');
});

test('search finds regions by Chinese place name and cloud region code', async ({page}) => {
  await page.goto('/');
  // The shortcut handler is attached before the shell renders the sub-navigation, so wait for that.
  await expect(page.locator('#subNav a').first()).toBeVisible();
  for (const [query, region] of [['东京', '亚洲'], ['法兰克福', '欧洲'], ['us-east-1', '北美']]) {
    await page.keyboard.press('Control+k');
    await expect(page.locator('#palette')).toBeVisible();
    await page.fill('#paletteQuery', query);
    await expect(page.locator('#paletteResults .palette-option', {hasText: region}).first()).toBeVisible();
    await page.keyboard.press('Escape');
  }
});

test('IP lookup matches public lists on the server instead of downloading them', async ({page}) => {
  const requested = [];
  page.on('request', request => requested.push(new URL(request.url()).pathname));
  await page.route(/stat\.ripe\.net|cloudflare-dns\.com|rdap\.|ip-api|ipinfo|ipapi/, route => route.abort());
  await page.route('**/api/ip-lists?*', route => route.fulfill({json: {ip: '8.8.8.8', findings: [
    {kind: 'tor', availability: 'fresh', checkedAt: '2026-11-26T05:00:00Z', match: false, range: null}]}}));
  await page.goto('/#tools/ip?target=8.8.8.8');
  await expect.poll(() => requested.includes('/api/ip-lists')).toBe(true);
  expect(requested).not.toContain('/api/diagnostics/relays');
});

test('the IP tool shows the operator-stated location from a geofeed', async ({page}) => {
  await page.route(/stat\.ripe\.net|cloudflare-dns\.com|rdap\.|ip-api|ipinfo|ipapi/, route => route.abort());
  await page.route('**/api/ip-lists?*', route => route.fulfill({json: {ip: '104.22.0.1', findings: [
    {kind: 'tor', availability: 'fresh', checkedAt: '2026-11-26T05:00:00Z', match: false, range: null}]}}));
  await page.route('**/api/tools/geofeed?*', route => route.fulfill({json: {ip: '104.22.0.1', status: 'found',
    network: {registry: 'rdap.arin.net', range: '104.16.0.0 - 104.31.255.255'},
    feed: {url: 'https://api.cloudflare.com/local-ip-ranges.csv'},
    entry: {prefix: '104.22.0.0/24', country: 'IN', region: '', city: 'Chandigarh', postal: ''}}}));
  await page.goto('/#tools/ip?target=104.22.0.1');
  const row = page.locator('.ip-ownership-facts > div', {hasText: '运营商声明位置'});
  await expect(row).toContainText('Chandigarh', {timeout: 20000});
  await expect(row).toContainText('104.22.0.0/24');
  await expect(row.locator('.fact-source')).toHaveAttribute('title', /api\.cloudflare\.com/);
  await expect(page.locator('#toolsView .verdict-location')).toContainText('运营商声明位置');
  // The chip says the result in words: a tick beside a list's name could read as being on it.
  await expect(page.locator('.ip-list-chip', {hasText: 'Tor'})).toContainText('未命中：Tor 出口名单');
});

test('the IP tool shows the Apple relay node location and a missing geofeed honestly', async ({page}) => {
  await page.route(/stat\.ripe\.net|cloudflare-dns\.com|rdap\.|ip-api|ipinfo|ipapi/, route => route.abort());
  await page.route('**/api/ip-lists?*', route => route.fulfill({json: {ip: '172.224.226.5', findings: [
    {kind: 'relay', availability: 'fresh', match: true, range: '172.224.226.0/24',
      geo: {prefix: '172.224.226.0/27', country: 'GB', region: 'GB-EN', city: 'London'}}]}}));
  await page.route('**/api/tools/geofeed?*', route => route.fulfill({json: {ip: '172.224.226.5', status: 'none'}}));
  await page.goto('/#tools/ip?target=172.224.226.5');
  await expect(page.locator('#toolsView .network-verdict')).toHaveAttribute('data-category', 'relay', {timeout: 20000});
  await expect(page.locator('#toolsView .verdict-location')).toContainText('London');
  await expect(page.locator('.ip-ownership-facts > div', {hasText: '运营商声明位置'})).toContainText('未发布 geofeed');
});

test('the IP tool takes published cloud ranges from the IP database', async ({page}) => {
  await page.route(/stat\.ripe\.net|cloudflare-dns\.com|rdap\.|ip-api|ipinfo|ipapi/, route => route.abort());
  await page.route('**/api/ip-lists?*', route => route.fulfill({json: {ip: '3.5.140.1', findings: []}}));
  await page.route('**/api/tools/geofeed?*', route => route.fulfill({json: {ip: '3.5.140.1', status: 'none'}}));
  // The bundled snapshot must not be needed when the database answers.
  let snapshotRequested = false;
  await page.route('**/data/cloud-ip-ranges.json', route => { snapshotRequested = true; return route.abort(); });
  let bulkBody = null;
  await page.route('**/api/ip/bulk', route => {
    bulkBody = route.request().postDataJSON();
    return route.fulfill({json: {build: {version: '20261127T0217Z'}, results: {'3.5.140.1': {ip: '3.5.140.1',
      registry: {rir: 'arin', cc: 'US', status: 'allocated'}, geo: null, route: null,
      network: {cloud: {provider: 'AWS', region: 'ap-northeast-2', services: ['EC2']}}}}}});
  });
  await page.goto('/#tools/ip?target=3.5.140.1');
  await expect(page.locator('#toolsView .network-verdict')).toHaveAttribute('data-category', 'cloud', {timeout: 20000});
  await expect(page.locator('#toolsView')).toContainText('AWS · ap-northeast-2');
  expect(bulkBody).toEqual({ips: ['3.5.140.1']});
  expect(snapshotRequested).toBe(false);
});

test('the IP tool shows origin AS, operator and RPKI from the IP database', async ({page}) => {
  await page.route(/stat\.ripe\.net|cloudflare-dns\.com|rdap\.|ip-api|ipinfo|ipapi/, route => route.abort());
  await page.route('**/api/ip-lists?*', route => route.fulfill({json: {ip: '8.8.8.8', findings: []}}));
  await page.route('**/api/tools/geofeed?*', route => route.fulfill({json: {ip: '8.8.8.8', status: 'none'}}));
  await page.route('**/api/ip/bulk', route => route.fulfill({json: {build: {version: '20261127T0217Z'}, results: {'8.8.8.8': {
    ip: '8.8.8.8', registry: {rir: 'arin', cc: 'US'}, geo: null, network: null,
    routing: {prefix: '8.8.8.0/24', visibility: 1, moas: false, rovInvalid: false, otherOriginSubprefix: false, partial: false,
      origins: [{asn: 15169, name: null, org: 'Google LLC', type: 'hosting', rov: 'valid'}]}}}}}));
  await page.route('**/api/ip/8.8.8.8?live=1', route => route.fulfill({json: {ip: '8.8.8.8', registry: {rir: 'arin', cc: 'US'},
    live: {registration: {handle: 'NET-8-8-8-0-2', name: 'GOGL', type: 'DIRECT ALLOCATION', country: null, registrant: 'Google LLC',
      range: '8.8.8.0 - 8.8.8.255', source: 'rdap.arin.net'}}}}));
  await page.goto('/#tools/ip?target=8.8.8.8');
  // Facts are grouped (routing, location, registration, host); each row names its source in a short tag's title.
  const fact = label => page.locator('.ip-ownership-facts > div', {hasText: label});
  await expect(fact('起源 ASN')).toContainText('AS15169', {timeout: 20000});
  await expect(fact('起源 ASN')).toContainText('Google LLC');
  await expect(fact('起源 ASN').locator('.fact-source')).toHaveAttribute('title', /^isup\.today IPDB/);
  await expect(fact('登记网络名称')).toContainText('GOGL');
  await expect(fact('登记网络名称').locator('.fact-source')).toHaveAttribute('title', 'RDAP · rdap.arin.net · isup.today');
  await expect(fact('路由前缀')).toContainText('8.8.8.0/24');
  await expect(fact('RPKI 起源校验')).toContainText('RPKI 有效');
});

test('the IP tool measures the location and accepts a correction', async ({page}) => {
  await page.route(/stat\.ripe\.net|cloudflare-dns\.com|rdap\.|ip-api|ipinfo|ipapi/, route => route.abort());
  await page.route('**/api/ip-lists?*', route => route.fulfill({json: {ip: '193.0.6.139', findings: []}}));
  await page.route('**/api/tools/geofeed?*', route => route.fulfill({json: {ip: '193.0.6.139', status: 'none'}}));
  await page.route('**/api/ip/bulk', route => route.fulfill({json: {build: {version: '20261127T0217Z'}, results: {'193.0.6.139': {
    ip: '193.0.6.139', registry: {rir: 'ripencc', cc: 'NL'}, network: null, routing: null,
    geo: {level: 'city', cc: 'NL', region: 'North Holland', city: 'Amsterdam', lat: 52.37, lon: 4.89, radiusKm: 100,
      confidence: 0.45, rule: 'db-single', sources: ['dbip', 'registry']}}}}}));
  await page.route('**/api/ip/193.0.6.139/verify', route => route.fulfill({json: {verdict: 'located',
    located: {city: 'Amsterdam', country: 'NL', lat: 52.37, lon: 4.9, radiusKm: 120}, answered: 5}}));
  let report = null;
  await page.route('**/api/ip/193.0.6.139/feedback', route => { report = route.request().postDataJSON(); return route.fulfill({json: {accepted: true}}); });
  await page.goto('/#tools/ip?target=193.0.6.139');
  const place = page.locator('.ip-ownership-facts > div', {hasText: '估计地区'});
  await expect(place).toContainText('Amsterdam', {timeout: 20000});
  await expect(place).toContainText('±100 km');
  await expect(place.locator('.fact-source')).toHaveAttribute('title', 'isup.today IPDB · DB-IP / RIR');
  // Before measuring, the box says what a measurement keeps and for how long.
  await expect(page.locator('.ip-verify .ip-verify-note').first()).toContainText('90 天');
  await expect(page.locator('.ip-verify .ip-verify-note').last()).toContainText('180 天');
  await page.getByRole('button', {name: '实测校验位置'}).click();
  await expect(page.locator('.ip-verify [role=status]').first()).toContainText('实测定位：Amsterdam（NL），误差不超过 120 km');
  await page.locator('.ip-verify summary').click();
  await page.locator('.ip-verify input[name=cc]').fill('nl');
  await page.locator('.ip-verify input[name=city]').fill('Amsterdam');
  await page.getByRole('button', {name: '提交'}).click();
  await expect(page.locator('.ip-verify small:not(.ip-verify-note)')).toContainText('已收到');
  expect(report).toEqual({cc: 'nl', city: 'Amsterdam'});
});

test('a visitor downloads one dictionary, and search still matches every language', async ({page}) => {
  const dictionaries = [];
  page.on('request', request => {
    const match = /\/i18n\/([\w-]+)\.json$/.exec(new URL(request.url()).pathname);
    if (match) dictionaries.push(match[1]);
  });
  await page.goto('/?lang=en');
  await expect(page.locator('#subNav a').first()).toBeVisible();
  expect([...new Set(dictionaries)]).toEqual(['en']);
  await page.keyboard.press('Control+k');
  await expect(page.locator('#palette')).toBeVisible();
  // A Chinese label finds the English entry once the other dictionaries arrive.
  await page.fill('#paletteQuery', '欧洲');
  await expect(page.locator('#paletteResults .palette-option', {hasText: 'Europe'}).first()).toBeVisible();
  expect([...new Set(dictionaries)].sort()).toEqual(['en', 'es', 'zh']);
});

test('ASN distribution shows the database preview while RIPEstat is still placing prefixes', async ({page}) => {
  let release;
  const located = new Promise(resolve => { release = resolve; });
  await page.route('**/api/asn/64500', route => route.fulfill({json: {asn: 64500, name: 'EXAMPLE-NET', org: 'Example Networks',
    prefixes: {v4: 12, v6: 3}, upstreams: [{asn: 174, name: 'COGENT-174'}], build: {version: '20261215T0335Z'}}}));
  await page.route(/stat\.ripe\.net\/data\/as-overview\//, route => route.fulfill({json: {status: 'ok', data: {holder: 'EXAMPLE-NET'}}}));
  await page.route(/stat\.ripe\.net\/data\/maxmind-geo-lite-announced-by-as\//, async route => {
    await located;
    await route.fulfill({json: {status: 'ok', data: {located_resources: [{resource: '192.0.2.0/24',
      locations: [{country: 'DE', city: 'Frankfurt am Main', latitude: 50.11, longitude: 8.68, covered_percentage: 100}]}]}}});
  });
  await page.goto('/#tools/asn?target=AS64500');
  const result = page.locator('#measureResult');
  await expect(result.locator('.asn-preview')).toContainText('COGENT-174');
  await expect(result.locator('.asn-preview')).toContainText('20261215T0335Z');
  await expect(page.locator('#measureStatus')).not.toContainText('查询完成');
  release();
  await expect(result).toContainText('Frankfurt am Main');
  await expect(result.locator('.asn-preview')).toHaveCount(0);
});

test('the subnet calculator works in the browser and sends nothing', async ({page}) => {
  await page.goto('/tools/cidr?target=192.168.1.130/26');
  const panel = page.locator('#addressTool');
  await expect(panel.locator('h3')).toHaveText('192.168.1.128/26');
  // Status data the shell loads on every page is not the calculator's; count what happens from here on.
  const requested = [];
  page.on('request', request => { if (request.resourceType() === 'fetch' || request.resourceType() === 'xhr') requested.push(request.url()); });
  await expect(panel).toContainText('255.255.255.192');
  await expect(panel).toContainText('192.168.1.129 – 192.168.1.190');
  await page.fill('#cidrContains', '192.168.1.200');
  await expect(panel).toContainText('192.168.1.200 不在 192.168.1.128/26 内');
  await page.fill('#cidrTarget', '2001:db8::/32');
  await page.click('#addressTool button.primary');
  await expect(page).toHaveURL(/\/tools\/cidr#target=2001%3Adb8%3A%3A%2F32/);
  await expect(panel.locator('.cidr-subnets li').first()).toHaveText('2001:db8::/64');
  expect(requested).toEqual([]);
});

test('bulk lookup sends only public addresses, ten a request, and lists what the database holds', async ({page}) => {
  const bodies = [];
  await page.route('**/api/ip/bulk', route => {
    const {ips} = route.request().postDataJSON();
    bodies.push(ips);
    route.fulfill({json: {build: {version: '20261215T0335Z'}, results: Object.fromEntries(ips.map(ip => [ip, ip === '9.9.9.9' ? null :
      {ip, registry: {cc: 'US'}, geo: {cc: 'KR', city: 'Seoul'}, network: {cloud: {provider: 'AWS', region: 'ap-northeast-2'}},
        routing: {prefix: '3.5.140.0/22', origins: [{asn: 16509, org: 'Amazon'}]}}]))}});
  });
  await page.goto('/tools/bulk');
  const many = Array.from({length: 12}, (_, index) => '3.5.140.' + (index + 1));
  await page.fill('#bulkTarget', [...many, '9.9.9.9', '10.0.0.1', 'nonsense'].join('\n'));
  await page.click('#bulkSubmit');
  await expect(page.locator('#addressStatus')).toHaveText('已查询 13 个地址');
  expect(bodies.map(ips => ips.length)).toEqual([10, 3]);
  expect(bodies.flat()).not.toContain('10.0.0.1');
  const table = page.locator('.bulk-table');
  await expect(table.locator('tbody tr')).toHaveCount(13);
  await expect(table.locator('tbody tr').first()).toContainText('AWS · ap-northeast-2');
  await expect(table.locator('tbody tr', {hasText: '9.9.9.9'})).toContainText('数据库中没有记录');
  await expect(page.locator('#addressTool')).toContainText('未发送：10.0.0.1');
  await expect(page.locator('#bulkCsv')).toHaveAttribute('download', 'isup-ip-lookup.csv');
});

// Globalping through /api/tools/probes: each created measurement answers once with the given body.
async function mockProbes(page, answer) {
  const created = [];
  await page.route('**/api/tools/probes', route => {
    const input = route.request().postDataJSON();
    created.push(input);
    route.fulfill({json: {id: 'measurement' + created.length + 'xxxxxx'}});
  });
  await page.route(/\/api\/tools\/probes\/measurement\d+x+$/, route => {
    const index = Number(route.request().url().match(/measurement(\d+)/)[1]) - 1;
    route.fulfill({json: {id: 'measurement' + (index + 1) + 'xxxxxx', status: 'finished', createdAt: '2026-11-26T05:30:00Z',
      updatedAt: '2026-11-26T05:30:05Z', ...answer(created[index])}});
  });
  return created;
}
const where = (country, city, continent) => ({country, city, continent, network: 'Example Net', asn: 64500});

test('is it just me: a region without an answer gets a TCP check and a route from its own country', async ({page}) => {
  await page.route('https://example.com/', route => route.abort('connectionrefused'));
  await page.route(/cloudflare-dns\.com/, route => route.fulfill({json: {Status: 0, Answer: [{name: 'example.com.', type: 1, TTL: 60, data: '192.0.2.10'}]}}));
  const created = await mockProbes(page, input => input.kind === 'ghttp' ? {type: 'http', target: 'example.com', results: [
    {probe: where('US', 'Ashburn', 'NA'), result: {status: 'finished', statusCode: 200, timings: {total: 80}}},
    {probe: where('DE', 'Frankfurt', 'EU'), result: {status: 'failed', statusCode: null, timings: {}}},
    {probe: where('CN', 'Shanghai', 'AS'), result: {status: 'finished', statusCode: 403, timings: {total: 300}}},
  ]} : input.kind === 'port' ? {type: 'ping', target: 'example.com', measurementOptions: {protocol: 'TCP', port: 443}, results: [
    {probe: where('DE', 'Berlin', 'EU'), result: {status: 'finished', stats: {rcv: 0, total: 3}, timings: []}}]}
    : {type: 'mtr', target: 'example.com', results: [{probe: where('DE', 'Munich', 'EU'), result: {status: 'finished', resolvedAddress: '192.0.2.10', hops: []}}]});
  await page.goto('/tools/reach?target=https://example.com/');
  await expect(page.locator('#toolTarget')).toHaveValue('https://example.com/');
  // A link fills the form but never spends probe credits by itself.
  await page.waitForTimeout(300);
  expect(created).toEqual([]);
  await page.click('#measureSubmit');
  const summary = page.locator('.reach-summary');
  await expect(summary).toContainText('Frankfurt');
  await expect(summary).toContainText('你的浏览器没有收到 example.com 的应答');
  await expect(summary).toContainText('HTTP 403');
  await expect(page.locator('.reach-rows')).toContainText('192.0.2.10');
  await expect(page.locator('#measureStatus')).toContainText('查询完成');
  // Asked for by country, each was run by another probe there; the headings name the ones that ran them.
  await expect(page.locator('.reach-follow > h3')).toHaveText(['从 Berlin · 德国 连接 TCP 443 端口', '从 Munich · 德国 的路由']);
  await expect(page.locator('.reach-follow').first()).toContainText('Frankfurt · 德国 的探针没有收到 HTTP 应答');
  expect(created.map(({kind, scope}) => [kind, scope ?? ''])).toEqual([['ghttp', 'world'], ['port', 'DE'], ['trace', 'DE']]);
  expect(created[1].port).toBe(443);
});

test('is it just me: when every probe answers and the browser does too, nothing more is measured', async ({page}) => {
  await page.route('https://example.com/', route => route.fulfill({status: 200, body: 'ok'}));
  await page.route(/cloudflare-dns\.com/, route => route.fulfill({json: {Status: 0, Answer: []}}));
  const created = await mockProbes(page, () => ({type: 'http', target: 'example.com', results: [
    {probe: where('US', 'Ashburn', 'NA'), result: {status: 'finished', statusCode: 200, timings: {total: 80}}},
    {probe: where('DE', 'Frankfurt', 'EU'), result: {status: 'finished', statusCode: 301, timings: {total: 90}}}]}));
  await page.goto('/tools/reach');
  await page.fill('#toolTarget', 'example.com');
  await page.click('#measureSubmit');
  await expect(page.locator('.reach-summary')).toHaveText('你的浏览器和全部 2 个探针都收到了 example.com 的应答。');
  await expect(page.locator('.reach-summary')).toHaveAttribute('data-tone', 'good');
  await expect(page.locator('#measureResult')).toContainText('所有探针都有应答，无需后续测量。');
  expect(created).toHaveLength(1);
});

test('an expired certificate is named as the site\'s fault, and never shown as a good answer', async ({page}) => {
  await page.route('https://expired.example/', route => route.abort('failed'));
  await page.route(/cloudflare-dns\.com/, route => route.fulfill({json: {Status: 0, Answer: [{name: 'expired.example.', type: 1, TTL: 60, data: '192.0.2.10'}]}}));
  // Globalping goes on past a certificate it cannot verify, so the status alone looks fine.
  const result = {status: 'finished', statusCode: 200, statusCodeName: 'OK', timings: {total: 80}, headers: {},
    tls: {authorized: false, error: 'CERT_HAS_EXPIRED', expiresAt: '2015-04-12T23:59:59.000Z'}};
  const created = await mockProbes(page, ({kind}) => ({type: 'http', target: 'expired.example', results: [
    {probe: where('US', 'Ashburn', 'NA'), result}, ...(kind === 'http' ? [] : [{probe: where('DE', 'Frankfurt', 'EU'), result}])]}));
  await page.goto('/tools/reach#target=https://expired.example/');
  await page.click('#measureSubmit');
  const summary = page.locator('.reach-summary');
  await expect(summary.locator('p')).toHaveText([
    '连到 expired.example 的探针（2 个中的 2 个）都不信任它的证书：已过期。浏览器通常也会拒绝打开这样的页面，所以问题出在网站。',
    '这足以解释你的浏览器为什么没有收到应答；没有迹象表明是你的网络问题。']);
  await expect(summary).toHaveAttribute('data-tone', 'bad');
  await expect(page.locator('#measureStatus')).toContainText('查询完成');
  await expect(page.locator('.reach-follow')).toHaveCount(0);
  expect(created).toHaveLength(1);

  await page.goto('/tools/ghttp#target=https://expired.example/');
  await page.click('#measureSubmit');
  await expect(page.locator('.probe-web-certificate')).toHaveText(['证书：已过期', '证书：已过期']);
  await expect(page.locator('.probe-web-code').first()).toHaveAttribute('data-state', 'error');
  await expect(page.locator('.probe-stats dd').first()).toHaveText('0 / 2');

  await page.goto('/tools/http#target=https://expired.example/');
  await page.click('#measureSubmit');
  const badges = page.locator('.http-result-title .service-status');
  await expect(badges.filter({hasText: '200 OK'})).toHaveClass(/unknown/);
  await expect(badges.filter({hasText: '证书：已过期'})).toHaveClass(/degraded/);
});

test('a pasted URL is looked up by its host, and an unusable target says why on the page', async ({page}) => {
  const asked = [];
  await page.route(/cloudflare-dns\.com/, route => {
    asked.push(new URL(route.request().url()).searchParams.get('name'));
    route.fulfill({json: {Status: 0, AD: false, Answer: []}});
  });
  await page.goto('/tools/dns#target=' + encodeURIComponent('https://github.com:443/a'));
  await expect(page.locator('#toolTarget')).toHaveValue('github.com');
  await expect(page.locator('#measureResult h3').first()).toBeVisible();
  expect([...new Set(asked)]).toEqual(['github.com']);
  await page.goto('/tools/whois#target=nonsense');
  await expect(page.locator('#measureStatus')).toHaveText('nonsense · 请输入有效的公网目标、探针范围和端口。');
});

test('search offers the tools for an ASN and for a prefix', async ({page}) => {
  await page.goto('/');
  await expect(page.locator('#subNav a').first()).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.fill('#paletteQuery', 'AS13335');
  await expect(page.locator('#paletteResults .palette-option').first()).toHaveAttribute('href', '/tools/asn#target=AS13335');
  await expect(page.locator('#paletteResults .palette-option').first()).toContainText('ASN 分布：AS13335');
  await page.fill('#paletteQuery', '1.1.1.0/24');
  await expect(page.locator('#paletteResults .palette-option').first()).toHaveAttribute('href', '/tools/bgp#target=1.1.1.0%2F24');
});

test('search puts the best match first, and finds a service in a question about it', async ({page}) => {
  await mockApis(page);
  await page.goto('/');
  await expect(page.locator('#subNav a').first()).toBeVisible();
  await page.keyboard.press('Control+k');
  const first = page.locator('#paletteResults .palette-option').first();
  // "Payments & shopping" is no match for ping, and support.xbox.com a poor one for port.
  for (const [query, href] of [['ping', '/tools/gping'], ['ip', '/tools/ip'], ['port', '/tools/port'], ['is it down', '/tools/reach'],
    ['打不开', '/tools/reach'], ['is github down?', '/status/services?provider=github'], ['github 挂了吗', '/status/services?provider=github']]) {
    await page.fill('#paletteQuery', query);
    await expect(first, query).toHaveAttribute('href', href);
  }
  await page.fill('#paletteQuery', 'ping');
  await expect(page.locator('#paletteResults .palette-option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/tools\/gping$/);
});

test('search finds the visitor\'s own address and leak check by the words people type', async ({page}) => {
  await mockApis(page);
  await page.goto('/');
  await expect(page.locator('#bottomNav a')).not.toHaveCount(0);
  await page.keyboard.press('Control+k');
  for (const [query, href] of [['我的ip', '/me'], ['我的 IP', '/me'], ['my ip', '/me'], ['VPN', '/me'], ['vpn', '/me/leak']]) {
    await page.fill('#paletteQuery', query);
    await expect(page.locator('#paletteResults .palette-option[href="' + href + '"]').first(), query).toBeVisible();
  }
});
