// What the site can find out about one IP address: routing, operator, location, network type, registration and public
// lists. The site's IP database answers first; RIPEstat, RDAP and the registries fill in when it cannot. No DOM here.
import {classifyNetwork} from './network-profile.js';
import {t} from './shell.js';
import {countryLabel,joinNames} from './labels.js';
import {address,ipBits,ptrName} from './ip-address.js';
import {ipListSources,listMatch,normalizeList} from './ip-lists.js';

export async function json(url, headers, redirect='follow') {
  const response=await fetch(url,{headers,credentials:'omit',referrerPolicy:'no-referrer',redirect,signal:AbortSignal.timeout(9000)});
  if(!response.ok) throw Error(t('lookupRequestFailed'));
  return response.json();
}
function ripe(endpoint, resource) {
  return json('https://stat.ripe.net/data/'+endpoint+'/data.json?resource='+encodeURIComponent(resource));
}
export function valueOf(result) {
  return result.status === 'fulfilled' ? result.value.data : null;
}
function registrationKeys(data) {
  const records=Array.isArray(data?.records)?data.records:[];
  const entries=items=>Array.isArray(items)?items.filter(item=>typeof item?.key==='string' && typeof item.value==='string'):[];
  const normalized=records.map(entries);
  const network=normalized.find(record=>record.some(item=>/^(inetnum|inet6num|netrange)$/i.test(item.key)));
  const fields=new Map((network || []).map(item=>[item.key.toLowerCase(),item.value]));
  const org=fields.get('org') || fields.get('organisation');
  if (org && !fields.has('org-name')) {
    const authority=normalized.find(record=>record.some(item=>/^(organisation|org-id)$/i.test(item.key) && item.value===org));
    const name=authority?.find(item=>/^org-name$/i.test(item.key))?.value;
    if (name) fields.set('org-name',name);
  }
  return fields;
}
export function originAsns(data) {
  return Array.isArray(data?.asns) ? data.asns.filter(asn=>/^\d+$/.test(String(asn))) : [];
}
// The site's IP database (POST /api/ip/bulk). Lookups made within a short window are sent together, at most ten per
// request. Resolves to the database record, or null when the database is unavailable so callers fall back to the
// bundled snapshots. Addresses sent here are not logged or cached by the Worker.
const ipdbPending=[];
const ipdbResults=new Map();
let ipdbTimer=null;
let ipdbDownUntil=0;
let ipdbBuild=null;
export function ipdbProfile(ip) {
  if (Date.now()<ipdbDownUntil) return Promise.resolve(null);
  if (!ipdbResults.has(ip)) {
    ipdbResults.set(ip,new Promise(resolve=>{
      ipdbPending.push({ip,resolve,attempts:0});
      scheduleIpdb();
    }));
  }
  return ipdbResults.get(ip);
}
function scheduleIpdb() {
  if (ipdbPending.length>=10) { clearTimeout(ipdbTimer); ipdbTimer=null; flushIpdb(); }
  else if (!ipdbTimer) ipdbTimer=setTimeout(()=>{ ipdbTimer=null; flushIpdb(); },30);
}
async function flushIpdb() {
  const batch=ipdbPending.splice(0,10);
  if (!batch.length) return;
  if (ipdbPending.length) scheduleIpdb();
  let results=null;
  try {
    const response=await fetch('/api/ip/bulk',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',
      referrerPolicy:'no-referrer',body:JSON.stringify({ips:[...new Set(batch.map(item=>item.ip))]}),signal:AbortSignal.timeout(9000)});
    if (response.ok) {
      const body=await response.json();
      results=body?.results || null;
      ipdbBuild=body?.build || ipdbBuild;
    }
    else if (response.status===503) ipdbDownUntil=Date.now()+60000;
  } catch {}
  for (const item of batch) {
    const record=results?.[item.ip];
    if (record?.deferred && item.attempts<3) {
      ipdbPending.push({...item,attempts:item.attempts+1});
      scheduleIpdb();
    } else {
      if (!record || record.error || record.deferred) ipdbResults.delete(item.ip);
      item.resolve(record && !record.error && !record.deferred ? record : null);
    }
  }
}
const routeCache=new Map();
const geoCache=new Map();
const asnCache=new Map();
const inlineCache=new Map();
const lookupLanes=[Promise.resolve(),Promise.resolve(),Promise.resolve()];
let scheduled=0;

function memoRequest(cache, key, lookup) {
  if (!cache.has(key)) {
    cache.set(key,lookup().catch(error=>{cache.delete(key);throw error;}));
  }
  return cache.get(key);
}
// Origin ASNs and the routed prefix. The site's IP database answers first (RIS and RouteViews full tables, RPKI
// checked); RIPEstat is the fallback. Both resolve to RIPEstat's {data:{asns, prefix}} shape.
export function routingInfo(ip) {
  return memoRequest(routeCache,ip,async()=>{
    const routing=(await ipdbProfile(ip).catch(()=>null))?.routing;
    if (routing?.origins?.length) return {source:'ipdb',routing,data:{asns:routing.origins.map(origin=>String(origin.asn)),prefix:routing.prefix}};
    return ripe('network-info',ip);
  });
}
// "AS-NAME - Organisation", like RIPEstat's holder field.
function holderName(origin) {
  return origin.name && origin.org ? origin.name+' - '+origin.org : origin.org || origin.name || '';
}
// Operator names for the origin ASNs: from the IP database when it named them, otherwise RIPEstat.
export async function operatorNames(asns,route) {
  const known=new Map((route?.routing?.origins || []).map(origin=>[String(origin.asn),holderName(origin)]).filter(([,name])=>name));
  const responses=await Promise.allSettled(asns.slice(0,3).map(asn=>known.has(String(asn)) ?
    Promise.resolve({data:{holder:known.get(String(asn))}}) : memoRequest(asnCache,asn,()=>ripe('as-overview','AS'+asn))));
  return [...new Set(responses.map(valueOf).flatMap(data=>data?.holder ? [data.holder] : []))];
}
const rpkiKeys={valid:'rpkiValid',invalid:'rpkiInvalid','not-found':'rpkiUnknown'};
export function rpkiSummary(route) {
  const origins=route?.routing?.origins || [];
  return origins.map(origin=>'AS'+origin.asn+' · '+t(rpkiKeys[origin.rov] || 'scoreUnknown')).join(' · ');
}
const ipdbRoutingSource='isup.today IPDB · RIS / RouteViews · rpki-client';
// Location: the IP database's fused estimate (operator geofeeds, DB-IP, IP2Location, IPinfo, registry), with
// RIPEstat's MaxMind GeoLite answer as the fallback when the database has none.
const geoSourceNames={dbip:'DB-IP',ip2location:'IP2Location LITE',ipinfo:'IPinfo Lite',registry:'RIR',cloud:'Cloudflare'};
function geoSourceLabel(geo) {
  const names=(geo.sources || []).map(source=>source.startsWith('geofeed:')?'Geofeed · '+source.slice(8):geoSourceNames[source] || source);
  return 'isup.today IPDB · '+names.join(' / ');
}
export function geoInfo(ip) {
  return memoRequest(geoCache,ip,async()=>{
    const geo=(await ipdbProfile(ip).catch(()=>null))?.geo;
    if (geo?.level==='anycast') return {countries:[],city:'',anycast:true,source:geoSourceLabel(geo),geo};
    if (geo?.cc) return {countries:[geo.cc],city:geo.city || geo.region || '',radiusKm:geo.radiusKm,source:geoSourceLabel(geo),geo};
    const response=await ripe('maxmind-geo-lite',ip);
    const {data}=response;
    const locations=(data.located_resources || []).flatMap(resource=>resource.locations || []);
    return {
      countries:[...new Set(locations.map(entry=>entry.country).filter(code=>/^[A-Z]{2}$/.test(code)))],
      city:joinNames([...new Set(locations.map(entry=>entry.city).filter(Boolean))]),
      response,
    };
  });
}
const peeringCache=new Map();
function peeringDbType(asn) {
  return memoRequest(peeringCache,String(asn),()=>json('/api/tools/asn?asn='+encodeURIComponent(asn)));
}
export async function networkEvidence(ip) {
  const [routing, database]=await Promise.allSettled([routingInfo(ip),ipdbProfile(ip)]);
  const record=database.status==='fulfilled' ? database.value : null;
  // Published cloud ranges and ASN classes both come from the IP database.
  const cloud=record?.network?.cloud;
  const matches=cloud ? [{name:cloud.provider,region:cloud.region}] : [];
  const asns=originAsns(valueOf(routing));
  const origins=routing.status==='fulfilled' ? routing.value?.routing?.origins || [] : [];
  const hosting=origins.filter(origin=>origin.type==='hosting').map(origin=>String(origin.asn));
  const access=origins.filter(origin=>origin.type==='isp').map(origin=>String(origin.asn));
  let kind='scoreUnknown';
  let evidence='ipNetworkEvidenceUnknown';
  let peeringType='';
  if (matches.length) {
    kind='ipNetworkCloud';
    evidence='ipNetworkEvidenceCloud';
  } else if (hosting.length && !access.length) {
    kind='ipNetworkHosting';
    evidence='ipNetworkEvidenceHosting';
  } else if (access.length && !hosting.length) {
    kind='ipNetworkAccess';
    evidence='ipNetworkEvidenceAccess';
  } else if (access.length && hosting.length) {
    evidence='ipNetworkEvidenceMixed';
  } else if (asns.length) {
    try {
      const pdb=await peeringDbType(asns[0]);
      peeringType=pdb?.infoType || '';
      if (/^(?:Cable\/DSL\/ISP|NSP)$/i.test(peeringType)) {
        kind='ipNetworkAccess';
        evidence='ipNetworkEvidencePeeringDb';
      } else if (/^(?:Content|Enterprise|Network Services|Educational\/Research|Non-Profit|Hosting)$/i.test(peeringType)) {
        kind='ipNetworkHosting';
        evidence='ipNetworkEvidencePeeringDb';
      }
    } catch {}
  }
  return {kind,evidence,cloud:joinNames(matches.map(item=>item.region ? item.name+' · '+item.region : item.name)),
    cloudNames:matches.map(item=>item.name),cloudRegion:matches[0]?.region || null,peeringType,
    rangesAvailable:Boolean(record),hosting,access,version:ipdbBuild?.version,
    asnClass:hosting.length && access.length?'mixed':hosting.length?'hosting':access.length?'isp':null};
}
// Public lists are matched in the browser so egress addresses are not sent anywhere for this.
let relayListsCache;
function cachedRelayLists() {
  if (!relayListsCache) relayListsCache=loadRelayLists().catch(()=>{relayListsCache=null;return [];});
  return relayListsCache;
}
function matchedListKinds(ip,lists) {
  return (lists || []).filter(list=>list.entries?.length && listMatch(ip,list)).map(list=>list.kind);
}
function placeLabel({country,region,city}={}) {
  return [countryLabel(country),region && !/^[A-Z]{2}-/.test(region) ? region : '',city].filter(Boolean).join(' · ');
}
// Apple states each relay slice's location. Only addresses already matched to Apple's list are sent, and those
// are Apple's shared egress addresses, not the visitor's own.
async function relayLocation(ip) {
  try {
    const data=await json('/api/ip-lists?'+new URLSearchParams({ip}));
    const geo=data?.findings?.find(item=>item.kind==='relay' && item.match)?.geo;
    return geo ? {kind:'relay',place:placeLabel(geo),geo} : null;
  } catch { return null; }
}
async function networkProfile(ip,{network,asns,holders,lists}) {
  const [names,peering]=await Promise.allSettled([
    reverseDns(ip),
    !network?.peeringType && !network?.asnClass && asns[0] ? peeringDbType(asns[0]) : Promise.resolve(null),
  ]);
  const profile=classifyNetwork({
    lists,cloud:network?.cloudNames,asns,holders,asnClass:network?.asnClass,
    peeringdb:network?.peeringType || peering.value?.infoType || '',ptr:names.value || [],
  });
  if (profile.category==='relay') profile.location=await relayLocation(ip);
  return profile;
}
export function networkRows({kind,evidence,cloud,rangesAvailable,hosting,access,version}) {
  return [
    [t('ipNetworkType'),t(kind)], [t('ipNetworkBasis'),t(evidence)],
    [t('ipNetworkMatchedRanges'),cloud || t(rangesAvailable ? 'ipNetworkNoMatch' : 'ipNetworkRangesUnavailable')],
    [t('ipNetworkHostingAsns'),joinNames(hosting.map(asn=>'AS'+asn))],
    [t('ipNetworkIspAsns'),joinNames(access.map(asn=>'AS'+asn))],
    [t('ipNetworkClassSource'),version ? t('ipNetworkClassSnapshot',{version}) : t('fieldUnavailable')],
  ];
}
export function inlineProfile(ip) {
  if (inlineCache.has(ip)) return inlineCache.get(ip);
  const slot=scheduled++%lookupLanes.length;
  const task=lookupLanes[slot].then(async()=>{
    const [route,geo,type,lists]=await Promise.allSettled([routingInfo(ip),geoInfo(ip),networkEvidence(ip),cachedRelayLists()]);
    const routeInfo=valueOf(route);
    const asns=originAsns(routeInfo);
    const operator=await operatorNames(asns,route.value);
    const location=geo.status==='fulfilled' ? geo.value : {};
    const {kind,cloud,peeringType}=type.status==='fulfilled' ? type.value : {};
    const profile=await networkProfile(ip,{network:type.value,asns,holders:operator,lists:matchedListKinds(ip,lists.value)})
      .catch(()=>null);
    return {
      profile,
      asns:asns.map(asn=>'AS'+asn), operators:operator,
      prefix:routeInfo?.prefix,
      countries:location.countries,city:location.city,
      countryCode:location.countries?.length === 1 ? location.countries[0] : undefined,
      hosting:profile ? ['cloud','hosting','cdn','vpn','tor','crawler'].includes(profile.category) ? true :
        ['residential','mobile','isp','education','enterprise'].includes(profile.category) ? false : null :
        (cloud || kind === 'ipNetworkHosting') ? true : kind === 'ipNetworkAccess' ? false : null,
      kind,cloud,peeringType,
    };
  }).catch(()=>({}));
  inlineCache.set(ip,task);
  lookupLanes[slot]=task;
  return task;
}
export async function reverseDns(ip) {
  const result=await json('https://cloudflare-dns.com/dns-query?name='+encodeURIComponent(ptrName(ip))+'&type=PTR',
    {Accept:'application/dns-json'});
  if (![0,3].includes(result.Status)) throw Error(t('lookupRequestFailed'));
  return (result.Answer || []).filter(answer=>answer.type===12 && typeof answer.data==='string').map(answer=>answer.data);
}
const ipRdapAuthorities={
  afrinic:'https://rdap.afrinic.net/rdap/',
  apnic:'https://rdap.apnic.net/',
  arin:'https://rdap.arin.net/registry/',
  lacnic:'https://rdap.lacnic.net/rdap/',
  ripe:'https://rdap.db.ripe.net/',
};
// Registration details: the site's live RDAP lookup first (server side, cached per /24 or /48, with RIPEstat as its
// own fallback); the browser's RIPEstat whois and RIR RDAP calls below only run when that is unavailable.
const rirLabels={arin:'ARIN',ripencc:'RIPE',apnic:'APNIC',lacnic:'LACNIC',afrinic:'AFRINIC'};
async function serverRegistration(ip) {
  const body=await json('/api/ip/'+encodeURIComponent(ip)+'?live=1');
  const live=body?.live?.registration;
  if (!live) return null;
  const values={netrange:live.range,netname:live.name,organization:live.registrant,source:rirLabels[body.registry?.rir] || '',
    country:live.country || body.registry?.cc,status:live.type};
  const fields=new Map(Object.entries(values).filter(([,value])=>typeof value==='string' && value));
  return fields.size ? {fields,rdap:live,record:body,source:'RDAP · '+live.source+' · isup.today'} : null;
}
export async function registrationData(ip,signal) {
  const server=await serverRegistration(ip).catch(()=>null);
  signal?.throwIfAborted();
  if (server) return server;
  const whois=await ripe('whois',ip);
  signal?.throwIfAborted();
  const fields=registrationKeys(whois.data);
  if (fields.size) return {fields,whois};
  const authorities=Array.isArray(whois.data?.authorities)?whois.data.authorities:[];
  const authority=authorities.find(id=>Object.hasOwn(ipRdapAuthorities,id));
  if (!authority) return {fields,whois};
  const url=new URL('ip/'+ip,ipRdapAuthorities[authority]);
  try {
    const rdap=await json(url.href,{Accept:'application/rdap+json, application/json'},'error');
    const start=address(String(rdap.startAddress || ''));
    const end=address(String(rdap.endAddress || ''));
    const ipv6=ip.includes(':');
    if (rdap.objectClassName!=='ip network' || !start || !end || start.includes(':')!==ipv6 || end.includes(':')!==ipv6 ||
        ipBits(start)>ipBits(ip) || ipBits(end)<ipBits(ip)) return {fields,whois};
    const registrant=(Array.isArray(rdap.entities)?rdap.entities:[]).find(entity=>entity.roles?.includes('registrant'));
    const vcard=registrant?.vcardArray?.[1];
    const name=Array.isArray(vcard)?vcard.find(item=>item[0]==='fn' && typeof item[3]==='string')?.[3]:null;
    const values={netrange:start+' – '+end,netname:rdap.name,organization:name,
      source:authority.toUpperCase(),country:rdap.country,status:rdap.type};
    for (const [key,value] of Object.entries(values)) if (typeof value==='string' && value) fields.set(key,value);
    return {fields,whois,rdap,source:'RDAP · '+url.hostname};
  } catch { return {fields,whois}; }
}
// The single-address answer adds upstreams and live registration to the batch answer; either may be missing.
function mergeRecords(batch,full) {
  if (!batch && !full) return undefined;
  const merged={...batch};
  for (const [key,value] of Object.entries(full || {})) if (value!=null) merged[key]=value;
  return merged;
}
export async function lookupIpOwnership(ip,signal) {
  const [routing,whois,geo,network,reverse,lists,operatorGeo]=await Promise.allSettled([
    routingInfo(ip),registrationData(ip,signal),geoInfo(ip),networkEvidence(ip),reverseDns(ip),listFindings(ip,signal),
    json('/api/tools/geofeed?'+new URLSearchParams({ip})),
  ]);
  signal.throwIfAborted();
  const data=valueOf(routing);
  const asns=originAsns(data);
  const operators=await operatorNames(asns,routing.value);
  const fromIpdb=routing.value?.source==='ipdb';
  const responses={
    whois:whois.value?.whois,rdap:whois.value?.rdap,routing:fromIpdb?undefined:routing.value,
    ipdb:mergeRecords(await ipdbProfile(ip).catch(()=>null),whois.value?.record),geo:geo.value?.response,
  };
  const available=Boolean(data || whois.value?.whois || geo.value || reverse.value || network.value?.cloud);
  const findings=lists.value || relayFindings(ip,null);
  const profile=classifyNetwork({lists:findings.filter(item=>item.match===true).map(item=>item.kind),cloud:network.value?.cloudNames,
    asns,holders:operators,asnClass:network.value?.asnClass,ptr:reverse.value || [],
    peeringdb:network.value?.peeringType || (!network.value?.asnClass && asns[0] ? (await peeringDbType(asns[0]).catch(()=>null))?.infoType : '') || ''});
  // Location stated by the operator (geofeed) or by Apple for its relay slices outranks database estimates.
  const relayMatch=findings.find(item=>item.kind==='relay' && item.match);
  // A cold server may answer before Apple's geography is ready; one follow-up request is then usually warm.
  const relayGeo=relayMatch?.geo || (relayMatch ? (await relayLocation(ip))?.geo : null);
  const feed=operatorGeo.value;
  if (relayGeo) profile.location={kind:'relay',place:placeLabel(relayGeo)};
  else if (feed?.status==='found') profile.location={kind:'operator',place:placeLabel(feed.entry)};
  // A list match or an operator-stated location is real data even when every estimate source failed.
  const listed=findings.some(item=>item.match===true);
  return {available:available || listed || feed?.status==='found',profile,geofeed:feed ? {...feed,place:feed.entry ? placeLabel(feed.entry) : ''} : null,partial:[routing,geo,network,reverse].some(result=>result.status==='rejected') || !whois.value?.fields.size,
    prefix:data?.prefix,asns,operators,registration:whois.value?.fields || new Map(),registrationSource:whois.value?.source,
    routingSource:fromIpdb?ipdbRoutingSource:null,rpki:fromIpdb?rpkiSummary(routing.value):null,geoSource:geo.value?.source || null,
    location:geo.value,ptr:reverse.value,network:network.value,responses,
    lists:findings};
}
// A looked-up address is matched against the public lists on the server (one small request) rather than
// downloading every list; the full download remains a fallback if that endpoint is unavailable.
async function listFindings(ip,signal) {
  try {
    const data=await json('/api/ip-lists?'+new URLSearchParams({ip}));
    if (data?.ip===ip && Array.isArray(data.findings)) {
      return Object.entries(ipListSources).map(([kind,{label}])=>{
        const finding=data.findings.find(item=>item.kind===kind);
        return {kind,label,date:finding?.checkedAt,availability:finding?.availability,match:finding?.match ?? null,range:finding?.range ?? null,
          geo:finding?.geo || null};
      });
    }
  } catch { signal?.throwIfAborted(); }
  return relayFindings(ip,await loadRelayLists());
}
export function relayFindings(ip, lists) {
  return Object.entries(ipListSources).map(([kind,{label}])=>{
    const list=lists?.find(source=>source.kind===kind);
    const range=listMatch(ip,list);
    return {kind,label,date:list?.date,availability:list?.availability,match:list?.entries?.length ? Boolean(range) : null,range};
  });
}
let relayListsRequest;
export function loadRelayLists() {
  if (relayListsRequest) return relayListsRequest;
  relayListsRequest=(async()=>{
    const live=await json('/api/diagnostics/relays').catch(()=>null);
    const lists=Array.isArray(live?.lists) ? live.lists : [];
    const apple=lists.find(list=>list.kind==='relay');
    if (!apple?.entries?.length) {
      const backup=await json('/data/apple-relay.json').catch(()=>null);
      if (backup?.entries?.length) {
        lists.unshift({kind:'relay',entries:backup.entries,checkedAt:backup.date,availability:'snapshot'});
      }
    }
    return Object.keys(ipListSources).map(kind=>{
      const record=lists.find(list=>list.kind===kind);
      const entries=normalizeList(kind,record?.entries);
      const availability=entries.length ? record.availability || 'fresh' : 'unavailable';
      return {kind,entries,date:record?.checkedAt,availability};
    });
  })().finally(()=>{ relayListsRequest=null; });
  return relayListsRequest;
}
