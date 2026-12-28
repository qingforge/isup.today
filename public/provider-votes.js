import {candidates,voterFormat} from './provider-candidates.js';
import {route} from './routes.js';
import {onRoute} from './navigation.js';
import {t} from './shell.js';
import {localName} from './registry.js';

const legacyVoterKey='isup-provider-voter-v1';
const panel=document.getElementById('cloudCandidates');
const feedback=document.getElementById('cloudVoteStatus');
const cards=new Map();
let totals=null;
let selected=new Set();
let activeRequest;
let loadedAt=0;
let voter;
let legacyVoter;
let feedbackKey;

try {
  const saved=localStorage.getItem(legacyVoterKey);
  if (voterFormat.test(saved || '')) voter=legacyVoter=saved;
} catch { /* Votes can use a session cookie on this device. */ }

function releaseLegacyIdentity() {
  if (!legacyVoter) return;
  try { localStorage.removeItem(legacyVoterKey); } catch { /* Leave inaccessible storage alone. */ }
  legacyVoter=null;
}
function render() {
  feedback.hidden=!feedbackKey;
  feedback.textContent=feedbackKey?t(feedbackKey):'';
  for (const [id,{title,button,count}] of cards) {
    const item=candidates[id];
    const label=localName(item.names,document.documentElement.lang,item.name);
    const voted=selected.has(id);
    title.textContent=label;
    count.textContent=Number.isInteger(totals?.[id])?t('cloudVoteCount',{n:totals[id]}):'—';
    button.textContent=t(voted?'cloudVoteSelected':'cloudVoteWant');
    button.setAttribute('aria-pressed',String(voted));
    button.setAttribute('aria-label',t(voted?'cloudVoteRemove':'cloudVoteAdd',{name:label}));
    button.setAttribute('aria-disabled',String(!totals || activeRequest?.sending || !navigator.onLine));
  }
}

async function loadVote(method,vendor) {
  const sending=method==='POST';
  if (!navigator.onLine || activeRequest?.sending) return;
  if (sending && !totals) return;
  if (!sending && (activeRequest || route().parts[0]!=='cloud' || document.hidden || Date.now()-loadedAt<55000)) return;
  activeRequest?.controller.abort();
  const controller=new AbortController();
  const pending={controller,sending};
  activeRequest=pending;
  render();
  if (sending && !voter) voter=crypto.randomUUID().replaceAll('-','');
  const id=voter;
  const headers=id?{'X-Isup-Voter':id}:{};
  const body=sending?JSON.stringify({vendor,selected:!selected.has(vendor)}):undefined;
  if (sending) headers['Content-Type']='application/json';
  try {
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]);
    const response=await fetch('/api/provider-votes',{method,headers,body,signal});
    const data=await response.json();
    if (activeRequest!==pending) return;
    if (!response.ok) {
      feedbackKey=data.error==='cloudVoteLimited'?'cloudVoteLimited':'cloudVoteUnavailable';
      return;
    }
    if (!data.totals || !Array.isArray(data.selected) ||
      !Object.keys(candidates).every(key=>Number.isSafeInteger(data.totals[key]) && data.totals[key]>=0) ||
      !data.selected.every(key=>Object.hasOwn(candidates,key))) throw Error('Malformed response');
    if (data.session===true) {
      releaseLegacyIdentity();
      voter=null;
    }
    totals=data.totals;
    selected=new Set(data.selected);
    loadedAt=Date.now();
    feedbackKey=null;
  } catch {
    if (activeRequest===pending) feedbackKey='cloudVoteUnavailable';
  } finally {
    if (activeRequest===pending) {activeRequest=null;render();}
  }
}

for (const [id,item] of Object.entries(candidates)) {
  const card=document.createElement('article');
  card.dataset.vendor=id;
  const title=document.createElement('h3');
  const link=document.createElement('a');
  link.href=item.url;
  link.textContent=new URL(item.url).hostname;
  link.rel='noopener noreferrer';
  link.target='_blank';
  const footer=document.createElement('div');
  const count=document.createElement('small');
  const button=document.createElement('button');
  button.type='button';
  button.className='quiet-action';
  button.onclick=()=>void loadVote('POST',id);
  footer.append(count,button);
  card.append(title,link,footer);
  panel.append(card);
  cards.set(id,{title,button,count});
}
function refresh() {void loadVote('GET');}
if (cards.size) {
  document.addEventListener('isup-settings',render);
  onRoute(refresh);
  window.addEventListener('online',()=>{loadedAt=0;render();refresh();});
  window.addEventListener('offline',()=>{
    activeRequest?.controller.abort();
    activeRequest=null;
    render();
  });
  document.addEventListener('visibilitychange',refresh);
  render();
  panel.closest('.cloud-candidates').hidden=false;
  refresh();
  setInterval(refresh,60000);
}
