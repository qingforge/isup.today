import {incidentPath} from './incident-path.js';
import {formatTime,t} from './shell.js';
import {route} from './routes.js';
import {prepareShare,serviceNames,shareId,sharedTools} from './share-model.js';

const byId=id=>document.getElementById(id);
const dialog=byId('shareDialog');
const copy=byId('shareCopy');
const address=byId('shareUrl');
const masked=byId('shareMask');
let sharing;
let readyPath;
let readyExpiry;
let pending;
let copying;
let loadedKey;
let loading;
let loadedReport;

function node(tag,value,className) {
  const element=document.createElement(tag);
  if (value!==undefined && value!==null) element.textContent=value;
  if (className) element.className=className;
  return element;
}
function title(report) {
  if (report.kind==='incident') return report.title;
  if (report.kind==='egress') return t('shareServiceTitle',{name:serviceNames[report.service]});
  return t('shareToolTitle',{name:t(report.tool)});
}
function reportContents(report) {
  const root=node('div',null,'share-contents');
  if (report.kind==='incident') {
    root.append(node('p',t('sharePublicIncident')));
    return root;
  }
  if (report.kind==='egress') {
    root.append(node('p',t('shareObserved',{checked:report.checked,total:report.total,n:report.exits.length})));
    if (Number.isInteger(report.score)) root.append(node('p',t('trustScore')+' · '+report.score+'/100'));
    const list=node('ul',null,'share-exits');
    for (const [index,{ip,asn,country,hosts}] of report.exits.entries()) {
      const row=node('li');
      const identity=node('div',null,'share-exit-identity');
      if (report.exits.length>1) identity.append(node('span',t('shareExitIndex',{n:index+1})));
      identity.append(node('strong',ip,'mono'));
      row.append(identity);
      const facts=[asn,country,Number.isInteger(hosts)?t('shareHosts',{n:hosts}):''].filter(Boolean);
      if (facts.length) row.append(node('span',facts.join(' · ')));
      list.append(row);
    }
    root.append(list,node('p',t(report.masked?'shareMaskedLabel':'shareExactLabel'),'share-note'));
    return root;
  }
  root.append(report.targetRedacted?node('p',t('shareHiddenTarget'),'share-note'):node('p',report.target,'mono'));
  const labels={samples:'probeCount',replies:'probeResponses',status:'probeResponse',hops:'probeHop',port:'port',originAsn:'bgpOrigin',origins:'bgpOrigin',registered:'registryRegistered'};
  if (report.tool==='scan') Object.assign(labels,{samples:'scanPortCount',replies:'scan_open',
    timeouts:'scan_timeout',refused:'scan_refused',unconfirmed:'scan_unknown'});
  const list=node('dl',null,'share-stats');
  for (const [key,value] of Object.entries(report.metrics)) {
    const row=node('div');
    const valueLabel=key==='elapsed'?value+' ms':typeof value==='boolean'?t(value?'shareYes':'shareNo'):String(value);
    row.append(node('dt',t(key==='elapsed'?'probeLatency':labels[key])),node('dd',valueLabel));
    list.append(row);
  }
  if (report.dns.length) {
    for (const {type,count,status} of report.dns) {
      const row=node('div');
      row.append(node('dt',type),node('dd',[status,Number.isInteger(count)?t('dnsLookupCount',{n:count}):''].filter(Boolean).join(' · ') || '—'));
      list.append(row);
    }
  }
  if (list.childElementCount) root.append(list);
  return root;
}

function updateModal() {
  if (!sharing) return;
  const incident=sharing.kind==='incident';
  const preview=incident?sharing:prepareShare({...sharing,masked:masked.checked});
  byId('shareSubtitle').textContent=title(sharing);
  byId('shareMaskRow').hidden=incident;
  byId('sharePreview').replaceChildren(preview?reportContents(preview):node('p',t('shareInvalid')));
  byId('shareExpiry').textContent=incident?t('shareOfficialCurrent'):readyExpiry?
    t('shareExpiryAt',{time:formatTime(readyExpiry,{dateStyle:'medium',timeStyle:'short'})}):t('shareThirtyDays');
  copy.disabled=Boolean(pending || copying) || !preview || (!navigator.onLine && !readyPath);
  masked.disabled=Boolean(pending || copying);
  copy.textContent=t(pending?'shareSaving':copying?'shareCopying':readyPath?'shareCopyLink':'shareCreateLink');
  address.value=readyPath?new URL(readyPath,location.origin).href:'';
}
function show(data) {
  sharing=structuredClone(data);
  pending=null;
  copying=null;
  readyPath=data.kind==='incident'?data.path:null;
  readyExpiry=null;
  masked.checked=true;
  byId('shareStatus').textContent='';
  updateModal();
  if (!dialog.open) dialog.showModal();
  copy.focus();
}
export function openShare(report) {
  if (prepareShare({...report,masked:true})) show(report);
}
export function setToolShare(report) {
  const trigger=byId('toolShare');
  trigger.hidden=!report || !prepareShare({...report,masked:true});
  trigger.onclick=report?()=>openShare(report):null;
}
export function openIncidentShare(event) {
  if (event?.id && event.title) show({kind:'incident',title:event.title,path:incidentPath(event.id)});
}
masked.addEventListener('change',()=>{
  readyPath=null;
  readyExpiry=null;
  byId('shareStatus').textContent='';
  updateModal();
});
dialog.addEventListener('close',()=>{
  if (dialog.open) return;
  sharing=null;
  pending=null;
  copying=null;
  readyPath=null;
  readyExpiry=null;
});
copy.addEventListener('click',async()=>{
  if (!sharing || pending || copying || (!navigator.onLine && !readyPath)) return;
  const restoreFocus=document.activeElement===copy;
  const item=sharing;
  if (!readyPath) {
    const preview=prepareShare({...item,masked:masked.checked});
    if (!preview) return;
    const record={};
    pending=record;
    updateModal();
    try {
      const response=await fetch('/api/shares',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(preview),signal:AbortSignal.timeout(15000),
      });
      const data=await response.json();
      if (pending!==record || sharing!==item) return;
      if (!response.ok) throw Error(t(data.error || 'shareUnavailable'));
      const prefix=item.kind==='egress'?'/r/':'/t/'+item.tool+'/';
      if (typeof data.path!=='string' || !data.path.startsWith(prefix) || !shareId.test(data.path.slice(prefix.length)) ||
          !(Date.parse(data.expiresAt)>Date.now())) throw Error(t('shareUnavailable'));
      readyPath=data.path;
      readyExpiry=data.expiresAt;
    } catch (error) {
      if (pending===record) byId('shareStatus').textContent=error.message || t('shareUnavailable');
    } finally {
      if (pending===record) {
        pending=null;
        updateModal();
      }
    }
  }
  if (!readyPath || sharing!==item) return;
  const attempt={};
  const value=address.value;
  copying=attempt;
  updateModal();
  let copied=false;
  try {
    await navigator.clipboard.writeText(value);
    copied=true;
  } catch { /* The link can be copied manually below. */ }
  if (copying!==attempt || !dialog.open || sharing!==item) return;
  copying=null;
  updateModal();
  if (copied) {
    if (restoreFocus && [document.body,dialog].includes(document.activeElement)) copy.focus({preventScroll:true});
    byId('shareStatus').textContent=t('shareCopied');
  } else {
    address.focus();
    address.select();
    byId('shareStatus').textContent=t('shareCopyManually');
  }
});

function renderReport() {
  const detail=byId('sharedDetails');
  const output=byId('sharedContent');
  const heading=byId('sharedTitle');
  if (!loadedReport) {
    heading.textContent=t('shareResult');
    detail.textContent='';
    output.replaceChildren(node('p',t(loading?'loading':'shareMissing')));
    return;
  }
  const {report,createdAt,expiresAt}=loadedReport;
  heading.textContent=title(report);
  document.title=heading.textContent+' · isup.today';
  const date=value=>formatTime(value,{dateStyle:'medium',timeStyle:'short'});
  detail.textContent=t('shareDates',{created:date(createdAt),expires:date(expiresAt)});
  const href=report.kind==='egress'?'#network/'+report.service:'#tools/'+report.tool;
  const back=node('a',t(report.kind==='egress'?'shareOpenService':'shareOpenTool'),'quiet-action');
  back.href=href;
  output.replaceChildren(reportContents(report),back);
}
async function showReport() {
  const {parts:[page,kind,id]}=route();
  if (page!=='shared') {
    loading?.abort();
    loading=null;
    loadedKey=null;
    loadedReport=null;
    return;
  }
  const key=kind+'/'+id;
  if (key===loadedKey) {renderReport();return;}
  loadedKey=key;
  loadedReport=null;
  loading?.abort();
  loading=null;
  if ((kind!=='egress' && !sharedTools.has(kind)) || !shareId.test(id || '')) {renderReport();return;}
  const controller=new AbortController();
  loading=controller;
  renderReport();
  try {
    const response=await fetch('/api/shares/'+id,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])});
    if (!response.ok) return;
    const data=await response.json();
    if (loading!==controller || !Number.isFinite(Date.parse(data.createdAt)) || !(Date.parse(data.expiresAt)>Date.now())) return;
    const report=prepareShare(data.report);
    if (report && (report.kind==='egress'?'egress':report.tool)===kind) loadedReport={...data,report};
  } catch {
    // Keep the unavailable state.
  } finally {
    if (loading===controller) {
      loading=null;
      renderReport();
    }
  }
}

window.addEventListener('hashchange',showReport);
window.addEventListener('popstate',showReport);
window.addEventListener('online',updateModal);
window.addEventListener('offline',updateModal);
document.addEventListener('isup-settings',()=>{
  if (dialog.open) updateModal();
  if (route().parts[0]==='shared') renderReport();
});
void showReport();
