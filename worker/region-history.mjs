import {placedEvent,regionIds,regionalEvent} from '../public/region-history.js';
import {cloudIncidentPattern} from '../public/registry.js';
const day=86400000;
const retention=45*day;
const maxGap=45*60000;
const regions=new Set(['all',...regionIds]);

export function archiveTime(event) {
  return Math.max(...[event.endedAt,event.updatedAt,event.startedAt].map(value=>Date.parse(value) || 0));
}
export const matchesRegion=(event,region)=>region==='all' || regionalEvent(event,region);
// Archives every provider's current snapshot (worker/cloud-store.mjs) as of when it was fetched. Only current snapshots
// are archived: a stale one adds nothing new, and its age must not count as coverage.
export async function refreshRegionHistory(db,loadSources) {
  const sources=await loadSources();
  await Promise.all([...sources.values()].filter(source=>source.availability==='fresh').map(async source=>{
    try {
      await archiveVendor(db,source.id,source.incidents,Date.parse(source.fetchedAt));
    } catch (error) {
      console.warn('Regional archive source failed',source.id,error.message);
    }
  }));
  const cutoff=Date.now()-retention;
  await db.prepare('DELETE FROM status_history_events WHERE event_time<? AND sampled_at<?').bind(cutoff,cutoff).run();
}
export async function archiveVendor(db,vendor,events,sampledAt) {
  const retained=events.map(event=>({event,time:archiveTime(event)}))
    .filter(({event,time})=>event.active || time>=sampledAt-retention);
  const statements=[];
  for (let start=0;start<retained.length;start+=64) {
    const batch=JSON.stringify(retained.slice(start,start+64));
    statements.push(db.prepare(`INSERT INTO status_history_events(provider,event_id,sampled_at,event_time,active,payload)
      SELECT ?,json_extract(value,'$.event.id'),?,json_extract(value,'$.time'),
        json_extract(value,'$.event.active'),json_extract(value,'$.event')
      FROM json_each(?) WHERE true ON CONFLICT(provider,event_id) DO UPDATE SET
      sampled_at=excluded.sampled_at,event_time=excluded.event_time,active=excluded.active,payload=excluded.payload
      WHERE excluded.sampled_at >= status_history_events.sampled_at AND
      (excluded.active=1 OR status_history_events.payload<>excluded.payload)`)
      .bind(vendor,sampledAt,batch));
  }
  const update=db.prepare(`INSERT INTO status_history_sources(provider,coverage_start,sampled_at) VALUES (?,?,?)
    ON CONFLICT(provider) DO UPDATE SET coverage_start=CASE
      WHEN excluded.sampled_at-status_history_sources.sampled_at>? THEN excluded.coverage_start
      ELSE status_history_sources.coverage_start END, sampled_at=excluded.sampled_at
    WHERE excluded.sampled_at >= status_history_sources.sampled_at`).bind(vendor,sampledAt,sampledAt,maxGap);
  await db.batch([...statements,update]);
}
// The archive rows every region is filtered from. The query does not depend on the region, so the caller caches one
// copy per data centre (worker/index.mjs) instead of scanning the table once per region.
export async function regionArchive(db,now=Date.now()) {
  const [sources,events]=await db.batch([
    db.prepare('SELECT provider,coverage_start,sampled_at FROM status_history_sources'),
    db.prepare(`SELECT provider,sampled_at,payload FROM status_history_events
      WHERE event_time>=? OR (active=1 AND sampled_at>=?) ORDER BY event_time DESC`).bind(now-retention,now-retention),
  ]);
  return {sources:sources.results,events:events.results};
}
export async function regionHistoryResponse(request,db,{loadArchive=()=>regionArchive(db)}={}) {
  const params=new URL(request.url).searchParams;
  const region=params.get('region');
  const headers={'Cache-Control':'public, max-age=45','X-Content-Type-Options':'nosniff'};
  if (params.has('event')) {
    const id=params.get('event');
    const match=id.match(cloudIncidentPattern);
    if (!match) return Response.json({error:'Invalid event'},{status:400,headers});
    try {
      const row=await db.prepare('SELECT payload,sampled_at FROM status_history_events WHERE provider=? AND event_id=?').bind(match[1],id).first();
      if (!row) return Response.json({error:'Event not found'},{status:404,headers});
      return Response.json({event:{...placedEvent(JSON.parse(row.payload)),archivedSeenAt:row.sampled_at}},{headers});
    } catch {
      return Response.json({error:'History unavailable'},{status:503,headers});
    }
  }
  if (!regions.has(region)) return Response.json({error:'Invalid region'},{status:400,headers});
  try {
    const {sources,events}=await loadArchive();
    const read=new Map(sources.map(row=>[row.provider,{
      id:row.provider,coverageStart:row.coverage_start,sampledAt:row.sampled_at,events:[],
    }]));
    for (const row of events) {
      const event=placedEvent(JSON.parse(row.payload));
      const source=read.get(row.provider);
      if (!source || !matchesRegion(event,region)) continue;
      source.events.push({...event,archivedSeenAt:row.sampled_at});
    }
    return Response.json({region,providers:[...read.values()]},{headers});
  } catch {
    return Response.json({error:'History unavailable'},{status:503,headers});
  }
}
