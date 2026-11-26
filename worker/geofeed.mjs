// Operator-published geolocation (geofeeds).
//
// A geofeed (RFC 8805) is a CSV in which a network operator states where its prefixes are used. The registry record
// of the network points at it: RIPE publishes an RDAP link with rel "geofeed" (RFC 9877 extension "geofeed1"), and
// other registries carry a "Geofeed https://…" remark (RFC 9092). We follow that pointer from the authoritative
// RDAP server, walking up to covering networks, and only accept feed entries inside the range of the registry object
// that referenced the feed, so a feed cannot claim someone else's addresses (RFC 9092 section 5).
import {address,ipBits,publicAddress} from '../public/ip-address.js';

const registryHosts=new Set(['rdap.arin.net','rdap.db.ripe.net','rdap.apnic.net','rdap.lacnic.net','rdap.afrinic.net']);
const bootstrapUrls={4:'https://data.iana.org/rdap/ipv4.json',6:'https://data.iana.org/rdap/ipv6.json'};
const maxHops=3;
const maxFeedBytes=24*1024*1024;
const resultSeconds=6*3600;
const headers={'X-Content-Type-Options':'nosniff'};

// ---- pure helpers (unit tested) ----

export function cidrRange(cidr) {
  const [raw,length]=String(cidr).trim().split('/');
  const ip=address(raw);
  if (!ip) return null;
  const v6=ip.includes(':');
  const width=v6?128:32;
  const bits=length===undefined?width:Number(length);
  if (!Number.isInteger(bits) || bits<0 || bits>width || (length!==undefined && !/^\d{1,3}$/.test(length))) return null;
  const shift=BigInt(width-bits);
  const start=ipBits(ip)>>shift<<shift;
  return {v6,bits,start,end:start+(1n<<shift)-1n};
}

// Registry objects describe their extent as start/end addresses (and sometimes cidr0 blocks).
export function recordRange(record) {
  const start=address(record?.startAddress), end=address(record?.endAddress);
  if (!start || !end || start.includes(':')!==end.includes(':')) return null;
  return {v6:start.includes(':'),start:ipBits(start),end:ipBits(end)};
}

export function geofeedUrls(record) {
  const urls=[];
  for (const link of Array.isArray(record?.links)?record.links:[]) {
    const rels=String(link?.rel || '').toLowerCase().split(/\s+/);
    if ((rels.includes('geofeed') || rels.includes('geo')) && /geofeed\+csv|text\/csv/i.test(link?.type || 'application/geofeed+csv')) urls.push(link.href);
  }
  for (const remark of Array.isArray(record?.remarks)?record.remarks:[]) {
    for (const line of Array.isArray(remark?.description)?remark.description:[]) {
      const match=/^\s*geofeed:?\s+(https:\/\/\S+)\s*$/i.exec(String(line));
      if (match) urls.push(match[1]);
    }
  }
  return [...new Set(urls.filter(safeFeedUrl))];
}

export function safeFeedUrl(value) {
  try {
    const url=new URL(value);
    if (url.protocol!=='https:' || url.username || url.password || url.port && url.port!=='443' || value.length>512) return false;
    const host=url.hostname.replace(/^\[|\]$/g,'');
    const literal=address(host);
    if (literal) return publicAddress(literal);
    return host.includes('.') && !/(^|\.)(localhost|local|internal|lan|home\.arpa)$/i.test(host);
  } catch {
    return false;
  }
}

export function upLink(record) {
  const links=Array.isArray(record?.links)?record.links:[];
  // Prefer the plain parent link over "active"-filtered or top-level variants.
  const exact=links.find(link=>String(link?.rel || '').trim()==='rdap-up') ||
    links.find(link=>String(link?.rel || '').trim()==='up');
  return exact?.href || null;
}

// Parses one RFC 8805 line: prefix,country,region,city,postal.
export function parseGeofeedLine(line) {
  const text=String(line).trim();
  if (!text || text.startsWith('#')) return null;
  const [prefix,country='',region='',city='',postal='']=text.split(',').map(part=>part.trim());
  const range=cidrRange(prefix);
  if (!range) return null;
  const clean=value=>value.slice(0,80);
  return {prefix,range,country:/^[A-Za-z]{2}$/.test(country)?country.toUpperCase():'',region:clean(region),city:clean(city),postal:clean(postal)};
}

// Keeps the most specific entry that contains the IP and lies inside the referencing registry object.
// Incremental, so multi-megabyte feeds can be streamed without holding every line.
export function entryMatcher(ip,scope) {
  const value=ipBits(ip);
  const v6=ip.includes(':');
  let best=null;
  return {
    add(line) {
      const entry=parseGeofeedLine(line);
      if (!entry || entry.range.v6!==v6 || value<entry.range.start || value>entry.range.end) return;
      if (scope && (entry.range.start<scope.start || entry.range.end>scope.end)) return;
      if (!best || entry.range.bits>best.range.bits) best=entry;
    },
    result() {
      return best && {prefix:best.prefix,country:best.country,region:best.region,city:best.city,postal:best.postal};
    },
  };
}
export function bestEntry(lines,ip,scope) {
  const matcher=entryMatcher(ip,scope);
  for (const line of lines) matcher.add(line);
  return matcher.result();
}

// RIPEstat's whois data call returns registry records as key/value lists for every RIR. It is the fallback when
// RDAP cannot be reached. Accepts "geofeed: <url>", "Comment: Geofeed https://…" and "remarks: Geofeed: https://…".
export function whoisGeofeed(records) {
  for (const record of Array.isArray(records)?records:[]) {
    const fields=(Array.isArray(record)?record:[]).map(item=>[String(item?.key || '').toLowerCase(),String(item?.value || '')]);
    let scope=null;
    for (const [key,value] of fields) {
      if (['inetnum','inet6num','netrange'].includes(key)) {
        const [start,end]=value.split(/\s+-\s+/).map(part=>address(part.trim()));
        if (start && end && start.includes(':')===end.includes(':')) scope={v6:start.includes(':'),start:ipBits(start),end:ipBits(end)};
        else if (key==='inet6num') scope=cidrRange(value) && {...cidrRange(value)};
      }
      if (key==='cidr' && !scope) scope=cidrRange(value.split(',')[0]);
    }
    const urls=fields.flatMap(([key,value])=>{
      if (key==='geofeed') return [value.trim()];
      const match=['comment','remarks'].includes(key) && /^\s*geofeed:?\s+(https:\/\/\S+)\s*$/i.exec(value);
      return match?[match[1]]:[];
    }).filter(safeFeedUrl);
    if (scope || urls.length) {
      const range=scope && {start:scope.start,end:scope.end};
      return {urls:[...new Set(urls)],scope:range,range:fields.find(([key])=>['inetnum','inet6num','netrange'].includes(key))?.[1] || null};
    }
  }
  return null;
}

async function feedResult(ip,feed,scope,network,signal) {
  try {
    const matcher=entryMatcher(ip,scope);
    for await (const line of feedLines(feed,signal)) matcher.add(line);
    const entry=matcher.result();
    return entry ? {status:'found',network,feed:{url:feed},entry} : {status:'notListed',network,feed:{url:feed}};
  } catch (error) {
    return {status:'feedUnavailable',network,feed:{url:feed},detail:error.status?'HTTP '+error.status:'fetch'};
  }
}

export async function ripestatLookup(ip,signal) {
  const response=await fetch('https://stat.ripe.net/data/whois/data.json?'+new URLSearchParams({resource:ip}),
    {headers:{Accept:'application/json'},signal,cf:{cacheEverything:true,cacheTtlByStatus:{'200-299':3600,'400-599':0}}});
  if (!response.ok) throw Object.assign(Error('HTTP '+response.status),{status:response.status,url:response.url});
  const data=await response.json();
  const found=whoisGeofeed(data?.data?.records);
  if (!found) return {status:'none'};
  const network={handle:'',range:found.range,registry:'stat.ripe.net (whois)'};
  for (const feed of found.urls) return feedResult(ip,feed,found.scope,network,signal);
  return {status:'none'};
}

// ---- network side ----

// Registries occasionally fail transiently between Cloudflare and their origin (for example HTTP 525, a failed
// TLS handshake, seen from rdap.arin.net). One quick retry without edge caching recovers those.
async function fetchJson(url,signal) {
  const accept={Accept:'application/rdap+json, application/json'};
  let response=await fetch(url,{headers:accept,signal,cf:{cacheEverything:true,cacheTtlByStatus:{'200-299':3600,'400-599':0}}});
  if (response.status>=500) {
    await response.body?.cancel();
    await new Promise(resolve=>setTimeout(resolve,400));
    response=await fetch(url,{headers:accept,signal});
  }
  if (!response.ok) throw Object.assign(Error('HTTP '+response.status),{status:response.status,url});
  return response.json();
}

async function registryFor(ip,signal) {
  const v6=ip.includes(':');
  const bootstrap=await fetchJson(bootstrapUrls[v6?6:4],signal);
  const value=ipBits(ip);
  let best=null;
  for (const [prefixes,urls] of bootstrap.services || []) {
    for (const prefix of prefixes) {
      const range=cidrRange(prefix);
      if (range && range.v6===v6 && value>=range.start && value<=range.end && (!best || range.bits>best.bits)) {
        const base=(urls || []).find(url=>url.startsWith('https://'));
        if (base) best={bits:range.bits,base:base.endsWith('/')?base:base+'/'};
      }
    }
  }
  return best?.base || null;
}

async function* feedLines(url,signal) {
  const response=await fetch(url,{headers:{Accept:'text/csv, application/geofeed+csv, text/plain'},redirect:'follow',signal,
    cf:{cacheEverything:true,cacheTtlByStatus:{'200-299':86400,'400-599':0}}});
  if (!response.ok || !response.body) throw Object.assign(Error('Geofeed HTTP '+response.status),{status:response.status});
  if (Number(response.headers.get('content-length'))>maxFeedBytes) throw Error('Geofeed too large');
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
  let remainder='', size=0;
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if (done) break;
      size+=value.length;
      if (size>maxFeedBytes) throw Error('Geofeed too large');
      const lines=(remainder+value).split(/\r?\n/);
      remainder=lines.pop();
      yield* lines;
    }
    if (remainder) yield remainder;
  } finally {
    await reader.cancel().catch(()=>{});
  }
}

async function lookup(ip,signal) {
  try {
    return await rdapLookup(ip,signal);
  } catch (error) {
    // RDAP servers are sometimes unreachable from Cloudflare (HTTP 520/525); RIPEstat carries the same records.
    console.warn('RDAP unavailable, using RIPEstat whois',error.message);
    return ripestatLookup(ip,signal);
  }
}
async function rdapLookup(ip,signal) {
  const base=await registryFor(ip,signal);
  if (!base) return {status:'noRegistry'};
  let url=new URL('ip/'+encodeURIComponent(ip),base).href;
  for (let hop=0;hop<=maxHops && url;hop++) {
    if (!registryHosts.has(new URL(url).hostname)) break;
    let record;
    try {
      record=await fetchJson(url,signal);
    } catch (error) {
      // The address's own record is required; a covering network that cannot be read only ends the search.
      if (hop===0) throw error;
      break;
    }
    const scope=recordRange(record);
    const network={handle:String(record.handle || '').slice(0,80),range:scope?`${record.startAddress} - ${record.endAddress}`:null,
      registry:new URL(url).hostname};
    for (const feed of geofeedUrls(record)) return feedResult(ip,feed,scope,network,signal);
    url=upLink(record);
  }
  return {status:'none'};
}

export async function geofeedLookup(request) {
  if (request.method!=='GET') return new Response(null,{status:405,headers:{...headers,Allow:'GET'}});
  const url=new URL(request.url);
  const ip=address(url.searchParams.get('ip') || '');
  if (!ip || !publicAddress(ip)) return Response.json({error:'Invalid public IP address'},{status:400,headers:{...headers,'Cache-Control':'no-store'}});
  const cache=globalThis.caches?.default;
  const key=new Request(new URL('/api/geofeed-cache/v1/'+encodeURIComponent(ip),url.origin));
  try {
    const hit=await cache?.match(key);
    if (hit) return new Response(hit.body,{headers:{...headers,'Content-Type':'application/json','Cache-Control':'public, max-age=600'}});
  } catch { /* A cache outage only costs latency. */ }
  let body;
  try {
    body={ip,...await lookup(ip,AbortSignal.any([request.signal,AbortSignal.timeout(20000)])),checkedAt:new Date().toISOString()};
  } catch (error) {
    console.warn('Geofeed lookup unavailable',error.message,error.url || '');
    const detail=error.status?'HTTP '+error.status+(error.url?' from '+new URL(error.url).hostname:''):error.name || 'Error';
    return Response.json({ip,status:'unavailable',detail},{status:502,headers:{...headers,'Cache-Control':'no-store'}});
  }
  const response=Response.json(body,{headers:{...headers,'Cache-Control':'public, max-age=600'}});
  try { await cache?.put(key,Response.json(body,{headers:{'Cache-Control':'max-age='+resultSeconds}})); } catch {}
  return response;
}
