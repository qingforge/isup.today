// Measured checks of the IP database's location, plus visitor feedback.
//
//   POST /api/ip/{ip}/verify    ping the address from Globalping probes and judge the database's location
//   POST /api/ip/{ip}/feedback  {"cc":"DE","city":"Berlin"}: report where the address really is
//
// Results are stored in D1 (migrations/0010_ipdb.sql); the daily build turns them into claims.
import {address,ipBits,publicAddress} from '../public/ip-address.js';

const KM_PER_MS=100;      // light in fibre covers about 200 km per ms one way, so RTT r ms bounds distance by 100·r km
const PROBE_SLACK_KM=50;  // probe positions are city-level
const LOCATE_MS=1.5;      // a probe this close places the target in the probe's city (bound ≤ 150 km + slack)
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const reply=(body,status=200,extra)=>Response.json(body,{status,headers:{...headers,...extra}});

export function distanceKm(a,b) {
  const rad=Math.PI/180;
  const h=Math.sin((b.lat-a.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;
  return 6371*2*Math.asin(Math.min(1,Math.sqrt(h)));
}

// The /24 (IPv4) or /48 (IPv6) a verdict applies to.
export function networkOf(ip) {
  const v6=ip.includes(':');
  const bits=ipBits(ip);
  if (!v6) return [24n,16n,8n].map(shift=>String((bits>>shift)&255n)).join('.')+'.0/24';
  const hi=(bits>>80n).toString(16).padStart(12,'0');
  return [hi.slice(0,4),hi.slice(4,8),hi.slice(8,12)].map(group=>group.replace(/^0+(?=.)/,'')).join(':')+'::/48';
}

// Judges a location claim from per-probe minimum RTTs.
// probes: [{lat, lon, city, country, rtt}] (rtt = minimum over packets, ms; null when no reply)
// claim: {lat, lon} or null
export function judge(probes,claim) {
  const answered=probes.filter(p=>Number.isFinite(p.rtt) && Number.isFinite(p.lat) && Number.isFinite(p.lon));
  if (answered.length<2) return {verdict:'unmeasurable',answered:answered.length};
  // Anycast: two probes both too close to the target to be as far apart as they are. For a unicast target,
  // dist(p1,p2) <= dist(p1,T)+dist(T,p2) <= 100·(r1+r2), so a larger separation is impossible.
  for (let i=0;i<answered.length;i++) {
    for (let j=i+1;j<answered.length;j++) {
      const a=answered[i], b=answered[j];
      if (distanceKm(a,b)>KM_PER_MS*(a.rtt+b.rtt)+2*PROBE_SLACK_KM) {
        return {verdict:'anycast',answered:answered.length,evidence:[a,b].map(p=>({city:p.city,country:p.country,rtt:p.rtt}))};
      }
    }
  }
  const nearest=answered.reduce((best,p)=>p.rtt<best.rtt?p:best);
  // Falsification uses upper bounds only (no subtraction of access delay), so it never rejects a true location;
  // two probes must agree so that one mislocated probe cannot reject a claim.
  let violations=[];
  if (claim && Number.isFinite(claim.lat) && Number.isFinite(claim.lon)) {
    violations=answered.filter(p=>distanceKm(p,claim)>KM_PER_MS*p.rtt+PROBE_SLACK_KM)
      .map(p=>({city:p.city,country:p.country,rtt:p.rtt,distanceKm:Math.round(distanceKm(p,claim))}));
  }
  const located=nearest.rtt<=LOCATE_MS ? {lat:nearest.lat,lon:nearest.lon,city:nearest.city,country:nearest.country,
    radiusKm:Math.round(KM_PER_MS*nearest.rtt+PROBE_SLACK_KM)} : null;
  if (violations.length>=2) return {verdict:'falsified',answered:answered.length,violations,located};
  if (located) return {verdict:'located',answered:answered.length,located};
  return {verdict:'consistent',answered:answered.length,nearest:{city:nearest.city,country:nearest.country,rtt:nearest.rtt,
    boundKm:Math.round(KM_PER_MS*nearest.rtt+PROBE_SLACK_KM)}};
}

function probesFrom(measurement) {
  return (measurement?.results || []).map(entry=>{
    const probe=entry.probe || {};
    const stats=entry.result?.stats;
    const timings=(entry.result?.timings || []).map(t=>t.rtt).filter(Number.isFinite);
    const rtt=Number.isFinite(stats?.min) ? stats.min : timings.length ? Math.min(...timings) : null;
    return {lat:probe.latitude,lon:probe.longitude,city:probe.city || null,country:probe.country || null,rtt};
  });
}

// Workers on the Free plan may make 50 subrequests per invocation. A run shares one budget across its samples;
// a sample that runs out is left pending for the next run rather than marked failed.
function budgeted(budget) {
  return (url,init)=>{
    if (budget && budget.left--<=0) throw Object.assign(Error('subrequest budget spent'),{quota:true});
    return fetch(url,init);
  };
}

async function measure(env,ip,claim,signal,budget) {
  const get=budgeted(budget);
  const auth=env.GLOBALPING_TOKEN ? {Authorization:'Bearer '+env.GLOBALPING_TOKEN} : {};
  // Two probes in the claimed country (to confirm or locate) and three spread worldwide (to falsify and to catch anycast).
  const locations=[...(claim?.cc ? [{country:claim.cc,limit:2}] : []),{magic:'world',limit:claim?.cc?3:5}];
  const created=await get('https://api.globalping.io/v1/measurements',{method:'POST',signal,
    headers:{'Content-Type':'application/json',...auth},
    // The target is an address literal; Globalping rejects ipVersion unless the target is a hostname.
    body:JSON.stringify({type:'ping',target:ip,measurementOptions:{packets:3},locations})});
  if (created.status===429) throw Object.assign(Error('Globalping quota'),{quota:true});
  if (!created.ok) throw Error('Globalping HTTP '+created.status);
  const {id}=await created.json();
  // Three-packet pings usually finish within 3-5 s; waiting before the first poll keeps polls (and subrequests) few.
  for (let attempt=0;attempt<20;attempt++) {
    await new Promise(resolve=>setTimeout(resolve,attempt?1000:3000));
    const response=await get('https://api.globalping.io/v1/measurements/'+encodeURIComponent(id),{headers:auth,signal});
    if (!response.ok) continue;
    const data=await response.json();
    if (data.status!=='in-progress') return data;
  }
  throw Error('Globalping measurement timed out');
}

function ipFromPath(url,suffix) {
  let raw='';
  try { raw=decodeURIComponent(url.pathname.slice('/api/ip/'.length,-suffix.length)); } catch {}
  return address(raw);
}

// POST /api/ip/{ip}/verify. `lookupGeo(ip)` returns the database's current geo value for the address.
export async function verifyLocation(request,env,lookupGeo) {
  if (request.method!=='POST') return new Response(null,{status:405,headers:{...headers,Allow:'POST'}});
  const ip=ipFromPath(new URL(request.url),'/verify');
  if (!ip || !publicAddress(ip)) return reply({error:'ipInvalid'},400);
  if (request.headers.get('sec-fetch-site')==='cross-site') return reply({error:'verifyInvalid'},403);
  const key=request.headers.get('cf-connecting-ip') || 'local';
  if (env.PROBE_CREATE && !(await env.PROBE_CREATE.limit({key})).success) return reply({error:'probeQuota'},429,{'Retry-After':'60'});
  const geo=await lookupGeo(ip).catch(()=>null);
  const claim=geo?.lat!=null ? {lat:geo.lat,lon:geo.lon,cc:geo.cc} : geo?.cc ? {cc:geo.cc} : null;
  let measurement;
  try {
    measurement=await measure(env,ip,claim,AbortSignal.any([request.signal,AbortSignal.timeout(25000)]));
  } catch (error) {
    return reply({error:error.quota?'probeQuota':'verifyUnavailable'},error.quota?429:502);
  }
  const probes=probesFrom(measurement);
  const result=judge(probes,claim?.lat!=null?claim:null);
  const network=networkOf(ip);
  const body={ip,network,claim:geo ? {level:geo.level,cc:geo.cc,city:geo.city,lat:geo.lat,lon:geo.lon,rule:geo.rule} : null,
    ...result,probes:probes.map(p=>({city:p.city,country:p.country,rtt:p.rtt})),measuredAt:new Date().toISOString()};
  try {
    await env.OBSERVATIONS?.prepare('INSERT INTO geo_checks(network,ip,verdict,claim,result,measured_at) VALUES (?,?,?,?,?,?)')
      .bind(network,ip,result.verdict,JSON.stringify(body.claim),JSON.stringify(result),Date.now()).run();
  } catch (error) { console.warn('geo_checks insert failed',error.message); }
  return reply(body);
}

// The salt is a secret: with a public one, the hashes could be reversed by trying every address. A deployment that has
// not set FEEDBACK_SALT gets a random one, kept in KV, apart from the D1 rows it protects.
const SALT_KEY='ipdb:feedback:salt';
async function feedbackSalt(env) {
  if (env.FEEDBACK_SALT) return env.FEEDBACK_SALT;
  const saved=await env.SHARE_RESULTS.get(SALT_KEY);
  if (saved) return saved;
  const salt=[...crypto.getRandomValues(new Uint8Array(32))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
  await env.SHARE_RESULTS.put(SALT_KEY,salt);
  return salt;
}
async function reporterHash(request,env) {
  const salt=await feedbackSalt(env);
  const data=new TextEncoder().encode(salt+'|'+(request.headers.get('cf-connecting-ip') || 'local'));
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].slice(0,12).map(b=>b.toString(16).padStart(2,'0')).join('');
}

// POST /api/ip/{ip}/feedback with {"cc":"DE","city":"Berlin"}. One report per reporter and network.
export async function locationFeedback(request,env) {
  if (request.method!=='POST') return new Response(null,{status:405,headers:{...headers,Allow:'POST'}});
  const ip=ipFromPath(new URL(request.url),'/feedback');
  if (!ip || !publicAddress(ip)) return reply({error:'ipInvalid'},400);
  if (request.headers.get('sec-fetch-site')==='cross-site') return reply({error:'feedbackInvalid'},403);
  const key=request.headers.get('cf-connecting-ip') || 'local';
  if (env.VOTE_WRITE && !(await env.VOTE_WRITE.limit({key:'geo:'+key})).success) return reply({error:'feedbackLimit'},429,{'Retry-After':'60'});
  let input;
  try {
    const text=await request.text();
    if (text.length>512) throw Error('too large');
    input=JSON.parse(text);
  } catch { return reply({error:'feedbackInvalid'},400); }
  const cc=String(input?.cc || '').toUpperCase();
  const city=typeof input?.city==='string' ? input.city.trim().replace(/[\u0000-\u001f<>]/g,'').slice(0,80) : '';
  if (!/^[A-Z]{2}$/.test(cc)) return reply({error:'feedbackInvalid'},400);
  const network=networkOf(ip);
  try {
    await env.OBSERVATIONS.prepare(`INSERT INTO geo_feedback(network,reporter,cc,city,created_at) VALUES (?,?,?,?,?)
      ON CONFLICT(network,reporter) DO UPDATE SET cc=excluded.cc,city=excluded.city,created_at=excluded.created_at`)
      .bind(network,await reporterHash(request,env),cc,city || null,Date.now()).run();
  } catch (error) {
    console.warn('geo_feedback insert failed',error.message);
    return reply({error:'feedbackUnavailable'},503);
  }
  return reply({network,accepted:true});
}

// Cron: measure a few queued geofeed samples (migrations/0011_geo_verify_queue.sql). Four samples of five probes
// every 15 minutes is at most 80 Globalping tests an hour, well inside the registered quota with room for the
// visitors' own checks. The verdict, stored with its feed, becomes the feed's reputation in the next build.
const SAMPLING_STATUS_KEY='ipdb:sampling:last';
// The last sampling run, kept in KV for /api/health (96 small writes a day).
async function recordRun(env,run) {
  try { await env.SHARE_RESULTS?.put(SAMPLING_STATUS_KEY,JSON.stringify({...run,at:new Date().toISOString()})); } catch {}
  return run;
}
export async function lastSamplingRun(env) {
  try { return JSON.parse(await env.SHARE_RESULTS?.get(SAMPLING_STATUS_KEY) || 'null'); } catch { return null; }
}

// Addresses a visitor asked to measure (POST /api/ip/{ip}/verify, rows without a feed) are kept this long. The page says
// so next to the button (ipVerifyStored), and the build only reads the last 90 days (pipeline/feedback-export.mjs).
export const VISITOR_CHECK_RETENTION=90*24*3600*1000;
// Location reports (POST /api/ip/{ip}/feedback: network, place, reporter hash) are kept this long, as the form says
// (ipFeedbackStored); the build reads the same 180 days.
export const FEEDBACK_RETENTION=180*24*3600*1000;

// 6 samples x 5 probes, four times an hour: 120 probe results an hour, within Globalping's anonymous 250.
export async function consumeGeoQueue(env,batch=6,now=Date.now()) {
  if (!env.OBSERVATIONS) return {measured:0};
  try {
    // One batch is one subrequest, which the budget below counts.
    await env.OBSERVATIONS.batch([
      env.OBSERVATIONS.prepare('DELETE FROM geo_checks WHERE feed IS NULL AND measured_at<?').bind(now-VISITOR_CHECK_RETENTION),
      env.OBSERVATIONS.prepare('DELETE FROM geo_feedback WHERE created_at<?').bind(now-FEEDBACK_RETENTION),
    ]);
  } catch (error) { console.warn('Visitor data retention failed',error.message); }
  const run=await consumeBatch(env,batch).catch(error=>({measured:0,error:String(error.message).slice(0,200)}));
  return recordRun(env,run);
}

// The Free plan's 50 subrequests, D1 and KV included: the retention delete, the queue read and the KV write that records
// the run take three, and each sample's two writes come out of what is left before Globalping gets the rest.
const SUBREQUESTS=50;
export const samplingFetchBudget=picked=>SUBREQUESTS-3-2*picked;

async function consumeBatch(env,batch) {
  let rows;
  try {
    ({results:rows}=await env.OBSERVATIONS.prepare(
      "SELECT id, network, ip, feed, claim FROM geo_verify_queue WHERE status='pending' ORDER BY id LIMIT ?").bind(batch).all());
  } catch (error) {
    console.warn('geo_verify_queue unavailable',error.message);
    return {measured:0};
  }
  let measured=0, failed=0, quota=0;
  const errors=[], budget={left:samplingFetchBudget(rows.length)};
  await Promise.all(rows.map(async row=>{
    let claim=null;
    try { claim=JSON.parse(row.claim); } catch {}
    let status='done', verdict=null, result=null;
    try {
      const measurement=await measure(env,row.ip,claim,AbortSignal.timeout(25000),budget);
      result=judge(probesFrom(measurement),Number.isFinite(claim?.lat)?claim:null);
      verdict=result.verdict;
      measured++;
    } catch (error) {
      // Out of quota: leave the sample for a later run.
      if (error.quota) { quota++; return; }
      failed++;
      errors.push(String(error.message).slice(0,120));
      status='failed';
    }
    try {
      if (verdict) {
        await env.OBSERVATIONS.prepare('INSERT INTO geo_checks(network,ip,verdict,claim,result,measured_at,feed) VALUES (?,?,?,?,?,?,?)')
          .bind(row.network,row.ip,verdict,row.claim,JSON.stringify(result),Date.now(),row.feed).run();
      }
      await env.OBSERVATIONS.prepare('UPDATE geo_verify_queue SET status=?, measured_at=? WHERE id=?').bind(status,Date.now(),row.id).run();
    } catch (error) { console.warn('geo sample write failed',error.message); }
  }));
  return {picked:rows.length,measured,failed,quota,errors:errors.slice(0,3)};
}
