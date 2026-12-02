// Independent reachability probes: the Worker itself requests a public endpoint of every service from Cloudflare's
// edge, every other minute (worker/index.mjs), and keeps the results in D1 (table service_probes).
//
// Any HTTP answer below 500 counts as reachable: these are unauthenticated requests, so 401/403/404 only mean "no
// credentials". A 5xx, a timeout or a network error is a failure. One failure makes a service "suspect"; two in a
// row make it "down". If more than half of a run fails at once, the problem is far more likely on our side, so that
// run is marked inconclusive and changes no service's failure count.
//
// A scheduled run executes in whichever Cloudflare data centre the platform picks, so every conclusion here is "from
// there". Responses from Cloudflare-fronted services name that data centre in their cf-ray header ("…-FRA"); each run
// records it, so the site can say where its probes came from (docs/global-design.zh-CN.md, P0-4).
import {probeTargets} from '../public/service-catalog.js';

const timeout = 8000;
const concurrency = 6;
const historyLength = 60;
const staleAfter = 15 * 60 * 1000;
const userAgent = 'isup.today/1.0 independent probe (+https://isup.today/about)';
const createTable = `CREATE TABLE IF NOT EXISTS service_probes (
  id TEXT PRIMARY KEY, checked_at INTEGER NOT NULL, ok INTEGER NOT NULL, status INTEGER, ms INTEGER, error TEXT,
  fails INTEGER NOT NULL DEFAULT 0, since INTEGER, history TEXT)`;
const parse = text=>{
  try { return JSON.parse(text) || []; } catch { return []; }
};

// The Cloudflare data centre (an IATA airport code) named by a response's cf-ray header, or null.
export const rayColo = response=>/^[0-9a-f]+-([A-Z]{3})$/.exec(response?.headers?.get('cf-ray') || '')?.[1] ?? null;
// The data centre most of a run's answers name, or null when none says.
export function runColo(results) {
  const counts = new Map();
  for (const {colo} of results) if (colo) counts.set(colo,(counts.get(colo) || 0) + 1);
  return [...counts].sort((a,b)=>b[1] - a[1])[0]?.[0] ?? null;
}

export async function probe(url,fetcher=fetch) {
  const started = Date.now();
  try {
    const response = await fetcher(url,{redirect:'manual',headers:{'User-Agent':userAgent,Accept:'*/*'},signal:AbortSignal.timeout(timeout)});
    const ms = Date.now() - started;
    try { await response.body?.cancel(); } catch { /* Nothing to release. */ }
    return {ok:response.status < 500,status:response.status,ms,colo:rayColo(response)};
  } catch (error) {
    return {ok:false,status:null,ms:Date.now() - started,error:error?.name === 'TimeoutError' ? 'timeout' : 'network'};
  }
}

// Workers allow six simultaneous outbound connections; running at most six keeps each latency honest.
async function pool(items,work) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({length:Math.min(concurrency,items.length)},async ()=>{
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]);
    }
  }));
  return results;
}

async function rows(db) {
  try {
    return (await db.prepare('SELECT id,checked_at,ok,status,ms,error,fails,since,history FROM service_probes').all()).results || [];
  } catch (error) {
    if (!/no such table/i.test(error?.message || '')) throw error;
    await db.prepare(createTable).run();
    return [];
  }
}

// Probes up to `budget` targets, least recently checked first. Subrequests: one read, `budget` fetches, one batch.
export async function runProbes(db,{budget=44,fetcher=fetch,targets=probeTargets,now=Date.now()}={}) {
  const previous = new Map((await rows(db)).map(row=>[row.id,row]));
  const ids = Object.keys(targets).sort((a,b)=>(previous.get(a)?.checked_at ?? 0) - (previous.get(b)?.checked_at ?? 0)).slice(0,budget);
  const results = await pool(ids,id=>probe(targets[id],fetcher));
  const failed = results.filter(result=>!result.ok).length;
  const inconclusive = ids.length >= 6 && failed * 2 > ids.length;
  const colo = runColo(results);
  const updated = new Map(previous);
  const statements = ids.map((id,index)=>{
    const result = results[index];
    const before = previous.get(id);
    const fails = result.ok ? 0 : inconclusive ? before?.fails ?? 0 : (before?.fails ?? 0) + 1;
    const since = result.ok ? null : fails && before?.fails ? before.since : fails ? now : null;
    const history = parse(before?.history);
    // [unix seconds, milliseconds, HTTP status or 0, and the run's data centre when known]
    if (!inconclusive) history.push([Math.round(now / 1000),result.ms,result.status ?? 0,...(colo ? [colo] : [])]);
    updated.set(id,{id,checked_at:now,ok:result.ok ? 1 : 0,status:result.status,ms:result.ms,error:result.error ?? null,fails,since,
      history:JSON.stringify(history.slice(-historyLength))});
    return db.prepare(`INSERT INTO service_probes(id,checked_at,ok,status,ms,error,fails,since,history) VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET checked_at=excluded.checked_at,ok=excluded.ok,status=excluded.status,ms=excluded.ms,
      error=excluded.error,fails=excluded.fails,since=excluded.since,history=excluded.history`)
      .bind(id,now,result.ok ? 1 : 0,result.status,result.ms,result.error ?? null,fails,since,JSON.stringify(history.slice(-historyLength)));
  });
  if (statements.length) await db.batch(statements);
  // Every target's row after this run, so alerting needs no second read.
  return {probed:ids.length,failed,inconclusive,colo,rows:[...updated.values()]};
}

export function probeSummary(row,now=Date.now()) {
  const history = parse(row.history);
  const ok = history.filter(([,,status])=>status > 0 && status < 500).length;
  const colo = history.findLast(entry=>entry[3])?.[3];
  const colos = new Set(history.map(entry=>entry[3]).filter(Boolean)).size;
  const state = now - row.checked_at > staleAfter ? 'stale' : row.fails >= 2 ? 'down' : row.fails === 1 ? 'suspect' : 'up';
  return {
    state,checkedAt:new Date(row.checked_at).toISOString(),ok:Boolean(row.ok),status:row.status,ms:row.ms,
    ...(row.error ? {error:row.error} : {}),fails:row.fails,...(row.since ? {since:new Date(row.since).toISOString()} : {}),
    samples:history.length,uptime:history.length ? ok / history.length : null,...(colo ? {colo,colos} : {}),
    ...(history.length ? {windowStart:new Date(history[0][0] * 1000).toISOString()} : {}),
  };
}

// One statement; a missing table or a D1 outage reads as "no probe data".
export async function readProbes(db,now=Date.now()) {
  try {
    const {results} = await db.prepare('SELECT id,checked_at,ok,status,ms,error,fails,since,history FROM service_probes').all();
    return new Map((results || []).filter(row=>Object.hasOwn(probeTargets,row.id)).map(row=>[row.id,probeSummary(row,now)]));
  } catch {
    return new Map();
  }
}
