const interval=120000;
const staleAfter=3*interval;
const maxHistory=7*86400000;
const probeCount=3;
const api='https://api.globalping.io/v1/measurements';
const targets=[
  {id:'aws-ec2-iad',provider:'aws',host:'ec2.us-east-1.amazonaws.com',region:'na',zone:'us-east-1',service:/ec2|elastic compute cloud/i},
  {id:'azure-arm',provider:'azure',host:'management.azure.com',service:/resource manager|azure portal/i},
  {id:'gcp-compute',provider:'gcp',host:'compute.googleapis.com',service:/compute engine/i},
  {id:'cloudflare-api',provider:'cloudflare',host:'api.cloudflare.com',service:/api/i},
  {id:'alibaba-ecs',provider:'alibaba',host:'ecs.aliyuncs.com',service:/elastic compute|\becs\b/i},
  {id:'tencent-cvm',provider:'tencent',host:'cvm.tencentcloudapi.com',service:/cloud virtual machine|\bcvm\b/i},
];
const readTarget=({id,provider,host,region,zone})=>({id,provider,host,region:region || null,zone:zone || null});
export const observationsEnabled=env=>Boolean(env.OBSERVE_TOKEN) || env.OBSERVE_ALLOW_ANONYMOUS==='true';
const enabled=observationsEnabled;

export function assessProbes(results) {
  const valid=Array.isArray(results)?results.filter(entry=>{
    const result=entry?.result;
    return result?.status==='finished' && Number.isInteger(result.statusCode) && result.statusCode>=100 && result.statusCode<=599 ||
      result?.status==='failed' && result.failureSource==='target';
  }):[];
  const failures=valid.filter(({result})=>result.status==='failed' || result.statusCode>=500);
  const asns=new Set(failures.map(entry=>entry.probe?.asn).filter(asn=>Number.isInteger(asn) && asn>0));
  const counts={seen:valid.length,failed:failures.length,networks:asns.size,
    serverErrors:failures.filter(entry=>entry.result.statusCode>=500).length,
    transportErrors:failures.filter(entry=>entry.result.status==='failed').length};
  if (valid.length<probeCount) return {...counts,state:'insufficient'};
  const threshold=failures.length*10>valid.length*3;
  return {...counts,state:threshold && asns.size>=2?'abnormal':threshold?'insufficient':'clean'};
}

export function trackObservation(sample,previous,slot) {
  if (sample.state!=='abnormal') return sample;
  const consecutive=previous?.state==='abnormal';
  return {...sample,since:consecutive && Number.isFinite(previous.since)?previous.since:slot,confirmed:consecutive};
}

async function collect(target,headers,fetcher) {
  const body={type:'http',target:target.host,locations:[{continent:'NA',limit:1},{continent:'EU',limit:1},{continent:'AS',limit:1}],
    measurementOptions:{protocol:'HTTPS',request:{method:'HEAD',path:'/'}}};
  const limitSignal=AbortSignal.timeout(45000);
  async function request(url,options) {
    return fetcher(url,{...options,signal:AbortSignal.any([limitSignal,AbortSignal.timeout(9000)]),redirect:'manual',headers});
  }
  try {
    const start=await request(api,{method:'POST',body:JSON.stringify(body)});
    if (!start.ok) return {state:start.status===429?'quota':'unavailable'};
    const {id}=await start.json();
    if (typeof id!=='string' || !/^[a-zA-Z0-9_-]{10,80}$/.test(id)) return {state:'unavailable'};
    const endpoint=api+'/'+id;
    for (let attempt=0;attempt<6 && !limitSignal.aborted;attempt++) {
      await new Promise(resolve=>setTimeout(resolve,2000));
      const response=await request(endpoint);
      if (!response.ok) return {state:response.status===429?'quota':'unavailable'};
      const outcome=await response.json();
      if (outcome.id!==id || outcome.target!==target.host) return {state:'unavailable'};
      if (outcome.status==='finished') return assessProbes(outcome.results);
      if (outcome.status!=='in-progress') break;
    }
  } catch { /* A failed measurement service is evidence of missing coverage. */ }
  return {state:'unavailable'};
}

export async function recordObservations(env,scheduledTime,fetcher=fetch) {
  if (!enabled(env)) return false;
  const slot=Math.floor(scheduledTime/interval)*interval;
  const db=env.OBSERVATIONS;
  const claim=await db.prepare('INSERT INTO observation_rounds(slot) VALUES (?) ON CONFLICT(slot) DO NOTHING').bind(slot).run();
  if (!claim.meta.changes) return false;
  const earlier=await db.prepare('SELECT samples FROM observation_rounds WHERE slot=? AND collected_at IS NOT NULL').bind(slot-interval).first();
  const previous=new Map((earlier?JSON.parse(earlier.samples):[]).map(sample=>[sample.id,sample]));
  const headers={Accept:'application/json','Content-Type':'application/json','User-Agent':'isup.today independent observations',
    ...(env.OBSERVE_TOKEN?{Authorization:'Bearer '+env.OBSERVE_TOKEN}:{})};
  // Globalping calls only fixed public endpoints and keeps no site credentials.
  const samples=await Promise.all(targets.map(async target=>({
    id:target.id,...trackObservation(await collect(target,headers,fetcher),previous.get(target.id),slot),
  })));
  await db.batch([
    db.prepare('UPDATE observation_rounds SET collected_at=?,samples=? WHERE slot=?').bind(Date.now(),JSON.stringify(samples),slot),
    db.prepare('DELETE FROM observation_rounds WHERE slot < ?').bind(slot-maxHistory),
  ]);
  return true;
}

export function officialState(target,source) {
  if (!source || source.availability!=='fresh') return {state:'unknown'};
  const related=source.incidents.filter(event=>event.active && event.kind==='incident' &&
    target.service.test([event.title,...event.services].join(' ')));
  const matching=related.find(event=>event.global ||
    (target.zone && event.locations.some(location=>location.toLowerCase().includes(target.zone))));
  if (matching) return {state:'reported',eventId:matching.id};
  if (related.some(event=>event.unspecified || !target.zone && event.regions.length ||
    target.region && event.regions.includes(target.region))) return {state:'unknown'};
  return {state:'unreported'};
}

async function observationReport(env,cloud) {
  const configured=enabled(env);
  const base={configured,intervalSeconds:interval/1000,probeCount};
  let row;
  try {
    row=await env.OBSERVATIONS.prepare('SELECT slot,collected_at,samples FROM observation_rounds WHERE collected_at IS NOT NULL ORDER BY slot DESC LIMIT 1').first();
  } catch {
    return {...base,state:'unavailable',samples:[],clues:[]};
  }
  if (!row) return {...base,state:configured?'waiting':'unconfigured',samples:[],clues:[]};
  const samplesRaw=new Map(JSON.parse(row.samples).map(sample=>[sample.id,sample]));
  const samples=targets.map(target=>({...readTarget(target),...samplesRaw.get(target.id)}));
  const stale=Date.now()-row.slot>=staleAfter;
  const confirmed=stale?[]:samples.filter(sample=>sample.confirmed);
  const vendors=[...new Set(confirmed.map(sample=>sample.provider))];
  const sources=new Map(await Promise.all(vendors.map(async id=>[id,await cloud(id)])));
  const clues=confirmed.map(sample=>({...sample,official:officialState(targets.find(target=>target.id===sample.id),sources.get(sample.provider))}));
  return {...base,state:stale?'stale':'fresh',collectedAt:new Date(row.collected_at).toISOString(),samples,clues};
}

export async function observeResponse(env,cloud) {
  const headers={'Cache-Control':'public, max-age=25','X-Content-Type-Options':'nosniff'};
  return Response.json(await observationReport(env,cloud),{headers});
}

export async function alertObservationSource(env,cloud) {
  const report=await observationReport(env,cloud);
  return {availability:report.state,incidents:report.clues.filter(clue=>Number.isFinite(clue.since)).map(clue=>({
    id:'observe:'+clue.id+':'+clue.since,
    provider:clue.provider,regions:clue.region?[clue.region]:[],unspecified:!clue.region,
    title:clue.host,kind:'observation',active:true,official:clue.official.state,
    startedAt:new Date(clue.since).toISOString(),url:'/status/observe',
    failed:clue.failed,seen:clue.seen,networks:clue.networks,
  }))};
}
