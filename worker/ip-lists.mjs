import {readAppleRanges} from './apple-relay.mjs';
import {address,ipBits,publicAddress} from '../public/ip-address.js';
import {ipListSources,listMatch,normalizeList} from '../public/ip-lists.js';

const kinds=Object.keys(ipListSources);
const minute=60000;
// Each source's refresh interval: 30 minutes by default.
const intervalFor=kind=>(ipListSources[kind]?.refreshMinutes || 30)*minute;
// Cron runs start a few seconds early or late: without the minute's allowance, a run 29:58 after the last one would
// skip a 30-minute list and leave it for another quarter hour. Spamhaus asks for at most one fetch per hour, so its
// interval is kept to the second. A failed source is tried again after 30 minutes, however long its interval.
export function listDue({kind,attemptedAt,checkedAt},now) {
  const interval=intervalFor(kind);
  if (ipListSources[kind].strictInterval) return now-attemptedAt>=interval;
  return now-attemptedAt>=(attemptedAt>(checkedAt || 0) ? Math.min(interval,30*minute) : interval)-minute;
}
// Two cron periods past its interval, a list has missed its refresh.
export const listFresh=({kind,attemptedAt,checkedAt},now)=>checkedAt>=attemptedAt && now-checkedAt<intervalFor(kind)+30*minute;
const light=kinds.filter(kind=>!ipListSources[kind].heavy);
const heavy=kinds.filter(kind=>ipListSources[kind].heavy);
const retention=24*60*60000;
const baseCache={'X-Content-Type-Options':'nosniff'};
const privateCache={...baseCache,'Cache-Control':'no-store'};
// When each group's background refresh last began, so that visits arriving meanwhile do not start another. Only the time
// is shared: a promise from another request may never settle once that request has ended.
const begun=new Map();
let memory=[];
let readAt=0;
let bundledApple;

// Spamhaus DROP is JSON lines: {"cidr":"1.10.16.0/20","sblid":"SBL256894","rir":"apnic"} plus a metadata line.
export function parseDropLines(text) {
  const out=[];
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const row=JSON.parse(line);
      if (typeof row?.cidr==='string') out.push(row.cidr);
    } catch { /* Skip malformed lines. */ }
  }
  return out;
}

// Apple's CSV also states each slice's country, region and city. Stream it (edge-cached) and stop at the slice
// containing the address; slices do not overlap, so the first match is the answer.
export function relayRowFor(line,ip) {
  const [prefix,country='',region='',city='']=String(line).split(',').map(part=>part.trim());
  const [network,length]=prefix.split('/');
  const base=address(network);
  if (!base || base.includes(':')!==ip.includes(':') || !/^\d{1,3}$/.test(length || '')) return null;
  const shift=BigInt((ip.includes(':')?128:32)-Number(length));
  if (ipBits(ip)>>shift!==ipBits(base)>>shift) return null;
  return {prefix,country:/^[A-Z]{2}$/.test(country)?country:'',region:region.slice(0,40),city:city.slice(0,80)};
}
export async function relayGeography(ip) {
  const response=await fetch(ipListSources.relay.url,{headers:{Accept:'text/csv'},signal:AbortSignal.timeout(15000),
    cf:{cacheTtl:21600,cacheEverything:true}});
  if (!response.ok || !response.body) return null;
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
  let remainder='';
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if (done) break;
      const lines=(remainder+value).split('\n');
      remainder=lines.pop();
      for (const line of lines) {
        const row=relayRowFor(line,ip);
        if (row) return row;
      }
    }
    return remainder ? relayRowFor(remainder,ip) : null;
  } finally {
    await reader.cancel().catch(()=>{});
  }
}

async function readList(kind) {
  const {url,crawler}=ipListSources[kind];
  try {
    if (kind==='drop') {
      const entries=normalizeList(kind,(await Promise.all(ipListSources.drop.feeds.map(async feed=>{
        const response=await fetch(feed,{headers:{Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(14000)});
        if (!response.ok) throw Error('HTTP '+response.status);
        return parseDropLines(await response.text());
      }))).flat());
      if (!entries.length || JSON.stringify(entries).length>800000) throw Error('Unexpected list size');
      return entries;
    }
    const accept=kind==='tor'?'text/plain':kind==='relay'?'text/csv':'application/json';
    const response=await fetch(url,{headers:{Accept:accept},redirect:'manual',signal:AbortSignal.timeout(14000)});
    if (!response.ok) throw Error('HTTP '+response.status);
    if (kind==='relay') {
      const ranges=response.body?await readAppleRanges(response.body):[];
      if (!ranges.length || JSON.stringify(ranges).length>800000) throw Error('Unexpected list size');
      return ranges;
    }
    let raw;
    if (kind==='tor') raw=(await response.text()).split(/\r?\n/).map(line=>line.trim());
    else {
      const data=await response.json();
      if (crawler && Array.isArray(data?.prefixes)) raw=data.prefixes.flatMap(row=>[row?.ipv4Prefix,row?.ipv6Prefix]);
      if (kind==='vpn' && Array.isArray(data)) raw=data.filter(row=>row?.active===true).flatMap(row=>[row.ipv4_addr_in,row.ipv6_addr_in]);
    }
    const entries=normalizeList(kind,raw);
    if (!entries.length || JSON.stringify(entries).length>800000) throw Error('Unexpected list size');
    return entries;
  } catch (error) {
    console.warn('IP list source unavailable',kind,error.message);
    return null;
  }
}

async function snapshots(env) {
  if (memory.length && Date.now()-readAt<60000) return memory;
  try {
    const {results}=await env.OBSERVATIONS.prepare('SELECT kind,attempted_at,checked_at,entries FROM ip_list_snapshots').all();
    const disk=results.filter(row=>Object.hasOwn(ipListSources,row.kind)).map(row=>({
      kind:row.kind,attemptedAt:row.attempted_at,checkedAt:row.checked_at,entries:JSON.parse(row.entries),
    }));
    memory=kinds.map(kind=>{
      const rows=[...disk,...memory].filter(row=>row.kind===kind).sort((a,b)=>b.attemptedAt-a.attemptedAt);
      return rows[0] || {kind,attemptedAt:0,checkedAt:null,entries:null};
    });
    readAt=Date.now();
    return memory;
  } catch {
    return kinds.map(kind=>memory.find(row=>row.kind===kind) || {kind,attemptedAt:0,checkedAt:null,entries:null});
  }
}
async function refresh(env,group) {
  const previous=(await snapshots(env)).filter(row=>group.includes(row.kind));
  const now=Date.now();
  const updated=(await Promise.all(previous.filter(row=>listDue(row,now)).map(async row=>{
    const entries=await readList(row.kind);
    return entries ? {...row,entries,attemptedAt:now,checkedAt:Date.now()} : {...row,attemptedAt:now};
  })));
  if (!updated.length) return;
  memory=kinds.map(kind=>updated.find(row=>row.kind===kind) || memory.find(row=>row.kind===kind) ||
    {kind,attemptedAt:0,checkedAt:null,entries:null});
  try {
    await env.OBSERVATIONS.batch(updated.map(({kind,attemptedAt,checkedAt,entries})=>
      env.OBSERVATIONS.prepare(`
        INSERT INTO ip_list_snapshots(kind,attempted_at,checked_at,entries) VALUES (?,?,?,?)
        ON CONFLICT(kind) DO UPDATE SET attempted_at=excluded.attempted_at,
          checked_at=CASE WHEN excluded.checked_at>ip_list_snapshots.checked_at OR ip_list_snapshots.checked_at IS NULL
            THEN excluded.checked_at ELSE ip_list_snapshots.checked_at END,
          entries=CASE WHEN excluded.checked_at>ip_list_snapshots.checked_at OR ip_list_snapshots.checked_at IS NULL
            THEN excluded.entries ELSE ip_list_snapshots.entries END
        WHERE excluded.attempted_at>=ip_list_snapshots.attempted_at
      `).bind(kind,attemptedAt,checkedAt,JSON.stringify(entries))));
  } catch { /* Keep the freshly collected snapshot available in this Worker. */ }
}
function refreshBehind(env,group,context) {
  const key=group.join();
  if (Date.now()-(begun.get(key) || 0)<60000) return;
  begun.set(key,Date.now());
  context.waitUntil(refresh(env,group));
}
// The cron's refresh. Apple's list comes last and is stored on its own: if reading it runs out of CPU time, the others
// are already saved.
export async function refreshIpLists(env) {
  await refresh(env,light);
  await refresh(env,heavy);
}

async function appleBackup(origin,env) {
  try {
    const response=await env.ASSETS.fetch(new Request(new URL('/data/apple-relay.json',origin)));
    if (!response.ok) return null;
    const {entries,date}=await response.json();
    const snapshot=normalizeList('relay',entries);
    if (!snapshot.length || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    return {kind:'relay',availability:'snapshot',entries:snapshot,checkedAt:date};
  } catch { return null; }
}

async function currentLists(request,env,context) {
  const origin=new URL(request.url).origin;
  const stored=await snapshots(env);
  const now=Date.now();
  // A visitor's request refreshes the small lists only; Apple's waits for the cron (until then: the bundled snapshot).
  const cold=stored.every(row=>!row.attemptedAt);
  if (cold) await refresh(env,light);
  else if (stored.some(row=>light.includes(row.kind) && listDue(row,now))) refreshBehind(env,light,context);
  const rows=cold?await snapshots(env):stored;
  const lists=rows.map(({kind,attemptedAt,checkedAt,entries})=>{
    if (!checkedAt || !entries?.length || now-checkedAt>retention) {
      return {kind,availability:'unavailable',entries:null,checkedAt:null};
    }
    const fresh=listFresh({kind,attemptedAt,checkedAt},now);
    return {kind,availability:fresh?'fresh':'stale',entries,checkedAt:new Date(checkedAt).toISOString()};
  });
  const appleIndex=lists.findIndex(list=>list.kind==='relay');
  if (!lists[appleIndex].entries) {
    bundledApple ||= await appleBackup(origin,env);
    if (bundledApple) lists[appleIndex]=bundledApple;
  }
  return lists;
}

export async function relayLists(request,env,context) {
  if (request.method!=='GET') return new Response(null,{status:405,headers:{...baseCache,Allow:'GET'}});
  const lists=await currentLists(request,env,context);
  const age=lists.every(list=>list.availability==='fresh')?300:60;
  return Response.json({lists},{headers:{...baseCache,'Cache-Control':'public, max-age='+age}});
}
export async function lookupIpLists(request,env,context) {
  if (request.method!=='GET') return new Response(null,{status:405,headers:{...privateCache,Allow:'GET'}});
  const params=new URL(request.url).searchParams;
  const inputs=params.getAll('ip');
  const ip=address(inputs[0]);
  if (inputs.length!==1 || !publicAddress(ip)) return Response.json({error:'Invalid public IP address'},{status:400,headers:privateCache});
  const lists=await currentLists(request,env,context);
  const findings=lists.map(list=>{
    const {kind,checkedAt,availability}=list;
    const matched=listMatch(ip,list);
    return {kind,source:ipListSources[kind].url,availability,checkedAt,
      match:list.entries?.length ? Boolean(matched) : null,range:matched};
  });
  const relay=findings.find(finding=>finding.kind==='relay' && finding.match);
  if (relay) {
    // Streaming Apple's 12 MB list is slow on a cold edge cache. Answer within a few seconds and let the lookup
    // finish in the background so the next request is fast.
    const lookup=relayGeography(ip).catch(()=>null);
    relay.geo=await Promise.race([lookup,new Promise(resolve=>setTimeout(()=>resolve(null),4000))]);
    if (!relay.geo) context.waitUntil(lookup);
  }
  return Response.json({ip,findings},{headers:privateCache});
}
