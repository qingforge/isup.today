import {address,ipBits,ipFromBits} from '../public/ip-address.js';
import bootstrap from './rdap-dns.json' with {type:'json'};
import {fromCache,toCache} from './edge-cache.mjs';

// Registries that answer RDAP although IANA's list does not name them. Each was asked in December 2026: a registered name
// came back as its own record, an unregistered one as 404 (.bw: as an empty record). IANA's entry wins once there is one.
const unlisted = [
  ['https://rdap.identitydigital.services/rdap/','ac ag bz gi io lc me mn sh vc'],
  ...['com','edu','gov','mil','net','nom','org'].map(label=>['https://rdap.registry.co/'+label+'.co/',label+'.co']),
  ['https://rdap.registry.co/co/','co'],['https://rdap.denic.de/','de'],['https://rdap.rnids.rs/','rs xn--90a3ac'],
  ['https://rdap.mynic.my/rdap/','my'],['https://rdap.nic.ve/rdap/','ve'],['https://rdap.nic.net.bw/','bw'],
  ['https://rdap.registry.qa/','qa'],['https://rdap.coccaregistry.org/','tl'],['https://rdap.dnrs.vu/','vu'],
  ['https://rdap.website.ws/','ws'],
  ...'af aw ch ci ga ki kn kz li mr mz sb so sy td us'.split(' ').map(suffix=>['https://rdap.nic.'+suffix+'/',suffix]),
].map(([url,suffixes])=>[suffixes.split(' '),[url]]);
const dnsServices = new Map([...unlisted,...bootstrap.services].flatMap(([suffixes,urls])=>{
  // IANA names two registries (.kg, .mg) by http only. Both answer on https, and no name is asked for in the clear.
  const base=urls.find(url=>url.startsWith('https://')) || urls[0].replace(/^http:/,'https:');
  return suffixes.map(suffix=>[suffix.toLowerCase(),base.endsWith('/')?base:base+'/']);
}));
// Second-level labels that country registries keep for themselves (co.uk, com.au): an unregistered name below one is not
// a part of it. The same label can be an ordinary domain elsewhere (web.de), so the page offers it as a link instead.
const registryLabels = new Set(('ac asso biz co com coop edu firm go gob gouv gov id info int ltd me med mil mobi name ne net nhs '+
  'nom or org plc police pro sch web').split(' '));
const MAX_AS = 4294967295;
const object = value=>value && typeof value==='object';
const list = value=>Array.isArray(value)?value:[];
const asNumber = value=>/^\d+$/.test(String(value)) && Number(value)>0 && Number(value)<=MAX_AS ? String(Number(value)) : null;

export function routeTarget(input) {
  if (/^AS\d{1,10}$/i.test(input)) {
    const number=asNumber(input.slice(2));
    return number ? {kind:'asn',resource:'AS'+number,asn:number} : null;
  }
  const [ip,length,...extra]=input.split('/');
  if (extra.length) return null;
  const normalized=address(ip);
  if (!normalized) return null;
  const family=normalized.includes(':')?6:4;
  const width=family===4?32:128;
  if (length===undefined) return {kind:'ip',resource:normalized,family};
  if (!/^(?:0|[1-9]\d{0,2})$/.test(length) || Number(length)>width) return null;
  const shift=BigInt(width-Number(length));
  const network=ipFromBits(ipBits(normalized)>>shift<<shift,family===6);
  return {kind:'prefix',resource:network+'/'+length,family};
}
function domainName(input) {
  const validLabel=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  if (!/^[\p{L}\p{N}\p{M}.-]+$/u.test(input) || !input.includes('.')) return '';
  try {
    const domain=new URL('https://'+input).hostname.replace(/\.$/,'');
    if (!address(domain) && domain.length<=253 && domain.split('.').every(label=>validLabel.test(label))) return domain;
  } catch { /* Unparseable domain. */ }
  return '';
}
function failure(status,error,more) { return Response.json({error,...more},{status}); }

// The registry's record for a domain or, when only a domain above it is registered (www.github.com), the record of that
// one, with `asked` naming the domain that has none. One request a name, at most three: the domain itself, then the two
// names just above the suffix, longest first.
async function registryRecord(domain,signal) {
  const parts=domain.split('.');
  const suffixAt=parts.findIndex((_,index)=>index && dnsServices.has(parts.slice(index).join('.')));
  if (suffixAt<0) return {error:'registryUnsupported',status:404};
  const suffix=parts.slice(suffixAt);
  const base=dnsServices.get(suffix.join('.'));
  const shared=suffixAt>1 && suffix.length===1 && suffix[0].length===2 && registryLabels.has(parts[suffixAt-1]);
  const starts=[...new Set([0,suffixAt-2,...(shared?[]:[suffixAt-1])])].filter(index=>index>=0);
  let missing=false;
  for (const start of starts) {
    const name=parts.slice(start).join('.');
    const target=new URL('domain/'+name,base).href;
    let record;
    try {
      const response=await fetch(target,{headers:{Accept:'application/rdap+json, application/json'},redirect:'manual',
        signal:AbortSignal.any([signal,AbortSignal.timeout(8000)])});
      const readable=response.ok && !(Number(response.headers.get('Content-Length'))>262144);
      if (!readable) await response.body?.cancel();
      if (response.status===429) return {error:'registryLimit',status:429};
      // Some registries refuse a name below the registered one as malformed (400) instead of saying that it is missing.
      missing=response.status===404;
      if (missing || response.status===400) continue;
      if (!readable) break;
      const raw=await response.text();
      record=raw.length<=262144?JSON.parse(raw):null;
    } catch {
      missing=false;
      break;
    }
    const found=object(record) && record.objectClassName==='domain' ? domainName(String(record.ldhName || '')) : '';
    // registro.br answers for the registered domain right away.
    if (found!==name && !(found && name.endsWith('.'+found) && found.split('.').length>suffix.length)) break;
    // A name nobody may register can come back as a shell of a record (.bw): nothing is registered there.
    missing=![record.status,record.entities,record.nameservers,record.events].some(value=>list(value).length);
    if (!missing) return {record,source:new URL(base).origin,target,...(found===domain?{}:{asked:domain})};
  }
  if (!missing) return {error:'registryUnavailable',status:502};
  return {error:'registryNotFound',status:404,more:shared?{parent:parts.slice(suffixAt-1).join('.')}:undefined};
}
async function ripe(endpoint,params,signal) {
  const url='https://stat.ripe.net/data/'+endpoint+'/data.json?'+new URLSearchParams(params);
  const response=await fetch(url,{headers:{Accept:'application/json'},redirect:'manual',signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])});
  if (!response.ok) throw Error('RIPEstat HTTP '+response.status);
  const result=await response.json();
  if (!object(result?.data) || result.status==='error') throw Error('Invalid RIPEstat response');
  return result.data;
}

async function analysis(query,signal) {
  const get=(endpoint,params)=>ripe(endpoint,params,signal);
  const errors=[];
  const countsFor=asn=>get('ris-prefixes',{resource:'AS'+asn,list_prefixes:'false',types:'o'});
  async function optional(category,fn) {
    try { return await fn(); }
    catch { errors.push(category);return null; }
  }
  if (query.kind==='asn') {
    const [overview,neighbors,counts]=await Promise.all([
      optional('operators',()=>get('as-overview',{resource:query.resource})),
      optional('neighbors',()=>get('asn-neighbours',{resource:query.resource})),
      optional('counts',()=>countsFor(query.asn)),
    ]);
    if (!overview && !neighbors && !counts) throw Error('RIPEstat ASN lookup unavailable');
    return {resource:query.resource,prefix:null,origins:[query.asn],originInfo:[describeAs(query.asn,overview,neighbors,null,counts)],
      visibility:{},paths:[],errors,observedAt:risTime(counts?.query_time),observed:overview?.announced ?? null};
  }
  let prefix=query.kind==='prefix'?query.resource:null;
  let origins=[];
  let directRouting=null;
  if (query.kind==='ip') {
    const network=await optional('network',()=>get('network-info',{resource:query.resource}));
    prefix=coveringPrefix(network?.prefix,query);
    origins=list(network?.asns).map(asNumber).filter(Boolean);
    if (!prefix) {
      directRouting=await optional('routing',()=>get('routing-status',{resource:query.resource}));
      prefix=coveringPrefix(directRouting?.resource,query);
      if (!prefix) {
        if (!network && !directRouting) throw Error('No current RIPEstat network evidence');
        return {resource:query.resource,prefix:null,origins:[],observed:false,errors};
      }
    }
  }
  const [routing,state]=await Promise.all([
    directRouting || optional('routing',()=>get('routing-status',{resource:prefix || query.resource})),
    prefix ? optional('paths',()=>get('bgp-state',{resource:prefix})) : null,
  ]);
  if (!routing && !state && !origins.length) throw Error('No current RIPEstat routing evidence');
  if (Array.isArray(routing?.origins)) origins=routing.origins.map(item=>asNumber(item?.origin)).filter(Boolean);
  const states=list(state?.bgp_state).flatMap(row=>{
    const observed=routeTarget(String(row?.target_prefix || ''));
    if (observed?.kind!=='prefix' || observed.resource!==prefix) return [];
    const path=list(row.path).map(asNumber);
    return path.length && path.length<=80 && path.every(Boolean) ? [path] : [];
  });
  if (!Array.isArray(routing?.origins) && states.length) origins=states.map(path=>path.at(-1));
  origins=[...new Set(origins)];
  const selected=origins.slice(0,4);
  const originInfo=await Promise.all(selected.map(async asn=>{
    const [overview,neighbors,rpki,counts]=await Promise.all([
      optional('operators',()=>get('as-overview',{resource:'AS'+asn})),
      optional('neighbors',()=>get('asn-neighbours',{resource:'AS'+asn})),
      optional('rpki',()=>get('rpki-validation',{resource:asn,prefix})),
      optional('counts',()=>countsFor(asn)),
    ]);
    return describeAs(asn,overview,neighbors,rpki,counts);
  }));
  const pathCounts=new Map();
  for (const path of states) {
    if (!origins.includes(path.at(-1))) continue;
    const signature=path.join(' ');
    pathCounts.set(signature,(pathCounts.get(signature)||0)+1);
  }
  const paths=[...pathCounts].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([path,count])=>({path:path.split(' '),count}));
  const visibility={};
  for (const family of ['v4','v6']) {
    const v=routing?.visibility?.[family];
    if (Number.isInteger(v?.ris_peers_seeing) && Number.isInteger(v.total_ris_peers) && v.total_ris_peers>0 && v.ris_peers_seeing>=0 && v.ris_peers_seeing<=v.total_ris_peers) {
      visibility[family]={seen:v.ris_peers_seeing,total:v.total_ris_peers};
    }
  }
  return {resource:query.resource,prefix,origins,originInfo,visibility,paths,observedAt:risTime(routing?.query_time || state?.query_time),errors:[...new Set(errors)],observed:origins.length>0};
}

function coveringPrefix(value,query) {
  const candidate=routeTarget(String(value || ''));
  if (candidate?.kind!=='prefix' || candidate.family!==query.family) return null;
  const [network,length]=candidate.resource.split('/');
  const shift=BigInt((query.family===4?32:128)-Number(length));
  return ipBits(query.resource)>>shift === ipBits(network)>>shift ? candidate.resource : null;
}

function risTime(value) {
  if (typeof value!=='string') return null;
  const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value)?value+'Z':value;
  return Number.isFinite(Date.parse(iso)) ? new Date(iso).toISOString() : null;
}

function describeAs(asn,overview,neighbors,rpki,counts) {
  const pathCount=item=>item.path_count || item.power || 0;
  const upstreams=[...new Set(list(neighbors?.neighbours)
    .filter(item=>(item?.type || item?.position)==='left' && asNumber(item.asn))
    .sort((a,b)=>pathCount(b)-pathCount(a)).map(item=>asNumber(item.asn)))].slice(0,8);
  const observedAt=risTime(counts?.query_time);
  const announcements=Object.fromEntries([['v4','ipv4'],['v6','ipv6']].flatMap(([key,family])=>{
    const count=counts?.counts?.[key]?.originating;
    return Number.isSafeInteger(count) && count>=0 ? [[family,{count,observedAt}]] : [];
  }));
  return {asn,holder:typeof overview?.holder==='string'?overview.holder.slice(0,140):'',upstreams,announcements,
    rpki:typeof rpki?.status==='string'?rpki.status:null};
}

const accessHolderPattern=/\b(?:AT&T|ATT-INTERNET|COMCAST|CHARTER|SPECTRUM|VERIZON|COX|FRONTIER|T-MOBILE|TMOBILE|CHINANET|CHINATELECOM|CHINA\s*TELECOM|CHINA\s*UNICOM|UNICOM|CHINA\s*MOBILE|CMNET|NTT|KDDI|SOFTBANK|TELSTRA|OPTUS|DEUTSCHE\s*TELEKOM|VODAFONE|ORANGE|TELEFONICA|ROGERS|BELL\s*CANADA|TELUS|SHAW|HINET|CHUNGHWA|PCCW|HKT|SINGTEL|STARHUB|SK\s*BROADBAND|KT\s*CORP|LG\s*UPLUS|ISP|TELECOM|TELEKOM|BROADBAND|CABLE|MOBILE|WIRELESS|FIBER|FIBRE)\b/i;
const hostingHolderPattern=/\b(?:CLOUD|HOSTING|HOST|SERVER|DATACENTER|DATA\s*CENTER|VPS|COLO|COLOCATION|DIGITALOCEAN|LINODE|VULTR|HETZNER|OVH|AMAZON|AWS|GOOGLE|MICROSOFT|AZURE|CLOUDFLARE|FASTLY|ORACLE|ALIBABA|TENCENT|HUAWEI|CDN|PROXY|VPN|MULLVAD|LEASEWEB|CHOOPA|M247|DATACAMP|CLOUVIDER|XTOM|ZSCALER|CONTABO|IONOS|SCALEWAY|KAMATERA|HOSTPAPA|AKARI)\b/i;

// How long a network's type is kept: a day once known, half an hour while no source could tell.
const asnSeconds=86400;
const asnMissSeconds=1800;
export async function asnInfo(request) {
  if (request.method!=='GET') return new Response(null,{status:405,headers:{Allow:'GET'}});
  const raw=(new URL(request.url).searchParams.get('asn') || '').trim().replace(/^AS/i,'');
  if (!/^[1-9]\d{0,9}$/.test(raw)) return failure(400,'registryInvalidTarget');
  const cache=globalThis.caches?.default;
  const cacheKey=new Request(new URL('/api/tools/asn-cache/v2/'+raw,request.url));
  try {
    const hit=await cache?.match(cacheKey);
    if (hit) return fromCache(hit,asnMissSeconds);
  } catch {}
  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(6500)]);
  let payload=null;
  try {
    const res=await fetch('https://www.peeringdb.com/api/net?asn='+raw,{
      headers:{Accept:'application/json','User-Agent':'isup.today/1.0 (+https://isup.today)'},redirect:'manual',signal,
    });
    if (res.ok) {
      const data=await res.json();
      const net=Array.isArray(data?.data)?data.data[0]:null;
      if (net?.info_type) {
        payload={
          asn:Number(raw),source:'peeringdb',
          name:typeof net.name==='string'?net.name.slice(0,120):'',
          infoType:String(net.info_type).slice(0,64),
        };
      }
    }
  } catch {}
  if (!payload) {
    try {
      const res=await fetch('https://stat.ripe.net/data/as-overview/data.json?resource=AS'+raw,{
        headers:{Accept:'application/json','User-Agent':'isup.today/1.0 (+https://isup.today)'},redirect:'manual',signal,
      });
      if (res.ok) {
        const data=await res.json();
        const holder=typeof data?.data?.holder==='string'?data.data.holder.slice(0,140):'';
        const infoType=hostingHolderPattern.test(holder)?'Hosting':accessHolderPattern.test(holder)?'Cable/DSL/ISP':'';
        payload={asn:Number(raw),source:'ripestat',name:holder,infoType};
      }
    } catch {}
  }
  if (!payload) payload={asn:Number(raw),source:'none',name:'',infoType:''};
  const ttl=payload.infoType?asnSeconds:asnMissSeconds;
  const response=Response.json(payload,{headers:{'Cache-Control':'public, max-age='+ttl,'X-Content-Type-Options':'nosniff'}});
  try { await cache?.put(cacheKey,toCache(response.clone(),ttl)); } catch {}
  return response;
}

// Registry and RIPEstat answers change slowly but take seconds to assemble, so successful answers are kept
// in the edge cache, keyed by the normalised resource (not the raw input).
export const registryCacheSeconds={rdap:3600,bgp:600};
async function edgeCached(kind,resource,origin,build) {
  const cache=globalThis.caches?.default;
  const key=new Request(new URL('/api/registry-cache/v1/'+kind+'/'+encodeURIComponent(resource),origin));
  try {
    const hit=await cache?.match(key);
    if (hit) return hit.json();
  } catch { /* A cache outage only costs latency. */ }
  const value=await build();
  if (value?.errors?.length) return value; // Partial answers are served but not cached.
  try {
    await cache?.put(key,Response.json(value,{headers:{'Cache-Control':'max-age='+registryCacheSeconds[kind]}}));
  } catch { /* The live answer is still returned. */ }
  return value;
}

export async function registryQuery(request,kind) {
  if (request.method!=='GET') return new Response(null,{status:405,headers:{Allow:'GET'}});
  const url=new URL(request.url);
  const target=(url.searchParams.get('target') || '').trim();
  if (!target || target.length>254) return failure(400,'registryInvalidTarget');
  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(27000)]);
  try {
    if (kind==='rdap') {
      const domain=domainName(target);
      // WHOIS takes domains; tell the client when the input is an IP, prefix or ASN so it can offer the right tool.
      if (!domain) return failure(400,routeTarget(target)?'registryUseNetworkTool':'registryInvalidTarget');
      let result;
      try {
        result=await edgeCached('rdap',domain,url.origin,async()=>{
          const record=await registryRecord(domain,signal);
          if (record.error) throw Object.assign(Error(record.error),{registry:record});
          return record;
        });
      } catch (error) {
        if (error.registry) return failure(error.registry.status,error.registry.error,error.registry.more);
        throw error;
      }
      return Response.json(result,{headers:{'Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff'}});
    }
    const query=routeTarget(target);
    if (!query) return failure(400,'registryInvalidTarget');
    // Networks and ASNs are cached; a single address is not (the site says it does not cache addresses looked up).
    const single=query.kind==='ip';
    const result=await (single ? analysis(query,signal) : edgeCached('bgp',query.resource,url.origin,()=>analysis(query,signal)));
    return Response.json(result,{headers:{'Cache-Control':(single?'private':'public')+', max-age=90','X-Content-Type-Options':'nosniff'}});
  } catch (error) {
    console.warn('Registry query unavailable',kind,error.message);
    return failure(502,'registryUnavailable');
  }
}
