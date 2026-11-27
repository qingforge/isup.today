// Exports the IP database feedback loop from D1 (migrations/0010_ipdb.sql, 0011) for the build, and queues
// geofeed samples for the Worker's cron:
//   node pipeline/feedback-export.mjs OUT.json
//   node pipeline/feedback-export.mjs --enqueue geo-queue.json
// Needs CF_TOKEN (D1 read), ACCOUNT and D1 (database id). Missing tables or credentials give empty lists, so a
// build never depends on the loop being available.
import {writeFileSync} from 'node:fs';

const args=process.argv.slice(2);
const enqueue=args[0]==='--enqueue' ? args[1] : null;
const out=enqueue ? null : args[0];
if (!out && !enqueue) throw Error('usage: feedback-export.mjs OUT.json | --enqueue QUEUE.json');
const {CF_TOKEN,ACCOUNT,D1}=process.env;
const since=Date.now()-30*24*3600*1000;
const queries={
  // The latest check per network within 30 days, when it says something about the location.
  checks:[`SELECT g.network, g.verdict, g.result FROM geo_checks g
    JOIN (SELECT network, MAX(measured_at) AS m FROM geo_checks WHERE measured_at > ? GROUP BY network) l
      ON g.network = l.network AND g.measured_at = l.m
    WHERE g.verdict IN ('located','falsified','anycast')`,[since]],
  feedback:[`SELECT network, cc, city, COUNT(DISTINCT reporter) AS reporters FROM geo_feedback
    WHERE created_at > ? GROUP BY network, cc, city HAVING reporters >= 3`,[Date.now()-180*24*3600*1000]],
  overrides:['SELECT prefix, geo, reason FROM ipdb_overrides',[]],
  // Geofeed reputation from sampled checks: located or consistent counts as a pass, falsified as a failure.
  reputation:[`SELECT feed, SUM(verdict IN ('located','consistent')) AS pass, SUM(verdict = 'falsified') AS fail
    FROM geo_checks WHERE feed IS NOT NULL AND measured_at > ? GROUP BY feed`,[Date.now()-90*24*3600*1000]],
  recentFeeds:[`SELECT DISTINCT feed FROM geo_verify_queue WHERE enqueued_at > ?`,[since]],
};

async function query(sql,params) {
  const response=await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${D1}/query`,{
    method:'POST',headers:{Authorization:'Bearer '+CF_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({sql,params}),
    signal:AbortSignal.timeout(30000)});
  const body=await response.json().catch(()=>null);
  if (!response.ok || !body?.success) throw Error(`D1 query failed (HTTP ${response.status}): ${JSON.stringify(body?.errors || body)}`);
  return body.result?.[0]?.results || [];
}

if (enqueue) {
  const {readFileSync}=await import('node:fs');
  const samples=JSON.parse(readFileSync(enqueue,'utf8'));
  if (!CF_TOKEN || !ACCOUNT || !D1) {
    console.warn('geofeed sampling: D1 credentials not configured, nothing queued');
  } else {
    let queued=0;
    for (const s of samples) {
      try {
        await query(`INSERT OR IGNORE INTO geo_verify_queue(network, ip, feed, claim, enqueued_at) VALUES (?, ?, ?, ?, ?)`,
          [s.network,s.ip,s.feed,JSON.stringify(s.claim),Date.now()]);
        queued++;
      } catch (error) { console.warn('geofeed sampling: insert failed: '+error.message); break; }
    }
    console.log(`geofeed sampling: ${queued} of ${samples.length} samples queued`);
  }
} else {
  const result={checks:[],feedback:[],overrides:[],reputation:[],recentFeeds:[]};
  if (!CF_TOKEN || !ACCOUNT || !D1) {
    console.warn('feedback loop: D1 credentials not configured, exporting nothing');
  } else {
    for (const [name,[sql,params]] of Object.entries(queries)) {
      try { result[name]=await query(sql,params); }
      catch (error) { console.warn(`feedback loop: ${name} unavailable: ${error.message}`); }
    }
  }
  result.recentFeeds=result.recentFeeds.map(row=>row.feed);
  writeFileSync(out,JSON.stringify(result)+'\n');
  console.log(`feedback loop: ${result.checks.length} checks, ${result.feedback.length} reports, ${result.overrides.length} overrides, ${result.reputation.length} feed reputations`);
}
