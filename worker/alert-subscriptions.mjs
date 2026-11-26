import {targetForKey} from '../public/watch-targets.js';
import {deliverWebhook,parseWebhook,sealWebhook} from './alert-webhook.mjs';
import {alertHash,destinationFingerprint,sealDestination,storageKey} from './alert-secrets.mjs';
import {alertKinds,channelEnabled,sendEmail,telegramChat} from './alert-transports.mjs';
import {parsePushSubscription} from './alert-push.mjs';

const conditionKeys=['new','change','resolved','region','observe','quiet'];
const durationPattern=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'};
const json=(body,status=200,extra)=>Response.json(body,{status,headers:{...headers,...extra}});
const challengePattern=/^[a-f0-9]{32}$/;
const emailPattern=/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const lifetime=15*60000;

function settingsFrom(value) {
  if (!Array.isArray(value?.targets) || value.targets.length>64 ||
      value.targets.some(key=>typeof key!=='string' || !targetForKey(key))) return null;
  const conditions=value.conditions;
  if (!conditionKeys.every(key=>typeof conditions?.[key]==='boolean') ||
      !durationPattern.test(conditions.start) || !durationPattern.test(conditions.end) ||
      typeof value.zone!=='string' || value.zone.length>80 || !['zh','en'].includes(value.lang)) return null;
  let zone;
  try { zone=new Intl.DateTimeFormat('en',{timeZone:value.zone}).resolvedOptions().timeZone; }
  catch { return null; }
  return {targets:[...new Set(value.targets)],
    conditions:Object.fromEntries([...conditionKeys,'start','end'].map(key=>[key,conditions[key]])),
    zone,lang:value.lang,
  };
}

async function readJson(request) {
  const limit=40000;
  if (request.headers.get('content-type')?.split(';')[0]!=='application/json' ||
      Number(request.headers.get('content-length'))>limit || !request.body) return null;
  const reader=request.body.getReader();
  const decoder=new TextDecoder();
  let text='',bytes=0;
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if (done) return JSON.parse(text+decoder.decode());
      bytes+=value.byteLength;
      if (bytes>limit) { await reader.cancel(); return null; }
      text+=decoder.decode(value,{stream:true});
    }
  } catch { return null; }
}

function confirmation(db,subscriber,kind,challenge,now) {
  return db.prepare(`SELECT * FROM alert_confirmations
    WHERE subscriber=? AND kind=? AND challenge=? AND expires_at>?`).bind(subscriber,kind,challenge,now).first();
}

async function confirm(db,row,destination,digest) {
  const now=Date.now();
  const keys=[row.subscriber,row.kind,row.challenge,now];
  const version=crypto.randomUUID();
  const [activation]=await db.batch([
    db.prepare(`INSERT INTO alert_channels(subscriber,kind,version,destination,destination_hash,settings,enabled_at)
      SELECT subscriber,kind,?,?,?,settings,? FROM alert_confirmations
      WHERE subscriber=? AND kind=? AND challenge=? AND expires_at>?
        AND NOT EXISTS (SELECT 1 FROM alert_channels
          WHERE kind=? AND destination_hash=? AND subscriber<>?)
      ON CONFLICT(subscriber,kind) DO UPDATE SET version=excluded.version,destination=excluded.destination,
        destination_hash=excluded.destination_hash,settings=excluded.settings,enabled_at=excluded.enabled_at`)
      .bind(version,destination,digest,now,...keys,row.kind,digest,row.subscriber),
    db.prepare(`DELETE FROM alert_confirmations
      WHERE subscriber=? AND kind=? AND challenge=? AND expires_at>? AND EXISTS (
        SELECT 1 FROM alert_channels WHERE subscriber=? AND kind=? AND version=?
      )`).bind(...keys,row.subscriber,row.kind,version),
  ]);
  return Boolean(activation.meta.changes);
}

function saveChallenge(db,subscriber,kind,challenge,destination,digest,settings) {
  return db.prepare(`INSERT INTO alert_confirmations(subscriber,kind,challenge,destination,destination_hash,settings,expires_at)
    VALUES (?,?,?,?,?,?,?) ON CONFLICT(subscriber,kind) DO UPDATE SET challenge=excluded.challenge,
      destination=excluded.destination,destination_hash=excluded.destination_hash,settings=excluded.settings,expires_at=excluded.expires_at`)
    .bind(subscriber,kind,challenge,destination,digest,JSON.stringify(settings),Date.now()+lifetime).run();
}

async function saveChannel(db,subscriber,kind,encrypted,fingerprint,settings) {
  return db.prepare(`INSERT INTO alert_channels(subscriber,kind,version,destination,destination_hash,settings,enabled_at)
    VALUES (?,?,?,?,?,?,?) ON CONFLICT(subscriber,kind) DO UPDATE SET
      version=excluded.version,destination=excluded.destination,destination_hash=excluded.destination_hash,
      settings=excluded.settings,enabled_at=excluded.enabled_at`)
    .bind(subscriber,kind,crypto.randomUUID(),encrypted,fingerprint,JSON.stringify(settings),Date.now()).run();
}

export async function telegramUpdate(request,env) {
  if (request.method!=='POST') return new Response(null,{status:405,headers:{Allow:'POST'}});
  const supplied=request.headers.get('x-telegram-bot-api-secret-token') || '';
  const secret=env.ALERT_TELEGRAM_SECRET || '';
  if (!channelEnabled(env,'telegram') || supplied.length!==secret.length) return json({},403);
  let mismatch=0;
  for (let i=0;i<secret.length;i++) mismatch|=secret.charCodeAt(i)^supplied.charCodeAt(i);
  if (mismatch) return json({},403);
  try {
    const {message}=await readJson(request) || {};
    const chatId=String(message?.chat?.id ?? '');
    const match=/^\/start isup_([a-f0-9]{32})$/.exec(message?.text || '');
    if (!match || message.chat?.type!=='private' || message.from?.id!==message.chat.id ||
        message.from.is_bot || !telegramChat.test(chatId)) return json({ok:true});
    const db=env.OBSERVATIONS;
    const challenge=await alertHash(match[1]);
    const row=await db.prepare(`SELECT * FROM alert_confirmations
      WHERE kind='telegram' AND challenge=? AND expires_at>?`).bind(challenge,Date.now()).first();
    if (!row) return json({ok:true});
    const key=storageKey(env);
    const [destination,digest]=await Promise.all([
      sealDestination(key,'telegram:'+row.subscriber,chatId),destinationFingerprint(key,'telegram',chatId),
    ]);
    await confirm(db,row,destination,digest);
    return json({ok:true});
  } catch { return json({},503); }
}

export async function alertSubscription(request,env,fetcher=fetch) {
  const {method}=request;
  const db=env.OBSERVATIONS;
  const url=new URL(request.url);
  const kind=url.pathname.split('/').at(-1);
  if (!alertKinds.includes(kind)) return json({},404);
  const enabled=channelEnabled(env,kind);
  const publicPushKey=kind==='push' && enabled ? {publicKey:env.ALERT_PUSH_PUBLIC_KEY} : {};
  const auth=/^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('authorization') || '');
  if (!['GET','POST','PUT','DELETE'].includes(method)) return new Response(null,{status:405,headers:{...headers,Allow:'GET, POST, PUT, DELETE'}});
  if (method==='GET' && !auth) return json({enabled,active:false,...publicPushKey});
  const origin=url.origin;
  if (!auth || request.headers.get('sec-fetch-site')==='cross-site' ||
      (request.headers.has('origin') && request.headers.get('origin')!==origin)) return json({error:'watchAlertForbidden'},403);
  try {
    const subscriber=await alertHash(auth[1]);
    if (method==='GET') {
      const row=await db.prepare(`SELECT
        EXISTS(SELECT 1 FROM alert_channels WHERE subscriber=?1 AND kind=?2) AS active,
        EXISTS(SELECT 1 FROM alert_confirmations WHERE subscriber=?1 AND kind=?2 AND expires_at>?3) AS pending`)
        .bind(subscriber,kind,Date.now()).first();
      return json({enabled,active:Boolean(row.active),...(row.pending?{pending:true}:{}),...publicPushKey});
    }
    if (method==='DELETE') {
      await db.batch([
        db.prepare('DELETE FROM alert_channels WHERE subscriber=? AND kind=?').bind(subscriber,kind),
        db.prepare('DELETE FROM alert_deliveries WHERE subscriber=? AND kind=?').bind(subscriber,kind),
        db.prepare('DELETE FROM alert_confirmations WHERE subscriber=? AND kind=?').bind(subscriber,kind),
      ]);
      return json({enabled,active:false});
    }
    if (!enabled) return json({error:'watchAlertUnavailable'},503);
    const key=request.headers.get('cf-connecting-ip') || 'local';
    if (!(await env.ALERT_WRITE.limit({key})).success) return json({error:'watchAlertRateLimit'},429,{'Retry-After':'60'});
    const input=await readJson(request);
    if (method==='POST' && kind==='email' && input?.action==='confirm') {
      const code=typeof input.code==='string'?input.code.trim().toLowerCase():'';
      const row=challengePattern.test(code) && await confirmation(db,subscriber,kind,await alertHash(code),Date.now());
      if (!row) return json({error:'watchAlertInvalidCode'},400);
      if (!await confirm(db,row,row.destination,row.destination_hash)) return json({error:'watchAlertDestinationUsed'},409);
      return json({enabled,active:true});
    }
    const settings=settingsFrom(input);
    if (!settings) return json({error:'watchAlertInvalid'},400);
    if (method==='PUT') {
      const value=JSON.stringify(settings);
      const [active,pending]=await db.batch([
        db.prepare('UPDATE alert_channels SET settings=? WHERE subscriber=? AND kind=?').bind(value,subscriber,kind),
        db.prepare('UPDATE alert_confirmations SET settings=? WHERE subscriber=? AND kind=? AND expires_at>?')
          .bind(value,subscriber,kind,Date.now()),
      ]);
      return json({enabled,active:Boolean(active.meta.changes),...(pending.meta.changes?{pending:true}:{})});
    }
    if (!settings.targets.length) return json({error:'watchAlertFollowFirst'},400);
    if (kind==='push') {
      const subscription=await parsePushSubscription(input.subscription);
      if (!subscription) return json({error:'watchPushUnsupportedSubscription'},400);
      const secret=storageKey(env);
      const [destination,fingerprint]=await Promise.all([
        sealDestination(secret,'push:'+subscriber,JSON.stringify(subscription)),
        destinationFingerprint(secret,kind,subscription.endpoint),
      ]);
      const occupied=await db.prepare("SELECT subscriber FROM alert_channels WHERE kind='push' AND destination_hash=?")
        .bind(fingerprint).first();
      if (occupied && occupied.subscriber!==subscriber) return json({error:'watchAlertDestinationUsed'},409);
      await saveChannel(db,subscriber,kind,destination,fingerprint,settings);
      return json({enabled,active:true},201);
    }
    if (kind!=='webhook') {
      const code=crypto.randomUUID().replaceAll('-','');
      const challenge=await alertHash(code);
      if (kind==='telegram') {
        await saveChallenge(db,subscriber,kind,challenge,null,null,settings);
        return json({enabled,active:false,pending:true,link:'https://t.me/'+env.ALERT_TELEGRAM_NAME+'?start=isup_'+code},202);
      }
      const address=typeof input.address==='string'?input.address.trim():'';
      if (address.length>254 || !emailPattern.test(address)) return json({error:'watchAlertInvalidEmail'},400);
      const secret=storageKey(env);
      const [destination,digest]=await Promise.all([
        sealDestination(secret,'email:'+subscriber,address),destinationFingerprint(secret,kind,address.toLowerCase()),
      ]);
      if (!(await env.ALERT_TEST.limit({key:'email:ip:'+key})).success ||
          !(await env.ALERT_TEST.limit({key:'email:destination:'+digest})).success) {
        return json({error:'watchAlertRateLimit'},429,{'Retry-After':'60'});
      }
      await saveChallenge(db,subscriber,kind,challenge,destination,digest,settings);
      const message=settings.lang==='zh' ? 'isup.today · 验证邮件提醒\n\n在关注与提醒页面输入以下验证码，15 分钟内有效。\n\n'+code :
        'isup.today · Verify email alerts\n\nEnter this code on the Watch & alerts page within 15 minutes.\n\n'+code;
      if (!(await sendEmail(env,address,message,'verify/'+challenge,fetcher)).ok) {
        await db.prepare('DELETE FROM alert_confirmations WHERE subscriber=? AND kind=? AND challenge=?')
          .bind(subscriber,kind,challenge).run();
        return json({error:'watchAlertEmailFailed'},502);
      }
      return json({enabled,active:false,pending:true},202);
    }
    const webhook=parseWebhook(input.url,input.signingKey);
    if (!webhook) return json({error:'watchAlertInvalidUrl'},400);
    const fingerprint=await alertHash(webhook.url);
    if (!(await env.ALERT_TEST.limit({key:'ip:'+key})).success ||
        !(await env.ALERT_TEST.limit({key:'destination:'+fingerprint})).success) {
      return json({error:'watchAlertRateLimit'},429,{'Retry-After':'60'});
    }
    const occupied=await db.prepare("SELECT subscriber FROM alert_channels WHERE kind='webhook' AND destination_hash=?").bind(fingerprint).first();
    if (occupied && occupied.subscriber!==subscriber) return json({error:'watchAlertDestinationUsed'},409);
    const message=settings.lang==='zh' ? 'isup.today · Webhook 测试\n此群将接收你订阅的状态提醒。' :
      'isup.today · Webhook test\nThis channel will receive the status alerts you subscribe to.';
    if (!(await deliverWebhook(webhook,message,fetcher)).ok) return json({error:'watchAlertTestFailed'},502);
    const encrypted=await sealWebhook(storageKey(env),subscriber,webhook);
    await saveChannel(db,subscriber,kind,encrypted,fingerprint,settings);
    return json({enabled,active:true},201);
  } catch { return json({error:'watchAlertSaveFailed'},503); }
}
