import {cloudName} from './registry.js';
import {incidentPath} from './incident-path.js';
import {formatTime,t} from './shell.js';
import {route,viewHref} from './routes.js';
import {onRoute} from './navigation.js';
import {watchRegions} from './watch-targets.js';

const $=id=>document.getElementById(id);
let snapshot;
let request;
let lastRequest=0;

function node(tag,text,className) {
  const el=document.createElement(tag);
  if (text!==undefined && text!==null) el.textContent=text;
  if (className) el.className=className;
  return el;
}
function statusLabel(data) {
  if (!data) return t(request?'loading':'observeState_unavailable');
  if (data.state!=='fresh') return t('observeState_'+data.state);
  if (!data.samples.some(sample=>sample.state==='clean' || sample.state==='abnormal')) return t('observeState_insufficient');
  return t('observeState_clear');
}
function vendorName(id) {
  return cloudName(id,document.documentElement.lang);
}
function region(sample) {
  const label=watchRegions[sample.region]?.[0];
  return [t(label || 'observeGlobalEndpoint'),sample.zone].filter(Boolean).join(' · ');
}
function placedBadge(clue) {
  const {state,eventId}=clue.official || {state:'unknown'};
  const label=t('observeOfficial_'+state);
  const badge=node(eventId?'a':'span',label,'service-status '+(state==='unreported'?'observe-unreported':'unknown'));
  if (eventId) badge.href=incidentPath(eventId);
  return badge;
}
function clueRow(clue,compact=false) {
  const row=node('article',null,'observe-clue');
  const line=node('div',null,'observe-clue-heading');
  const target=node(compact?'a':'h3',clue.host,'mono');
  if (compact) target.href=viewHref('observe');
  line.append(target,placedBadge(clue));
  const metrics=t('observeFailedCount',{failed:clue.failed,seen:clue.seen});
  const reason=[clue.serverErrors?t('observe5xx',{n:clue.serverErrors}):'',clue.transportErrors?t('observeTransport',{n:clue.transportErrors}):''].filter(Boolean);
  const since=clue.since?formatTime(clue.since,{dateStyle:'medium',timeStyle:'short'}):'';
  row.append(line,node('p',[...reason,metrics].join(' · ')),node('small',[
    vendorName(clue.provider),region(clue),since && t('observeSince',{time:since}),
  ].filter(Boolean).join(' · ')));
  return row;
}

function render() {
  const {clues=[],samples=[],collectedAt}=snapshot || {};
  const empty=()=>node('p',statusLabel(snapshot),'observe-empty');
  $('observeList').replaceChildren(...(clues.length?clues.map(clue=>clueRow(clue)):[empty()]));
  $('cloudObserveList').replaceChildren(...(clues.length?clues.slice(0,3).map(clue=>clueRow(clue,true)):[empty()]));
  const unknown=clues.filter(clue=>clue.official?.state==='unreported').length;
  $('observeCount').className=unknown?'service-status observe-unreported':'';
  $('observeCount').textContent=unknown?t('observeUnreportedCount',{n:unknown}):clues.length?t('observeCount',{n:clues.length}):'';
  $('observeSamples').hidden=!samples.length;
  if (!samples.length) return;
  $('observeTime').textContent=collectedAt?t('observeCollected',{time:formatTime(collectedAt,{dateStyle:'medium',timeStyle:'short'})}):'';
  $('observeSampleRows').replaceChildren(...samples.map(sample=>{
    const row=node('div',null,'observe-sample');
    const key=sample.confirmed?'confirmed':sample.state;
    const label=node('span',t('observeSample_'+key),'service-status '+(key==='clean' && snapshot.state==='fresh'?'operational':'unknown'));
    const host=node('strong',sample.host,'mono');
    const identity=node('div');
    identity.append(host,node('small',vendorName(sample.provider)+' · '+region(sample)));
    row.append(identity,label);
    if (Number.isInteger(sample.seen)) row.append(node('small',t('observeFailedCount',{failed:sample.failed,seen:sample.seen})));
    return row;
  }));
}
function relevant() {return ['cloud','region','observe'].includes(route().parts[0]);}
async function refresh() {
  if (!navigator.onLine || !relevant() || request || Date.now()-lastRequest<45000 || document.hidden) return;
  lastRequest=Date.now();
  const controller=new AbortController();
  request=controller;
  if (!snapshot) render();
  try {
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(16000)]);
    const response=await fetch('/api/observe',{signal});
    if (!response.ok) throw Error('Observation source unavailable');
    const payload=await response.json();
    if (!Array.isArray(payload?.samples) || !Array.isArray(payload?.clues)) throw Error('Invalid observation data');
    if (request!==controller || !navigator.onLine) return;
    snapshot=payload;
    // Until scheduled collection is configured there is nothing to show; hide the entry points instead of
    // advertising an empty feature.
    document.documentElement.toggleAttribute('data-observe-off',payload.state==='unconfigured');
  } catch {
    if (request===controller) retainSnapshot();
  } finally {
    if (request===controller) {request=null;render();}
  }
}
function retainSnapshot() {
  snapshot={...snapshot,state:snapshot?.collectedAt?'stale':'unavailable',clues:[]};
}
onRoute(refresh);
window.addEventListener('online',()=>{lastRequest=0;void refresh();});
window.addEventListener('offline',()=>{
  request?.abort();
  request=null;
  retainSnapshot();
  render();
});
document.addEventListener('isup-settings',render);
document.addEventListener('visibilitychange',refresh);
setInterval(refresh,60000);
render();
void refresh();
