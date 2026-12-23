// Probes from chosen places, inside the Workers Free limits: Durable Objects, each created near a location hint.
//
// Two users. The service probes (service-probes.mjs, /check) ask three of them every other minute, and their agreement
// decides whether a service is unreachable. And an experiment (/probe) asks one per location hint (western North
// America, Europe, Asia-Pacific…) for the same hosts as the regional reachability matrix (region-probes.mjs, which uses
// Globalping's probes on real ISP networks). Comparing the two answers:
//  1. Placement: does each hint land where asked? Every answer's cf-ray header names the data centre it came from.
//  2. Value: when Globalping finds a region failing, do the cloud-edge probes there agree (the service is down there)
//     or not (the problem is in local networks)?
// The experiment's results are kept in D1 (table vantage_probes, created when missing) and shown at /api/vantage.
// Nothing else reads them, so the experiment changes no status, card or alert.
//
// Cost per experiment run: the cron spends one D1 read, one call per location and one D1 batch (11 subrequests); each Durable
// Object request has its own budget for its 11 fetches. Twice an hour that is 432 Durable Object requests a day, far
// inside the Free plan's 100,000.
import {probeTargets,reachTargets} from '../public/service-catalog.js';
import {placeBatch,probe,probeAll,runColo} from './service-probes.mjs';

// Cloudflare's location hints, and the site region each stands for.
export const vantageHints = {wnam:'na',enam:'na',sam:'sa',weur:'eu',eeur:'eu',apac:'asia',oc:'oc',afr:'mea',me:'mea'};
const historyLength = 48;
const callTimeout = 25000;
// The last probe may start at this age and take 8 s more. Nine objects every other minute then stay near the Free plan's
// 13,000 GB-s a day (128 MB each) even when every run is this slow; a normal run takes a few seconds.
const checkDeadline = 10000;
const createTable = `CREATE TABLE IF NOT EXISTS vantage_probes (
  id TEXT PRIMARY KEY, checked_at INTEGER NOT NULL, colo TEXT, results TEXT, history TEXT)`;
const parse = (text,fallback)=>{
  try { return JSON.parse(text) ?? fallback; } catch { return fallback; }
};
export const vantageUrls = (targets=reachTargets)=>Object.fromEntries(Object.entries(targets).map(([id,{host,path}])=>[id,'https://' + host + path]));

// The Durable Object: probes the hosts it is sent, from wherever it was placed. It keeps no state of its own.
export class VantageProbe {
  async fetch(request) {
    const urls = await request.json().catch(()=>null);
    if (new URL(request.url).pathname === '/check') {
      // Service ids only, so this never becomes a general-purpose fetcher either.
      const ids = Array.isArray(urls?.ids) ? urls.ids.filter(id=>Object.hasOwn(probeTargets,id)).slice(0,placeBatch) : [];
      return Response.json({results:await probeAll(ids,probeTargets,fetch,Date.now() + checkDeadline)});
    }
    if (!urls || typeof urls !== 'object') return Response.json({error:'bad request'},{status:400});
    // Only the catalogued hosts: the object never becomes a general-purpose fetcher.
    const allowed = new Set(Object.values(vantageUrls()));
    const entries = Object.entries(urls).filter(([,url])=>allowed.has(url));
    const results = [];
    for (let index = 0;index < entries.length;index += 6) {
      results.push(...await Promise.all(entries.slice(index,index + 6).map(async ([id,url])=>({id,...await probe(url)}))));
    }
    return Response.json({colo:runColo(results),results});
  }
}

async function rows(db) {
  try {
    return (await db.prepare('SELECT id,checked_at,colo,results,history FROM vantage_probes').all()).results || [];
  } catch (error) {
    if (!/no such table/i.test(error?.message || '')) throw error;
    await db.prepare(createTable).run();
    return [];
  }
}

// One run: every location probes every host. A location that does not answer keeps its previous row.
export async function runVantageProbes(env,{now=Date.now(),hints=Object.keys(vantageHints),targets=reachTargets}={}) {
  const namespace = env.VANTAGE, db = env.OBSERVATIONS;
  if (!namespace || !db) return {measured:0};
  const previous = new Map((await rows(db)).map(row=>[row.id,row]));
  const body = JSON.stringify(vantageUrls(targets));
  const answers = await Promise.all(hints.map(async hint=>{
    try {
      // A location hint applies only when the object is first created; it never moves afterwards. To place one
      // again, give it a new name.
      const stub = namespace.get(namespace.idFromName('vantage-' + hint),{locationHint:hint});
      const response = await stub.fetch('https://vantage.internal/probe',{method:'POST',body,signal:AbortSignal.timeout(callTimeout)});
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  }));
  const statements = [];
  hints.forEach((hint,index)=>{
    const answer = answers[index];
    if (!answer) return;
    const results = answer.results.map(({id,ok,status,ms,error,colo})=>({id,ok,status:status ?? null,ms,...(error ? {error} : {}),...(colo ? {colo} : {})}));
    const history = parse(previous.get(hint)?.history,[]);
    // [unix seconds, data centre, reachable hosts, hosts probed]
    history.push([Math.round(now / 1000),answer.colo,results.filter(result=>result.ok).length,results.length]);
    statements.push(db.prepare(`INSERT INTO vantage_probes(id,checked_at,colo,results,history) VALUES (?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET checked_at=excluded.checked_at,colo=excluded.colo,results=excluded.results,history=excluded.history`)
      .bind(hint,now,answer.colo,JSON.stringify(results),JSON.stringify(history.slice(-historyLength))));
  });
  if (statements.length) await db.batch(statements);
  return {measured:statements.length,failed:hints.length - statements.length};
}

// The share of probed hosts that answered over a location's kept runs, or null before any.
function share(history) {
  const probed = history.reduce((sum,entry)=>sum + entry[3],0);
  return probed ? history.reduce((sum,entry)=>sum + entry[2],0) / probed : null;
}

// /api/vantage: per location, where it actually ran (and whether that moved), and what each host answered.
export async function vantageResponse(db) {
  let results = [];
  try {
    ({results} = await db.prepare('SELECT id,checked_at,colo,results,history FROM vantage_probes').all());
  } catch { /* No runs yet. */ }
  const locations = Object.keys(vantageHints).map(hint=>{
    const row = (results || []).find(entry=>entry.id === hint);
    if (!row) return {hint,region:vantageHints[hint],runs:0};
    const history = parse(row.history,[]);
    const colos = {};
    for (const [,colo] of history) if (colo) colos[colo] = (colos[colo] || 0) + 1;
    return {hint,region:vantageHints[hint],checkedAt:new Date(row.checked_at).toISOString(),colo:row.colo,colos,runs:history.length,
      reachable:share(history),
      hosts:parse(row.results,[]).map(result=>({...result,host:reachTargets[result.id]?.host}))};
  });
  return Response.json({experiment:true,locations},{headers:{'Cache-Control':'public, max-age=60','X-Content-Type-Options':'nosniff'}});
}
