// Reachability from mainland China: every 30 minutes (worker/index.mjs) Globalping's probes in China request the
// hosts in chinaTargets, and the results go to D1 (table china_probes).
//
// A probe counts a host as reachable when the HTTPS request finished with a status below 500; a reset, timeout or
// TLS failure is the usual sign of blocking. Each target uses three probes in China, so a run costs 33 Globalping
// credits of the 250 an anonymous caller gets per hour (OBSERVE_TOKEN raises that). Subrequests: one D1 read, one
// POST per target, at most two polls per target and one batch.
import {chinaTargets} from '../public/service-catalog.js';

const api = 'https://api.globalping.io/v1/measurements';
const probesPerTarget = 3;
const historyLength = 48;
const staleAfter = 75 * 60 * 1000;
const createTable = `CREATE TABLE IF NOT EXISTS china_probes (
  id TEXT PRIMARY KEY, checked_at INTEGER NOT NULL, results TEXT NOT NULL, history TEXT)`;
const measurementId = /^[a-zA-Z0-9_-]{10,80}$/;
const text = (value,limit=80)=>typeof value === 'string' ? value.replace(/\s+/g,' ').trim().slice(0,limit) : '';
const parse = value=>{
  try { return JSON.parse(value) || []; } catch { return []; }
};
const sleep = ms=>new Promise(resolve=>setTimeout(resolve,ms));

// One probe's outcome, keeping only what the page shows: where it ran and whether the host answered.
export function probeOutcome(entry) {
  const {probe = {},result = {}} = entry || {};
  const status = Number.isInteger(result.statusCode) ? result.statusCode : null;
  const ok = result.status === 'finished' && status !== null && status < 500;
  return {
    city:text(probe.city,40),network:text(probe.network,60),asn:Number.isInteger(probe.asn) ? probe.asn : null,ok,status,
    ms:Number.isFinite(result.timings?.total) ? Math.round(result.timings.total) : null,
    ...(ok ? {} : {error:text(result.rawOutput) || (result.status === 'failed' ? 'failed' : 'no answer')}),
  };
}

async function rows(db) {
  try {
    return (await db.prepare('SELECT id,checked_at,results,history FROM china_probes').all()).results || [];
  } catch (error) {
    if (!/no such table/i.test(error?.message || '')) throw error;
    await db.prepare(createTable).run();
    return [];
  }
}

export async function runChinaProbes(db,{fetcher=fetch,token,now=Date.now(),targets=chinaTargets,wait=sleep}={}) {
  const headers = {Accept:'application/json','Content-Type':'application/json','User-Agent':'isup.today China reachability',
    ...(token ? {Authorization:'Bearer ' + token} : {})};
  const previous = new Map((await rows(db)).map(row=>[row.id,row]));
  const ids = Object.keys(targets);
  const started = await Promise.all(ids.map(async id=>{
    const {host,path} = targets[id];
    try {
      const response = await fetcher(api,{method:'POST',headers,signal:AbortSignal.timeout(10000),body:JSON.stringify({
        type:'http',target:host,locations:[{country:'CN',limit:probesPerTarget}],
        measurementOptions:{protocol:'HTTPS',request:{method:'HEAD',path}},
      })});
      if (!response.ok) return {error:response.status === 429 ? 'quota' : 'unavailable'};
      const {id:measurement} = await response.json();
      return measurementId.test(measurement || '') ? {measurement} : {error:'unavailable'};
    } catch {
      return {error:'unavailable'};
    }
  }));
  if (started.every(start=>start.error)) return {measured:0,quota:started.some(start=>start.error === 'quota')};
  const outcomes = new Map();
  for (let attempt = 0; attempt < 2 && outcomes.size < started.filter(start=>start.measurement).length; attempt++) {
    await wait(attempt ? 6000 : 9000);
    await Promise.all(ids.map(async (id,index)=>{
      const {measurement} = started[index];
      if (!measurement || outcomes.has(id)) return;
      try {
        const response = await fetcher(api + '/' + measurement,{headers,signal:AbortSignal.timeout(10000)});
        if (!response.ok) return;
        const body = await response.json();
        if (body.id !== measurement || !Array.isArray(body.results)) return;
        if (body.status === 'finished' || attempt === 1) outcomes.set(id,body.results.map(probeOutcome).filter(result=>result.city || result.network));
      } catch { /* Try again on the next poll. */ }
    }));
  }
  const updated = new Map(previous);
  const statements = [...outcomes].filter(([,results])=>results.length).map(([id,results])=>{
    const history = parse(previous.get(id)?.history);
    history.push([Math.round(now / 1000),results.filter(result=>result.ok).length,results.length]);
    updated.set(id,{id,checked_at:now,results:JSON.stringify(results),history:JSON.stringify(history.slice(-historyLength))});
    return db.prepare(`INSERT INTO china_probes(id,checked_at,results,history) VALUES (?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET checked_at=excluded.checked_at,results=excluded.results,history=excluded.history`)
      .bind(id,now,JSON.stringify(results),JSON.stringify(history.slice(-historyLength)));
  });
  if (statements.length) await db.batch(statements);
  return {measured:statements.length,rows:[...updated.values()]};
}

export function chinaSummary(id,row,now=Date.now()) {
  const results = parse(row.results);
  const history = parse(row.history);
  const reachable = results.filter(result=>result.ok).length;
  const total = results.length;
  const sampled = history.reduce((sum,[,,count])=>sum + count,0);
  const timed = results.filter(result=>result.ok && Number.isFinite(result.ms));
  return {
    id,...chinaTargets[id],checkedAt:new Date(row.checked_at).toISOString(),
    state:now - row.checked_at > staleAfter ? 'stale' : !total ? 'unknown' : reachable === total ? 'reachable' : reachable ? 'partial' : 'blocked',
    reachable,total,results,
    ...(timed.length ? {ms:Math.round(timed.reduce((sum,result)=>sum + result.ms,0) / timed.length)} : {}),
    ...(sampled ? {rate:history.reduce((sum,[,ok])=>sum + ok,0) / sampled,runs:history.length} : {}),
  };
}

// One statement; a missing table or a D1 outage reads as "not measured yet".
export async function readChina(db,now=Date.now()) {
  try {
    const {results} = await db.prepare('SELECT id,checked_at,results,history FROM china_probes').all();
    return (results || []).filter(row=>Object.hasOwn(chinaTargets,row.id)).map(row=>chinaSummary(row.id,row,now))
      .sort((a,b)=>Object.keys(chinaTargets).indexOf(a.id) - Object.keys(chinaTargets).indexOf(b.id));
  } catch {
    return [];
  }
}
