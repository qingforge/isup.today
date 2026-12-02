import {aiSources} from './ai-status.mjs';
import {alertObservationSource} from './observations.mjs';
import {adapters} from './sources.mjs';
import {watchRegions,watchServices} from '../public/watch-targets.js';
import {matchesServiceIncident,serviceProfiles} from '../public/service-profiles.js';

const retention=14*86400000;
const orderList=items=>[...new Set(items || [])].sort();

function alertKeys(event) {
  const keys=(event.global ? Object.keys(watchRegions) : event.regions || []).map(region=>'region:'+region);
  if (event.provider) keys.push(event.provider);
  if (event.kind==='incident' && event.provider) keys.push('event:'+event.id);
  const officialAi=event.ai ? [event.ai] : Object.keys(aiSources).filter(id=>{
    const source=aiSources[id];
    return event.kind==='incident' && source.source===event.provider && source.forService?.([event]).length;
  });
  for (const id of officialAi) {
    keys.push('ai:'+id);
    for (const [service,[,provider]] of Object.entries(watchServices)) {
      if (provider===id && matchesServiceIncident(serviceProfiles[service],event)) keys.push('service:'+service);
    }
  }
  return keys;
}

async function summarize(event,observedAt) {
  const scope={
    regions:orderList(event.regions),locations:orderList(event.locations),
    global:Boolean(event.global),unspecified:Boolean(event.unspecified),
  };
  const services=orderList(event.services);
  const detail=JSON.stringify([
    event.updatedAt,event.endedAt,event.status,event.active,event.title,event.summary,
    scope,services,
  ]);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(detail));
  const revision=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  return {active:event.active,revision,seenAt:observedAt,scope:{...scope,services}};
}

async function differences(previous,events,sampledAt,observation) {
  const latest=new Map(Object.entries(previous || {}).filter(([,event])=>event.seenAt>=sampledAt-retention));
  const transitions=[];
  const summarized=await Promise.all(events.map(async event=>[event,await summarize(event,sampledAt)]));
  for (const [event,next] of summarized) {
    const old=latest.get(event.id);
    const reason=observation ? (!old && 'observe') :
      next.active ? (!old?.active ? 'new' : old.revision!==next.revision && 'change') :
      old?.active && 'resolved';
    if (previous && reason) {
      const payload=reason==='resolved' ? {...event,regions:orderList([...next.scope.regions,...old.scope.regions]),
        global:next.scope.global || old.scope.global,services:orderList([...next.scope.services,...(old.scope.services || [])])} : event;
      transitions.push({event:{...payload,alertKeys:alertKeys(payload)},revision:next.revision,reason});
    }
    latest.set(event.id,next);
  }
  return {snapshot:Object.fromEntries(latest),transitions};
}

export async function recordAlertSource(db,key,source,sampledAt) {
  if (source.availability!=='fresh') return false;
  const observation=key==='observe';
  const events=source.incidents.filter(event=>observation || event.kind==='incident' && (!event.dateOnly || !event.active));
  for (let attempt=0;attempt<3;attempt++) {
    const row=await db.prepare('SELECT sampled_at,snapshot FROM alert_sources WHERE source=?').bind(key).first();
    if (row && row.sampled_at>=sampledAt) return false;
    const {snapshot,transitions}=await differences(row?JSON.parse(row.snapshot):null,events,sampledAt,observation);
    const lastSample=row?.sampled_at ?? null;
    const statements=[];
    for (let offset=0;offset<transitions.length;offset+=30) {
      statements.push(db.prepare(`
        INSERT INTO alert_events(source,event_id,revision,reason,recorded_at,payload)
        SELECT ?,json_extract(j.value,'$.event.id'),json_extract(j.value,'$.revision'),
          json_extract(j.value,'$.reason'),?,json_extract(j.value,'$.event')
        FROM json_each(?) j
        WHERE (SELECT sampled_at FROM alert_sources WHERE source=?) IS ?
        ON CONFLICT(source,event_id,revision,reason) DO NOTHING
      `).bind(key,sampledAt,JSON.stringify(transitions.slice(offset,offset+30)),key,lastSample));
    }
    statements.push(db.prepare(`
      INSERT INTO alert_sources(source,sampled_at,snapshot)
      SELECT ?,?,? WHERE (SELECT sampled_at FROM alert_sources WHERE source=?) IS ?
      ON CONFLICT(source) DO UPDATE SET sampled_at=excluded.sampled_at,snapshot=excluded.snapshot
    `).bind(key,sampledAt,JSON.stringify(snapshot),key,lastSample));
    const results=await db.batch(statements);
    if (results.at(-1).meta.changes) return true;
  }
  throw Error('Alert source changed concurrently');
}

// clouds: compare the cloud providers and independent observations (the two-minute run).
// aiIds: the services whose incidents were read fresh in this run (the service refresh run).
// cloudIds narrows the cloud providers checked (the */2 cron passes the ones it just refreshed).
export async function recordAlertEvents(env,sampledAt,loadCloud,loadAiIncidents,{clouds=true,cloudIds=Object.keys(adapters),aiIds}={}) {
  const db=env.OBSERVATIONS;
  const sources=new Map();
  async function process(key,load) {
    try {
      const source=await load();
      sources.set(key,source);
      await recordAlertSource(db,key,source,sampledAt);
    } catch (error) {
      console.warn('Alert source check failed',key,error.message);
    }
  }
  if (clouds) await Promise.all(cloudIds.map(id=>process(id,()=>loadCloud(id))));
  const officialAi=aiIds ?? Object.keys(aiSources).filter(id=>!aiSources[id].source);
  await Promise.all(officialAi.map(id=>process('ai:'+id,()=>loadAiIncidents(id))));
  if (!clouds) return;
  // Clues are matched against every provider, including ones this run did not check.
  await process('observe',()=>alertObservationSource(env,id=>sources.get(id) ?? loadCloud(id)));
  await db.prepare('DELETE FROM alert_events WHERE recorded_at<?').bind(sampledAt-retention).run();
}
