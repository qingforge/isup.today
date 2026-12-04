import {alertKinds,channelEnabled} from './alert-transports.mjs';
import {ipdbHealth} from './ipdb.mjs';
import {cloudSourceHealth} from './cloud-store.mjs';

const headers={'Cache-Control':'public, max-age=30','X-Content-Type-Options':'nosniff'};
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

export async function siteHealth(request,env,context,fetcher=fetch) {
  if (request.method!=='GET') return new Response(null,{status:405,headers:{...headers,Allow:'GET'}});
  const key=new Request(new URL('/api/health?format=2',request.url));
  const cache=globalThis.caches?.default;
  const cached=await cache?.match(key).catch(()=>null);
  if (cached) return cached;
  const [probe,alerts,ipdb,cloud]=await Promise.all([probeQuota(fetcher),alertHealth(env),ipdbHealth(env),
    env.OBSERVATIONS?cloudSourceHealth(env.OBSERVATIONS):null]);
  const response=Response.json({probe,alerts,ipdb,cloud},{headers});
  if (cache) context.waitUntil(cache.put(key,response.clone()).catch(()=>{}));
  return response;
}
