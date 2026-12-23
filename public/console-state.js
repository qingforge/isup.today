import {baseLanguage} from './registry.js';
import {t} from './shell.js';

const statusCache = 'isup-public-status-v1';
const statusPath = '/api/status';
const onlineActions = [
  '#runOverview','#runQuick','#runSelected','#runAll','#run','#checkBaseline','#checkMineBaseline',
  '#runDns','#runRtc','#runRelay','#runDnsCompare','#startSpeed','#read','#measureSubmit',
  '#ipLookup button[type=submit]','#ipLookup button:not([type])','[data-online-action]',
].join(',');
const offlineActions = new Set();
const installButton = document.getElementById('installApp');
const installHelp = document.getElementById('installHelp');
let installRequest;
const standalone=()=>window.matchMedia('(display-mode: standalone)').matches || navigator.standalone===true;

function updateInstallButton() {
  installButton.hidden=standalone() || !('serviceWorker' in navigator);
  installHelp.hidden=true;
  installButton.setAttribute('aria-expanded','false');
}
window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  installRequest=event;
  updateInstallButton();
});
window.addEventListener('appinstalled',()=>{
  installRequest=null;
  updateInstallButton();
});
installButton.addEventListener('click',async()=>{
  const pending=installRequest;
  installRequest=null;
  if (pending) {
    try {
      await pending.prompt();
      return;
    } catch { /* Offer the browser menu if its prompt is unavailable. */ }
  }
  installHelp.textContent=t('installAppHelp');
  installHelp.hidden=false;
  installButton.setAttribute('aria-expanded','true');
});
updateInstallButton();
document.addEventListener('isup-settings',()=>{
  if (!installHelp.hidden) installHelp.textContent=t('installAppHelp');
});

export async function readStatusSnapshot() {
  try {
    const cache=await caches.open(statusCache);
    const response=await cache.match(statusPath);
    return await response?.json();
  } catch { return null; }
}

export async function saveStatusSnapshot(providers) {
  if (!providers.some(source=>source.fetchedAt)) return;
  async function write() {
    const cache=await caches.open(statusCache);
    const previous=await readStatusSnapshot();
    const latest=new Map((Array.isArray(previous?.providers)?previous.providers:[]).map(source=>[source.id,source]));
    for (const source of providers) {
      const savedTime=Date.parse(latest.get(source.id)?.fetchedAt);
      const receivedTime=Date.parse(source.fetchedAt);
      if (Number.isFinite(savedTime) && (!Number.isFinite(receivedTime) || savedTime>receivedTime)) continue;
      latest.set(source.id,{...source,availability:source.fetchedAt?'stale':'unavailable'});
    }
    await cache.put(statusPath,Response.json({providers:[...latest.values()]}));
  }
  try {
    if (navigator.locks) await navigator.locks.request(statusCache,write);
    else await write();
  } catch { /* The current page can still use the live status data. */ }
}

function applyOfflineState() {
  if (navigator.onLine) {
    for (const control of offlineActions) control.removeAttribute('aria-disabled');
    offlineActions.clear();
    return;
  }
  document.querySelectorAll(onlineActions).forEach(control=>{
    if (!control.hasAttribute('aria-disabled')) {
      control.setAttribute('aria-disabled','true');
      offlineActions.add(control);
    }
  });
  for (const control of offlineActions) if (!control.isConnected) offlineActions.delete(control);
}
function blockOfflineAction(event) {
  if (navigator.onLine) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}
document.addEventListener('click',event=>{
  if (event.target instanceof Element && event.target.closest(onlineActions)) blockOfflineAction(event);
},true);
document.addEventListener('submit',event=>{
  if (event.target.matches('#measureForm,#ipLookup,#manualVerifyForm')) blockOfflineAction(event);
},true);
const offlineObserver=new MutationObserver(applyOfflineState);
function syncConnectivity() {
  document.documentElement.toggleAttribute('data-offline',!navigator.onLine);
  offlineObserver.disconnect();
  applyOfflineState();
  if (!navigator.onLine) offlineObserver.observe(document.body,{childList:true,subtree:true});
}
window.addEventListener('online',syncConnectivity);
window.addEventListener('offline',syncConnectivity);
syncConnectivity();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').then(()=>navigator.serviceWorker.ready).then(({active})=>
    active?.postMessage({dictionary:'/i18n/'+baseLanguage(document.documentElement.lang)+'.json'}))
    .catch(()=>{ /* The site is also usable without offline installation. */ });
}
