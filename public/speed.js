import {byId as $,element as node} from './dom.js';
import {historyByExit,runSpeedMeasurement} from './speed-measure.js';
import {route} from './routes.js';
import {onRoute} from './navigation.js';
import {t,formatTime} from './shell.js';

const key = 'isup-speed-history-v1';
const metrics = [
  ['download','speedDownload','Mbps'],['upload','speedUpload','Mbps'],
  ['latency','speedLatency','ms'],['jitter','speedJitter','ms'],
];
// Latency while downloading and uploading, shown beside idle latency; saved with each reading but not required for a
// complete one.
const loadedMetrics = [['loadedDownload','speedLoadedDownload'],['loadedUpload','speedLoadedUpload']];
const direction={download:'↓',upload:'↑'};
const stateLabels = {idle:'speedIdle',latency:'speedMeasuringLatency',download:'speedMeasuringDownload',upload:'speedMeasuringUpload',
  complete:'speedComplete',partial:'speedPartial',failed:'speedFailed',cancelled:'speedCancelled',offline:'offlineLabel'};
let current = {phase:'idle',progress:0};
let controller;
let samples = [];

const validExit=exit=>typeof exit?.ip==='string' && exit.ip.length<=45 && /^[\da-f.:]+$/i.test(exit.ip) &&
  (exit.asn==null || Number.isInteger(exit.asn)) && (exit.country==null || /^[A-Z]{2}$/.test(exit.country));
function readHistory() {
  try {
    const entries = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(entries) ? entries.filter(entry=>Number.isFinite(entry?.time) &&
      Number.isFinite(new Date(entry.time).valueOf()) && metrics.some(([field])=>Number.isFinite(entry[field]) && entry[field]>=0))
      .map(entry=>validExit(entry.exit)?entry:{...entry,exit:undefined}).slice(0,12) : [];
  } catch { return null; }
}
let history = readHistory() || [];
async function updateHistory(change) {
  function save() {
    history=change(readHistory() || history);
    try { localStorage.setItem(key,JSON.stringify(history)); } catch { /* Keep in memory. */ }
    renderHistory();
  }
  if (navigator.locks) {
    try { await navigator.locks.request(key,save); return; } catch { /* Storage remains usable without a lock. */ }
  }
  save();
}
function format(value) {
  return Number.isFinite(value) ? new Intl.NumberFormat(document.documentElement.lang,{maximumFractionDigits:1}).format(value) : '—';
}
function renderHistory() {
  $('clearSpeed').disabled = !history.length;
  $('speedHistory').replaceChildren(...(history.length ? history.map(item=>{
    const row=node('div',null,'speed-history-row');
    const date=node('time',formatTime(item.time,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}));
    date.dateTime=new Date(item.time).toISOString();
    const values=document.createElement('ul');
    // The date, and under it the exit the test left from (tests from before exits were kept have none).
    const when=node('div',null,'speed-history-when');
    when.append(date);
    if (item.exit?.ip) {
      const exit=node('small',exitLabel(item.exit),'speed-history-exit mono');
      exit.title=t('speedExitTitle');
      when.append(exit);
    }
    for (const [field,label,unit] of metrics.slice(0,3)) {
      const value=format(item[field]);
      const text=value==='—'?value:value+(field==='latency'?' '+unit:'');
      const itemLabel=t(label)+' '+(value==='—'?t('scoreUnknown'):value+' '+unit);
      const itemValue=node('li',[direction[field],text].filter(Boolean).join(' '));
      itemValue.setAttribute('title',itemLabel);
      itemValue.setAttribute('aria-label',itemLabel);
      values.append(itemValue);
    }
    row.append(when,values);
    return row;
  }) : [node('p',t('speedEmptyHistory'),'speed-note')]));
  renderByExit();
}
function exitLabel(exit) {
  return [exit.asn?'AS'+exit.asn:null,exit.country,exit.ip].filter(Boolean).join(' · ');
}
// With tests through more than one exit (a VPN on and off, two networks), their medians side by side.
function renderByExit() {
  const groups=historyByExit(history);
  const box=$('speedByExit');
  box.hidden=groups.length<2;
  if (box.hidden) { box.replaceChildren(); return; }
  const list=node('ul');
  for (const group of groups) {
    const item=node('li');
    item.append(node('strong',exitLabel(group.exit),'mono'),
      node('span',t('speedByExitLine',{n:group.count,down:format(group.download),up:format(group.upload),
        latency:format(group.latency),loaded:format(group.loadedDownload)})));
    list.append(item);
  }
  box.replaceChildren(node('h3',t('speedByExit')),list,node('p',t('speedByExitNote'),'speed-note'));
}
function renderLoaded() {
  const box=$('speedLoaded');
  const rows=loadedMetrics.filter(([field])=>Number.isFinite(current[field]));
  box.hidden=!rows.length;
  if (!rows.length) { box.replaceChildren(); return; }
  const list=node('dl');
  for (const [field,label] of rows) {
    const item=node('div');
    const rise=Number.isFinite(current.latency)?current[field]-current.latency:null;
    item.append(node('dt',t(label)),node('dd',format(current[field])+' ms'+(Number.isFinite(rise) && rise>=0?' · '+t('speedLoadedRise',{ms:format(rise)}):'')));
    list.append(item);
  }
  box.replaceChildren(list,node('p',t('speedLoadedNote'),'speed-note'));
}
function renderChart() {
  if (!samples.length) {
    $('speedChart').replaceChildren();
    $('speedChartCaption').textContent=t('speedNoSamples');
    return;
  }
  const values=samples.map(sample=>sample.value);
  const max = Math.max(1,...values);
  $('speedChart').replaceChildren(...samples.map(({value},i)=>{
    const col=node('span');
    col.title=t('speedIndividualSample',{n:i+1,value:format(value)});
    col.style.setProperty('--height',Math.max(2,value/max*100)+'%');
    return col;
  }));
  $('speedChartCaption').textContent=t(samples.every(sample=>sample.interval)?'speedIntervalSamples':'speedSamples',
    {count:samples.length,min:format(Math.min(...values)),max:format(Math.max(...values))});
}
function render() {
  const state=t(stateLabels[current.phase]);
  if ($('speedState').textContent!==state) $('speedState').textContent=state;
  $('speedState').dataset.phase=current.phase;
  $('speedNode').textContent=[current.edge && t('speedEdge',{colo:current.edge.colo}),current.edge?.city,'speed.cloudflare.com']
    .filter(Boolean).join(' · ');
  $('speedProgress').value=current.progress;
  $('speedProgress').setAttribute('aria-label',t('speedProgress'));
  $('speedMetrics').replaceChildren(...metrics.map(([field,label,unit])=>{
    const group=node('div');
    group.dataset.metric=field;
    group.append(node('dt',t(label)),node('dd',format(current[field])),node('small',unit));
    return group;
  }));
  $('speedWarning').hidden=!current.uploadSuspect;
  // A phase whose larger transfers failed rests on a short one, which reads low on a fast connection.
  $('speedCutShort').replaceChildren(...(controller?[]:current.cutShort || []).map(phase=>
    node('p',t(phase==='download'?'speedCutShortDownload':'speedCutShortUpload'),'speed-warning')));
  renderLoaded();
  $('startSpeed').disabled=Boolean(controller);
  $('startSpeed').textContent=t(controller?'speedRunning':current.phase==='idle'?'speedRun':'speedRepeat');
  $('cancelSpeed').hidden=!controller;
  renderChart();
}
async function start() {
  if (controller || !navigator.onLine) return;
  const active=new AbortController();
  controller=active;
  samples=[];
  current={phase:'latency',progress:0};
  render();
  try {
    const result=await runSpeedMeasurement(active.signal,{
      onUpdate(update) {
        current=update;
        render();
      },
      onSample(batch) {
        samples=[...samples,...batch.filter(sample=>Number.isFinite(sample.value))].slice(-18);
        renderChart();
      },
    });
    const number=metrics.filter(([field])=>Number.isFinite(result[field])).length;
    const complete=number===metrics.length && !result.cutShort.length;
    current={...result,phase:complete?'complete':number?'partial':'failed',progress:number?1:0};
    if (number) {
      const reading={time:Date.now(),...Object.fromEntries([...metrics,...loadedMetrics].map(([field])=>[field,result[field]]))};
      if (result.exit) reading.exit=result.exit;
      // Keep an implausible upload out of the history so it does not skew later comparisons.
      if (result.uploadSuspect) reading.upload=null;
      await updateHistory(previous=>[reading,...previous].slice(0,12));
    }
  } catch {
    current={...current,phase:active.signal.reason==='offline'?'offline':active.signal.aborted?'cancelled':'failed'};
  } finally {
    controller=null;
    render();
  }
}
$('startSpeed').onclick=()=>void start();
$('cancelSpeed').onclick=()=>controller?.abort();
$('clearSpeed').onclick=()=>void updateHistory(()=>[]);
document.addEventListener('isup-settings',()=>{render();renderHistory();});
onRoute(()=>{
  if (route().parts.join('/')!=='mine/speed') controller?.abort();
});
window.addEventListener('offline',()=>controller?.abort('offline'));
window.addEventListener('storage',event=>{
  if (event.key!==key && event.key!==null) return;
  history=readHistory() || history;
  renderHistory();
});
render();
renderHistory();
