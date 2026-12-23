// How well the site itself does its job, measured from what it recorded, never estimated (GET /api/reliability):
// - how long after a provider published an incident the site first had it;
// - how many outages the site's own probes reported, and how many of those the provider also reported;
// - how many incidents a provider graded major or critical the probes noticed too;
// - what share of the time official data was fresh.
// Events go to D1 (table reliability_events) as they are first seen. Logging is best effort: it runs after the data it
// describes is stored, in its own batch, so a failure here never costs a status update.
import {aiSources} from './ai-status.mjs';
import {readProbeState} from './service-probes.mjs';

const minute = 60000, hour = 60 * minute, day = 24 * hour;
export const windowDays = 30;
const keepDays = 90;
const createTable = `CREATE TABLE IF NOT EXISTS reliability_events (
  key TEXT PRIMARY KEY, kind TEXT NOT NULL, service TEXT NOT NULL, severity TEXT, started_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL, ended_at INTEGER, baseline INTEGER NOT NULL DEFAULT 0)`;

async function write(db,statements) {
  if (!db || !statements.length) return;
  const list = statements.map(([sql,...args])=>db.prepare(sql).bind(...args));
  try {
    await db.batch(list);
  } catch (error) {
    if (!/no such table/i.test(error?.message || '')) return void console.warn('Reliability log failed',error?.message);
    try {
      await db.prepare(createTable).run();
      await db.batch(list);
    } catch (retry) { console.warn('Reliability log failed',retry?.message); }
  }
}

// sources: [{service, incidents, baseline}], one per official source just read. `baseline` marks a source's first ever
// read: what was already open then says nothing about how fast the site is. An event already logged is not written again.
export async function logOfficial(db,sources,now=Date.now()) {
  await write(db,sources.flatMap(({service,incidents,baseline})=>incidents
    .filter(event=>event.active && event.kind === 'incident' && Number.isFinite(Date.parse(event.postedAt || event.startedAt)))
    .map(event=>[`INSERT INTO reliability_events(key,kind,service,severity,started_at,seen_at,baseline) VALUES (?,'official',?,?,?,?,?)
      ON CONFLICT(key) DO UPDATE SET severity=excluded.severity WHERE excluded.severity IS NOT NULL AND severity IS NOT excluded.severity`,
    service + '|' + event.id,service,event.severity ?? null,Date.parse(event.postedAt || event.startedAt),now,baseline ? 1 : 0])));
}
export async function logProbes(db,{began,ended},now=Date.now()) {
  await write(db,[
    ...began.map(({id,since})=>["INSERT INTO reliability_events(key,kind,service,started_at,seen_at) VALUES (?,'probe',?,?,?) ON CONFLICT(key) DO NOTHING",
      'probe|' + id + '|' + since,id,since,now]),
    ...ended.map(({id,since,until})=>['UPDATE reliability_events SET ended_at=? WHERE key=?',until,'probe|' + id + '|' + since]),
  ]);
}

// Freshness, weighted by time. Every probe run adds the time since the last one, and credits the share of official
// sources that were fresh. A gap longer than ten minutes is credited for its first ten only, so time during which the
// site's own jobs were not running counts against it. Kept per UTC day in the probe state.
const longestCredit = 10 * minute;
export async function sampleFreshness(db,state,now=Date.now()) {
  const row = await db.prepare(`SELECT
    (SELECT COUNT(*) FROM service_status) + (SELECT COUNT(*) FROM cloud_sources) AS total,
    (SELECT COUNT(*) FROM service_status WHERE fetched_at>=?1) + (SELECT COUNT(*) FROM cloud_sources WHERE fetched_at>=?1) AS fresh`)
    .bind(now - 10 * minute).first().catch(()=>null);
  if (!row?.total) return;
  const previous = state.sampled;
  state.sampled = now;
  if (!previous || now <= previous) return;
  const key = new Date(now).toISOString().slice(0,10);
  const days = state.days ||= {};
  const [time,fresh] = days[key] || [0,0];
  days[key] = [time + now - previous,Math.round(fresh + Math.min(now - previous,longestCredit) * row.fresh / row.total)];
  for (const old of Object.keys(days).sort().slice(0,-keepDays)) delete days[old];
}

const median = values=>{
  const sorted = [...values].sort((a,b)=>a - b);
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null;
};
// The official source that would report a service's outage: its own, or the cloud feed it is read from.
const officialService = id=>aiSources[id]?.source || (aiSources[id] ? id : null);

export function reliability(rows,state,now=Date.now()) {
  const since = rows.length ? Math.min(...rows.map(row=>row.seen_at)) : null;
  const from = now - windowDays * day;
  const recent = rows.filter(row=>row.seen_at >= from);
  // Counted only when it was published while the site was already keeping this log.
  const official = recent.filter(row=>row.kind === 'official');
  const timed = official.filter(row=>!row.baseline && row.started_at >= since);
  const delays = timed.map(row=>Math.max(0,row.seen_at - row.started_at));
  const outages = recent.filter(row=>row.kind === 'probe');
  const reports = rows.filter(row=>row.kind === 'official');
  const comparable = outages.filter(row=>officialService(row.service));
  const confirmed = comparable.filter(row=>reports.some(report=>report.service === officialService(row.service) &&
    report.started_at >= row.started_at - 2 * hour && report.started_at <= (row.ended_at ?? now) + 6 * hour));
  const major = timed.filter(row=>['major','critical'].includes(row.severity));
  const noticed = major.filter(row=>rows.some(outage=>outage.kind === 'probe' && officialService(outage.service) === row.service &&
    outage.started_at >= row.started_at - 2 * hour && outage.started_at <= row.started_at + 6 * hour));
  const days = Object.entries(state?.days || {}).filter(([key])=>Date.parse(key) >= from - day);
  const [covered,fresh] = days.reduce(([time,good],[,[a,b]])=>[time + a,good + b],[0,0]);
  return {
    since:since ? new Date(since).toISOString() : null,windowDays,
    official:{count:delays.length,medianMinutes:delays.length ? Math.round(median(delays) / minute * 10) / 10 : null,
      withinFive:delays.filter(delay=>delay <= 5 * minute).length},
    probes:{outages:outages.length,confirmed:confirmed.length,unconfirmed:comparable.length - confirmed.length,incomparable:outages.length - comparable.length},
    major:{count:major.length,noticed:noticed.length},
    freshness:{share:covered ? fresh / covered : null,hours:Math.round(covered / hour * 10) / 10},
  };
}

export async function reliabilityResponse(db,now=Date.now()) {
  let rows = [];
  try {
    ({results:rows} = await db.prepare('SELECT kind,service,severity,started_at,seen_at,ended_at,baseline FROM reliability_events WHERE seen_at>=? ORDER BY seen_at')
      .bind(now - keepDays * day).all());
  } catch { /* Nothing logged yet. */ }
  return Response.json(reliability(rows || [],await readProbeState(db),now),
    {headers:{'Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff'}});
}
