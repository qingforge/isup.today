// /me/cloud: latency from this browser to cloud regions, measured on demand against the regional endpoints in
// cloud-endpoints.js. Nothing goes through this site and nothing is kept: the requests go from the browser straight
// to each provider, and the results live only on the page.
import {t} from './shell.js';
import {route} from './routes.js';
import {onRoute} from './navigation.js';
import {cloudName} from './registry.js';
import {cloudEndpoints,cloudLatencyPlan,fastest,rankLatencies,requestsPerRun} from './cloud-endpoints.js';

const $=id=>document.getElementById(id);
let controller=null;
let results=[];
let state='idle';

function node(tag,text,className) {
  const value=document.createElement(tag);
  if (text!=null) value.textContent=text;
  if (className) value.className=className;
  return value;
}

// One request's time. A no-cors request reveals no status, only that an answer came back; any answer will do.
async function timed(url,signal) {
  const start=performance.now();
  await fetch(url,{mode:'no-cors',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',
    signal:AbortSignal.any([signal,AbortSignal.timeout(cloudLatencyPlan.timeout)])});
  return performance.now()-start;
}
async function measureEndpoint(endpoint,signal) {
  try {
    for (let index=0;index<cloudLatencyPlan.warmups;index++) await timed(endpoint.url,signal);
  } catch {
    signal.throwIfAborted();
    return {...endpoint,ms:null};
  }
  const samples=[];
  for (let index=0;index<cloudLatencyPlan.samples;index++) {
    try { samples.push(await timed(endpoint.url,signal)); }
    catch { signal.throwIfAborted(); }
  }
  return {...endpoint,ms:fastest(samples)};
}

async function run() {
  if (controller || !navigator.onLine) return;
  const active=new AbortController();
  controller=active;
  results=[];
  state='running';
  render();
  const queue=[...cloudEndpoints];
  try {
    await Promise.all(Array.from({length:cloudLatencyPlan.concurrency},async()=>{
      while (queue.length) {
        const endpoint=queue.shift();
        const result=await measureEndpoint(endpoint,active.signal);
        results.push(result);
        render();
      }
    }));
    state='done';
  } catch {
    state='cancelled';
  } finally {
    controller=null;
    render();
  }
}

const band=ms=>ms===null?'none':ms<120?'fast':ms<320?'medium':ms<600?'slow':'slower';

export function renderCloudLatency() {
  if (route().parts.join('/')!=='mine/cloud') return;
  render();
}

function render() {
  const button=$('startCloudLatency');
  if (!button) return;
  button.disabled=Boolean(controller);
  button.textContent=t(controller?'cloudLatencyRunning':state==='idle'?'cloudLatencyRun':'cloudLatencyRepeat');
  $('cancelCloudLatency').hidden=!controller;
  $('cloudLatencyStatus').textContent=state==='idle'?t('cloudLatencyIdle',{n:cloudEndpoints.length,requests:requestsPerRun}):
    state==='running'?t('cloudLatencyProgress',{done:results.length,total:cloudEndpoints.length}):
    state==='cancelled'?t('speedCancelled'):t('cloudLatencyDone',{n:results.filter(item=>item.ms!==null).length,total:cloudEndpoints.length});
  const ranked=rankLatencies(results);
  const longest=Math.max(1,...ranked.map(item=>item.ms ?? 0));
  const regions=new Intl.DisplayNames([document.documentElement.lang],{type:'region'});
  $('cloudLatencyResults').replaceChildren(...ranked.map(item=>{
    const row=node('li');
    row.dataset.band=band(item.ms);
    const name=node('span',null,'cloud-latency-name');
    name.append(node('strong',cloudName(item.provider,document.documentElement.lang,{short:true})),
      node('span',item.region,'mono'),node('small',item.city+' · '+regions.of(item.country)));
    const bar=node('span',null,'cloud-latency-bar');
    bar.setAttribute('aria-hidden','true');
    bar.style.setProperty('--share',(item.ms===null?0:item.ms/longest*100)+'%');
    const value=node('span',item.ms===null?t('cloudLatencyNoAnswer'):item.ms+' ms','cloud-latency-ms mono');
    row.title=new URL(item.url).hostname;
    row.append(name,bar,value);
    return row;
  }));
}

$('startCloudLatency')?.addEventListener('click',()=>void run());
$('cancelCloudLatency')?.addEventListener('click',()=>controller?.abort());
document.addEventListener('isup-settings',renderCloudLatency);
onRoute(()=>{ if (route().parts.join('/')!=='mine/cloud') controller?.abort(); });
window.addEventListener('offline',()=>controller?.abort());
