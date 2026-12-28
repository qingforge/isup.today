import {alertKinds,channelEnabled} from './alert-transports.mjs';
import {fromCache,toCache} from './edge-cache.mjs';
import {ipdbHealth} from './ipdb.mjs';
import {cloudSourceHealth} from './cloud-store.mjs';
import {probeSummary,readProbeState} from './service-probes.mjs';
import {availability,storedServices} from './service-store.mjs';
import {probeTargets} from '../public/service-catalog.js';

const seconds=30;
const headers={'Cache-Control':'public, max-age='+seconds,'X-Content-Type-Options':'nosniff'};
const minute=60000;
const globalpingLimits='https://api.globalping.io/v1/limits';

async function probeQuota(fetcher) {
  try {
    const upstream=await fetcher(globalpingLimits,{
      headers:{Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(6500),
    });
    if (!upstream.ok) {
      console.warn('Globalping quota unavailable',upstream.status);
      return null;
    }
    const data=await upstream.json();
    const quota=data?.rateLimit?.measurements?.create;
    if (quota?.type!=='ip' || ![quota.limit,quota.remaining,quota.reset].every(Number.isSafeInteger) ||
        quota.limit<1 || quota.remaining<0 || quota.remaining>quota.limit || quota.reset<0 || quota.reset>86400) return null;
    return {limit:quota.limit,remaining:quota.remaining,resetAt:Date.now()+quota.reset*1000};
  } catch (error) {
    console.warn('Globalping quota request failed',error.message);
    return null;
  }
}

async function alertHealth(env) {
  const channels=alertKinds.filter(kind=>channelEnabled(env,kind));
  if (!channels.length) return {state:'unconfigured'};
  const now=Date.now();
  try {
    const row=await env.OBSERVATIONS.prepare(`
      SELECT
        (SELECT MAX(sampled_at) FROM alert_sources) AS sampled,
        EXISTS(SELECT 1 FROM alert_deliveries
          WHERE status='sent' AND next_attempt>=? AND kind IN (SELECT value FROM json_each(?)) LIMIT 1) AS delivered
    `).bind(now-24*60*minute,JSON.stringify(channels)).first();
    if (!Number.isFinite(row?.sampled)) return {state:'waiting',channels};
    const state=now-row.sampled>8*minute?'stale':'collecting';
    return {state,channels,sampledAt:row.sampled,recentDelivery:Boolean(row.delivered)};
  } catch {
    return {state:'unavailable',channels};
  }
}

// The two jobs behind the service directory: when they last ran and what they are missing. scripts/monitor.mjs reads
// this from outside Cloudflare, so a stopped cron is noticed even though every page still loads.
async function checksHealth(db,now=Date.now()) {
  const state = await readProbeState(db);
  if (!state?.run) return {state:'waiting',total:Object.keys(probeTargets).length};
  const summaries = Object.entries(state.targets).map(([id,entry])=>[id,probeSummary(id,entry,now).state]);
  const ids = wanted=>summaries.filter(([,value])=>value === wanted).map(([id])=>id);
  return {state:now - state.run.at > 10*minute ? 'stale' : 'fresh',checkedAt:new Date(state.run.at).toISOString(),places:state.run.places,
    total:Object.keys(probeTargets).length,probed:summaries.length,down:ids('down'),stale:ids('stale'),unverified:ids('unverified')};
}
async function servicesHealth(db,now=Date.now()) {
  try {
    const {results} = await db.prepare('SELECT id,fetched_at FROM service_status').all();
    const read = new Map((results || []).map(row=>[row.id,row.fetched_at]));
    const missing = storedServices.filter(id=>availability({fetchedAt:read.get(id) ?? undefined},now) !== 'fresh');
    const newest = Math.max(0,...storedServices.map(id=>read.get(id) || 0));
    return {state:!newest ? 'waiting' : now - newest > 10*minute ? 'stale' : 'fresh',total:storedServices.length,
      fresh:storedServices.length - missing.length,missing};
  } catch {
    return {state:'waiting',total:storedServices.length};
  }
}

export async function siteHealth(request,env,context,fetcher=fetch) {
  if (request.method!=='GET') return new Response(null,{status:405,headers:{...headers,Allow:'GET'}});
  const key=new Request(new URL('/api/health?format=3',request.url));
  const cache=globalThis.caches?.default;
  const cached=await cache?.match(key).catch(()=>null);
  if (cached) return fromCache(cached,seconds);
  const [probe,alerts,ipdb,cloud,checks,services]=await Promise.all([probeQuota(fetcher),alertHealth(env),ipdbHealth(env),
    env.OBSERVATIONS?cloudSourceHealth(env.OBSERVATIONS):null,
    env.OBSERVATIONS?checksHealth(env.OBSERVATIONS):null,env.OBSERVATIONS?servicesHealth(env.OBSERVATIONS):null]);
  const response=Response.json({probe,alerts,ipdb,cloud,checks,services},{headers});
  if (cache) context.waitUntil(cache.put(key,toCache(response.clone(),seconds)).catch(()=>{}));
  return response;
}
