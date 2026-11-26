import {runSpeedMeasurement} from './speed-measure.js';
import {route} from './routes.js';
import {t,formatTime} from './shell.js';

const $ = id=>document.getElementById(id);
const key = 'isup-speed-history-v1';
const metrics = [
  ['download','speedDownload','Mbps'],['upload','speedUpload','Mbps'],
  ['latency','speedLatency','ms'],['jitter','speedJitter','ms'],
];
const direction={download:'↓',upload:'↑'};
const stateLabels = {idle:'speedIdle',latency:'speedMeasuringLatency',download:'speedMeasuringDownload',upload:'speedMeasuringUpload',
  complete:'speedComplete',partial:'speedPartial',failed:'speedFailed',cancelled:'speedCancelled',offline:'offlineLabel'};
let current = {phase:'idle',progress:0};
let controller;
let samples = [];

function readHistory() {
  try {
    const entries = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(entries) ? entries.filter(entry=>Number.isFinite(entry?.time) &&
      Number.isFinite(new Date(entry.time).valueOf()) && metrics.some(([field])=>Number.isFinite(entry[field]) && entry[field]>=0)).slice(0,12) : [];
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
function node(tag,text,className) {
  const item=document.createElement(tag);
  if (text!=null) item.textContent=text;
  if (className) item.className=className;
  return item;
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
    for (const [field,label,unit] of metrics.slice(0,3)) {
      const value=format(item[field]);
      const text=value==='—'?value:value+(field==='latency'?' '+unit:'');
      const itemLabel=t(label)+' '+(value==='—'?t('scoreUnknown'):value+' '+unit);
      const itemValue=node('li',[direction[field],text].filter(Boolean).join(' '));
      itemValue.setAttribute('title',itemLabel);
      itemValue.setAttribute('aria-label',itemLabel);
      values.append(itemValue);
    }
    row.append(date,values);
    return row;
  }) : [node('p',t('speedEmptyHistory'),'speed-note')]));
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
    current={...result,phase:number===metrics.length?'complete':number?'partial':'failed',progress:number?1:0};
    if (number) {
      const reading={time:Date.now(),...Object.fromEntries(metrics.map(([field])=>[field,result[field]]))};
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
window.addEventListener('hashchange',()=>{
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
