// IP database endpoints: GET /api/ip/{ip} and POST /api/ip/bulk.
//
// The database is one file per version in the private R2 bucket bound as IPDB (format: pipeline/src/format.rs). A lookup
// reads the index region once per isolate, then single blocks by HTTP range. Compressed blocks are kept in the
// colo's Cache API (immutable, keyed by build id); decompressed blocks are kept in a small byte-budgeted LRU of
// Uint8Array only, so the isolate never holds parsed copies of the data (Workers isolates have 128 MB).
import {address,ipBits,publicAddress} from '../public/ip-address.js';
import {asnInfo,blockLocation,findRoute,inflateRaw,lookup,lookupIds,parseIndex,prefixKey,routeRecord,routingInfo} from './ipdb-format.mjs';
import {failureReason,summarizeNetwork,walkUp} from './rdap-ip.mjs';
import {readJsonBody} from './request-body.mjs';

const MANIFEST_KEY='ipdb/manifest.json';
const MANIFEST_MS=5*60*1000;
const LRU_BYTES=16*1024*1024;
// Workers Free allows 10 ms of CPU per request. Decompressing a 32 KiB block costs about 0.33 ms (measured), so a
// bulk request stops decompressing new blocks after this many and returns the rest as deferred.
const BULK_BLOCK_BUDGET=18;
// A prefix answer walks parents and lists more-specifics; this bounds the blocks it may read.
const PREFIX_BLOCK_BUDGET=24;
// Workers Free also allows 50 subrequests per invocation, Cache API calls included. A block that is not in the colo
// cache costs three (cache read, R2 read, cache write), one that is costs one. Around the blocks a request spends at
// most six: the manifest, the index region's three, and the monthly R2 count read from and written to D1. Two are spare.
const COLD_READ=3;
const BLOCK_SUBREQUESTS=50-6-2;
const MORE_SPECIFICS=64;
const BULK_MAX=10;
const LIVE_SECONDS=24*3600;
const headers={'X-Content-Type-Options':'nosniff'};
const noStore={...headers,'Cache-Control':'no-store'};

class ByteLRU {
  constructor(limit) { this.limit=limit; this.bytes=0; this.map=new Map(); }
  get(key) {
    const value=this.map.get(key);
    if (value) { this.map.delete(key); this.map.set(key,value); }
    return value;
  }
  set(key,value) {
    if (this.map.has(key)) { this.bytes-=this.map.get(key).byteLength; this.map.delete(key); }
    this.map.set(key,value);
    this.bytes+=value.byteLength;
    for (const [oldest,bytes] of this.map) {
      if (this.bytes<=this.limit) break;
      this.map.delete(oldest);
      this.bytes-=bytes.byteLength;
    }
  }
}
const blocks=new ByteLRU(LRU_BYTES);
let manifestMemo={at:0,value:null};
// Parsed index regions by build id (each about 130 KB); a few are kept for queries of older versions (?at=).
const openMemo=new Map();
const OPEN_VERSIONS=3;

async function manifestData(env) {
  if (!env.IPDB) return null;
  if (manifestMemo.value && Date.now()-manifestMemo.at<MANIFEST_MS) return manifestMemo.value;
  const object=await env.IPDB.get(MANIFEST_KEY);
  if (!object) return null;
  const data=await object.json();
  const current=data?.versions?.[data.current];
  if (data?.format!==2 || !current?.key || !current.buildId || !(current.indexRegionLen>0)) throw Error('Invalid IPDB manifest');
  manifestMemo={at:Date.now(),value:data};
  return data;
}

// The version to read: the current one, or for `at` (a version id or a YYYY-MM-DD date) the newest version built
// at or before it. Returns null when no such version is kept.
export function pickVersion(data,at) {
  const ids=Object.keys(data?.versions || {}).sort();
  if (!at) return data?.current && data.versions[data.current] ? {version:data.current,...data.versions[data.current]} : null;
  let limit;
  if (/^\d{8}T\d{4}Z$/.test(at)) limit=at;
  else if (/^\d{4}-\d{2}-\d{2}$/.test(at) && Number.isFinite(Date.parse(at+'T00:00:00Z'))) limit=at.replaceAll('-','')+'T2359Z';
  else return null;
  const id=ids.filter(v=>v<=limit).at(-1);
  return id ? {version:id,...data.versions[id]} : null;
}

async function manifest(env,at) {
  const data=await manifestData(env);
  if (!data) return null;
  return pickVersion(data,at);
}

// Compressed bytes of [offset, offset+length) of the current file, through the colo cache.
// ---- R2 usage: measured, persisted per day in D1, and capped per month -----------------------------------------
// R2's free tier allows 10M reads (Class B) a month. Each isolate counts its own R2 reads and colo cache hits and
// adds them to D1 at most once a minute; above the monthly budget, blocks are served from the colo cache only.
export const R2_MONTHLY_BUDGET=8_000_000;
const usage={r2:0,cache:0,flushedAt:0};
let monthReads={at:0,value:0};
function day(t=Date.now()) { return new Date(t).toISOString().slice(0,10); }
export function flushUsage(env,context) {
  if (!env.OBSERVATIONS || (!usage.r2 && !usage.cache) || Date.now()-usage.flushedAt<60000) return;
  const {r2,cache}=usage;
  usage.r2=0; usage.cache=0; usage.flushedAt=Date.now();
  const write=env.OBSERVATIONS.prepare(`INSERT INTO ipdb_usage(day,r2_reads,cache_hits) VALUES (?,?,?)
    ON CONFLICT(day) DO UPDATE SET r2_reads=r2_reads+excluded.r2_reads, cache_hits=cache_hits+excluded.cache_hits`)
    .bind(day(),r2,cache).run().catch(error=>{ usage.r2+=r2; usage.cache+=cache; console.warn('ipdb_usage write failed',error.message); });
  context?.waitUntil?.(write);
}
export async function usageSummary(env) {
  if (!env.OBSERVATIONS) return null;
  try {
    const month=day().slice(0,7);
    const row=await env.OBSERVATIONS.prepare(`SELECT COALESCE(SUM(r2_reads),0) AS r2, COALESCE(SUM(cache_hits),0) AS cache,
      COALESCE(SUM(CASE WHEN day=? THEN r2_reads END),0) AS r2Today FROM ipdb_usage WHERE day LIKE ?`).bind(day(),month+'%').first();
    return {month,r2Reads:row.r2,cacheHits:row.cache,r2ReadsToday:row.r2Today,budget:R2_MONTHLY_BUDGET};
  } catch { return null; }
}
// Progress of the geofeed sampling queue and the checks it produced (migrations/0011_geo_verify_queue.sql).
export async function samplingSummary(env) {
  if (!env.OBSERVATIONS) return null;
  try {
    const [queue,checks]=await Promise.all([
      env.OBSERVATIONS.prepare('SELECT status, COUNT(*) AS n FROM geo_verify_queue GROUP BY status').all(),
      env.OBSERVATIONS.prepare(`SELECT verdict, COUNT(*) AS n FROM geo_checks WHERE feed IS NOT NULL GROUP BY verdict`).all(),
    ]);
    const {lastSamplingRun}=await import('./ipdb-verify.mjs');
    return {queue:Object.fromEntries(queue.results.map(r=>[r.status,r.n])),feedChecks:Object.fromEntries(checks.results.map(r=>[r.verdict,r.n])),
      lastRun:await lastSamplingRun(env),buildDispatch:await (await import('./ipdb-dispatch.mjs')).lastDispatch(env)};
  } catch { return null; }
}

async function overBudget(env) {
  if (Date.now()-monthReads.at>10*60000) {
    monthReads={at:Date.now(),value:(await usageSummary(env))?.r2Reads ?? monthReads.value};
  }
  return monthReads.value>=R2_MONTHLY_BUDGET;
}

// Optional tiered origin: with IPDB_ORIGIN (an R2 custom domain with Tiered Cache) and IPDB_ORIGIN_KEY (a header
// value its WAF rule requires), ranges are fetched through Cloudflare's cache hierarchy instead of the binding.
async function originRange(env,version,offset,length) {
  const response=await fetch(new URL(version.key,env.IPDB_ORIGIN.replace(/\/?$/,'/')),{
    headers:{Range:`bytes=${offset}-${offset+length-1}`,'X-IPDB-Key':env.IPDB_ORIGIN_KEY},
    cf:{cacheEverything:true,cacheTtl:2592000}});
  if (response.status!==206 && response.status!==200) throw Error('IPDB origin HTTP '+response.status);
  const bytes=new Uint8Array(await response.arrayBuffer());
  return response.status===200 ? bytes.subarray(offset,offset+length) : bytes;
}

async function rangeBytes(env,origin,version,name,offset,length,stats) {
  const cache=globalThis.caches?.default;
  const key=new Request(new URL('/api/ipdb-cache/v1/'+version.buildId+'/'+name,origin));
  try {
    const hit=await cache?.match(key);
    if (hit) {
      usage.cache++;
      if (stats) { stats.cache++; stats.left+=COLD_READ-1; }
      return new Uint8Array(await hit.arrayBuffer());
    }
  } catch { /* A cache outage only costs an R2 read. */ }
  if (env.IPDB_ORIGIN && env.IPDB_ORIGIN_KEY) {
    const bytes=await originRange(env,version,offset,length);
    if (stats) stats.origin++;
    try { await cache?.put(key,new Response(bytes,{headers:{'Cache-Control':'public, max-age=2592000, immutable'}})); } catch {}
    return bytes;
  }
  if (await overBudget(env)) throw Object.assign(Error('R2 monthly budget reached'),{budget:true});
  const object=await env.IPDB.get(version.key,{range:{offset,length}});
  usage.r2++;
  if (stats) stats.r2++;
  if (!object) throw Error('IPDB object missing');
  const bytes=new Uint8Array(await object.arrayBuffer());
  if (bytes.byteLength!==length) throw Error('Short IPDB range read');
  try {
    await cache?.put(key,new Response(bytes,{headers:{'Cache-Control':'public, max-age=2592000, immutable'}}));
  } catch {}
  return bytes;
}

async function open(env,origin,at) {
  const version=await manifest(env,at);
  if (!version) return null;
  let index=openMemo.get(version.buildId);
  if (!index) {
    const bytes=await rangeBytes(env,origin,version,'index',0,version.indexRegionLen);
    index=parseIndex(bytes);
    if (index.buildId!==version.buildId) throw Error('IPDB build id mismatch');
    openMemo.set(version.buildId,index);
    while (openMemo.size>OPEN_VERSIONS) openMemo.delete(openMemo.keys().next().value);
  }
  return {version,index};
}

// A block loader for one request. `budget` limits how many blocks it may decompress and BLOCK_SUBREQUESTS what reading
// them may cost (LRU hits are free); a read is charged as a cold one until the cache has answered. Reads in
// progress are shared only within the request: workerd drops the I/O of a request that has ended, so a promise kept
// for other requests may never settle, and every later one that awaits it fails.
function blockLoader(env,origin,db,budget=Infinity) {
  const state={inflated:0,left:BLOCK_SUBREQUESTS,lru:0,cache:0,r2:0,origin:0};
  const inflight=new Map();
  const load=async(section,n)=>{
    const key=db.version.buildId+'/'+section.id+'/'+n;
    const hit=blocks.get(key);
    if (hit) { state.lru++; return hit; }
    if (!inflight.has(key)) {
      if (state.inflated>=budget || state.left<COLD_READ) throw Object.assign(Error('Block budget spent'),{deferred:true});
      state.inflated++;
      state.left-=COLD_READ;
      const {offset,length}=blockLocation(db.index,section,n);
      inflight.set(key,rangeBytes(env,origin,db.version,section.id+'/'+n,offset,length,state).then(inflateRaw)
        .then(bytes=>{ blocks.set(key,bytes); return bytes; }).finally(()=>inflight.delete(key)));
    }
    return inflight.get(key);
  };
  return {load,state};
}

// Where this response's blocks came from, for measuring cache efficiency from outside.
function blockHeader(state) {
  return {'X-IPDB-Blocks':`lru=${state.lru}, cache=${state.cache}, r2=${state.r2}${state.origin?', origin='+state.origin:''}`};
}

function buildInfo(version) {
  return {version:version.version,buildId:version.buildId,createdAt:version.createdUnix?new Date(version.createdUnix*1000).toISOString():null,
    openData:Boolean(version.openData)};
}

// Live registration from the authoritative RDAP server, cached per /24 or /48 so single addresses don't fan out.
async function liveRegistration(ip,origin,signal) {
  const v6=ip.includes(':');
  const shift=BigInt(v6?80:8);
  const network=(ipBits(ip)>>shift).toString(16)+(v6?'/48':'/24');
  const cache=globalThis.caches?.default;
  const key=new Request(new URL('/api/ip-live-cache/v1/'+network,origin));
  try {
    const hit=await cache?.match(key);
    if (hit) return hit.json();
  } catch {}
  let result=null;
  try {
    for await (const {url,record} of walkUp(ip,signal,{maxHops:0})) result=summarizeNetwork(record,url);
  } catch (error) {
    // RDAP servers are sometimes unreachable from Cloudflare (HTTP 520/525); RIPEstat carries the same records.
    console.warn('RDAP unavailable, using RIPEstat whois',failureReason(error));
    result=await ripestatRegistration(ip,signal);
  }
  if (result) {
    try { await cache?.put(key,Response.json(result,{headers:{'Cache-Control':'max-age='+LIVE_SECONDS}})); } catch {}
  }
  return result;
}

// The same fields as summarizeNetwork(), from RIPEstat's whois data call (key/value records for every RIR).
export function whoisRegistration(records) {
  const text=(value,max=140)=>typeof value==='string' && value.trim() ? value.trim().slice(0,max) : null;
  for (const record of Array.isArray(records)?records:[]) {
    const fields=new Map();
    for (const item of Array.isArray(record)?record:[]) {
      const key=String(item?.key || '').toLowerCase();
      if (!fields.has(key) && typeof item?.value==='string') fields.set(key,item.value);
    }
    const range=fields.get('inetnum') || fields.get('inet6num') || fields.get('netrange');
    if (!range) continue;
    const country=String(fields.get('country') || '').trim().toUpperCase();
    return {handle:text(fields.get('nethandle') || range,80),name:text(fields.get('netname'),80),
      type:text(fields.get('status') || fields.get('nettype'),60),country:/^[A-Z]{2}$/.test(country)?country:null,
      registrant:text(fields.get('org-name') || fields.get('orgname') || fields.get('descr')),range:text(range,100),
      source:'stat.ripe.net (whois)'};
  }
  return null;
}
async function ripestatRegistration(ip,signal) {
  const response=await fetch('https://stat.ripe.net/data/whois/data.json?'+new URLSearchParams({resource:ip}),
    {headers:{Accept:'application/json'},signal}); // Not cached: the URL names the address.
  if (!response.ok) throw Object.assign(Error('HTTP '+response.status),{status:response.status});
  return whoisRegistration((await response.json())?.data?.records);
}

function clientKey(request) {
  return request.headers.get('cf-connecting-ip') || 'local';
}

export async function ipLookup(request,env,context) {
  if (request.method!=='GET') return new Response(null,{status:405,headers:{...headers,Allow:'GET'}});
  const url=new URL(request.url);
  let raw='';
  try { raw=decodeURIComponent(url.pathname.slice('/api/ip/'.length)); } catch {}
  const ip=address(raw);
  if (!ip) return Response.json({error:'ipInvalid'},{status:400,headers:noStore});
  if (env.IP_LOOKUP && !(await env.IP_LOOKUP.limit({key:clientKey(request)})).success) {
    return Response.json({error:'ipRateLimit'},{status:429,headers:{...noStore,'Retry-After':'60'}});
  }
  const live=url.searchParams.get('live')==='1' && publicAddress(ip);
  const at=url.searchParams.get('at');
  let db;
  try { db=await open(env,url.origin,at); } catch (error) { console.warn('IPDB unavailable',error.message); }
  if (!db) return at ? Response.json({error:'ipdbVersionNotKept'},{status:404,headers:noStore}) : Response.json({error:'ipdbUnavailable'},{status:503,headers:noStore});
  const {load,state}=blockLoader(env,url.origin,db);
  let result;
  try { result=await lookup(db.index,ip,load); }
  catch (error) { return readFailed(error); }
  finally { flushUsage(env,context); }
  const body={...result,build:buildInfo(db.version)};
  if (live) {
    try {
      body.live={registration:await liveRegistration(ip,url.origin,AbortSignal.any([request.signal,AbortSignal.timeout(8000)]))};
    } catch {
      body.live={registration:null,error:'registryUnavailable'};
    }
  }
  return Response.json(body,{headers:{...headers,...blockHeader(state),'Cache-Control':'private, max-age='+(live?600:3600)}});
}

export async function ipBulk(request,env,context) {
  if (request.method!=='POST') return new Response(null,{status:405,headers:{...headers,Allow:'POST'}});
  if (env.IP_BULK && !(await env.IP_BULK.limit({key:clientKey(request)})).success) {
    return Response.json({error:'ipRateLimit'},{status:429,headers:{...noStore,'Retry-After':'60'}});
  }
  const ips=(await readJsonBody(request,4096,{anyType:true}))?.ips;
  if (!Array.isArray(ips) || !ips.length || ips.length>BULK_MAX || !ips.every(item=>typeof item==='string')) {
    return Response.json({error:'ipBulkInvalid',max:BULK_MAX},{status:400,headers:noStore});
  }
  const origin=new URL(request.url).origin;
  let db;
  try { db=await open(env,origin); } catch (error) { console.warn('IPDB unavailable',error.message); }
  if (!db) return Response.json({error:'ipdbUnavailable'},{status:503,headers:noStore});
  const {load,state}=blockLoader(env,origin,db,BULK_BLOCK_BUDGET);
  const results={};
  for (const item of ips) {
    const ip=address(item.trim());
    if (!ip) { results[item]={error:'ipInvalid'}; continue; }
    try {
      results[item]=await lookup(db.index,ip,load,{brief:true});
    } catch (error) {
      if (error.budget) { flushUsage(env,context); return budgetReached(); }
      // One unreadable block costs only the addresses in it; the client asks for them again, as for the deferred ones.
      if (!error.deferred) console.warn('IPDB read failed',error.message);
      results[item]={ip,deferred:true};
    }
  }
  flushUsage(env,context);
  // Visitor egress addresses: never cached, never logged.
  return Response.json({build:buildInfo(db.version),results},{headers:{...noStore,...blockHeader(state)}});
}

async function limited(request,env) {
  return env.IP_LOOKUP && !(await env.IP_LOOKUP.limit({key:clientKey(request)})).success;
}
async function database(env,origin,at) {
  try { return await open(env,origin,at); } catch (error) { console.warn('IPDB unavailable',error.message); return null; }
}
const unavailable=()=>Response.json({error:'ipdbUnavailable'},{status:503,headers:noStore});
// The monthly R2 budget is spent: blocks already in the colo cache still answer, others wait for next month.
const budgetReached=()=>Response.json({error:'ipdbBudget'},{status:503,headers:{...noStore,'Retry-After':'3600'}});
function readFailed(error) {
  if (error.budget) return budgetReached();
  console.warn('IPDB read failed',error.message);
  return unavailable();
}
const rateLimited=()=>Response.json({error:'ipRateLimit'},{status:429,headers:{...noStore,'Retry-After':'60'}});

// GET /api/prefix/{cidr}: the announced prefix itself or, when it is not announced, the most specific route covering
// it; its covering routes; and the routes announced inside it.
export async function prefixLookup(request,env,context) {
  if (request.method!=='GET') return new Response(null,{status:405,headers:{...headers,Allow:'GET'}});
  const url=new URL(request.url);
  let raw='';
  try { raw=decodeURIComponent(url.pathname.slice('/api/prefix/'.length)); } catch {}
  const query=prefixKey(raw);
  if (!query) return Response.json({error:'prefixInvalid'},{status:400,headers:noStore});
  if (await limited(request,env)) return rateLimited();
  const db=await database(env,url.origin,url.searchParams.get('at'));
  if (!db) return unavailable();
  const {load,state}=blockLoader(env,url.origin,db,PREFIX_BLOCK_BUDGET);
  const {index}=db;
  const v6=query.v6;
  const covers=route=>route.len<=query.len && (v6
    ? (route.start>>BigInt(128-route.len))===(query.start>>BigInt(128-route.len))
    : route.len===0 || Math.floor(route.start/2**(32-route.len))===Math.floor(query.start/2**(32-route.len)));
  try {
    const exact=await findRoute(index,v6,query.start,query.len,load);
    let at=exact?.index ?? -1;
    if (!exact) {
      // The interval index points at the most specific route covering the prefix's first address.
      const ids=await lookupIds(index,query.text.split('/')[0],load);
      let candidate=ids && ids.route!==0xffffffff ? ids.route : -1;
      while (candidate>=0) {
        const route=await routeRecord(index,v6,candidate,load);
        if (!route) break;
        if (covers(route)) { at=candidate; break; }
        candidate=route.parent===0xffffffff ? -1 : route.parent;
      }
    }
    const routing=at>=0 ? await routingInfo(index,v6,at,load) : null;
    const parents=[];
    let route=at>=0 ? await routeRecord(index,v6,at,load) : null;
    while (route && route.parent!==0xffffffff && parents.length<8) {
      route=await routeRecord(index,v6,route.parent,load);
      if (route) parents.push(route.prefix);
    }
    const moreSpecifics={count:0,direct:[],truncated:false};
    if (exact) {
      moreSpecifics.count=exact.route.subtreeEnd-exact.index;
      for (let i=exact.index+1;i<=exact.route.subtreeEnd && moreSpecifics.direct.length<MORE_SPECIFICS;i++) {
        const child=await routeRecord(index,v6,i,load);
        if (child.parent===exact.index) moreSpecifics.direct.push(child.prefix);
        // Skip the child's own subtree: its routes are not direct children.
        if (child.subtreeEnd>i) i=child.subtreeEnd;
      }
      moreSpecifics.truncated=moreSpecifics.direct.length>=MORE_SPECIFICS;
    }
    flushUsage(env,context);
    return Response.json({query:query.text,announced:Boolean(exact),routing,parents,moreSpecifics,build:buildInfo(db.version)},
      {headers:{...headers,...blockHeader(state),'Cache-Control':'public, max-age=3600'}});
  } catch (error) {
    flushUsage(env,context);
    if (!error.deferred) return readFailed(error);
    return Response.json({error:'prefixTooLarge'},{status:503,headers:{...noStore,'Retry-After':'5'}});
  }
}

// GET /api/asn/{asn}: registry, names, type, originated prefix counts and observed upstreams.
export async function asnLookup(request,env,context) {
  if (request.method!=='GET') return new Response(null,{status:405,headers:{...headers,Allow:'GET'}});
  const url=new URL(request.url);
  const raw=url.pathname.slice('/api/asn/'.length).replace(/^AS/i,'');
  if (!/^[1-9]\d{0,9}$/.test(raw) || Number(raw)>4294967295) return Response.json({error:'asnInvalid'},{status:400,headers:noStore});
  if (await limited(request,env)) return rateLimited();
  const db=await database(env,url.origin,url.searchParams.get('at'));
  if (!db) return unavailable();
  const {load,state}=blockLoader(env,url.origin,db);
  let info;
  try { info=await asnInfo(db.index,Number(raw),load); }
  catch (error) { return readFailed(error); }
  finally { flushUsage(env,context); }
  if (!info) return Response.json({error:'asnNotFound',build:buildInfo(db.version)},{status:404,headers:{...headers,'Cache-Control':'public, max-age=3600'}});
  return Response.json({...info,build:buildInfo(db.version)},{headers:{...headers,...blockHeader(state),'Cache-Control':'public, max-age=3600'}});
}

// The geo value the database holds for an address (used by the measured check).
export async function currentGeo(env,origin,ip) {
  const db=await database(env,origin);
  if (!db) return null;
  const {load}=blockLoader(env,origin,db);
  return (await lookup(db.index,ip,load,{brief:true})).geo;
}

// GET /api/ipdb/manifest: the current version, kept versions, sources with licences and the quality report.
export async function manifestSummary(request,env) {
  if (request.method!=='GET') return new Response(null,{status:405,headers:{...headers,Allow:'GET'}});
  let data=null;
  try { data=await manifestData(env); } catch (error) { console.warn('IPDB manifest unavailable',error.message); }
  if (!data) return unavailable();
  const current=data.versions[data.current];
  return Response.json({
    current:data.current,createdAt:current.createdUnix?new Date(current.createdUnix*1000).toISOString():null,
    bytes:current.bytes,openData:Boolean(current.openData),layers:current.layers || null,counts:current.counts,
    quality:current.quality || null,sources:current.sources.map(({name,license})=>({name,license})),
    versions:Object.keys(data.versions).sort(),
    license:{geo:'CC BY-SA 4.0',attribution:['IP Geolocation by DB-IP (https://db-ip.com)','IP2Location LITE (https://lite.ip2location.com)','IPinfo Lite (https://ipinfo.io)']},
  },{headers:{...headers,'Cache-Control':'public, max-age=300'}});
}

// Freshness for /api/health: the age of the current version.
export async function ipdbHealth(env) {
  try {
    const data=await manifestData(env);
    const current=data?.versions?.[data.current];
    if (!current?.createdUnix) return {state:'unavailable'};
    const ageHours=Math.round((Date.now()/1000-current.createdUnix)/360)/10;
    const [usage,sampling]=await Promise.all([usageSummary(env),samplingSummary(env)]);
    return {state:ageHours>48?'stale':'fresh',version:data.current,ageHours,usage,sampling};
  } catch { return {state:'unavailable'}; }
}
