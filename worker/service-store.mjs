// Latest official status and recent incidents of every catalogued service, kept in D1 (table service_status).
//
// D1 is shared by every data centre, unlike the Cache API, so what the every-minute refresh cron reads is what every
// visitor sees. A Worker invocation may make only 50 subrequests, and D1 statements count towards that limit, so the
// table is read with one statement and written with one batch per invocation, and each invocation refreshes at most
// `budget` services (two fetches each), oldest first. The cron refreshes anything older than a minute; visitors only
// refresh what the cron has left older than five minutes, as a fallback.
import {aiSources} from './ai-status.mjs';

export const storedServices = Object.keys(aiSources).filter(id=>!aiSources[id].source);
const freshFor = 10 * 60 * 1000;
const keepFor = 24 * 60 * 60 * 1000;
const createTable = `CREATE TABLE IF NOT EXISTS service_status (
  id TEXT PRIMARY KEY, fetched_at INTEGER, checked_at INTEGER NOT NULL, status TEXT, incidents TEXT)`;
const iso = time=>Number.isFinite(time) ? new Date(time).toISOString() : null;
const parse = text=>{
  try { return text ? JSON.parse(text) : undefined; } catch { return undefined; }
};
const missingTable = error=>/no such table/i.test(error?.message || '');

export function availability(entry,now=Date.now()) {
  const age = now - (entry?.fetchedAt ?? -Infinity);
  return age < freshFor ? 'fresh' : age < keepFor ? 'stale' : 'unavailable';
}

export function serviceStore(db,{budget=10,refreshAfter=5 * 60 * 1000,fetcher=fetch,sources=aiSources}={}) {
  const running = new Map();
  const refreshed = new Set();
  // For worker/reliability.mjs: what this invocation read, and whether the service had ever been read before.
  const log = [];
  const changed = new Set();
  let snapshot;
  let incidentRows;
  let left = budget;

  const load = ()=>snapshot ??= (async ()=>{
    const entries = {};
    if (!db) return entries;
    try {
      const {results} = await db.prepare('SELECT id,fetched_at,checked_at,status FROM service_status').all();
      for (const row of results || []) {
        entries[row.id] = {fetchedAt:row.fetched_at ?? undefined,checkedAt:row.checked_at,status:parse(row.status)};
      }
    } catch (error) {
      if (missingTable(error)) await db.prepare(createTable).run().catch(()=>{});
      else console.warn('Service status read failed',error.message);
    }
    return entries;
  })();

  async function refresh(id,entries) {
    const spec = sources[id];
    const checkedAt = Date.now();
    try {
      const {status,incidents} = spec.readAll ? await spec.readAll(fetcher) :
        await Promise.all([spec.read(fetcher),spec.readIncidents(fetcher)]).then(([read,events])=>({status:read,incidents:events}));
      log.push({service:id,incidents,baseline:!entries[id]?.fetchedAt});
      entries[id] = {fetchedAt:checkedAt,checkedAt,status,incidents};
      refreshed.add(id);
    } catch (error) {
      console.warn('Official status source failed',id,error.message);
      entries[id] = {...entries[id],checkedAt};
    }
    changed.add(id);
  }

  // Refreshes the oldest of `ids` that are due, within this invocation's budget, and returns the entries.
  async function ensure(ids) {
    const entries = await load();
    const now = Date.now();
    const due = ids.filter(id=>Object.hasOwn(sources,id) && !sources[id].source && !running.has(id) &&
      now - (entries[id]?.checkedAt ?? 0) >= refreshAfter)
      .sort((a,b)=>(entries[a]?.checkedAt ?? 0) - (entries[b]?.checkedAt ?? 0));
    const start = due.slice(0,Math.max(0,left));
    left -= start.length;
    for (const id of start) running.set(id,refresh(id,entries));
    await Promise.all(ids.map(id=>running.get(id)).filter(Boolean));
    return entries;
  }

  // Incidents are only read when a caller needs them (feeds, alerts), in one statement for all services.
  async function incidentsOf(id,entry) {
    if (entry.incidents) return entry.incidents;
    incidentRows ??= db ? db.prepare('SELECT id,incidents FROM service_status').all()
      .then(({results})=>new Map((results || []).map(row=>[row.id,parse(row.incidents)])))
      .catch(()=>new Map()) : Promise.resolve(new Map());
    return (await incidentRows).get(id) || [];
  }

  return {
    refreshed,
    log,
    ensure,
    async status(id) {
      const entry = (await ensure([id]))[id];
      const state = availability(entry);
      return {id,fetchedAt:iso(entry?.fetchedAt),availability:state,
        ...(state === 'unavailable' || !entry.status ? {components:[]} : entry.status)};
    },
    async incidents(id) {
      const entry = (await ensure([id]))[id];
      const state = availability(entry);
      return {id,fetchedAt:iso(entry?.fetchedAt),availability:state,incidents:state === 'unavailable' ? [] : await incidentsOf(id,entry)};
    },
    async save() {
      if (!db || !changed.size) return;
      const entries = await load();
      const statements = [...changed].map(id=>{
        const entry = entries[id];
        return refreshed.has(id) ?
          db.prepare(`INSERT INTO service_status(id,fetched_at,checked_at,status,incidents) VALUES (?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET fetched_at=excluded.fetched_at,checked_at=excluded.checked_at,
            status=excluded.status,incidents=excluded.incidents`)
            .bind(id,entry.fetchedAt,entry.checkedAt,JSON.stringify(entry.status),JSON.stringify(entry.incidents)) :
          db.prepare(`INSERT INTO service_status(id,checked_at) VALUES (?,?)
            ON CONFLICT(id) DO UPDATE SET checked_at=excluded.checked_at`).bind(id,entry.checkedAt);
      });
      changed.clear();
      try {
        await db.batch(statements);
      } catch (error) {
        // The next invocation refreshes again.
        console.warn('Service status write failed',error.message);
      }
    },
  };
}
