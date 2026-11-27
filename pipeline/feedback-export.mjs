// Exports the IP database feedback loop from D1 (migrations/0010_ipdb.sql) for the build:
//   node pipeline/feedback-export.mjs OUT.json
// Needs CF_TOKEN (D1 read), ACCOUNT and D1 (database id). Missing tables or credentials give empty lists, so a
// build never depends on the loop being available.
import {writeFileSync} from 'node:fs';

const [out]=process.argv.slice(2);
if (!out) throw Error('usage: feedback-export.mjs OUT.json');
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
};

async function query(sql,params) {
  const response=await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${D1}/query`,{
    method:'POST',headers:{Authorization:'Bearer '+CF_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({sql,params}),
    signal:AbortSignal.timeout(30000)});
  const body=await response.json().catch(()=>null);
  if (!response.ok || !body?.success) throw Error(`D1 query failed (HTTP ${response.status}): ${JSON.stringify(body?.errors || body)}`);
  return body.result?.[0]?.results || [];
}

const result={checks:[],feedback:[],overrides:[]};
if (!CF_TOKEN || !ACCOUNT || !D1) {
  console.warn('feedback loop: D1 credentials not configured, exporting nothing');
} else {
  for (const [name,[sql,params]] of Object.entries(queries)) {
    try { result[name]=await query(sql,params); }
    catch (error) { console.warn(`feedback loop: ${name} unavailable: ${error.message}`); }
  }
}
writeFileSync(out,JSON.stringify(result)+'\n');
console.log(`feedback loop: ${result.checks.length} checks, ${result.feedback.length} reports, ${result.overrides.length} overrides`);
