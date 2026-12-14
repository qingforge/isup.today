import {alertsReady,storageKey,unsealDestination} from './alert-secrets.mjs';
import {deliverWebhook,unsealWebhook} from './alert-webhook.mjs';
import {deliverPush,pushConfigured} from './alert-push.mjs';
import {siteOrigin} from './site.mjs';

export const alertKinds=['webhook','email','telegram','push'];
export const telegramChat=/^[1-9]\d{0,15}$/;

export function channelEnabled(env,kind) {
  if (!alertsReady(env)) return false;
  if (kind==='webhook') return env.ALERT_WEBHOOK_ENABLED!=='false';
  if (kind==='email') return Boolean(env.ALERT_EMAIL_FROM) && /^re_[A-Za-z0-9_-]+$/.test(env.ALERT_RESEND_TOKEN || '');
  if (kind==='push') return pushConfigured(env);
  return kind==='telegram' && /^\d{1,20}:[A-Za-z0-9_-]{20,100}$/.test(env.ALERT_TELEGRAM_TOKEN || '') &&
    /^[A-Za-z0-9_]{5,32}$/.test(env.ALERT_TELEGRAM_NAME || '') && /^[A-Za-z0-9_-]{24,256}$/.test(env.ALERT_TELEGRAM_SECRET || '');
}

async function send(fetcher,url,body,headers,accept) {
  try {
    const response=await fetcher(url,{method:'POST',headers:{'Content-Type':'application/json',...headers},
      body:JSON.stringify(body),redirect:'manual',signal:AbortSignal.timeout(8000)});
    if (!response.ok) {
      await response.body?.cancel();
      return {ok:false,retry:response.status===429 || response.status>=500};
    }
    return {ok:accept(await response.json()),retry:false};
  } catch { return {ok:false,retry:true}; }
}

export function sendEmail(env,to,text,id,fetcher) {
  return send(fetcher,'https://api.resend.com/emails',
    {from:env.ALERT_EMAIL_FROM,to:[to],subject:text.split('\n')[0],text},
    {Authorization:'Bearer '+env.ALERT_RESEND_TOKEN,'Idempotency-Key':id},
    payload=>typeof payload?.id==='string');
}

async function sendTelegram(env,chatId,text,fetcher) {
  return send(fetcher,'https://api.telegram.org/bot'+env.ALERT_TELEGRAM_TOKEN+'/sendMessage',
    {chat_id:chatId,text,link_preview_options:{is_disabled:true}},{},payload=>payload?.ok===true);
}

export async function deliverAlert(env,claim,encrypted,text,fetcher) {
  const key=storageKey(env);
  if (claim.kind==='webhook') {
    const webhook=await unsealWebhook(key,claim.subscriber,encrypted);
    return webhook ? deliverWebhook(webhook,text,fetcher) : {ok:false};
  }
  const destination=await unsealDestination(key,claim.kind+':'+claim.subscriber,encrypted);
  if (claim.kind==='email') return sendEmail(env,destination,text,'alert/'+claim.channel_version+'/'+claim.id,fetcher);
  if (claim.kind==='push') {
    const [title,...lines]=text.split('\n');
    const origin=siteOrigin(env);
    const link=new URL(lines.pop(),origin);
    const url=link.origin===origin ? link.pathname+link.search : '/status/ai';
    return deliverPush(env,destination,{title,body:lines.join('\n'),url,tag:'isup-alert-'+claim.id},fetcher);
  }
  return sendTelegram(env,destination,text,fetcher);
}
