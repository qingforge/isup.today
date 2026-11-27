// Operator-published geolocation (geofeeds).
//
// A geofeed (RFC 8805) is a CSV in which a network operator states where its prefixes are used. The registry record
// of the network points at it: RIPE publishes an RDAP link with rel "geofeed" (RFC 9877 extension "geofeed1"), and
// other registries carry a "Geofeed https://…" remark (RFC 9092). We follow that pointer from the authoritative
// RDAP server, walking up to covering networks, and only accept feed entries inside the range of the registry object
// that referenced the feed, so a feed cannot claim someone else's addresses (RFC 9092 section 5).
import {address,ipBits,publicAddress} from '../public/ip-address.js';
import {cidrRange,recordRange,upLink,walkUp} from './rdap-ip.mjs';

export {cidrRange,recordRange,upLink};
const maxHops=3;
const maxFeedBytes=24*1024*1024;
const resultSeconds=6*3600;
const headers={'X-Content-Type-Options':'nosniff'};

// ---- pure helpers (unit tested) ----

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

// ---- network side ----

async function* feedLines(url,signal) {
  const response=await fetch(url,{headers:{Accept:'text/csv, application/geofeed+csv, text/plain'},redirect:'follow',signal,
    cf:{cacheTtl:86400,cacheEverything:true}});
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
  let reached=false;
  for await (const {url,record} of walkUp(ip,signal,{maxHops})) {
    reached=true;
    const scope=recordRange(record);
    const network={handle:String(record.handle || '').slice(0,80),range:scope?`${record.startAddress} - ${record.endAddress}`:null,
      registry:new URL(url).hostname};
    for (const feed of geofeedUrls(record)) {
      try {
        const matcher=entryMatcher(ip,scope);
        for await (const line of feedLines(feed,signal)) matcher.add(line);
        const entry=matcher.result();
        return entry ? {status:'found',network,feed:{url:feed},entry} : {status:'notListed',network,feed:{url:feed}};
      } catch (error) {
        return {status:'feedUnavailable',network,feed:{url:feed},detail:error.status?'HTTP '+error.status:'fetch'};
      }
    }
  }
  return reached ? {status:'none'} : {status:'noRegistry'};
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
    console.warn('Geofeed lookup unavailable',error.message);
    return Response.json({ip,status:'unavailable'},{status:502,headers:{...headers,'Cache-Control':'no-store'}});
  }
  const response=Response.json(body,{headers:{...headers,'Cache-Control':'public, max-age=600'}});
  try { await cache?.put(key,Response.json(body,{headers:{'Cache-Control':'max-age='+resultSeconds}})); } catch {}
  return response;
}
