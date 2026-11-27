import {address,ipBits,ipFromBits,publicAddress} from '../public/ip-address.js';
import {ipListSources,listMatch,normalizeList} from '../public/ip-lists.js';

const kinds=Object.keys(ipListSources);
// Each source's refresh interval: 30 minutes by default (Spamhaus asks for at most one fetch per hour).
const intervalFor=kind=>(ipListSources[kind]?.refreshMinutes || 30)*60000;
const retention=24*60*60000;
const baseCache={'X-Content-Type-Options':'nosniff'};
const privateCache={...baseCache,'Cache-Control':'no-store'};
let pending;
let memory=[];
let readAt=0;
let bundledApple;

async function readAppleRows(response) {
  if (!response.body) return [];
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
  const prefixes=new Set();
  let remainder='';
  let size=0;
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if (done) break;
      size+=value.length;
      if (size>24*1024*1024) throw Error('Apple list exceeds expected size');
      const lines=(remainder+value).split('\n');
      remainder=lines.pop();
      for (const line of lines) prefixes.add(line.split(',',1)[0].trim());
    }
    if (remainder) prefixes.add(remainder.split(',',1)[0].trim());
  } finally {
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
  return [...prefixes];
}

// Apple publishes geography slices. Collapse adjacent ranges without changing their address union.
export function collapsePrefixes(entries) {
  const families=[[],[]];
  for (const entry of entries) {
    const [ip,length]=entry.split('/');
    const v6=ip.includes(':');
    const shift=BigInt((v6?128:32)-Number(length));
    const start=ipBits(ip)>>shift<<shift;
    families[Number(v6)].push({start,end:start+(1n<<shift)});
  }
  return families.flatMap((ranges,index)=>{
    const width=index?128:32;
    ranges.sort((a,b)=>a.start<b.start?-1:a.start>b.start?1:0);
    const output=[];
    function emit(start,end) {
      while (start<end) {
        const remaining=end-start;
        let size=start===0n?1n<<BigInt(width):start&-start;
        while (size>remaining) size>>=1n;
        const prefix=width-(size.toString(2).length-1);
        output.push(ipFromBits(start,index===1)+'/'+prefix);
        start+=size;
      }
    }
    let start,end;
    for (const range of ranges) {
      if (end===undefined || range.start>end) {
        if (end!==undefined) emit(start,end);
        start=range.start;
        end=range.end;
      } else if (range.end>end) end=range.end;
    }
    if (end!==undefined) emit(start,end);
    return output;
  });
}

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
    let raw;
    if (kind==='relay') raw=await readAppleRows(response);
    else if (kind==='tor') raw=(await response.text()).split(/\r?\n/).map(line=>line.trim());
    else {
      const data=await response.json();
      if (crawler && Array.isArray(data?.prefixes)) raw=data.prefixes.flatMap(row=>[row?.ipv4Prefix,row?.ipv6Prefix]);
      if (kind==='vpn' && Array.isArray(data)) raw=data.filter(row=>row?.active===true).flatMap(row=>[row.ipv4_addr_in,row.ipv6_addr_in]);
    }
    const normalized=normalizeList(kind,raw);
    const entries=kind==='relay'?collapsePrefixes(normalized):normalized;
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
export async function refreshIpLists(env) {
  if (pending) return pending;
  pending=(async()=>{
    const previous=await snapshots(env);
    const now=Date.now();
    const rows=await Promise.all(previous.map(async row=>{
      if (now-row.attemptedAt<intervalFor(row.kind)) return row;
      const entries=await readList(row.kind);
      if (entries) return {...row,entries,attemptedAt:now,checkedAt:Date.now()};
      return {...row,attemptedAt:now};
    }));
    memory=rows;
    if (rows.some((row,index)=>row!==previous[index])) {
      try {
        await env.OBSERVATIONS.batch(rows.filter((row,index)=>row!==previous[index]).map(({kind,attemptedAt,checkedAt,entries})=>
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
    return rows;
  })().finally(()=>{pending=null;});
  return pending;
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
  const cold=stored.every(row=>!row.attemptedAt);
  if (!cold && stored.some(row=>now-row.attemptedAt>=intervalFor(row.kind))) context.waitUntil(refreshIpLists(env));
  const rows=cold?await refreshIpLists(env):stored;
  const lists=rows.map(({kind,attemptedAt,checkedAt,entries})=>{
    if (!checkedAt || !entries?.length || now-checkedAt>retention) {
      return {kind,availability:'unavailable',entries:null,checkedAt:null};
    }
    // Lists refresh from a 15-minute cron, so data can be up to one cron period past its interval and still be current.
    const fresh=checkedAt>=attemptedAt && now-checkedAt<intervalFor(kind)+15*60000;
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
