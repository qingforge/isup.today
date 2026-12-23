import {address,ipBits,publicAddress} from './ip-address.js';

export const ipListSources={
  tor:{label:'relayTorList',url:'https://check.torproject.org/torbulkexitlist'},
  vpn:{label:'relayVpnList',url:'https://api.mullvad.net/www/relays/all/'},
  // 12 MB and slow to change; reading it costs far more CPU than the others together.
  relay:{label:'relayAppleList',url:'https://mask-api.icloud.com/egress-ip-ranges.csv',prefixes:true,refreshMinutes:360,heavy:true},
  googlebot:{label:'relayGoogleCrawlerList',url:'https://developers.google.com/static/crawling/ipranges/common-crawlers.json',prefixes:true,crawler:true},
  bingbot:{label:'relayBingCrawlerList',url:'https://www.bing.com/toolbox/bingbot.json',prefixes:true,crawler:true},
  // Hijacked or criminal netblocks. Free to use with credit to The Spamhaus Project; fetch at most hourly.
  drop:{label:'relayDropList',url:'https://www.spamhaus.org/drop/',
    feeds:['https://www.spamhaus.org/drop/drop_v4.json','https://www.spamhaus.org/drop/drop_v6.json'],
    prefixes:true,blocklist:true,refreshMinutes:60,strictInterval:true,credit:'The Spamhaus Project'},
};

export function normalizeList(kind,entries) {
  if (!Array.isArray(entries) || !Object.hasOwn(ipListSources,kind)) return [];
  const {prefixes}=ipListSources[kind];
  const normalized=new Set();
  for (const entry of entries) {
    if (typeof entry!=='string') continue;
    const [raw,length,extra]=entry.split('/');
    const ip=address(raw);
    if (!publicAddress(ip) || extra!==undefined) continue;
    if (!prefixes) {
      if (length===undefined) normalized.add(ip);
    } else if (/^\d{1,3}$/.test(length || '') && Number(length)>0 && Number(length)<=(ip.includes(':')?128:32)) {
      normalized.add(ip+'/'+Number(length));
    }
  }
  return [...normalized];
}

const compiledLists=new WeakMap();
function compileList(list) {
  if (!ipListSources[list.kind]?.prefixes) return new Set(list.entries);
  const families=[new Map(),new Map()];
  for (const entry of list.entries) {
    const [network,length]=entry.split('/');
    const family=Number(network.includes(':'));
    const shift=(family?128:32)-Number(length);
    if (!families[family].has(shift)) families[family].set(shift,new Map());
    families[family].get(shift).set(ipBits(network)>>BigInt(shift),entry);
  }
  return families.map(family=>[...family].sort(([a],[b])=>a-b));
}

export function listMatch(ip,list) {
  if (!list?.entries?.length) return null;
  if (!compiledLists.has(list.entries)) compiledLists.set(list.entries,compileList(list));
  const compiled=compiledLists.get(list.entries);
  if (compiled instanceof Set) return compiled.has(ip)?ip:null;
  const bits=ipBits(ip);
  for (const [shift,networks] of compiled[Number(ip.includes(':'))]) {
    const match=networks.get(bits>>BigInt(shift));
    if (match) return match;
  }
  return null;
}
