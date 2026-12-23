// Independent reachability probes: every other minute (worker/index.mjs) each catalogued service's public endpoint is
// requested from three continents at once, by Durable Objects placed there (worker/vantage.mjs), and the outcome goes to
// D1 (table probe_state, one row, so a run costs one row written however many services there are).
//
// Any HTTP answer below 500 counts as reachable: these are unauthenticated requests, so 401/403/404 only mean "no
// credentials". A 5xx, a timeout or a network error is a failure. What a run concludes about a service:
// - most places failed: the run is bad. One bad run makes it "suspect", two in a row "down";
// - fewer failed: the service answers, and if some place fails twice in a row it is "partial" (from there only);
// - it has never once answered: "unverified". The endpoint may simply refuse this site, so no outage is claimed.
// A place where more than half of the services fail at once has a problem of its own and is left out of that run.
//
// Without the Durable Object binding, or when none of the objects answers, the Worker probes from wherever Cloudflare
// runs it, as many services per run as its subrequest budget allows. The rules are the same with one place.
import {probeDepth,probeTargets} from '../public/service-catalog.js';

const timeout = 8000;
const concurrency = 6;
const historyLength = 60;
const staleAfter = 15 * 60 * 1000;
const userAgent = 'isup.today/1.0 independent probe (+https://isup.today/about)';
// The three places, each a Cloudflare location hint. Where a probe really ran is read from its answers (cf-ray).
export const probePlaces = [{region:'na',hint:'enam'},{region:'eu',hint:'weur'},{region:'asia',hint:'apac'}];
// One Durable Object request may make 50 subrequests, so the targets are split over several.
export const placeBatch = 48;
const placeTimeout = 20000;
const createTable = 'CREATE TABLE IF NOT EXISTS probe_state (id TEXT PRIMARY KEY, updated_at INTEGER NOT NULL, payload TEXT NOT NULL)';
const iso = time=>new Date(time).toISOString();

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

// Probes ids in order, six at a time: Workers allow six simultaneous outbound connections, and more would queue and
// spoil each latency. Ids not started by the deadline are left out rather than reported as failures.
export async function probeAll(ids,targets,fetcher=fetch,deadline=Infinity) {
  const results = [];
  let next = 0;
  await Promise.all(Array.from({length:Math.min(concurrency,ids.length)},async ()=>{
    while (next < ids.length && Date.now() < deadline) {
      const id = ids[next++];
      results.push({id,...await probe(targets[id],fetcher)});
    }
  }));
  return results;
}

async function readState(db) {
  const empty = {targets:{}};
  try {
    const row = await db.prepare("SELECT payload FROM probe_state WHERE id='services'").first();
    return row ? {...empty,...JSON.parse(row.payload)} : empty;
  } catch (error) {
    if (!/no such table/i.test(error?.message || '')) throw error;
    await db.prepare(createTable).run();
    return empty;
  }
}

// An object stops starting probes at its deadline, so each run starts at another service and none is always the last.
const turned = (ids,now)=>{
  const start = Math.floor(now / 120000) * 7 % ids.length;
  return [...ids.slice(start),...ids.slice(0,start)];
};
// Every place's answers for every target: [{region, colo, results}], without the places that did not answer.
async function askPlaces(namespace,ids,now) {
  const chunks = Array.from({length:Math.ceil(ids.length / placeBatch)},(_,index)=>ids.slice(index * placeBatch,(index + 1) * placeBatch));
  const rounds = await Promise.all(probePlaces.map(async ({region,hint})=>{
    const parts = await Promise.all(chunks.map(async (chunk,index)=>{
      try {
        // A location hint applies only when the object is first created, so each place and batch has its own name.
        const stub = namespace.get(namespace.idFromName('check-' + hint + '-' + index),{locationHint:hint});
        const response = await stub.fetch('https://vantage.internal/check',{method:'POST',body:JSON.stringify({ids:turned(chunk,now)}),signal:AbortSignal.timeout(placeTimeout)});
        return response.ok ? (await response.json()).results || [] : [];
      } catch {
        return [];
      }
    }));
    const results = parts.flat().filter(result=>result?.id);
    return {region,colo:runColo(results),results};
  }));
  return rounds.filter(round=>round.results.length);
}
const inconclusive = ({results})=>results.length >= 6 && results.filter(result=>!result.ok).length * 2 > results.length;
const median = values=>[...values].sort((a,b)=>a - b)[Math.floor(values.length / 2)] ?? null;

// One target after a run. Kept: checked (ms), last (each place's answer, `row` being how many runs in a row it failed there), fails (bad runs in a row), since (when they
// began), ok (it has answered at least once), ended (its last outage), h (history: [unix seconds, ms, failed, places]).
function nextTarget(before={},answers,now) {
  const rowOf = region=>before.last?.find(answer=>answer.region === region)?.row || 0;
  const last = answers.map(answer=>answer.ok ? answer : {...answer,row:rowOf(answer.region) + 1});
  const failed = answers.filter(answer=>!answer.ok).length;
  const bad = failed * 2 > answers.length;
  const fails = bad ? (before.fails ?? 0) + 1 : 0;
  const good = answers.filter(answer=>answer.ok);
  return {
    checked:now,last,fails,...(fails ? {since:before.fails ? before.since : now} : {}),
    ...(before.ok || !bad ? {ok:1} : {}),
    ...(!bad && before.fails >= 2 && before.ok ? {ended:{since:before.since,until:now}} : before.ended ? {ended:before.ended} : {}),
    h:[...(before.h || []),[Math.round(now / 1000),median((good.length ? good : answers).map(answer=>answer.ms)),failed,answers.length]].slice(-historyLength),
  };
}

// One run. `sample(state)` may add to the stored state before it is written (worker/reliability.mjs).
// Subrequests with places: one read, places x batches, one write. Without: one read, `budget` fetches, one write.
export async function runProbes(db,{budget=43,fetcher=fetch,targets=probeTargets,now=Date.now(),vantage,sample}={}) {
  const state = await readState(db);
  const all = Object.keys(targets);
  let rounds = vantage ? await askPlaces(vantage,all,now) : [];
  const multi = rounds.length > 0;
  if (!multi) {
    const ids = [...all].sort((a,b)=>(state.targets[a]?.checked ?? 0) - (state.targets[b]?.checked ?? 0)).slice(0,budget);
    const results = await probeAll(ids,targets,fetcher);
    rounds = [{region:null,colo:runColo(results),results}];
  }
  const usable = rounds.filter(round=>!inconclusive(round));
  const answers = new Map();
  for (const {region,colo,results} of usable) {
    for (const {id,ok,status,ms,error} of results) {
      if (!Object.hasOwn(targets,id)) continue;
      if (!answers.has(id)) answers.set(id,[]);
      answers.get(id).push({...(region ? {region} : {}),...(colo ? {colo} : {}),ok,status:status ?? null,ms,...(error ? {error} : {})});
    }
  }
  const began = [], ended = [];
  for (const [id,list] of answers) {
    const before = state.targets[id];
    const after = state.targets[id] = nextTarget(before,list,now);
    if (after.ok && after.fails === 2) began.push({id,since:after.since});
    if (after.ended?.until === now) ended.push({id,...after.ended});
  }
  // A target that left the catalog leaves the state with it.
  for (const id of Object.keys(state.targets)) if (!Object.hasOwn(targets,id)) delete state.targets[id];
  state.run = {at:now,places:rounds.map(round=>({region:round.region,colo:round.colo,answered:round.results.length,usable:!inconclusive(round)}))};
  await sample?.(state);
  await db.prepare('INSERT INTO probe_state(id,updated_at,payload) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at,payload=excluded.payload')
    .bind('services',now,JSON.stringify(state)).run();
  return {probed:answers.size,multi,inconclusive:!usable.length,places:state.run.places,targets:state.targets,began,ended};
}

export function probeSummary(id,entry,now=Date.now()) {
  const history = entry.h || [];
  const reached = history.filter(([,,failed,places])=>failed * 2 <= places).length;
  const failed = entry.last.filter(answer=>!answer.ok).length;
  const elsewhere = entry.last.some(answer=>!answer.ok && answer.row >= 2);
  const state = now - entry.checked > staleAfter ? 'stale' : !entry.ok ? 'unverified' : entry.fails >= 2 ? 'down' : entry.fails === 1 ? 'suspect' :
    elsewhere ? 'partial' : 'up';
  // The answer that stands for the run: a failure when the run was bad, else a success.
  const shown = entry.last.find(answer=>answer.ok === !entry.fails) || entry.last[0];
  return {
    state,checkedAt:iso(entry.checked),status:shown.status,ms:history.at(-1)?.[1] ?? shown.ms,...(shown.error ? {error:shown.error} : {}),
    // "live" answers come from the service itself; "entrance" only says something in front of it answers.
    depth:probeDepth(id) === 'live' && shown.status === 200 ? 'live' : 'entrance',
    places:entry.last,reachable:entry.last.length - failed,total:entry.last.length,
    fails:entry.fails,...(entry.since ? {since:iso(entry.since)} : {}),
    samples:history.length,uptime:history.length ? reached / history.length : null,
    ...(history.length ? {windowStart:iso(history[0][0] * 1000)} : {}),
  };
}

// One statement; a missing table or a D1 outage reads as "no probe data".
export async function readProbeState(db) {
  try {
    const row = await db.prepare("SELECT payload FROM probe_state WHERE id='services'").first();
    return row ? JSON.parse(row.payload) : null;
  } catch {
    return null;
  }
}
export async function readProbes(db,now=Date.now()) {
  const state = await readProbeState(db);
  return new Map(Object.entries(state?.targets || {}).filter(([id])=>Object.hasOwn(probeTargets,id)).map(([id,entry])=>[id,probeSummary(id,entry,now)]));
}
