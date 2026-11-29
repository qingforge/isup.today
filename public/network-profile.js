// Network profile of an egress IP.
//
// Combines every piece of evidence the page already gathers into one conclusion with a confidence level, instead
// of a single coarse "hosting / ISP" label. Pure function: callers pass the evidence, so it is unit tested.
//
// Evidence (all optional):
//   lists      matched public lists from the browser-side check: ['relay' | 'vpn' | 'tor' | 'googlebot' | 'bingbot']
//   cloud      names of matched public cloud ranges, e.g. ['AWS']
//   asns       origin ASNs as numbers or strings
//   holders    ASN holder / operator names from RIPEstat
//   asnClass   'hosting' | 'isp' | 'mixed' | null    (ip-api.dev ASN snapshot)
//   peeringdb  PeeringDB info_type, e.g. 'Content', 'Cable/DSL/ISP', 'NSP', 'Educational/Research'
//   ptr        reverse DNS names

export const categories = ['blocklisted', 'tor', 'vpn', 'relay', 'crawler', 'cloud', 'cdn', 'hosting', 'mobile', 'residential', 'education',
  'enterprise', 'isp', 'unknown'];

// Well-known networks where the ASN alone identifies the operator's role.
const knownAsns = new Map([
  // CDN and edge networks. As an egress they usually mean a relay or proxy (iCloud Private Relay, WARP, …).
  // AS36183 is the Akamai network that announces Apple's Private Relay egress ranges.
  ...[[54113, 'Fastly'], [13335, 'Cloudflare'], [209242, 'Cloudflare'], [20940, 'Akamai'], [16625, 'Akamai'], [32787, 'Akamai'],
    [21342, 'Akamai'], [35994, 'Akamai'], [36183, 'Akamai'], [60068, 'CDN77'], [15133, 'Edgio'], [22822, 'Edgio']].map(([asn, name]) => [asn, {role: 'cdn', name}]),
  // Public clouds and large hosting providers.
  ...[[16509, 'Amazon AWS'], [14618, 'Amazon AWS'], [15169, 'Google'], [396982, 'Google Cloud'], [8075, 'Microsoft Azure'],
    [31898, 'Oracle Cloud'], [14061, 'DigitalOcean'], [24940, 'Hetzner'], [16276, 'OVHcloud'], [63949, 'Akamai Linode'],
    [20473, 'Vultr'], [45102, 'Alibaba Cloud'], [37963, 'Alibaba Cloud'], [132203, 'Tencent Cloud'], [45090, 'Tencent Cloud'],
    [51167, 'Contabo'], [9009, 'M247'], [212238, 'Datacamp']].map(([asn, name]) => [asn, {role: 'hosting', name}]),
  // Mobile carriers.
  ...[[21928, 'T-Mobile US'], [6167, 'Verizon Wireless'], [22394, 'Verizon Wireless'], [20057, 'AT&T Mobility'],
    [9808, 'China Mobile'], [56040, 'China Mobile'], [24445, 'China Mobile'], [45430, 'AIS'], [17676, 'SoftBank']]
    .map(([asn, name]) => [asn, {role: 'mobile', name}]),
]);

const cdnNames = new Set([...knownAsns.values()].filter(entry => entry.role === 'cdn').map(entry => entry.name));

const ptrPatterns = {
  mobile: /(^|[.-])(mobile|mobil|wireless|cell|cellular|lte|4g|5g|gprs|umts|mycingular|tmodns|wap)([.-]|\d|$)/i,
  residential: /(^|[.-])(a?dsl|vdsl|xdsl|fib(er|re)|ftth|fttx|fttp|cable|catv|hsd|dyn(amic)?|dhcp|pool|residential|res|home|broadband|lightspeed|fios|cpe|pppoe?|cust(omer)?|client|subscriber|bb|dial(up)?|ip-?\d+-\d+)([.-]|\d|$)/i,
  hosting: /(^|[.-])(vps|server|srv|dedicated|dedi|compute|colo|datacenter|cloud|kvm|node|static\.\d+\.\d+\.\d+\.\d+\.clients\.your-server|amazonaws|googleusercontent|linode|vultr|ovh|hetzner|contabo|leaseweb|digitalocean)([.-]|\d|$)/i,
};
const mobileHolder = /\b(mobile|mobility|wireless|cellular|cellco|telefonica moviles|moviles)\b/i;
const educationHolder = /\b(university|universit[äa]t|college|academy|research|edu(cation)?net|cernet|jisc|internet2)\b/i;

const relayNames = {relay: 'Apple iCloud Private Relay', vpn: 'Mullvad VPN', tor: 'Tor', googlebot: 'Googlebot', bingbot: 'Bingbot', drop: 'Spamhaus DROP'};

/**
 * @returns {{category:string, name:string|null, confidence:'high'|'medium'|'low', evidence:Array<[string,object]>, source:string|null}}
 *   source names the list that identified the address (for relay/VPN/Tor/crawler matches).
 *   evidence items are [i18nKey, values] pairs describing why the conclusion was reached.
 */
export function classifyNetwork(input = {}) {
  const lists = input.lists || [];
  const cloud = input.cloud || [];
  const asns = (input.asns || []).map(Number).filter(Number.isFinite);
  const holder = (input.holders || []).find(Boolean) || '';
  const ptr = (input.ptr || []).find(Boolean)?.replace(/\.$/, '') || '';
  const peeringdb = input.peeringdb || '';
  const known = asns.map(asn => [asn, knownAsns.get(asn)]).find(([, entry]) => entry);
  const evidence = [];
  const add = (key, values = {}) => evidence.push([key, values]);
  const result = (category, name, confidence, source = null) => ({category, name: name || null, confidence, evidence, source});
  const ptrKind = ptr ? Object.keys(ptrPatterns).find(kind => ptrPatterns[kind].test(ptr)) : null;
  const operator = known?.[1].name || holder.replace(/^[A-Z0-9-]+ - /, '') || null;

  // 1. Public lists are direct, address-level evidence.
  // Spamhaus DROP (hijacked or criminal netblocks) outranks everything else.
  for (const kind of ['drop', 'tor', 'vpn', 'relay', 'googlebot', 'bingbot']) {
    if (!lists.includes(kind)) continue;
    add('profileEvidenceList', {list: relayNames[kind]});
    if (known) add('profileEvidenceKnownAsn', {asn: 'AS' + known[0], name: known[1].name});
    const category = kind === 'googlebot' || kind === 'bingbot' ? 'crawler' : kind === 'drop' ? 'blocklisted' : kind;
    const via = kind === 'relay' && known ? relayNames.relay + ' · ' + known[1].name : relayNames[kind];
    return result(category, via, 'high', relayNames[kind]);
  }
  // 2. Published cloud ranges are address-level evidence too. CDNs publish their edge ranges the same way, and an
  // egress there is a CDN edge (a relay or proxy), not a cloud server.
  if (cloud.length) {
    add('profileEvidenceCloud', {name: cloud.join(', ')});
    return result(cloud.every(name => cdnNames.has(name)) ? 'cdn' : 'cloud', cloud.join(', '), 'high');
  }
  if (ptrKind) add('profileEvidencePtr', {host: ptr});

  // 3. Networks identified by ASN.
  if (known?.[1].role === 'cdn') {
    add('profileEvidenceKnownAsn', {asn: 'AS' + known[0], name: known[1].name});
    return result('cdn', known[1].name, 'medium');
  }
  if (known?.[1].role === 'hosting') {
    add('profileEvidenceKnownAsn', {asn: 'AS' + known[0], name: known[1].name});
    return result('hosting', known[1].name, ptrKind === 'residential' ? 'medium' : 'high');
  }
  const mobileByName = known?.[1].role === 'mobile' || mobileHolder.test(holder);
  if (mobileByName) add('profileEvidenceMobileOperator', {name: operator});
  if (mobileByName || ptrKind === 'mobile') {
    return result('mobile', operator, mobileByName && ptrKind === 'mobile' ? 'high' : 'medium');
  }

  // 4. Classification sources, refined by reverse DNS.
  const ispByClass = input.asnClass === 'isp' || /^(cable\/dsl\/isp|nsp)$/i.test(peeringdb);
  const hostingByClass = input.asnClass === 'hosting' || /^(hosting|content)$/i.test(peeringdb);
  if (input.asnClass) add('profileEvidenceAsnClass', {asn: asns.map(asn => 'AS' + asn).join(', '), kind: input.asnClass});
  if (peeringdb) add('profileEvidencePeeringDb', {type: peeringdb});
  if (/^educational\/research$/i.test(peeringdb) || educationHolder.test(holder)) {
    if (!peeringdb) add('profileEvidenceHolder', {name: holder});
    return result('education', operator, peeringdb ? 'high' : 'medium');
  }
  // Reverse DNS describes this address, so it outranks network-wide classes (some carriers that also sell
  // hosting are classed as hosting as a whole).
  if (ptrKind === 'residential') return result('residential', operator, ispByClass ? 'high' : 'medium');
  if (ptrKind === 'hosting' || (hostingByClass && !ispByClass)) {
    return result('hosting', operator, ptrKind === 'hosting' && hostingByClass ? 'high' : 'medium');
  }
  if (/^enterprise$/i.test(peeringdb)) return result('enterprise', operator, 'medium');
  if (ispByClass) return result('isp', operator, 'medium');
  if (!evidence.length && operator) add('profileEvidenceHolder', {name: operator});
  return result('unknown', operator, 'low');
}
