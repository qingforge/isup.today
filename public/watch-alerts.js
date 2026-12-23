import {t} from './shell.js';

const tokenKey='isup-alert-token-v1';
const $=id=>document.getElementById(id);
const kinds=['email','webhook','telegram','push'];
const pushAvailable=()=>window.isSecureContext && 'Notification' in window &&
  'PushManager' in window && 'serviceWorker' in navigator;

function pushRegistration() {
  return Promise.race([navigator.serviceWorker.ready,
    new Promise((_,reject)=>AbortSignal.timeout(8000).addEventListener('abort',()=>reject(Error('watchPushFailed')))),
  ]);
}

export function mountWatchAlerts(getSettings) {
  const channels=kinds.map(kind=>({kind,enabled:false,active:false,pending:false,feedback:''}));
  const [email,webhook,telegram,push]=channels;
  const urlField=$('webhookUrl');
  const signingField=$('webhookSigningKey');
  let token, pendingTimer, loaded=false;
  let updates=Promise.resolve();
  try { token=localStorage.getItem(tokenKey); } catch {}
  if (!/^[a-f0-9]{64}$/.test(token || '')) token=null;

  function render() {
    const summary=$('watchDeliverySummary');
    summary.dataset.copy=channels.some(channel=>channel.enabled)?'watchDeliveryEnabled':'watchDeliveryPending';
    summary.textContent=t(summary.dataset.copy);
    // The conditions only steer these channels (never the RSS feed), so without one there is nothing for them to do.
    $('watchWhenPanel').hidden=!channels.some(channel=>channel.enabled);
    for (const channel of channels) {
      const {kind,active,busy,pending,enabled,feedback}=channel;
      $(kind+'Connect').disabled=!enabled || Boolean(busy);
      const disconnect=$(kind+'Disconnect');
      disconnect.hidden=!active && !pending;
      disconnect.disabled=Boolean(busy);
      disconnect.textContent=t(active?'watchAlertDisconnect':'watchAlertCancel');
      // A channel the server has not enabled shows why instead of controls that cannot be used.
      const unavailable=channel.checked && !enabled && !active && !pending;
      $(kind+'Connect').closest('section').classList.toggle('channel-unavailable',unavailable);
      const fallback=active ? 'watchAlertConnected' : pending ? 'watchAlertPending_'+kind :
        unavailable ? (kind==='push'?'watchPushNotOffered':'watchChannelNotOffered') : '';
      $(kind+'Feedback').textContent=feedback || fallback ? t(feedback || fallback) : '';
    }
    $('emailForm').hidden=email.active;
    $('emailAddress').disabled=$('emailConnect').disabled;
    $('emailConfirmForm').hidden=!email.pending || email.active;
    $('emailCode').disabled=$('emailConfirm').disabled=$('emailConnect').disabled;
    $('webhookForm').hidden=webhook.active;
    urlField.disabled=$('webhookConnect').disabled;
    signingField.disabled=signingField.hidden || urlField.disabled;
    $('telegramConnect').hidden=telegram.active;
    const link=$('telegramLink');
    link.hidden=!telegram.pending || !telegram.link || telegram.active;
    if (telegram.link) link.href=telegram.link;
    else link.removeAttribute('href');
    $('telegramRefresh').hidden=!telegram.pending || telegram.active;
    $('telegramRefresh').disabled=Boolean(telegram.busy);
    $('pushConnect').hidden=push.active;
    if (push.enabled && !pushAvailable()) {
      $('pushConnect').disabled=true;
      if (!push.active && !push.feedback) $('pushFeedback').textContent=t('watchPushUnsupported');
    }
  }

  async function request(channel,method,body) {
    const response=await fetch('/api/alerts/'+channel.kind,{method,cache:'no-store',credentials:'omit',
      signal:AbortSignal.timeout(15000),
      headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined});
    const value=await response.json().catch(()=>({}));
    if (!response.ok || typeof value.enabled!=='boolean' || typeof value.active!=='boolean') {
      throw Error(value.error || 'watchAlertUnavailable');
    }
    channel.enabled=value.enabled;
    channel.active=value.active;
    channel.pending=Boolean(value.pending);
    if (value.publicKey && /^[A-Za-z0-9_-]{87}$/.test(value.publicKey)) channel.publicKey=value.publicKey;
    if (!channel.pending) channel.link='';
    if (value.link && /^https:\/\/t\.me\/[A-Za-z0-9_]{5,32}\?start=isup_[a-f0-9]{32}$/.test(value.link)) channel.link=value.link;
  }

  async function load() {
    if (loaded) return;
    loaded=true;
    await Promise.all(channels.map(async channel=>{
      try { await request(channel,'GET'); channel.checked=true; }
      catch { loaded=false; }
    }));
    render();
    sync();
  }

  function sync() {
    if (!channels.some(channel=>channel.enabled && (channel.active || channel.pending))) return;
    clearTimeout(pendingTimer);
    pendingTimer=setTimeout(()=>{
      updates=updates.then(()=>Promise.all(channels.map(async channel=>{
        if (!channel.enabled || channel.busy || !channel.active && !channel.pending) return;
        try {
          await request(channel,'PUT',getSettings());
          if (channel.feedback==='watchAlertSyncFailed') channel.feedback='';
        } catch { channel.feedback='watchAlertSyncFailed'; }
        render();
      })));
    },400);
  }

  function authenticate(channel) {
    if (token) return true;
    token=Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,'0')).join('');
    try { localStorage.setItem(tokenKey,token); return true; }
    catch { token=null; channel.feedback='watchAlertStorageUnavailable'; render(); return false; }
  }

  async function act(channel,method,body,initial,success) {
    if (channel.busy) return false;
    channel.busy=true;
    channel.feedback=initial;
    render();
    try {
      await updates;
      await request(channel,method,body);
      channel.feedback=success;
      return true;
    } catch (error) {
      channel.feedback=error.message.startsWith('watchAlert')?error.message:'watchAlertSaveFailed';
      return false;
    } finally { channel.busy=false; render(); }
  }

  function start(channel,body,initial) {
    const settings=getSettings();
    if (!settings.targets.length) {
      channel.feedback='watchAlertFollowFirst';
      render();
      return false;
    }
    if (!channel.enabled || !authenticate(channel)) return false;
    return act(channel,'POST',{...settings,...body},initial,'');
  }

  $('webhookForm').onsubmit=async event=>{
    event.preventDefault();
    if (!await start(webhook,{url:urlField.value.trim(),signingKey:signingField.hidden?'':signingField.value.trim()},'watchWebhookTesting')) return;
    urlField.value='';
    signingField.value='';
    signingField.hidden=true;
    render();
    sync();
  };

  urlField.oninput=()=>{
    let host;
    try { host=new URL(urlField.value.trim()).hostname; } catch {}
    signingField.hidden=!['open.feishu.cn','open.larksuite.com','oapi.dingtalk.com'].includes(host);
    if (signingField.hidden) signingField.value='';
    signingField.disabled=signingField.hidden || urlField.disabled;
  };

  $('emailForm').onsubmit=async event=>{
    event.preventDefault();
    if (await start(email,{address:$('emailAddress').value.trim()},'watchAlertSendingEmail')) sync();
  };
  $('emailConfirmForm').onsubmit=async event=>{
    event.preventDefault();
    if (await act(email,'POST',{action:'confirm',code:$('emailCode').value},'','')) {
      $('emailAddress').value=$('emailCode').value='';
      sync();
    }
  };
  $('telegramConnect').onclick=async()=>{
    if (await start(telegram,{},'')) sync();
  };
  function refreshTelegram() {
    if (telegram.pending && !telegram.busy) return act(telegram,'GET',null,'','');
  }
  $('telegramRefresh').onclick=refreshTelegram;
  window.addEventListener('focus',refreshTelegram);

  $('pushConnect').onclick=async()=>{
    if (push.busy || !push.enabled || !pushAvailable()) return;
    const settings=getSettings();
    if (!settings.targets.length) {
      push.feedback='watchAlertFollowFirst';
      render();
      return;
    }
    if (!authenticate(push)) return;
    push.busy=true;
    push.feedback='';
    render();
    let created;
    try {
      const permission=await Notification.requestPermission();
      if (permission!=='granted') {
        push.feedback=permission==='denied'?'watchPushDenied':'watchPushPermission';
        return;
      }
      const {pushManager}=await pushRegistration();
      const raw=atob(push.publicKey.replaceAll('-','+').replaceAll('_','/'));
      const applicationServerKey=Uint8Array.from(raw,char=>char.charCodeAt(0));
      const old=await pushManager.getSubscription();
      await old?.unsubscribe();
      created=await pushManager.subscribe({userVisibleOnly:true,applicationServerKey});
      await request(push,'POST',{...getSettings(),subscription:created.toJSON()});
      sync();
    } catch (error) {
      await created?.unsubscribe().catch(()=>{});
      push.feedback=/^watch(?:Push|Alert)/.test(error.message)?error.message:'watchPushFailed';
    } finally {push.busy=false;render();}
  };
  window.addEventListener('focus',()=>{
    if (push.active && !push.busy) void act(push,'GET',null,'','');
  });

  for (const channel of channels) {
    $(channel.kind+'Disconnect').onclick=async()=>{
      if (!channel.active && !channel.pending) return;
      if (!await act(channel,'DELETE',null,'','watchAlertDisabled')) return;
      if (channel===email) $('emailCode').value='';
      if (channel===push && pushAvailable()) {
        try {
          const registration=await navigator.serviceWorker.getRegistration();
          const subscription=await registration?.pushManager.getSubscription();
          await subscription?.unsubscribe();
        } catch { /* The server-side subscription has already been removed. */ }
      }
    };
  }
  window.addEventListener('online',()=>{
    if (loaded) sync();
    else void load();
  });
  return {load,render,sync};
}
