// One cached snapshot of every catalogued service's official status and recent incidents.
//
// A Worker invocation may make only 50 subrequests, and Cache API reads and writes count towards that limit.
// Reading, fetching and writing each service separately would need well over a hundred, so the snapshot is read and
// written once per invocation, and each invocation refreshes at most `budget` services (two fetches each), oldest
// first. An every-minute cron (worker/index.mjs) and visitors share the work of keeping every service current.
import {aiSources} from './ai-status.mjs';

export const storedServices = Object.keys(aiSources).filter(id=>!aiSources[id].source);
const refreshAfter = 60 * 1000;
const freshFor = 10 * 60 * 1000;
const keepFor = 24 * 60 * 60 * 1000;
const retainSeconds = 24 * 60 * 60;
const time = value=>{
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export function availability(entry,now=Date.now()) {
  const age = now - time(entry?.fetchedAt);
  return entry?.fetchedAt && age < freshFor ? 'fresh' : entry?.fetchedAt && age < keepFor ? 'stale' : 'unavailable';
}

export function serviceStore(cache,origin,{budget=10,fetcher=fetch,sources=aiSources}={}) {
  const key = new Request(new URL('/api/service-cache/v2/all',origin));
  const running = new Map();
  const refreshed = new Set();
  let snapshot;
  let left = budget;
  let dirty = false;

  const load = ()=>snapshot ??= (async ()=>{
    try {
      const body = await (await cache?.match(key))?.json();
      if (body?.entries && typeof body.entries === 'object') return body.entries;
    } catch {
      // A cache outage leaves an empty snapshot; refreshes below still work.
    }
    return {};
  })();

  async function refresh(id,entries) {
    const spec = sources[id];
    const checkedAt = new Date().toISOString();
    try {
      const [status,incidents] = await Promise.all([spec.read(fetcher),spec.readIncidents(fetcher)]);
      entries[id] = {fetchedAt:checkedAt,checkedAt,status,incidents};
      refreshed.add(id);
    } catch (error) {
      console.warn('Official status source failed',id,error.message);
      entries[id] = {...entries[id],checkedAt};
    }
    dirty = true;
  }

  // Refreshes the oldest of `ids` that are due, within this invocation's budget, and returns the snapshot.
  async function ensure(ids) {
    const entries = await load();
    const now = Date.now();
    const due = ids.filter(id=>Object.hasOwn(sources,id) && !sources[id].source && !running.has(id) &&
      now - time(entries[id]?.checkedAt) >= refreshAfter)
      .sort((a,b)=>time(entries[a]?.checkedAt) - time(entries[b]?.checkedAt));
    for (const id of due.slice(0,Math.max(0,left))) running.set(id,refresh(id,entries));
    left -= Math.min(due.length,Math.max(0,left));
    await Promise.all(ids.map(id=>running.get(id)).filter(Boolean));
    return entries;
  }

  return {
    refreshed,
    ensure,
    async status(id) {
      const entry = (await ensure([id]))[id];
      const state = availability(entry);
      return {id,fetchedAt:entry?.fetchedAt || null,availability:state,
        ...(state === 'unavailable' ? {components:[]} : entry.status)};
    },
    async incidents(id) {
      const entry = (await ensure([id]))[id];
      const state = availability(entry);
      return {id,fetchedAt:entry?.fetchedAt || null,availability:state,incidents:state === 'unavailable' ? [] : entry.incidents || []};
    },
    async save() {
      if (!dirty || !cache) return;
      dirty = false;
      try {
        await cache.put(key,Response.json({entries:await load()},{headers:{'Cache-Control':'max-age='+retainSeconds}}));
      } catch {
        // The next invocation refreshes again.
      }
    },
  };
}
