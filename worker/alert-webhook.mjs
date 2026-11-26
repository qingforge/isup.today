import {sealDestination,unsealDestination} from './alert-secrets.mjs';

const encoder=new TextEncoder();
const token=/^[A-Za-z0-9_-]{12,150}$/;
const slackPath=/^\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9_-]+$/;
const discordPath=/^\/api\/(?:v\d+\/)?webhooks\/\d{15,22}\/[A-Za-z0-9_-]{20,200}$/;
const feishuPath=/^\/open-apis\/bot\/v2\/hook\/[A-Za-z0-9_-]{12,100}$/;
const forms={
  'hooks.slack.com':{name:'Slack',path:slackPath},
  'hooks.slack-gov.com':{name:'Slack',path:slackPath},
  'discord.com':{name:'Discord',path:discordPath},
  'open.feishu.cn':{name:'Feishu',path:feishuPath},
  'open.larksuite.com':{name:'Feishu',path:feishuPath},
  'qyapi.weixin.qq.com':{name:'WeCom',path:/^\/cgi-bin\/webhook\/send$/,parameter:'key'},
  'oapi.dingtalk.com':{name:'DingTalk',path:/^\/robot\/send$/,parameter:'access_token'},
};

export function parseWebhook(input,signingKey='') {
  if (typeof input!=='string' || input.length>700) return null;
  let url;
  try { url=new URL(input); } catch { return null; }
  const form=Object.hasOwn(forms,url.hostname) && forms[url.hostname];
  if (!form || url.protocol!=='https:' || url.port || url.username || url.password ||
      url.hash || !form.path.test(url.pathname)) return null;
  if (typeof signingKey!=='string' || signingKey.length>160 ||
      signingKey && (!['Feishu','DingTalk'].includes(form.name) || /[\s\u0000-\u001f\u007f]/.test(signingKey))) return null;
  const params=[...url.searchParams];
  if (form.parameter) {
    if (params.length!==1 || params[0][0]!==form.parameter || !token.test(params[0][1])) return null;
    url.search=new URLSearchParams(params).toString();
  } else if (params.length || url.search) return null;
  return {url:url.href,name:form.name,signingKey};
}

export async function sealWebhook(secret,subscriber,{url,signingKey}) {
  return sealDestination(secret,subscriber,JSON.stringify({url,signingKey}));
}

export async function unsealWebhook(secret,subscriber,encrypted) {
  const destination=await unsealDestination(secret,subscriber,encrypted);
  if (destination.startsWith('https://')) return parseWebhook(destination);
  const {url,signingKey}=JSON.parse(destination);
  return parseWebhook(url,signingKey);
}

async function hmac(key,data) {
  const secret=await crypto.subtle.importKey('raw',encoder.encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const digest=await crypto.subtle.sign('HMAC',secret,encoder.encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

export async function deliverWebhook(webhook,text,fetcher=fetch) {
  const {name,signingKey}=webhook;
  const url=new URL(webhook.url);
  const safeText=text.replaceAll('@','＠');
  const payload={
    Slack:{text:safeText.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),unfurl_links:false,unfurl_media:false},
    Discord:{content:safeText,allowed_mentions:{parse:[]}},
    Feishu:{msg_type:'text',content:{text:safeText}},
    WeCom:{msgtype:'text',text:{content:safeText}},
    DingTalk:{msgtype:'text',text:{content:safeText}},
  }[name];
  try {
    if (signingKey && name==='Feishu') {
      payload.timestamp=String(Math.floor(Date.now()/1000));
      payload.sign=await hmac(payload.timestamp+'\n'+signingKey,'');
    }
    if (signingKey && name==='DingTalk') {
      const timestamp=String(Date.now());
      url.searchParams.set('timestamp',timestamp);
      url.searchParams.set('sign',await hmac(signingKey,timestamp+'\n'+signingKey));
    }
    const response=await fetcher(url.href,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(payload),redirect:'manual',signal:AbortSignal.timeout(8000)});
    if (!response.ok) {
      await response.body?.cancel();
      return {ok:false,retry:response.status===429 || response.status>=500};
    }
    if (name==='Slack' || name==='Discord') {
      await response.body?.cancel();
      return {ok:true};
    }
    const acknowledgement=await response.json();
    const code=name==='Feishu' ? acknowledgement?.code ?? acknowledgement?.StatusCode : acknowledgement?.errcode;
    const limitedCodes={Feishu:[11232,99991400],WeCom:[45009],DingTalk:[130101]};
    return {ok:code===0,retry:limitedCodes[name].includes(code)};
  } catch { return {ok:false,retry:true}; }
}
