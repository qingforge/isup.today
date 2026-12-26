// Reachability from every region: Globalping probes in each of the site's regions, plus mainland China, request the
// hosts in reachTargets (worker/index.mjs schedules it), and the results go to D1 (table region_probes).
//
// A probe counts a host as reachable when its HTTPS request finished with a status below 500 and a certificate that
// verifies; resets, timeouts and TLS failures are the usual signs of an outage or of filtering on that network, and
// another site's certificate is what a falsified DNS answer looks like. A host is unreachable from a region
// when none of that region's probes reached it. Each measurement asks for two probes per region, 14 in all, so a run
// over 11 hosts costs 154 Globalping credits: hourly within the 250 an anonymous caller gets per hour, every 30
// minutes with OBSERVE_TOKEN. Subrequests: one D1 read, one POST per host, at most two polls per host, one batch.
import {reachRegions,reachTargets} from '../public/service-catalog.js';
import {certificateError} from '../public/certificate.js';

const api = 'https://api.globalping.io/v1/measurements';
const historyLength = 48;
const staleAfter = 150 * 60 * 1000;
const createTable = `CREATE TABLE IF NOT EXISTS region_probes (
  id TEXT PRIMARY KEY, checked_at INTEGER NOT NULL, results TEXT NOT NULL, history TEXT)`;
// Where each region's probes come from. Middle East & Africa takes one probe from Western Asia and one from Africa;
// Asia uses Japan and Singapore, so it never draws a probe from mainland China, which has its own column.
export const regionLocations = [
  {continent:'NA',limit:2},{continent:'SA',limit:2},{continent:'EU',limit:2},
  {region:'Western Asia',limit:1},{continent:'AF',limit:1},
  {country:'JP',limit:1},{country:'SG',limit:1},
  {continent:'OC',limit:2},{country:'CN',limit:2},
];
const measurementId = /^[a-zA-Z0-9_-]{10,80}$/;
const text = (value,limit=80)=>typeof value === 'string' ? value.replace(/\s+/g,' ').trim().slice(0,limit) : '';
const parse = (value,fallback)=>{
  try { return JSON.parse(value) ?? fallback; } catch { return fallback; }
};
const sleep = ms=>new Promise(resolve=>setTimeout(resolve,ms));

// The region a probe reports from: by country first (mainland China), then sub-region, then continent.
export function probeRegion(probe = {}) {
  if (probe.country === 'CN') return 'cn';
  if (probe.region === 'Western Asia' || probe.continent === 'AF') return 'mea';
  return {NA:'na',SA:'sa',EU:'eu',AS:'asia',OC:'oc'}[probe.continent] || null;
}

// One probe's outcome, keeping only what the page shows: where it ran and whether the host answered.
export function probeOutcome(entry) {
  const {probe = {},result = {}} = entry || {};
  const status = Number.isInteger(result.statusCode) ? result.statusCode : null;
  const certificate = certificateError(result.tls);
  const ok = result.status === 'finished' && status !== null && status < 500 && !certificate;
  return {
    region:probeRegion(probe),city:text(probe.city,40),country:text(probe.country,2),network:text(probe.network,60),ok,status,
    ms:Number.isFinite(result.timings?.total) ? Math.round(result.timings.total) : null,
    ...(certificate ? {certificate} : {}),
    // An answer's raw output is its own headers, not a reason.
    ...(ok || status !== null ? {} : {error:text(result.rawOutput) || (result.status === 'failed' ? 'failed' : 'no answer')}),
  };
}

async function rows(db) {
  try {
    return (await db.prepare('SELECT id,checked_at,results,history FROM region_probes').all()).results || [];
  } catch (error) {
    if (!/no such table/i.test(error?.message || '')) throw error;
    await db.prepare(createTable).run();
    return [];
  }
}

export async function runRegionProbes(db,{fetcher=fetch,token,now=Date.now(),targets=reachTargets,wait=sleep}={}) {
  const headers = {Accept:'application/json','Content-Type':'application/json','User-Agent':'isup.today regional reachability',
    ...(token ? {Authorization:'Bearer ' + token} : {})};
  const previous = new Map((await rows(db)).map(row=>[row.id,row]));
  const ids = Object.keys(targets);
  const started = await Promise.all(ids.map(async id=>{
    const {host,path} = targets[id];
    try {
      const response = await fetcher(api,{method:'POST',headers,signal:AbortSignal.timeout(10000),body:JSON.stringify({
        type:'http',target:host,locations:regionLocations,measurementOptions:{protocol:'HTTPS',request:{method:'HEAD',path}},
      })});
      if (!response.ok) return {error:response.status === 429 ? 'quota' : 'unavailable'};
      const {id:measurement} = await response.json();
      return measurementId.test(measurement || '') ? {measurement} : {error:'unavailable'};
    } catch {
      return {error:'unavailable'};
    }
  }));
  if (started.every(start=>start.error)) return {measured:0,quota:started.some(start=>start.error === 'quota'),rows:[]};
  // Filtered networks answer only when the probe gives up, so the second poll waits for the slow ones.
  const outcomes = new Map();
  for (let attempt = 0; attempt < 2 && outcomes.size < started.filter(start=>start.measurement).length; attempt++) {
    await wait(attempt ? 10000 : 14000);
    await Promise.all(ids.map(async (id,index)=>{
      const {measurement} = started[index];
      if (!measurement || outcomes.has(id)) return;
      try {
        const response = await fetcher(api + '/' + measurement,{headers,signal:AbortSignal.timeout(10000)});
        if (!response.ok) return;
        const body = await response.json();
        if (body.id !== measurement || !Array.isArray(body.results)) return;
        if (body.status === 'finished' || attempt === 1) {
          outcomes.set(id,body.results.filter(entry=>entry?.result?.status !== 'in-progress').map(probeOutcome).filter(result=>result.region));
        }
      } catch { /* Try again on the next poll. */ }
    }));
  }
  const updated = new Map(previous);
  const statements = [...outcomes].filter(([,results])=>results.length).map(([id,results])=>{
    // History per region: [unix seconds, probes that reached the host, probes that answered].
    const stored = parse(previous.get(id)?.history,{});
    const history = Array.isArray(stored) ? {} : stored;
    for (const region of reachRegions) {
      const mine = results.filter(result=>result.region === region);
      if (!mine.length) continue;
      history[region] = [...(history[region] || []),[Math.round(now / 1000),mine.filter(result=>result.ok).length,mine.length]]
        .slice(-historyLength);
    }
    updated.set(id,{id,checked_at:now,results:JSON.stringify(results),history:JSON.stringify(history)});
    return db.prepare(`INSERT INTO region_probes(id,checked_at,results,history) VALUES (?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET checked_at=excluded.checked_at,results=excluded.results,history=excluded.history`)
      .bind(id,now,JSON.stringify(results),JSON.stringify(history));
  });
  if (statements.length) await db.batch(statements);
  return {measured:statements.length,rows:[...updated.values()]};
}

export function regionState(results) {
  const reachable = results.filter(result=>result.ok).length;
  const total = results.length;
  return !total ? 'unknown' : reachable === total ? 'reachable' : reachable ? 'partial' : 'blocked';
}

export function reachSummary(id,row,now=Date.now()) {
  const results = parse(row.results,[]);
  const history = parse(row.history,{});
  const stale = now - row.checked_at > staleAfter;
  const regions = {};
  for (const region of reachRegions) {
    const mine = results.filter(result=>result.region === region);
    const runs = Array.isArray(history[region]) ? history[region] : [];
    const sampled = runs.reduce((sum,[,,count])=>sum + count,0);
    const timed = mine.filter(result=>result.ok && Number.isFinite(result.ms));
    const answered = mine.filter(result=>result.ok);
    regions[region] = {
      state:stale ? 'stale' : regionState(mine),reachable:answered.length,total:mine.length,results:mine,
      ...(timed.length ? {ms:Math.round(timed.reduce((sum,result)=>sum + result.ms,0) / timed.length)} : {}),
      // Reachable on the network but refused: worth saying, since the service is not usable there either.
      ...(answered.length && answered.every(result=>result.status === 403) ? {forbidden:true} : {}),
      ...(sampled ? {rate:runs.reduce((sum,[,ok])=>sum + ok,0) / sampled,runs:runs.length} : {}),
    };
  }
  return {id,...reachTargets[id],checkedAt:new Date(row.checked_at).toISOString(),regions};
}

// One statement; a missing table or a D1 outage reads as "not measured yet".
export async function readReach(db,now=Date.now()) {
  try {
    const {results} = await db.prepare('SELECT id,checked_at,results,history FROM region_probes').all();
    const order = Object.keys(reachTargets);
    return (results || []).filter(row=>Object.hasOwn(reachTargets,row.id)).map(row=>reachSummary(row.id,row,now))
      .sort((a,b)=>order.indexOf(a.id) - order.indexOf(b.id));
  } catch {
    return [];
  }
}
