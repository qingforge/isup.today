import {expect, test} from '@playwright/test';
import {mockApis} from './helpers.js';

// Every /cdn-cgi/trace echo returns a different address from one /24, as a rotating NAT pool does.
async function mockTraces(page, addressFor) {
  let n = 0;
  await page.route(/\/cdn-cgi\/trace/, route => {
    const host = new URL(route.request().url()).hostname;
    route.fulfill({status: 200, headers: {'access-control-allow-origin': '*'},
      body: `fl=1\nh=${host}\nip=${addressFor(n++)}\nts=1\nvisit_scheme=https\nuag=x\ncolo=IAD\nhttp=http/2\nloc=US\ntls=TLSv1.3\nsni=plaintext\nwarp=off\n`});
  });
}

test('a rotating pool in one /24 is reported as consistent', async ({page}) => {
  await mockApis(page);
  await mockTraces(page, n => '160.79.106.' + (16 + (n % 21)));
  await page.goto('/check');
  await page.click('#runOverview');
  await expect(page.locator('#egressVerdict')).toContainText('160.79.106.0/24', {timeout: 30000});
  await expect(page.locator('#egressVerdict')).not.toHaveAttribute('data-state', 'different');
});

test('exits in different networks are still reported as different', async ({page}) => {
  await mockApis(page);
  await mockTraces(page, n => (n % 2 ? '160.79.106.16' : '104.28.1.9'));
  await page.goto('/check');
  await page.click('#runOverview');
  await expect(page.locator('#egressVerdict')).toHaveAttribute('data-state', 'different', {timeout: 30000});
});

test('the routing check counts rotating addresses of one network as one exit', async ({page}) => {
  await mockApis(page);
  await page.route('**/api/**', route => route.fulfill({status: 503, json: {}}));
  await page.route(/stat\.ripe\.net|cloudflare-dns\.com/, route => route.abort());
  await mockTraces(page, n => '160.79.106.' + (16 + (n % 21)));
  await page.goto('/check/split/country');
  await page.click('#runSplit');
  await expect(page.locator('#splitHeadline')).toHaveText('已测站点使用同一个出口', {timeout: 60000});
  await expect(page.locator('.split-exit')).toHaveCount(1);
  await expect(page.locator('.split-exit .mono').first()).toHaveText(/160\.79\.106\.0\/24 · \d+ 个轮换 IP/);
  await expect(page.locator('#splitConsistency')).toContainText('同属一个网段');
  const colors = await page.locator('.split-card').evaluateAll(cards => [...new Set(cards.map(card => card.style.getPropertyValue('--exit-color')).filter(Boolean))]);
  expect(colors).toHaveLength(1);
});

async function mockNetworkSources(page, {asn, holder, prefix, infoType}) {
  await page.route('**/api/diagnostics/relays', route => route.fulfill({json: {lists: [
    // A real entry from mask-api.icloud.com/egress-ip-ranges.csv.
    {kind: 'relay', entries: ['172.224.226.0/27'], availability: 'fresh'}, {kind: 'tor', entries: ['185.220.101.1'], availability: 'fresh'}]}}));
  await page.route('**/api/tools/asn*', route => route.fulfill({json: {asn, source: 'peeringdb', name: holder, infoType}}));
  await page.route(/stat\.ripe\.net\/data\/([a-z-]+)\/data\.json/, route => {
    const endpoint = new URL(route.request().url()).pathname.split('/')[2];
    const data = endpoint === 'network-info' ? {asns: [String(asn)], prefix}
      : endpoint === 'as-overview' ? {holder} : {located_resources: [{locations: [{country: 'GB', city: 'London'}]}]};
    route.fulfill({json: {status: 'ok', data}});
  });
  await page.route(/cloudflare-dns\.com/, route => route.fulfill({json: {Status: 3, Answer: []}}));
}

test('an egress on Apple\'s Private Relay list is reported as a privacy relay with high confidence', async ({page}) => {
  await mockApis(page);
  await mockTraces(page, () => '172.224.226.5');
  await mockNetworkSources(page, {asn: 36183, holder: 'AKAMAI-AS - Akamai Technologies, Inc.', prefix: '172.224.226.0/24', infoType: 'Content'});
  await page.goto('/check');
  await page.click('#runOverview');
  const verdict = page.locator('#egressGroups .network-verdict').first();
  await expect(verdict).toHaveAttribute('data-category', 'relay', {timeout: 30000});
  await expect(verdict.locator('.category-chip')).toHaveText('隐私转送');
  await expect(verdict.locator('.confidence')).toHaveAttribute('data-level', 'high');
  await expect(verdict.locator('.verdict-name')).toHaveText('Apple iCloud Private Relay · Akamai');
});

test('a CDN egress on no public list is reported as a CDN, not a hosting candidate', async ({page}) => {
  await mockApis(page);
  await mockTraces(page, () => '2a04:4e40:dc00:0:68:31c9:1564:5571');
  await mockNetworkSources(page, {asn: 54113, holder: 'FASTLY - Fastly, Inc.', prefix: '2a04:4e40:dc00::/48', infoType: 'Content'});
  await page.goto('/check');
  await page.click('#runOverview');
  const verdict = page.locator('#egressGroups .network-verdict').first();
  await expect(verdict).toHaveAttribute('data-category', 'cdn', {timeout: 30000});
  await expect(verdict.locator('.confidence')).toHaveAttribute('data-level', 'medium');
  await expect(verdict.locator('.verdict-name')).toHaveText('Fastly');
});

test('an egress inside a Spamhaus DROP netblock is reported as a high-risk netblock', async ({page}) => {
  await mockApis(page);
  await mockTraces(page, () => '1.10.16.9');
  await page.route('**/api/diagnostics/relays', route => route.fulfill({json: {lists: [
    {kind: 'drop', entries: ['1.10.16.0/20'], availability: 'fresh'}, {kind: 'tor', entries: ['185.220.101.1'], availability: 'fresh'}]}}));
  await page.route('**/api/tools/asn*', route => route.fulfill({json: {asn: 64500, source: 'peeringdb', name: 'Example', infoType: 'NSP'}}));
  await page.route(/stat\.ripe\.net\/data\/([a-z-]+)\/data\.json/, route => route.fulfill({json: {status: 'ok', data: {asns: ['64500'], prefix: '1.10.16.0/20'}}}));
  await page.route(/cloudflare-dns\.com/, route => route.fulfill({json: {Status: 3, Answer: []}}));
  await page.goto('/check');
  await page.click('#runOverview');
  const verdict = page.locator('#egressGroups .network-verdict').first();
  await expect(verdict).toHaveAttribute('data-category', 'blocklisted', {timeout: 30000});
  await expect(verdict.locator('.category-chip')).toHaveText('高风险网段');
});

test('My egress names a split where IPv4 leaves through a VPN-type network and IPv6 through an ISP', async ({page}) => {
  await mockApis(page);
  await page.route('https://api.ipify.org/?format=json', route => route.fulfill({json: {ip: '45.88.97.9'}}));
  await page.route('https://api6.ipify.org/?format=json', route => route.fulfill({json: {ip: '2003:e0::9'}}));
  await page.route(/stat\.ripe\.net|cloudflare-dns\.com|rdap\.|peeringdb/, route => route.abort());
  await page.route('**/api/diagnostics/relays', route => route.fulfill({json: {lists: []}}));
  await page.route('**/api/tools/asn*', route => route.fulfill({status: 404, json: {}}));
  await page.route('**/api/ip/bulk', route => {
    const {ips} = route.request().postDataJSON();
    const records = {
      '45.88.97.9': {geo: {cc: 'NL', city: 'Amsterdam'}, routing: {prefix: '203.0.113.0/24', origins: [{asn: 9009, org: 'M247', type: 'hosting'}]}},
      '2003:e0::9': {geo: {cc: 'DE', city: 'Berlin'}, routing: {prefix: '2003::/19', origins: [{asn: 3320, org: 'Deutsche Telekom', type: 'isp'}]}},
    };
    route.fulfill({json: {build: {version: 'test'}, results: Object.fromEntries(ips.map(ip => [ip, {ip, registry: null, network: null, ...records[ip]}]))}});
  });
  await page.goto('/me');
  await page.click('#checkMineBaseline');
  const finding = page.locator('#dualStackFinding');
  await expect(finding).toHaveAttribute('data-state', 'exposed', {timeout: 20000});
  await expect(finding).toContainText('IPv4 经 AS9009 M247，IPv6 经 AS3320 Deutsche Telekom');
  await expect(finding).toContainText('只承载了 IPv4');
});

test.describe('signals any site can read', () => {
  test.use({timezoneId: 'Asia/Shanghai'});
  test('set the DNS resolver, time zone and language beside the exit country, each with its state', async ({page}) => {
    await mockApis(page);
    await page.route('https://api.ipify.org/?format=json', route => route.fulfill({json: {ip: '45.88.97.9'}}));
    await page.route('https://api6.ipify.org/?format=json', route => route.abort());
    await page.route(/stat\.ripe\.net|cloudflare-dns\.com|rdap\.|peeringdb|dnsleak\.dev/, route => route.abort());
    await page.route('**/api/diagnostics/relays', route => route.fulfill({json: {lists: []}}));
    await page.route('**/api/tools/asn*', route => route.fulfill({status: 404, json: {}}));
    await page.route('**/api/ip/bulk', route => {
      const {ips} = route.request().postDataJSON();
      route.fulfill({json: {build: {version: 'test'}, results: Object.fromEntries(ips.map(ip => [ip, {ip, registry: null, network: null,
        geo: {cc: 'DE', city: 'Berlin'}, routing: {prefix: '45.88.97.0/24', origins: [{asn: 3320, org: 'Deutsche Telekom', type: 'isp'}]}}]))}});
    });
    const id = 'abcdef0123';
    await page.route('**/api/diagnostics/dns', route => route.fulfill({json: {id, hostnames: [`${id}-a01.t.dnsleak.dev`]}}));
    await page.route(`**/api/diagnostics/dns/${id}`, route => route.fulfill({json: {lookups: 1,
      records: [{ip: '194.25.0.60', operator: 'Deutsche Telekom', asn: 3320, country: 'DE', city: 'Berlin'}]}}));
    await page.goto('/me/leak');
    const rows = page.locator('#siteViewRows');
    await expect(rows.locator('dd').first()).toContainText('全部检测');
    await page.click('#runRelay');
    await expect(rows).toContainText('45.88.97.9', {timeout: 20000});
    await expect(rows.locator('dd').nth(1)).toContainText('运行上方检测后显示');
    await expect(rows.locator('dd').nth(3)).toContainText('Asia/Shanghai');
    await expect(rows.locator('dd').nth(3).locator('.factor-pill')).toHaveText('与出口不同');
    await expect(rows.locator('dd').nth(4).locator('.factor-pill')).toHaveText('与出口不同');
    await page.click('#runDns');
    await expect(rows.locator('dd').nth(1).locator('.factor-pill')).toHaveText('与出口一致', {timeout: 20000});
    await expect(rows.locator('dd').nth(1)).toContainText('德国');
  });
});

// Every echo answers with one exit placed in `loc`, as Cloudflare's edge reports it.
async function mockPlacedTraces(page, ip, loc) {
  await page.route(/\/cdn-cgi\/trace/, route => {
    const host = new URL(route.request().url()).hostname;
    route.fulfill({status: 200, headers: {'access-control-allow-origin': '*'},
      body: `fl=1\nh=${host}\nip=${ip}\nts=1\nvisit_scheme=https\nuag=x\ncolo=HKG\nhttp=http/2\nloc=${loc}\ntls=TLSv1.3\nsni=plaintext\nwarp=off\n`});
  });
}

test('a service page compares the country its edge saw with the provider\'s published region list', async ({page}) => {
  await mockApis(page);
  await mockPlacedTraces(page, '103.152.220.9', 'HK');
  // The IP database places the same address in Singapore, which is on the list: shown, but the edge decides.
  await page.route('**/api/ip/bulk', route => {
    const {ips} = route.request().postDataJSON();
    route.fulfill({json: {build: {version: 'test'}, results: Object.fromEntries(ips.map(ip => [ip, {ip, registry: null, network: null,
      geo: {cc: 'SG', city: 'Singapore'}, routing: {prefix: '103.152.220.0/24', origins: [{asn: 64500, org: 'Example', type: 'hosting'}]}}]))}});
  });
  await page.goto('/check/claude');
  await page.click('#runAll');
  const card = page.locator('#serviceRegionSupport');
  await expect(card).toHaveAttribute('data-state', 'outside', {timeout: 30000});
  await expect(card).toContainText('不在 Claude 公布的支持地区名单内');
  const row = card.locator('.region-exits tbody tr');
  await expect(row).toHaveCount(1);
  await expect(row.locator('td')).toHaveText(['103.152.220.9', /香港/, /新加坡/, '不在名单内']);
  await expect(card.locator('.region-support-conflict')).toContainText('103.152.220.9：服务入口定位在 香港');
  await expect(card.locator('.region-support-conflict')).toContainText('新加坡（SG）（在名单内）');
  await expect(card).toContainText('有 1 个出口 IP 被定位在 香港');
  // One IP outside the list zeroes the trust score.
  await expect(page.locator('#scoreValue')).toContainText('0');
  await expect(page.locator('#scoreCoverage')).toHaveText('有 1 个出口 IP 被定位在服务支持地区之外，评分为 0。');
  await expect(card).toContainText('/cdn-cgi/trace 中的 loc');
  await expect(card).toContainText('所属机构');
  await expect(page.locator('#regionSupportSource')).toHaveAttribute('href', 'https://www.anthropic.com/supported-countries');
  await expect(page.locator('#regionSupportSource')).toContainText('核对于 2026-12-21');
  // Each fact names the source that answered: here the IP database, plus the country the checked hosts reported.
  const facts = page.locator('#assessmentProperties');
  await expect(facts).toContainText(/地区来源\s*isup\.today IPDB .*\/ 目标站点/);
  await expect(facts).toContainText(/路由来源\s*isup\.today IPDB/);
  await expect(facts).not.toContainText('GeoLite');
  // Antigravity publishes its own list, and it includes Hong Kong.
  await page.goto('/check/antigravity');
  await page.click('#runAll');
  await expect(card).toHaveAttribute('data-state', 'covered', {timeout: 30000});
  await expect(card).toContainText('Google 账号关联的国家');
});

test('exit facts name RIPEstat and GeoLite when the IP database cannot be read', async ({page}) => {
  await mockApis(page);
  await mockPlacedTraces(page, '103.152.220.9', 'GB');
  await mockNetworkSources(page, {asn: 64500, holder: 'EXAMPLE', prefix: '103.152.220.0/24', infoType: 'NSP'});
  await page.route('**/api/ip/bulk', route => route.fulfill({status: 503, json: {}}));
  await page.goto('/check/antigravity');
  await page.click('#runAll');
  const facts = page.locator('#assessmentProperties');
  await expect(facts).toContainText(/地区来源\s*RIPEstat · MaxMind GeoLite/, {timeout: 30000});
  await expect(facts).toContainText(/路由来源\s*RIPEstat/);
  await expect(facts).not.toContainText('IPDB');
});

test('a service without a published list by country shows no region card', async ({page}) => {
  await mockApis(page);
  await page.goto('/check/bedrock');
  await expect(page.locator('#serviceAssessment')).toBeVisible();
  await expect(page.locator('#serviceRegionSupport')).toBeHidden();
});

test('the overview marks each service with its region-list summary once Cloudflare has placed the exit', async ({page}) => {
  await mockApis(page);
  await mockPlacedTraces(page, '103.152.220.9', 'HK');
  await page.goto('/check');
  const badge = service => page.locator(`tr[data-service=${service}] .region-badge`);
  await expect(badge('claude')).toBeHidden();
  await page.click('#runOverview');
  await expect(badge('claude')).toHaveText('不在支持名单', {timeout: 30000});
  await expect(badge('claude')).toHaveAttribute('data-state', 'outside');
  await expect(badge('claude')).toHaveAttribute('title', /香港.*Anthropic 官方名单 · 核对于 2026-12-21/);
  await expect(badge('chatgpt')).toHaveText('不在支持名单');
  await expect(badge('antigravity')).toHaveText('支持地区内');
  await expect(badge('copilot')).toHaveText('不在受限名单');
  // Bedrock and Vertex AI publish no list by country.
  await expect(badge('bedrock')).toBeHidden();
  await expect(badge('vertex')).toBeHidden();
});

test('one exit IP the IP database places outside the list is enough, even when the service edge placed it inside', async ({page}) => {
  await mockApis(page);
  // Every host sees the same exit, placed in the US by Cloudflare; the IP database places it in mainland China.
  await mockPlacedTraces(page, '45.88.97.9', 'US');
  await page.route('**/api/ip/bulk', route => {
    const {ips} = route.request().postDataJSON();
    route.fulfill({json: {build: {version: 'test'}, results: Object.fromEntries(ips.map(ip => [ip, {ip, registry: null, network: null,
      geo: {cc: 'CN', city: 'Shanghai'}, routing: {prefix: '45.88.97.0/24', origins: [{asn: 64500, org: 'Example', type: 'hosting'}]}}]))}});
  });
  await page.goto('/check/chatgpt');
  await page.click('#runAll');
  const card = page.locator('#serviceRegionSupport');
  await expect(card).toHaveAttribute('data-state', 'outside', {timeout: 30000});
  await expect(card).toContainText('有 1 个出口 IP 被定位在 中国');
  await expect(card.locator('.region-exits tbody td').nth(3)).toHaveText('不在名单内 · 按 IP 数据库');
  await expect(page.locator('#scoreValue')).toContainText('0');
  await expect(page.locator('#assessmentReasons')).toContainText('出口 IP 位于支持地区');
  await expect(page.locator('#assessmentFixes')).toContainText('改走位于支持地区的出口');
  await page.goto('/check');
  await page.click('#runOverview');
  await expect(page.locator('tr[data-service=chatgpt] .region-badge')).toHaveText('不在支持名单', {timeout: 30000});
});

test('a large rotating pool with slow database answers settles without hanging the page', async ({page}) => {
  await mockApis(page);
  // Every request leaves from a new address, as a rotating pool does, and each database answer takes a while.
  let n = 0;
  await page.route(/\/cdn-cgi\/trace/, route => {
    const host = new URL(route.request().url()).hostname;
    route.fulfill({status: 200, headers: {'access-control-allow-origin': '*'},
      body: `fl=1\nh=${host}\nip=160.79.106.${10 + (n++ % 40)}\nts=1\nvisit_scheme=https\nuag=x\ncolo=IAD\nhttp=http/2\nloc=US\ntls=TLSv1.3\nsni=plaintext\nwarp=off\n`});
  });
  await page.route('**/api/ip/bulk', async route => {
    const {ips} = route.request().postDataJSON();
    await new Promise(resolve => setTimeout(resolve, 400));
    await route.fulfill({json: {build: {version: 'test'}, results: Object.fromEntries(ips.map(ip => [ip, {ip, registry: null, network: null,
      geo: {cc: 'US'}, routing: {prefix: '160.79.106.0/24', origins: [{asn: 64500, org: 'Example', type: 'hosting'}]}}]))}});
  });
  await page.goto('/check/claude');
  await page.click('#runAll');
  const card = page.locator('#serviceRegionSupport');
  await expect(card).toHaveAttribute('data-state', 'covered', {timeout: 60000});
  await expect(card.locator('#regionSupportBody')).not.toContainText('查询中', {timeout: 60000});
  await expect(card.locator('.region-exits tbody tr').first()).toContainText('美国（US）');
  // The page still answers promptly.
  const started = Date.now();
  await page.evaluate(() => document.title);
  expect(Date.now() - started).toBeLessThan(2000);
});
