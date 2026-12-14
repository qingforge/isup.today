import {fromRegion,message} from './messages.mjs';
import {alertsReady} from './alert-secrets.mjs';
import {alertKinds,channelEnabled,deliverAlert} from './alert-transports.mjs';
import {siteOrigin} from './site.mjs';

const minute=60000;
const retention=14*86400000;
const capitalized=word=>word[0].toUpperCase()+word.slice(1);

function quietUntil(settings,now) {
  const {quiet,start,end}=settings.conditions;
  if (!quiet || start===end) return now;
  const clock=new Intl.DateTimeFormat('en-GB',{timeZone:settings.zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  function isQuiet(at) {
    const time=clock.format(at);
    return start<end ? time>=start && time<end : time>=start || time<end;
  }
  if (!isQuiet(now)) return now;
  const firstMinute=Math.floor(now/minute)*minute+minute;
  for (let at=firstMinute;at<=firstMinute+26*60*minute;at+=minute) {
    if (!isQuiet(at)) return at;
  }
  return now+60*minute;
}

function matches(settings,event,reason) {
  const {targets,conditions}=settings;
  return conditions[reason] && targets.some(key=> (!conditions.region || key.startsWith('region:')) && event.alertKeys.includes(key));
}

// The alert text in the subscriber's language. Events from independent measurements carry a message key and values
// (worker/probe-alerts.mjs); official incidents are in their source's own words.
function eventTitle(event,lang) {
  if (!event.message?.key) return event.title;
  const values={...event.message.values};
  if (values.region) values.where=fromRegion(lang,values.region);
  return message(lang,event.message.key,values);
}
function alertText(reason,event,lang,origin) {
  const heading='isup.today · '+message(lang,'alertReason'+capitalized(reason));
  const title=eventTitle(event,lang).replace(/[\r\n]+/g,' ').slice(0,400);
  if (reason==='observe') {
    const evidence=['reported','unreported','unknown'].includes(event.official) && message(lang,'alertEvidence'+capitalized(event.official));
    return [heading,title,evidence,origin+'/status/observe'].filter(Boolean).join('\n');
  }
  // Measurement alerts carry a site-relative link; official AI incidents link to the provider's own page.
  const link=event.ai ? new URL(event.url,origin).href :
    origin+'/status/incidents?'+new URLSearchParams({vendor:event.provider,event:event.id});
  return [heading,title,link].join('\n');
}

export async function enqueueAlerts(env,now=Date.now()) {
  if (!alertsReady(env)) return;
  const db=env.OBSERVATIONS;
  await db.batch([
    db.prepare('DELETE FROM alert_deliveries WHERE created_at<?').bind(now-retention),
    db.prepare('DELETE FROM alert_confirmations WHERE expires_at<=?').bind(now),
  ]);
  const enabled=alertKinds.filter(kind=>channelEnabled(env,kind));
  if (!enabled.length) return;
  const {results}=await db.prepare(`UPDATE alert_deliveries SET queued_until=?
    WHERE id IN (SELECT id FROM alert_deliveries
      WHERE status='pending' AND next_attempt<=? AND queued_until<=?
      AND kind IN (SELECT value FROM json_each(?))
      ORDER BY next_attempt,id LIMIT 50)
    RETURNING id`).bind(now+5*minute,now,now,JSON.stringify(enabled)).all();
  if (!results.length) return;
  try { await env.ALERT_QUEUE.sendBatch(results.map(({id})=>({body:{id}}))); }
  catch (error) {
    await db.prepare(`UPDATE alert_deliveries SET queued_until=0
      WHERE queued_until=? AND id IN (SELECT value FROM json_each(?))`)
      .bind(now+5*minute,JSON.stringify(results.map(({id})=>id))).run();
    throw error;
  }
}

async function processDelivery(env,id,now,fetcher) {
  const db=env.OBSERVATIONS;
  const enabled=alertKinds.filter(kind=>channelEnabled(env,kind));
  const lease=now+2*minute;
  const claim=await db.prepare(`UPDATE alert_deliveries SET next_attempt=?
    WHERE id=? AND status='pending' AND next_attempt<=?
    AND kind IN (SELECT value FROM json_each(?)) RETURNING *`).bind(lease,id,now,JSON.stringify(enabled)).first();
  if (!claim) return;
  const record=await db.prepare(`SELECT c.settings,c.destination,e.payload
    FROM alert_channels c JOIN alert_events e ON e.source=? AND e.event_id=? AND e.revision=? AND e.reason=?
    WHERE c.subscriber=? AND c.kind=? AND c.version=?`)
    .bind(claim.source,claim.event_id,claim.revision,claim.reason,claim.subscriber,claim.kind,claim.channel_version).first();
  async function finish(status,next=now,attempts=claim.attempts) {
    await db.prepare(`UPDATE alert_deliveries SET status=?,next_attempt=?,attempts=?,queued_until=0
      WHERE id=? AND next_attempt=?`).bind(status,next,attempts,id,lease).run();
  }
  if (!record) return finish('cancelled');
  const event=JSON.parse(record.payload);
  const settings=JSON.parse(record.settings);
  if (!matches(settings,event,claim.reason)) return finish('cancelled');
  const resume=quietUntil(settings,now);
  if (resume>now) return finish('pending',resume);
  let outcome;
  try { outcome=await deliverAlert(env,claim,record.destination,alertText(claim.reason,event,settings.lang,siteOrigin(env)),fetcher); }
  catch { return finish('failed'); }
  const attempts=claim.attempts+1;
  if (outcome.ok) return finish('sent',now,attempts);
  if (claim.kind==='push' && outcome.expired) {
    await db.batch([
      db.prepare("DELETE FROM alert_channels WHERE subscriber=? AND kind='push' AND version=?")
        .bind(claim.subscriber,claim.channel_version),
      db.prepare(`UPDATE alert_deliveries SET status='cancelled',queued_until=0
        WHERE subscriber=? AND kind='push' AND channel_version=? AND status='pending' AND id<>?`)
        .bind(claim.subscriber,claim.channel_version,id),
    ]);
    return finish('failed',now,attempts);
  }
  if (outcome.retry && attempts<5) return finish('pending',now+2**attempts*minute,attempts);
  return finish('failed',now,attempts);
}

export async function consumeAlerts(batch,env,fetcher=fetch,now=Date.now()) {
  if (!alertsReady(env)) return;
  await Promise.all(batch.messages.map(async entry=>{
    const id=entry.body?.id;
    if (!Number.isSafeInteger(id) || id<=0) return;
    try { await processDelivery(env,id,now,fetcher); }
    catch {
      // The D1 lease also lets the chronologically queued delivery recover.
      entry.retry({delaySeconds:300});
    }
  }));
}
