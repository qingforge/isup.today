import {address} from '../public/ip-address.js';
import {maxPortsPerScan,portGroups,portScanId} from '../public/port-groups.js';
import {globalpingFetch,measurementTarget} from './globalping.mjs';

const ttl=86400;
const endpoint='scan:v1:';
const headers={'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'};
const reply=(body,status=200,extra)=>Response.json(body,{status,headers:{...headers,...extra}});
const reject=(error,status)=>reply({error},status);
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function validPublicIp(value) {
  const ip=address(value);
  if (!ip || measurementTarget(ip)!==ip) return null;
  if (ip.includes(':') && /^2001:(?:[0-9a-f]{1,2}|1[0-9a-f]{2})?:/.test(ip)) return null;
  return ip;
}
async function resolveTarget(target,signal) {
  if (address(target)) return validPublicIp(target);
  async function lookup(type) {
    const url=new URL('https://cloudflare-dns.com/dns-query');
    url.search=new URLSearchParams({name:target,type:String(type)});
    const response=await fetch(url,{headers:{Accept:'application/dns-json'},signal,redirect:'manual'});
    if (!response.ok) throw Error('DNS lookup failed');
    const data=await response.json();
    if (data.Status!==0) throw Error('DNS lookup failed');
    return (data.Answer || []).filter(record=>record.type===type).map(record=>record.data);
  }
  const answers=await Promise.all([lookup(1),lookup(28)]);
  const values=answers.flat();
  if (!values.length || values.some(value=>!validPublicIp(value))) return null;
  return validPublicIp(values[0]);
}
async function createJob(ip,port,signal,previous) {
  return globalpingFetch({
    type:'ping',target:ip,measurementOptions:{protocol:'TCP',packets:1,port,...(ip.includes(':')?{ipVersion:6}:{})},
    ...(previous?{locations:[{magic:previous,limit:1}]}:{limit:1}),
  },undefined,signal);
}
async function finishJob(ip,port,id,signal,allowRetry,maxAttempts=12) {
  let seenProbe;
  for (let attempt=0;attempt<maxAttempts && (attempt===0 || allowRetry());attempt++) {
    await sleep(attempt===0?1400:900);
    if (signal.aborted) break;
    const response=await globalpingFetch(undefined,id,signal);
    if (!response.ok) break;
    const data=await response.json();
    const entry=data.results?.[0];
    if (entry?.probe) {
      const {country,city,network,asn}=entry.probe;
      seenProbe={country,city,network,asn};
    }
    if (data.status==='in-progress') continue;
    const result=entry?.result;
    if (data.target!==ip || data.type!=='ping' || data.measurementOptions?.protocol!=='TCP' ||
        (data.measurementOptions.port ?? 80)!==port || !seenProbe || !result) break;
    const rtt=result.timings?.find(item=>Number.isFinite(item.rtt) && item.rtt>=0)?.rtt;
    const open=result.stats?.rcv>0 && Number.isFinite(rtt);
    const output=result.rawOutput || '';
    const timedOut=result.status==='finished' && result.stats?.total>0 && result.stats.rcv===0 || /(?:timed out|timeout)/i.test(output);
    const state=open?'open':/connection refused/i.test(output)?'refused':timedOut?'timeout':'unknown';
    return {port,state,...(open?{rtt}:{}),probe:seenProbe};
  }
  return seenProbe ? {port,state:'timeout',probe:seenProbe} : {port,state:'unknown'};
}
function sameProbe(a,b) {
  return a && b && a.country===b.country && a.city===b.city && a.network===b.network && a.asn===b.asn;
}

export async function portScan(request,env,id) {
  const method=id===undefined?'POST':'GET';
  if (request.method!==method) return new Response(null,{status:405,headers:{...headers,Allow:method}});
  try {
    if (id!==undefined) {
      if (!portScanId.test(id)) return reject('probeJobMissing',404);
      const record=await env.SHARE_RESULTS.get(endpoint+id,'json');
      return record?reply(record):reject('probeJobMissing',404);
    }
    if (request.headers.get('sec-fetch-site')==='cross-site' ||
      request.headers.has('origin') && request.headers.get('origin')!==new URL(request.url).origin) return reject('probeInvalid',403);
    if (request.headers.get('content-type')?.split(';')[0]!=='application/json' || !request.body) return reject('probeInvalid',400);
    const reader=request.body.getReader();
    const bytes=new Uint8Array(512);
    let length=0;
    for (;;) {
      const {value,done}=await reader.read();
      if (done) break;
      if (length+value.length>bytes.length) {await reader.cancel();return reject('probeInvalid',400);}
      bytes.set(value,length);
      length+=value.length;
    }
    let input;
    try {input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,length)));}
    catch {return reject('probeInvalid',400);}
    const group=input?.group;
    const target=measurementTarget(input?.target);
    const ports=Object.hasOwn(portGroups,group)?portGroups[group]:null;
    if (!target || !ports || ports.length>maxPortsPerScan) return reject('probeInvalid',400);
    const allowed=(env.PORT_SCAN_TARGETS || '').split(',').map(item=>measurementTarget(item));
    if (!allowed.includes(target)) return reject('scanUnauthorized',403);
    const key=request.headers.get('cf-connecting-ip') || 'local';
    if (!(await env.PORT_SCAN.limit({key})).success) return reply({error:'scanQuota'},429,{'Retry-After':'60'});
    const time=Date.now();
    const signal=AbortSignal.any([request.signal,AbortSignal.timeout(38000)]);
    // Reserve one submission and read per port before retrying any poll.
    let extraPolls=Math.max(ports.length*6,60);
    const allowRetry=()=>!signal.aborted && extraPolls-- > 0;
    const ip=await resolveTarget(target,signal);
    if (!ip) return reject('scanNoPublicIp',400);
    const firstPort=ports[0][0];
    const first=await createJob(ip,firstPort,signal);
    if (!first.ok) return first;
    const {id:probeId}=await first.json();
    const initial=await finishJob(ip,firstPort,probeId,signal,allowRetry,15);
    if (!initial.probe) return reject('probeNoLocations',502);
    const checks=[initial];
    const remaining=ports.slice(1);
    const batchSize=8;
    for (let index=0;index<remaining.length;index+=batchSize) {
      if (signal.aborted) {
        checks.push(...remaining.slice(index).map(([port])=>({port,state:'unknown'})));
        break;
      }
      const rows=await Promise.all(remaining.slice(index,index+batchSize).map(async ([port])=>{
        try {
          const response=await createJob(ip,port,signal,probeId);
          if (response.status===429) return {port,state:'unknown',limited:true};
          if (!response.ok) return {port,state:'unknown'};
          const result=await finishJob(ip,port,(await response.json()).id,signal,allowRetry);
          return sameProbe(initial.probe,result.probe)?result:{port,state:'unknown'};
        } catch {return {port,state:'unknown'};}
      }));
      checks.push(...rows);
      if (rows.some(row=>row.limited) || signal.aborted) {
        checks.push(...remaining.slice(index+batchSize).map(([port])=>({port,state:'unknown'})));
        break;
      }
    }
    const result={id:crypto.randomUUID().replaceAll('-',''),target,group,ip,probe:initial.probe,
      elapsed:Date.now()-time,checks:checks.map(({port,state,rtt})=>({port,state,rtt})),
      limited:checks.some(row=>row.limited)};
    await env.SHARE_RESULTS.put(endpoint+result.id,JSON.stringify(result),{expirationTtl:ttl});
    return reply(result,201);
  } catch (error) {
    console.warn('TCP batch check failed',error.name,error.message);
    return reject('probeUnavailable',502);
  }
}
