import {adapterCosts,adapters} from './sources.mjs';
import {siteOrigin} from './site.mjs';
import {asnInfo,registryQuery} from './registry.mjs';
import {aiSources} from './ai-status.mjs';
import {serviceStore,storedServices} from './service-store.mjs';
import {readProbes,runProbes} from './service-probes.mjs';
import {readReach,runRegionProbes} from './region-probes.mjs';
import {runVantageProbes,vantageResponse} from './vantage.mjs';
import {logOfficial,logProbes,reliabilityResponse,sampleFreshness} from './reliability.mjs';
import {upstreamLinks} from './upstream.mjs';
import {edgeCached} from './edge-cache.mjs';
import {summarize} from './status-summary.mjs';
import {probeOnlyCatalog} from '../public/service-catalog.js';
import {maintenanceAdapters} from './maintenance.mjs';
import {calendarRegion,maintenanceCalendar} from './maintenance-calendar.mjs';
import {connectionDetails,dnsProbe} from './diagnostics.mjs';
import {lookupIpLists,refreshIpLists,relayLists} from './ip-lists.mjs';
import {badgeUrl,feedUrl,statusBadge,statusFeed} from './public-status.mjs';
import {runGlobalping} from './globalping.mjs';
import {portScan} from './port-scan.mjs';
import {shareRequest} from './shares.mjs';
import {observationsEnabled,observeResponse,recordObservations} from './observations.mjs';
import {cloudPayload,readCloudSources,refreshCloudSources} from './cloud-store.mjs';
import {matchesRegion,refreshRegionHistory,regionArchive,regionHistoryResponse} from './region-history.mjs';
import {siteHealth} from './site-health.mjs';
import {serviceSuggestion} from './service-suggestions.mjs';
import {providerVotes} from './provider-votes.mjs';
import {recordAlertEvents,recordAlertSource} from './alert-events.mjs';
import {probeAlertSource,regionAlertSource} from './probe-alerts.mjs';
import {alertSubscription,telegramUpdate} from './alert-subscriptions.mjs';
import {consumeAlerts,enqueueAlerts} from './alert-delivery.mjs';
import {incidentIdFromPath} from '../public/incident-path.js';
import {regionIds} from '../public/region-history.js';
import {subRegionIds} from '../public/registry.js';
import {apiNotFound,pageResponse,robots,sitemap} from './pages.mjs';
import {geofeedLookup} from './geofeed.mjs';
import {asnLookup,currentGeo,ipBulk,ipLookup,manifestSummary,prefixLookup} from './ipdb.mjs';
import {consumeGeoQueue,locationFeedback,verifyLocation} from './ipdb-verify.mjs';
import {dispatchDailyBuild,dispatchDue} from './ipdb-dispatch.mjs';

const freshMs = 2 * 60 * 1000;
const retainSeconds = 24 * 60 * 60;
const incidentsHeaders={'Cache-Control':'public, max-age=30','X-Content-Type-Options':'nosniff'};

async function readSource(id, adapter, cache, origin, {namespace='status', age=freshMs, transform=cloudPayload, empty={incidents:[]}} = {}) {
  const key = new Request(new URL('/api/' + namespace + '-cache/v1/' + id, origin));
  let previous;
  try {
    const hit = await cache?.match(key);
    if (hit) previous = await hit.json();
  } catch {
    // A cache outage should not prevent an upstream refresh.
  }
  if (previous && Date.now() - Date.parse(previous.fetchedAt) < age) return previous;
  try {
    const payload = transform(await adapter(fetch));
    const source = {id,fetchedAt:new Date().toISOString(),availability:'fresh',...payload};
    try {
      await cache?.put(key, Response.json(source, {headers: {'Cache-Control': 'max-age=' + retainSeconds}}));
    } catch {
      // The live result remains useful even when the cache cannot be written.
    }
    return source;
  } catch (error) {
    console.warn('Official status source failed', id, error.message);
    if (previous && Date.now() - Date.parse(previous.fetchedAt) < retainSeconds * 1000) {
      return {...previous, availability: 'stale'};
    }
    return {id, fetchedAt: null, availability: 'unavailable', ...empty};
  }
}

function maintenanceSources(cache,origin) {
  return Promise.all(Object.entries(maintenanceAdapters).map(([id,adapter])=>
    readSource(id,adapter,cache,origin,{namespace:'maintenance',age:60000,transform:payload=>payload,empty:{events:[]}})));
}
function incidentReaders(cache,origin,{db,budget,refreshAfter}={}) {
  const reads=new Map();
  const store=serviceStore(db,{budget,refreshAfter});
  let probes;
  const probeMap=()=>probes??=db?readProbes(db):Promise.resolve(new Map());
  // Official cloud status comes from the snapshots the */2 cron keeps in D1 (worker/cloud-store.mjs), one query for
  // every provider. A provider with no snapshot yet (a new deployment or provider, local development) is fetched live,
  // but only within a small budget per invocation; past it, it reads as unavailable until the cron's next run.
  let stored;
  let liveBudget=12;
  const cloud=id=>{
    if (!reads.has(id)) reads.set(id,(async()=>{
      const snapshot=(await (stored??=readCloudSources(db))).get(id);
      if (snapshot) return snapshot;
      const cost=adapterCosts[id]+2;
      if (cost>liveBudget) return {id,fetchedAt:null,availability:'unavailable',incidents:[]};
      liveBudget-=cost;
      return readSource(id,adapters[id],cache,origin);
    })());
    return reads.get(id);
  };
  const aiIncidents=async id=>{
    const spec=aiSources[id];
    const source=spec.source?await cloud(spec.source):await store.incidents(id);
    const events=spec.source?spec.forService(source.incidents):source.incidents;
    return {...source,incidents:events.map(event=>({...event,id:spec.source?event.id:'ai:'+id+':'+event.id,ai:id}))};
  };
  const ai=async id=>{
    const spec=aiSources[id];
    let result;
    if (spec.source) {
      const source=await cloud(spec.source);
      result={id,fetchedAt:source.fetchedAt,availability:source.availability,
        ...(source.availability === 'unavailable' ? {components:[]} : spec.fromEvents(source.incidents))};
    } else {
      result=await store.status(id);
    }
    const probe=(await probeMap()).get(id);
    return {...result,name:spec.name,url:spec.url,...(probe?{probe}:{})};
  };
  return {cloud,aiIncidents,ai,store,probeMap};
}

// The every-minute cron works on catalogued services, in its own invocation with its own subrequest budget.
// Even minutes refresh official status: one snapshot read and write, one log write, two fetches per service at most and,
// when alerts are on, two D1 statements per service plus the queue hand-off. Odd minutes run the independent probes
// (worker/service-probes.mjs): one read, one call per place and batch, one freshness query, one write and, when an
// outage begins or ends, one log write; what is left of the budget refreshes more official pages, so each is read at
// least every four minutes. Without the Durable Object binding the probes are fetches of this invocation and use all of
// it. Minute 1 of every hour, and minute 31 too when OBSERVE_TOKEN raises the Globalping quota, measures regional
// reachability instead (one read, a POST and up to two polls per host, one batch). Minutes 15 and 45 add the
// multi-region experiment (worker/vantage.mjs: one read, one call per location, one batch) to the probes, in place of
// the extra official pages. Every kind of run stays under the 50-subrequest limit.
const serviceCron='* * * * *';
// Batch sizes are configuration: the defaults fit the 50-subrequest limit of a Workers Free invocation; on a plan with
// a higher limit, raising them (docs/self-hosting.md) scales the same code.
const batch=(env,name,fallback)=>{
  const value=Number(env?.[name]);
  return Number.isInteger(value) && value>0 ? value : fallback;
};
async function serviceMinute(env,scheduledTime) {
  const minute=Math.floor(scheduledTime/60000);
  const alerts=env.ALERT_EVENT_COLLECTION==='true';
  if (minute%(env.OBSERVE_TOKEN?30:60)===1) {
    const result=await runRegionProbes(env.OBSERVATIONS,{token:env.OBSERVE_TOKEN,now:scheduledTime});
    if (alerts && result.measured) await recordMeasurementAlerts(env,'regions',regionAlertSource(result.rows),scheduledTime);
    return result;
  }
  if (minute%2) {
    const db=env.OBSERVATIONS;
    // With alerts on, fewer probes leave room for recording them and handing deliveries to the queue.
    const result=await runProbes(db,{now:scheduledTime,budget:batch(env,'PROBE_BATCH',alerts?36:43),vantage:env.VANTAGE,
      sample:state=>sampleFreshness(db,state,scheduledTime)});
    await logProbes(db,result,scheduledTime);
    if (alerts && !result.inconclusive) await recordMeasurementAlerts(env,'probes',probeAlertSource(result.targets),scheduledTime);
    if (minute%30===15 && env.VANTAGE) return {...result,...await runVantageProbes(env,{now:scheduledTime})};
    if (result.multi && !alerts) await refreshServices(env,scheduledTime,batch(env,'EXTRA_REFRESH_BATCH',14));
    return result;
  }
  return refreshServices(env,scheduledTime,batch(env,'SERVICE_REFRESH_BATCH',alerts?9:20));
}
// The */2 cron refreshes official cloud status (worker/cloud-store.mjs) and, when alerts are on, records alerts from the
// providers it just refreshed. All of it shares one 50-subrequest invocation, so alerts and independent observations
// each take their part of the budget first, and fewer providers are refreshed per run (each then every four to six
// minutes instead of two to four).
export const cloudBudget=env=>44-(env.ALERT_EVENT_COLLECTION==='true'?22:0)-(observationsEnabled(env)?12:0);
// Providers whose declared cost no */2 run can afford: Tencent (14) once alerts and observations are both on. The */15
// cron refreshes them instead and records their alert transitions, so they stay at most one quarter-hour old (stale
// after ten minutes, as stored snapshots say) rather than going unavailable.
export const starvedProviders=env=>Object.keys(adapters).filter(id=>2+adapterCosts[id]>cloudBudget(env));
async function refreshStarved(env,scheduledTime) {
  const db=env.OBSERVATIONS;
  const ids=starvedProviders(env);
  if (!db || !ids.length) return null;
  const result=await refreshCloudSources(db,{now:scheduledTime,ids,maxProviders:ids.length,
    budget:2+ids.reduce((sum,id)=>sum+adapterCosts[id],0)});
  await logOfficial(db,result.log,scheduledTime);
  // Two D1 calls per provider; the next */2 run hands any new deliveries to the queue.
  if (env.ALERT_EVENT_COLLECTION==='true') {
    for (const [id,source] of result.sources) {
      try { await recordAlertSource(db,id,source,scheduledTime); } catch (error) { console.warn('Alert source check failed',id,error.message); }
    }
  }
  return result;
}
async function cloudMinute(env,scheduledTime) {
  const db=env.OBSERVATIONS;
  if (!db) return null;
  const alerts=env.ALERT_EVENT_COLLECTION==='true';
  const observing=recordObservations(env,scheduledTime);
  const budget=cloudBudget(env);
  const starved=new Set(starvedProviders(env));
  const result=await refreshCloudSources(db,{now:scheduledTime,budget,maxProviders:alerts?4:7,
    ids:Object.keys(adapters).filter(id=>!starved.has(id))});
  await logOfficial(db,result.log,scheduledTime);
  if (alerts) {
    // Providers not refreshed this run are matched against observations from their stored snapshots.
    let stored;
    const loadCloud=async id=>result.sources.get(id) ?? (await (stored??=readCloudSources(db,scheduledTime))).get(id);
    const {aiIncidents}=incidentReaders(globalThis.caches?.default,siteOrigin(env),{db});
    await recordAlertEvents(env,scheduledTime,loadCloud,aiIncidents,{cloudIds:result.refreshed,aiIds:[]}).finally(()=>enqueueAlerts(env));
  }
  await observing;
  return result;
}
// Independent measurements feed the same alert pipeline as official incidents, under their own source keys.
async function recordMeasurementAlerts(env,key,source,scheduledTime) {
  try {
    await recordAlertSource(env.OBSERVATIONS,key,source,scheduledTime);
  } catch (error) {
    console.warn('Measurement alert check failed',key,error.message);
  }
  await enqueueAlerts(env);
}
async function refreshServices(env,scheduledTime,budget) {
  const alerts=env.ALERT_EVENT_COLLECTION==='true';
  const {aiIncidents,store}=incidentReaders(globalThis.caches?.default,siteOrigin(env),{db:env.OBSERVATIONS,budget,refreshAfter:60*1000});
  await store.ensure(storedServices);
  await store.save();
  await logOfficial(env.OBSERVATIONS,store.log,scheduledTime);
  if (!alerts || !store.refreshed.size) return;
  await recordAlertEvents(env,scheduledTime,null,aiIncidents,{clouds:false,aiIds:[...store.refreshed]}).finally(()=>enqueueAlerts(env));
}

async function summaryResponse(full) {
  if (full.status!==200) return full;
  const headers=new Headers(full.headers);
  headers.delete('Content-Length');
  return Response.json(summarize(await full.json()),{headers});
}

async function publicIncidents(params,loadCloud) {
  const vendors=[...new Set(params.getAll('vendor').filter(Boolean))];
  const regions=params.getAll('region').filter(Boolean);
  const [region]=regions;
  if (vendors.some(id=>!Object.hasOwn(adapters,id)) || regions.length>1 ||
      region && !regionIds.includes(region) && !subRegionIds.includes(region)) {
    return Response.json({error:'Invalid vendor or region'},{status:400,headers:{'Cache-Control':'no-store'}});
  }
  const ids=vendors.length ? vendors : Object.keys(adapters);
  const data=await Promise.all(ids.map(loadCloud));
  const sources=data.map(({id,availability,fetchedAt})=>({id,availability,fetchedAt}));
  const incidents=data.flatMap(source=>source.incidents).filter(event=>!region || matchesRegion(event,region))
    .sort((a,b)=>Number(b.active)-Number(a.active) || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  return Response.json({sources,incidents},{headers:incidentsHeaders});
}

export default {
  scheduled(controller,env,context) {
    if (controller.cron===serviceCron) context.waitUntil(serviceMinute(env,controller.scheduledTime));
    if (controller.cron==='*/15 * * * *') {
      context.waitUntil(refreshRegionHistory(env.OBSERVATIONS,()=>readCloudSources(env.OBSERVATIONS)));
      context.waitUntil(refreshIpLists(env));
      context.waitUntil(refreshStarved(env,controller.scheduledTime));
    }
    // Geofeed sampling runs in its own invocation so the list refresh above cannot starve it of CPU time.
    if (controller.cron==='7-59/15 * * * *') context.waitUntil(consumeGeoQueue(env));
    if (controller.cron==='*/15 * * * *' && dispatchDue(controller.scheduledTime)) context.waitUntil(dispatchDailyBuild(env));
    if (controller.cron==='*/2 * * * *') context.waitUntil(cloudMinute(env,controller.scheduledTime));
  },
  queue(batch,env) {
    return consumeAlerts(batch,env);
  },
  async fetch(request, env, context) {
    const url = new URL(request.url);
    if (url.pathname==='/api/alerts/telegram/update') return telegramUpdate(request,env);
    if (/^\/api\/alerts\/(webhook|email|telegram|push)$/.test(url.pathname)) return alertSubscription(request,env);
    if (url.pathname==='/api/health') return siteHealth(request,env,context);
    if (url.pathname==='/api/vantage') return edgeCached(request,context,{ttl:60000,compute:()=>vantageResponse(env.OBSERVATIONS)});
    if (url.pathname==='/api/reliability') return edgeCached(request,context,{ttl:300000,compute:()=>reliabilityResponse(env.OBSERVATIONS)});
    if (url.pathname==='/api/services/suggest') return serviceSuggestion(request,env);
    if (url.pathname==='/api/provider-votes') return providerVotes(request,env);
    if (url.pathname === '/api/shares' || url.pathname.startsWith('/api/shares/')) return shareRequest(request,env);
    if (url.pathname === '/api/tools/probes') return runGlobalping(request,env);
    if (url.pathname.startsWith('/api/tools/probes/')) return runGlobalping(request,env,url.pathname.slice('/api/tools/probes/'.length));
    if (url.pathname === '/api/tools/port-scan') return portScan(request,env);
    if (url.pathname.startsWith('/api/tools/port-scan/')) return portScan(request,env,url.pathname.slice('/api/tools/port-scan/'.length));
    if (url.pathname === '/api/tools/rdap') return registryQuery(request,'rdap');
    if (url.pathname === '/api/tools/bgp') return registryQuery(request,'bgp');
    if (url.pathname === '/api/tools/asn') return asnInfo(request);
    if (url.pathname === '/api/tools/geofeed') return geofeedLookup(request);
    if (url.pathname === '/api/ip/bulk') return ipBulk(request,env,context);
    if (url.pathname.startsWith('/api/ip/') && url.pathname.endsWith('/verify')) return verifyLocation(request,env,ip=>currentGeo(env,url.origin,ip));
    if (url.pathname.startsWith('/api/ip/') && url.pathname.endsWith('/feedback')) return locationFeedback(request,env);
    if (url.pathname.startsWith('/api/ip/')) return ipLookup(request,env,context);
    if (url.pathname==='/api/ipdb/manifest') return manifestSummary(request,env);
    if (url.pathname.startsWith('/api/prefix/')) return prefixLookup(request,env,context);
    if (url.pathname.startsWith('/api/asn/')) return asnLookup(request,env,context);
    if (url.pathname === '/api/diagnostics/relays') return relayLists(request,env,context);
    if (url.pathname === '/api/ip-lists') return lookupIpLists(request,env,context);
    if (url.pathname === '/api/diagnostics/connection') return connectionDetails(request);
    if (url.pathname === '/api/diagnostics/dns') return dnsProbe(request);
    if (url.pathname.startsWith('/api/diagnostics/dns/')) return dnsProbe(request,url.pathname.split('/').at(-1));
    if (url.pathname==='/maintenance.ics') {
      if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
      const region=calendarRegion(url.searchParams);
      const sources=region===null?[]:await maintenanceSources(globalThis.caches?.default,url.origin);
      return maintenanceCalendar(request,sources,region);
    }
    const badge = url.pathname.startsWith('/badge/');
    const feed = url.pathname === '/feed.xml';
    if (!badge && !feed && !['/api/status','/api/incidents','/api/ai-status','/api/maintenance','/api/observe','/api/region-history'].includes(url.pathname)) {
      if (url.pathname.startsWith('/api/')) return apiNotFound();
      if (url.pathname==='/robots.txt') return robots(siteOrigin(env));
      if (url.pathname==='/sitemap.xml') return sitemap(siteOrigin(env),{observe:observationsEnabled(env)});
      // A dotted path is a file, unless it is an incident whose official id has dots (Oracle: "ocid1.oraclecloudincident.…").
      if (/\.[a-z0-9]+$/i.test(url.pathname) && !incidentIdFromPath(url.pathname)) return env.ASSETS.fetch(request);
      // An incident page takes its title from the stored snapshots: one D1 query, whichever provider it is.
      const {cloud}=incidentReaders(globalThis.caches?.default,url.origin,{db:env.OBSERVATIONS});
      return pageResponse(request,env,{loadCloud:id=>Object.hasOwn(adapters,id)?cloud(id):null});
    }
    if (request.method !== 'GET') return new Response(null, {status: 405, headers: {Allow: 'GET'}});
    const cache = globalThis.caches?.default;
    if (url.pathname === '/api/region-history') {
      // One shared copy of the archive rows per data centre; each region's answer is filtered from it.
      const loadArchive=async()=>(await edgeCached(new Request(new URL('/api/region-history/archive',url)),context,
        {ttl:45000,compute:async()=>Response.json(await regionArchive(env.OBSERVATIONS))})).json();
      return edgeCached(request,context,{ttl:45000,params:['region','event'],compute:()=>regionHistoryResponse(request,env.OBSERVATIONS,{loadArchive})});
    }
    if (url.pathname === '/api/maintenance') {
      const sources=await maintenanceSources(cache,url.origin);
      return Response.json({sources},{headers:{'Cache-Control':'public, max-age=30','X-Content-Type-Options':'nosniff'}});
    }
    // Eight refreshes keep a full /api/ai-status (cloud feeds, probes, China, incidents) under 50 subrequests.
    const {cloud,aiIncidents,ai,store,probeMap}=incidentReaders(cache,url.origin,{db:env.OBSERVATIONS,budget:batch(env,'REQUEST_REFRESH_BATCH',8)});
    if (url.pathname === '/api/incidents') return publicIncidents(url.searchParams,cloud);
    if (url.pathname === '/api/observe') return edgeCached(request,context,{ttl:25000,compute:()=>observeResponse(env,cloud)});
    const saved=response=>{
      context.waitUntil(store.save());
      return response;
    };
    // Badges sit in other sites' pages and feeds are polled; both are cached per data centre for a minute.
    // The canonical URL is the key and the input, so extra or reordered parameters cannot buy another computation.
    if (badge) {
      const canonical=badgeUrl(url);
      if (!canonical) return new Response('Badge not found',{status:404});
      return edgeCached(request,context,{ttl:60000,key:canonical,compute:async ()=>saved(await statusBadge(canonical,cloud,ai))});
    }
    if (feed) {
      const canonical=feedUrl(url);
      if (!canonical) return new Response('Invalid subscription',{status:400});
      return edgeCached(request,context,{ttl:60000,key:canonical,compute:async ()=>saved(await statusFeed(canonical,cloud,aiIncidents))});
    }
    if (url.pathname === '/api/ai-status' && url.searchParams.get('view')==='summary') return summaryResponse(await fullStatus());
    if (url.pathname === '/api/ai-status') return fullStatus();
    return cloudStatus();
    // The full payload is computed once per data centre and ttl; the summary is cut from it without touching D1.
    async function fullStatus() {
      return edgeCached(new Request(url.origin+'/api/ai-status'),context,{ttl:30000,compute:async ()=>{
      const [probes,reach]=await Promise.all([probeMap(),readReach(env.OBSERVATIONS),store.ensure(storedServices)]);
      const services = await Promise.all(Object.keys(aiSources).map(ai));
      const probeOnly = Object.entries(probeOnlyCatalog).map(([id,{name,url}])=>({id,name,url,
        ...(probes.has(id) ? {probe:probes.get(id)} : {})}));
      const [clouds,incidents]=await Promise.all([Promise.all(Object.keys(adapters).map(cloud)),
        Promise.all(storedServices.map(id=>store.incidents(id)))]);
      const upstream=upstreamLinks({clouds,services:[
        ...storedServices.map((id,index)=>({id,incidents:incidents[index].incidents,probe:probes.get(id)})),
        ...probeOnly.map(({id,probe})=>({id,incidents:[],probe})),
      ]});
      return saved(Response.json({services,probeOnly,reach,upstream},{headers:{'Cache-Control':'public, max-age=30','X-Content-Type-Options':'nosniff'}}));
      }});
    }
    // Read once per data centre every 30 seconds: one D1 query for every provider's snapshot.
    async function cloudStatus() {
      return edgeCached(new Request(url.origin+'/api/status'),context,{ttl:30000,compute:async ()=>{
        const providers = await Promise.all(Object.keys(adapters).map(cloud));
        return Response.json({providers}, {
          headers: {'Cache-Control': 'public, max-age=45', 'X-Content-Type-Options': 'nosniff'},
        });
      }});
    }
  },
};

// The Durable Object class behind the multi-region probes (bound as VANTAGE in wrangler.jsonc).
export {VantageProbe} from './vantage.mjs';
