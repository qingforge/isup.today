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
// Workers on the Free plan may make 50 subrequests per invocation. A scan spends at most SUBREQUESTS: two DNS
// lookups, one measurement per port, then polls shared across the ports until the budget or the time runs out.
const SUBREQUESTS=48;
const FILTERED_PORT_WAIT=12000;
function createJob(ip,port,signal,previous) {
  // The target is an address literal; Globalping rejects ipVersion unless the target is a hostname.
  return globalpingFetch({
    type:'ping',target:ip,measurementOptions:{protocol:'TCP',packets:1,port},
    ...(previous?{locations:[{magic:previous,limit:1}]}:{limit:1}),
  },undefined,signal);
}
// The state of a finished measurement, or null while it is still running or unusable.
function readJob(ip,port,data) {
  const entry=data.results?.[0];
  const probe=entry?.probe && {country:entry.probe.country,city:entry.probe.city,network:entry.probe.network,asn:entry.probe.asn};
  if (data.status==='in-progress') return {probe};
  const result=entry?.result;
  if (data.target!==ip || data.type!=='ping' || data.measurementOptions?.protocol!=='TCP' ||
      (data.measurementOptions.port ?? 80)!==port || !probe || !result) return {probe,done:{port,state:'unknown'}};
  const rtt=result.timings?.find(item=>Number.isFinite(item.rtt) && item.rtt>=0)?.rtt;
  const open=result.stats?.rcv>0 && Number.isFinite(rtt);
  const output=result.rawOutput || '';
  const timedOut=result.status==='finished' && result.stats?.total>0 && result.stats.rcv===0 || /(?:timed out|timeout)/i.test(output);
  const state=open?'open':/connection refused/i.test(output)?'refused':timedOut?'timeout':'unknown';
  return {probe,done:{port,state,...(open?{rtt}:{}),probe}};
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
    let budget=SUBREQUESTS-2;
    const ip=await resolveTarget(target,signal);
    if (!ip) return reject('scanNoPublicIp',400);
    const jobs=ports.map(([port])=>({port}));
    const poll=async job=>{
      budget--;
      const response=await globalpingFetch(undefined,job.id,signal);
      if (!response.ok) { job.done={port:job.port,state:'unknown'}; return; }
      const {probe,done}=readJob(ip,job.port,await response.json());
      if (probe) job.probe=probe;
      if (done) job.done=done;
    };
    // The first measurement picks the probe; the others reuse it.
    budget--;
    const first=await createJob(ip,jobs[0].port,signal);
    if (!first.ok) return first;
    jobs[0].id=(await first.json()).id;
    for (let attempt=0;!jobs[0].probe && attempt<3 && !signal.aborted;attempt++) {
      await sleep(attempt?800:1200);
      await poll(jobs[0]);
    }
    if (!jobs[0].probe) return reject('probeNoLocations',502);
    let limited=false;
    await Promise.all(jobs.slice(1).map(async job=>{
      if (budget<=0 || signal.aborted) return;
      budget--;
      try {
        const response=await createJob(ip,job.port,signal,jobs[0].id);
        if (response.status===429) limited=true;
        if (!response.ok) { job.done={port:job.port,state:'unknown'}; return; }
        job.id=(await response.json()).id;
      } catch { job.done={port:job.port,state:'unknown'}; }
    }));
    // An open or refusing port answers at once, but a filtered one only reports no reply after Globalping's
    // TCP timeout (about 10-13 s). Polling before then would spend the budget on measurements still running,
    // so the first round waits for the timeout and later rounds take what is left.
    for (let round=0;!signal.aborted;round++) {
      const pending=jobs.filter(job=>job.id && !job.done);
      if (!pending.length || budget<=0) break;
      await sleep(round?1500:FILTERED_PORT_WAIT);
      await Promise.all(pending.slice(0,Math.max(budget,0)).map(job=>poll(job).catch(()=>{})));
    }
    // A port measured from a different probe, or still running when the budget ran out, is unknown.
    const checks=jobs.map(job=>{
      if (job.done && job.done.probe && !sameProbe(jobs[0].probe,job.done.probe)) return {port:job.port,state:'unknown'};
      return job.done || {port:job.port,state:'unknown'};
    });
    const result={id:crypto.randomUUID().replaceAll('-',''),target,group,ip,probe:jobs[0].probe,
      elapsed:Date.now()-time,checks:checks.map(({port,state,rtt})=>({port,state,rtt})),limited};
    await env.SHARE_RESULTS.put(endpoint+result.id,JSON.stringify(result),{expirationTtl:ttl});
    return reply(result,201);
  } catch (error) {
    console.warn('TCP batch check failed',error.name,error.message);
    return reject('probeUnavailable',502);
  }
}
