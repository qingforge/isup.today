// Official cloud status, fetched by a cron and read by visitors.
//
// Visitors used to fetch every provider's feed themselves (through a per-data-centre cache). With a dozen providers
// that no longer fits one Workers Free invocation (50 subrequests), so a scheduled run refreshes the feeds in rotation
// and keeps each provider's last good result in D1 (table cloud_sources, created when missing). Requests, alerts and
// the regional archive read those rows: one D1 query for every provider, from anywhere in the world.
//
// Each run refreshes the providers it has gone longest without trying, until its subrequest budget (each adapter's
// declared cost in worker/sources.mjs) or its provider cap is spent. The cap also keeps each run's parsing inside the
// cron CPU limit. With the */2 cron, every provider is refreshed every two to four minutes.
import {adapterCosts,adapters} from './sources.mjs';

// A snapshot younger than this is current; older ones are shown as stale until keepFor, then as unavailable.
export const freshFor = 10 * 60 * 1000;
export const keepFor = 24 * 60 * 60 * 1000;
const createTable = `CREATE TABLE IF NOT EXISTS cloud_sources (
  id TEXT PRIMARY KEY, fetched_at INTEGER, attempted_at INTEGER NOT NULL, payload TEXT, error TEXT)`;

// Active incidents first, then the 30 most recent others.
export function cloudPayload(events) {
  const sorted = events.sort((a,b)=>Number(b.active) - Number(a.active) || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  return {incidents:[...sorted.filter(event=>event.active),...sorted.filter(event=>!event.active).slice(0,30)]};
}

async function rows(db) {
  try {
    return (await db.prepare('SELECT id,fetched_at,attempted_at,payload,error FROM cloud_sources').all()).results || [];
  } catch (error) {
    if (!/no such table/i.test(error?.message || '')) throw error;
    await db.prepare(createTable).run();
    return [];
  }
}

// A stored row as the source object the site has always used: {id, fetchedAt, availability, incidents}.
export function sourceFromRow(row,now=Date.now()) {
  const age = now - row.fetched_at;
  if (!row.payload || !Number.isFinite(age) || age > keepFor) return {id:row.id,fetchedAt:null,availability:'unavailable',incidents:[]};
  let payload;
  try { payload = JSON.parse(row.payload); } catch { return {id:row.id,fetchedAt:null,availability:'unavailable',incidents:[]}; }
  return {id:row.id,fetchedAt:new Date(row.fetched_at).toISOString(),availability:age <= freshFor ? 'fresh' : 'stale',...payload};
}

// Every stored provider, as a Map of source objects. A missing table or a D1 outage reads as "nothing stored".
export async function readCloudSources(db,now=Date.now()) {
  if (!db) return new Map();
  try {
    const {results} = await db.prepare('SELECT id,fetched_at,attempted_at,payload,error FROM cloud_sources').all();
    return new Map((results || []).filter(row=>Object.hasOwn(adapters,row.id)).map(row=>[row.id,sourceFromRow(row,now)]));
  } catch {
    return new Map();
  }
}

// For /api/health: when each provider was last fetched and tried, and why its last try failed, if it did. Read without
// the payloads.
export async function cloudSourceHealth(db,now=Date.now()) {
  try {
    const {results} = await db.prepare('SELECT id,fetched_at,attempted_at,error FROM cloud_sources').all();
    return Object.keys(adapters).map(id=>{
      const row = (results || []).find(entry=>entry.id===id);
      if (!row) return {id,state:'waiting'};
      // A provider never fetched has no fetched_at (and now - null would read as a recent fetch).
      const age = row.fetched_at ? now - row.fetched_at : Infinity;
      const state = age > keepFor ? 'unavailable' : age <= freshFor ? 'fresh' : 'stale';
      return {id,state,...(row.fetched_at ? {fetchedAt:new Date(row.fetched_at).toISOString()} : {}),
        attemptedAt:new Date(row.attempted_at).toISOString(),...(row.error ? {error:row.error} : {})};
    });
  } catch {
    return null;
  }
}

// One scheduled refresh. Returns the refreshed sources, so the caller can record alerts without reading them back.
export async function refreshCloudSources(db,{now=Date.now(),budget=44,maxProviders=7,fetcher=fetch,ids=Object.keys(adapters)}={}) {
  const previous = new Map((await rows(db)).map(row=>[row.id,row]));
  // One subrequest is the read above, one the batch below.
  let spend = 2;
  const picked = [];
  for (const id of [...ids].sort((a,b)=>(previous.get(a)?.attempted_at ?? 0) - (previous.get(b)?.attempted_at ?? 0))) {
    if (picked.length >= maxProviders) break;
    if (spend + adapterCosts[id] > budget) continue;
    spend += adapterCosts[id];
    picked.push(id);
  }
  const outcomes = await Promise.all(picked.map(async id=>{
    try {
      return {id,payload:cloudPayload(await adapters[id](fetcher))};
    } catch (error) {
      console.warn('Official status source failed',id,error?.message);
      return {id,error:String(error?.message || error).slice(0,200)};
    }
  }));
  const statements = outcomes.map(({id,payload,error})=>payload ?
    db.prepare(`INSERT INTO cloud_sources(id,fetched_at,attempted_at,payload,error) VALUES (?,?,?,?,NULL)
      ON CONFLICT(id) DO UPDATE SET fetched_at=excluded.fetched_at,attempted_at=excluded.attempted_at,payload=excluded.payload,error=NULL`)
      .bind(id,now,now,JSON.stringify(payload)) :
    db.prepare(`INSERT INTO cloud_sources(id,fetched_at,attempted_at,payload,error) VALUES (?,NULL,?,NULL,?)
      ON CONFLICT(id) DO UPDATE SET attempted_at=excluded.attempted_at,error=excluded.error`).bind(id,now,error));
  if (statements.length) await db.batch(statements);
  const sources = new Map(outcomes.filter(outcome=>outcome.payload).map(({id,payload})=>
    [id,{id,fetchedAt:new Date(now).toISOString(),availability:'fresh',...payload}]));
  // For worker/reliability.mjs: what was just read, and whether the provider had ever been read before.
  const log = [...sources].map(([id,{incidents}])=>({service:id,incidents,baseline:!previous.get(id)?.fetched_at}));
  return {log,refreshed:[...sources.keys()],failed:outcomes.filter(outcome=>outcome.error).map(outcome=>outcome.id),sources,spent:spend};
}
