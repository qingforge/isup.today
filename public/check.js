// The check pages (/check): the service overview, one service, the host list and the public directory. "My network",
// the score, the self-checks and address lookups live in their own modules.
import {egressConsistency} from './egress-pools.js';
import {mountDnsComparison} from './dns-compare.js';
import {mountSplit} from './split.js';
import {button,byId as $,element} from './dom.js';
import {t,formatTime} from './shell.js';
import {route,viewHref} from './routes.js';
import {navigate,onRoute,setAddress} from './navigation.js';
import {discovery} from './discovery.js';
import {serviceProfiles as profiles} from './service-profiles.js';
import {address,matchingRanges,publicAddress} from './ip-address.js';
import {listSeparator} from './registry.js';
import {readEcho} from './echo.js';
import {originAsns,routingInfo} from './ip-lookup.js';
import {egressMetadata,openDetails} from './ip-details.js';
import {openManual} from './manual-check.js';
import {baseline,drawRing,echoFor,exitColor,hostDependency,hostProfile,hosts,isBusy,hostList,observed,observedGroups,probeStatuses,batchRun,save,states,traceSource} from './check-state.js';
import {onRegionPlaced,renderServiceAssessment,showRegionBadge} from './service-assessment.js';
import {detectBaseline,onBaseline,renderBaseline,renderDevice,renderMineExit,renderMineRoute} from './mine.js';
import {renderProbeResults,showRelay,showRtc} from './self-probes.js';

let profile = 'claude';
const profileHosts = () => hosts.filter(host => host.profile === profile);
const overviewHosts = hosts.map(host => host.host);
const pageSize = 8;
function view(host) {
  const r=states.get(host);
  if (!r) return t('unchecked');
  return r.ip ? '' : t(r.message);
}
function hostRow(h) {
  const row=element('div',undefined,'row');
  const target=element('div',undefined,'target'), rec=states.get(h.host);
  const icon=element('span',h.service==='Anthropic'?'✳':h.service.slice(0,1),'service-icon');
  icon.setAttribute('aria-hidden','true');
  icon.dataset.color=h.service==='Anthropic'?'clay':h.service==='WorkOS'?'violet':'blue';
  target.append(element('div',h.host,'mono'),element('div',(h.region || hostDependency(h))+(profiles[h.profile].core.includes(h.host)?t('coreHostSuffix'):''),'sub'));
  const state=element('div',view(h.host),'state');
  if (rec?.ip) {
    state.append(button(rec.ip+' · '+rec.colo,'ip-result mono',()=>openDetails(rec.ip,h.host,rec)),
      element('small',traceSource(rec.source)+(rec.echoHost?' · '+rec.echoHost:'')+' · '+formatTime(rec.time,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})));
  }
  const go=button(rec?.busy?t('checkRunning'):t('checkAction'),'action',()=>check(h.host));
  go.dataset.onlineAction='';
  go.disabled=Boolean(rec?.busy || batchRun.batch);
  go.hidden=Boolean(echoFor(h.host)?.manual);
  const manual=button(t('manualEcho'),'link',()=>openServiceManual(h.host));
  manual.disabled=Boolean(rec?.busy);
  const actions=element('div',undefined,'row-actions'); actions.append(go,manual);
  row.append(icon,target,state,actions);
  return row;
}
function discoveryRow(e) {
  const row=element('article',undefined,'entry directory-record');
  const target=element('strong',e.target,'mono directory-target');
  const kind=element('span',e.kind==='TEMPLATE' ? t('tenantTemplate') : e.kind,'kind');
  const detail=element('div',undefined,'directory-record-detail');
  detail.append(element('strong',directoryGroup(e.group)),element('span',t(e.note),'sub'));
  const sources=element('div',undefined,'sources');
  const urls=discovery.sources[e.group]||[];
  const hostCounts=new Map();
  for (const url of urls) {
    const h=new URL(url).hostname;
    hostCounts.set(h,(hostCounts.get(h)||0)+1);
  }
  for (const [i,url] of urls.entries()) {
    const parsed=new URL(url);
    const slug=hostCounts.get(parsed.hostname)>1 ? parsed.pathname.replace(/\/$/,'').split('/').filter(Boolean).at(-1) : '';
    const label=parsed.hostname+(slug?'/'+slug:'');
    const link=element('a',(i===0?t('directorySource'):'')+label,'source');
    link.title=url;
    link.setAttribute('aria-label',parsed.hostname+' · '+parsed.pathname);
    link.href=url; link.rel='noopener noreferrer'; link.target='_blank'; sources.append(link);
  }
  detail.append(sources);
  row.append(target,kind,detail);
  return row;
}
function directoryGroup(group) {
  return t(discovery.groupLabels[group] || group);
}
function comparison(results, total) {
  const consistency = egressConsistency(results.map(result=>result.ip));
  if (consistency.state === 'none') return t('noValidEcho');
  if (consistency.state === 'different') return t('differentEgress');
  if (consistency.state === 'pool') {
    const [pool] = consistency.pools.keys();
    return t('egressPoolMatch',{n:consistency.addresses,pool});
  }
  if (consistency.state === 'dualStack') return t('egressDualStack');
  if (results.length === total) return t('allEgressMatch');
  if (results.length === 1) return t('oneEgressResponse');
  return t('partialEgressMatch');
}
const serviceCards = new Map();
const matrixScopes=['global','us','europe','apac'];
let serviceCategory='all';
const categoryKeys={all:'serviceCategoryAll',assistant:'serviceCategoryAssistant',api:'serviceCategoryApi',cloud:'serviceCategoryCloud',dev:'serviceCategoryDev'};
const categories=Object.entries(categoryKeys).map(([category,label])=>{
  const count=Object.values(profiles).filter(profile=>category==='all' || profile.category===category).length;
  const choice=button('','quiet-action',()=>{serviceCategory=category;filterServices();});
  choice.type='button';
  $('serviceCategories').append(choice);
  return {category,label,count,choice};
});
function filterServices() {
  const query=$('serviceSearch').value.trim().toLowerCase();
  for (const {category,label,count,choice} of categories) {
    choice.textContent=t(label)+' '+count;
    choice.setAttribute('aria-pressed',String(category===serviceCategory));
  }
  let visible=0;
  for (const [id,card] of serviceCards) {
    const service=profiles[id];
    card.row.hidden=(serviceCategory!=='all' && service.category!==serviceCategory) ||
      ![service.name,...card.hosts.map(host=>host.host)].some(value=>value.toLowerCase().includes(query));
    if (!card.row.hidden) visible++;
  }
  $('serviceNoMatches').hidden=Boolean(visible);
}
$('serviceSearch').oninput=filterServices;
onRegionPlaced(()=>{
  for (const card of serviceCards.values()) showRegionBadge(card.regionBadge,card.hosts[0].profile,card.hosts.map(host=>host.host));
});
onBaseline(()=>renderOverview(isBusy()));

for (const [id, service] of Object.entries(profiles)) {
  const row = element('tr');
  const heading = element('th');
  heading.scope = 'row';
  const choice = element('input');
  choice.type = 'checkbox';
  choice.checked = true;
  choice.setAttribute('aria-label', service.name);
  const link = element('a', undefined, 'service-heading');
  link.href = viewHref('network/' + id);
  const logo = element('img');
  logo.src = '/media/' + service.logo + '.svg';
  logo.alt = '';
  link.append(logo,service.name);
  const regionBadge = element('span',undefined,'region-badge');
  regionBadge.hidden = true;
  heading.append(choice,link,regionBadge);
  const cells = matrixScopes.map(scope=>{
    const cell=element('td',undefined,'service-egress');
    cell.dataset.scope=scope;
    return [scope,cell];
  });
  const detail = element('td',undefined,'service-coverage');
  const action = element('td');
  const targets = hosts.filter(host=>host.profile===id);
  const check = button('', 'quiet-action', ()=>startOverview(targets.map(host=>host.host)));
  check.dataset.onlineAction='';
  action.append(check);
  row.dataset.service=id;
  row.append(heading,...cells.map(([,cell])=>cell),detail,action);
  $('egressProfiles').append(row);
  serviceCards.set(id,{row,cells,detail,choice,check,regionBadge,hosts:targets});
  choice.addEventListener('change',()=>updateServiceCards(isBusy()));
}

function updateServiceCards(busy) {
  const selected=[...serviceCards.values()].filter(card=>card.choice.checked);
  $('serviceSelectionCount').textContent=t('serviceSelectedCount',{n:selected.length,total:serviceCards.size});
  $('serviceSelectionHosts').textContent=t('serviceSelectedHosts',{n:selected.reduce((n,card)=>n+card.hosts.length,0)});
  $('runSelected').disabled = busy || !navigator.onLine || !selected.length;
  // With every service selected this would repeat the page's main "check all services" action.
  $('runSelected').hidden = selected.length === serviceCards.size;
  $('runQuick').disabled = busy || !navigator.onLine;
  for (const card of serviceCards.values()) {
    const records = card.hosts.map(host => states.get(host.host)).filter(Boolean);
    for (const [scope,cell] of card.cells) {
      const targets=card.hosts.filter(host=>host.scope===scope);
      const matched=targets.map(({host})=>states.get(host)).filter(Boolean);
      const addresses=[...new Set(matched.map(record=>record.ip).filter(Boolean))];
      const pending=matched.some(record=>record.busy);
      const state=t(pending?'checkPending':matched.length?'noEcho':targets.length?'unchecked':'serviceNoEndpoint');
      const manualOnly=profiles[card.hosts[0].profile].echo?.manual && targets.length && !addresses.length && !pending;
      if (manualOnly) {
        const verify=button(t('manualEcho'),'link',()=>openServiceManual(targets[0].host));
        verify.setAttribute('aria-label',t('manualEcho')+' '+profiles[card.hosts[0].profile].name);
        cell.replaceChildren(verify);
      } else cell.textContent=addresses.length>1?t('exitCount',{n:addresses.length}):addresses[0] || state;
      const echo=profiles[card.hosts[0].profile].echo;
      if (echo?.host && addresses.length) cell.title=t(echo.ruleSet?'serviceEchoRuleSet':'serviceEchoVia',{host:echo.host,rule:echo.ruleSet});
      else cell.removeAttribute('title');
      cell.classList.toggle('has-address',addresses.length>0);
      cell.classList.toggle('unmeasured-region',!targets.length);
      if (addresses.length===1) cell.style.setProperty('--exit-color',exitColor(addresses[0]));
      else cell.style.removeProperty('--exit-color');
    }
    card.detail.textContent=records.filter(record=>record.ip).length+' / '+card.hosts.length;
    showRegionBadge(card.regionBadge,card.hosts[0].profile,card.hosts.map(host=>host.host));
    card.check.disabled = busy;
    card.check.textContent = t('runCheck');
    card.check.setAttribute('aria-label',t('runCheck')+' '+profiles[card.hosts[0].profile].name);
  }
  filterServices();
}
// The hosts that reported an egress address: the first few inline, the rest one click away.
function egressTargets(names,shown=6) {
  const box=element('div',undefined,'egress-targets');
  const separator=listSeparator(document.documentElement.lang);
  box.append(names.slice(0,shown).join(separator));
  if (names.length>shown) {
    const more=element('details');
    more.append(element('summary',t('moreHosts',{n:names.length-shown})),element('span',names.slice(shown).join(separator)));
    box.append(more);
  }
  return box;
}

function renderOverview(busy) {
  renderServiceAssessment();
  const detected = [...states.entries()].filter(([, result]) => !result.busy);
  const groups = observedGroups();
  let direct = 0, manual = 0, missing = 0;
  for (const [, result] of detected) {
    if (!result.ip) { missing++; continue; }
    if (result.source === 'direct') direct++;
    else manual++;
  }
  drawRing($('egressRing'),groups,hosts.length,(direct+manual)+'/'+hosts.length);
  const {parts:[view,slug]}=route();
  if (view==='mine' && (!slug || slug==='exit')) renderMineExit(groups);
  if (view==='mine' && slug==='device') void renderDevice();
  const verified = [...groups.values()].flatMap(entries=>entries.map(([,result])=>result));
  const verdict = $('egressVerdict');
  verdict.textContent = !states.size ? t('egressPending') : !verified.length && busy ? t('egressRunning') : comparison(verified,hosts.length);
  const consistency = egressConsistency(verified.map(result=>result.ip));
  verdict.dataset.state = consistency.state === 'different' ? 'different' : verified.length === hosts.length ? 'same' : 'partial';
  const ipv4 = verified.filter(result=>!result.ip.includes(':'));
  const ipv6 = verified.filter(result=>result.ip.includes(':'));
  const metrics=[
    [t('validResponses'),direct+manual],
    [t('egressPools'),consistency.pools.size],
    [t('hostsNoResponse'),missing],
    [t('unchecked'),hosts.length-states.size],
  ];
  $('egressMetrics').replaceChildren(...metrics.map(([label,value])=>{
    const item=element('div');
    item.append(element('dt',label),element('dd',String(value)));
    return item;
  }));
  // One legend line per pool; a rotating pool is one exit, not dozens.
  $('egressLegend').replaceChildren(...[...consistency.pools].map(([pool,addresses])=>{
    const list=[...addresses];
    const hostCount=list.reduce((sum,ip)=>sum+(groups.get(ip)?.length || 0),0);
    const label=list.length===1 ? list[0] : pool+' · '+t('egressPoolAddresses',{n:list.length});
    const item=element('li',label+' · '+t('serviceHostCount',{n:hostCount}));
    item.style.setProperty('--exit-color',exitColor(list[0]));
    return item;
  }));
  const counts=[t('directChecksCount',{n:direct}),t('manualChecksCount',{n:manual})];
  for (const [version, results] of [['IPv4',ipv4],['IPv6',ipv6]]) {
    if (results.length) counts.push(t('ipVersionEgressCount',{version,n:new Set(results.map(result=>result.ip)).size}));
  }
  if (batchRun.batch) counts.unshift($('progress').textContent);
  $('egressCounts').textContent = counts.join(' · ');
  $('egressCounts').hidden = !detected.length && !batchRun.batch;
  $('runOverview').disabled = busy || $('checkBaseline').disabled;
  $('stopOverview').hidden = !batchRun.batch;
  $('stopOverview').disabled = batchRun.stopRequested;
  updateServiceCards(busy);
  if (observed.rtc && !probeStatuses.has('rtcResult')) showRtc();
  if (observed.relay && !probeStatuses.has('relayResult')) showRelay();
  $('addressSection').hidden = groups.size === 0;
  if (!groups.size) {
    $('egressGroups').replaceChildren();
    return;
  }
  $('egressGroups').replaceChildren(...[...groups].sort((a,b) => b[1].length-a[1].length).map(([ip, matches]) => {
    const entry = element('div',undefined,'egress-group');
    entry.style.setProperty('--exit-color',exitColor(ip));
    const version = ip.includes(':') ? 'IPv6' : 'IPv4';
    const reference = baseline.get(version);
    const tags = [version, t('serviceHostCount',{n:matches.length})];
    if (reference) tags.push(ip === reference ? t('sameAsIpify') : t('differsFromIpify'));
    const [host, result] = matches[0];
    entry.append(button(ip,'ip-result mono',()=>openDetails(ip,host,result)),
      element('div',tags.join(' · '),'egress-tags'),
      egressTargets(matches.map(([name])=>name),3));
    const scopes=[...new Set(matches.map(([target])=>hosts.find(host=>host.host===target)?.scope).filter(Boolean))];
    const labelsByScope={global:'publicEndpoints',us:'us',europe:'europe',apac:'apac'};
    const colos=[...new Set(matches.map(([,trace])=>trace.colo).filter(Boolean))];
    entry.append(egressMetadata(ip,matches.map(([,trace])=>trace),[
      [t('serviceEndpointScope'),scopes.map(scope=>t(labelsByScope[scope])).join(' · ')],
      [t('traceColo'),colos.join(' · ')],
    ],{compact:true}));
    return entry;
  }));
}
function render() {
  $('progress').textContent=batchRun.progress ? t(batchRun.progress.status,{
    ...batchRun.progress,label:t(batchRun.progress.label),
  }) : t('checkReady');
  const {parts:[view,slug]}=route();
  const overview=view==='network' && !Object.hasOwn(profiles,slug) && !['hosts','checks'].includes(slug);
  const testing=overview || !(view==='mine' && slug==='dir') && hostList.tab==='hosts';
  const query=$('search').value.trim().toLowerCase().replace(/^(\S+)\.$/,'$1');
  $('hostsTab').setAttribute('aria-pressed',testing);
  $('rulesTab').setAttribute('aria-pressed',!testing);
  $('scope').hidden=!testing; $('ruleScope').hidden=testing;
  $('sectionName').textContent=t(testing?'checkHosts':view==='mine' && slug==='dir'?'directoryEntries':'checkDirectory');
  $('sectionDesc').textContent=testing?t('checkHostsIntro'):t('checkDirectoryIntro');
  const searchLabel=t(testing?'searchCheckHosts':'searchDirectoryEntries');
  $('search').placeholder=searchLabel;
  $('search').setAttribute('aria-label',searchLabel);
  const busy=isBusy();
  $('runAll').disabled=busy;
  renderOverview(busy);
  $('stop').hidden=!batchRun.batch; $('stop').disabled=batchRun.stopRequested;
  const onOverview=$('networkView').classList.contains('service-overview-view');
  const current=onOverview?hosts:profileHosts();
  const activeCore=onOverview?Object.values(profiles).flatMap(profile=>profile.core):profiles[profile].core;
  const obtained=current.filter(h=>states.get(h.host)?.ip).length;
  $('obtained').textContent=obtained; $('meter').max=current.length; $('meter').value=obtained;
  $('runAll').textContent=t('runAllHosts',{n:current.length});
  $('profileHint').textContent=profile==='claude'
    ? t('claudeCoreScope')
    : t('otherCoreScope');
  $('detectionConfig').hidden=!testing;
  // An open service page already has its picker at the top.
  $('profiles').hidden=!$('servicePicker').hidden;
  for (const choice of $('profiles').querySelectorAll('button')) {
    choice.setAttribute('aria-pressed',String(choice.dataset.profile===profile));
  }
  const scope=$('scope').value, kind=$('ruleScope').value;
  const searchIp=!testing && address(query);
  const rows=testing ? current.filter(h=>
    (scope!=='core'||activeCore.includes(h.host)) && (scope!=='done'||states.get(h.host)?.ip) &&
    (scope!=='unverified'||!states.get(h.host)?.ip) &&
    [h.host,h.service,hostDependency(h),h.region,profiles[h.profile].name,states.get(h.host)?.ip].join(' ').toLowerCase().includes(query)) : discovery.entries.filter(e=>{
      const ip=e.kind.includes('CIDR');
      return (kind==='all'||(kind==='domain'&&!ip)||(kind==='ip'&&ip)||(kind==='template'&&e.kind==='TEMPLATE')) &&
        ([e.target,e.group,e.kind,e.note,directoryGroup(e.group),t(e.note)].join(' ').toLowerCase().includes(query) ||
          (ip && searchIp && matchingRanges(searchIp,[{prefixes:[e.target]}]).length>0));
    });
  const pages=Math.max(1,Math.ceil(rows.length/pageSize));
  hostList.page=Math.min(hostList.page,pages);
  const start=(hostList.page-1)*pageSize, end=Math.min(start+pageSize,rows.length);
  $('count').textContent=rows.length;
  $('range').textContent=rows.length?t('directoryRowRange',{start:start+1,end,n:rows.length}):t('zeroDirectoryRows');
  $('pageNum').textContent=hostList.page+' / '+pages;
  $('prev').disabled=hostList.page===1; $('next').disabled=hostList.page===pages;
  const list=element('div',undefined,'list');
  for (const item of rows.slice(start,end)) list.append(testing?hostRow(item):discoveryRow(item));
  if (!rows.length) list.append(element('p',t(!testing?'directoryNoMatch':scope==='done'&&!obtained?'checkNoDoneRows':'checkNoRows'),'empty'));
  $('results').replaceChildren(list);
  announceBrowserChecks();
}
// The service page's diagnosis panel (ai-status.js) shows what this browser saw for the open service's hosts. The
// records stay in the page; nothing is sent anywhere.
function announceBrowserChecks() {
  document.dispatchEvent(new CustomEvent('isup-browser-checks',{detail:{service:profile,
    records:profileHosts().map(({host})=>{
      const record=states.get(host);
      return record && {ip:Boolean(record.ip),busy:Boolean(record.busy),message:record.message,manual:Boolean(record.manual),time:record.time};
    })}}));
}
document.addEventListener('isup-browser-checks-request',announceBrowserChecks);
async function check(host) {
  const previous=states.get(host);
  if (previous?.busy) return;
  const echo=echoFor(host);
  // A manual-only echo cannot be read from the page; keep any IP the visitor already verified.
  if (echo?.manual) {
    if (!previous?.ip) { states.set(host,{message:'checkManualOnly',manual:true}); render(); }
    return;
  }
  states.set(host,{...previous,busy:true,message:'checkRequesting'}); render();
  try {
    save(host,{...await readEcho(echo?.host || host,echo?.format?echo:undefined),...(echo?{echoHost:echo.host}:{})},'direct');
  } catch (error) {
    const message=error.name==='AbortError'?'checkRequestTimeout':error instanceof TypeError?'checkResponseUnreadable':error.message;
    states.set(host,{message});
  } finally {render();}
}
// Services whose own hosts have no echo: verify through the provider echo, or from a proxy or gateway log. One
// result fills every host of the service because they all share that echo.
function openServiceManual(host) {
  const echo=echoFor(host);
  if (!echo) { openManual(host,trace=>{save(host,trace,'manual');render();}); return; }
  const targets=hosts.filter(entry=>entry.profile===hostProfile.get(host)).map(entry=>entry.host);
  const fill=(fields,source)=>{ for (const target of targets) save(target,fields,source); render(); };
  const recorded=states.get(host);
  openManual(echo.host || host,trace=>fill({...trace,echoHost:echo.host},'manual'),{
    primaryHost:host,endpoint:echo.format?echo:undefined,recordOnly:!echo.host,
    networkEvidence:{
      ip:recorded?.networkRecord?recorded.ip:'',
      removable:Boolean(recorded?.networkRecord),
      save(ip) {
        if (ip) fill({ip,networkRecord:true},'manual');
        else { for (const target of targets) states.delete(target); render(); }
      },
    },
  });
}
async function runBatch(targets, label) {
  if (isBusy()) return;
  batchRun.batch=true; batchRun.stopRequested=false; hostList.tab='hosts'; hostList.page=1; $('scope').value='all'; $('search').value='';
  let done=0, echoes=0, next=0;
  async function runNext() {
    while (!batchRun.stopRequested && next<targets.length) {
      const host=targets[next++];
      batchRun.progress={status:'checkBatchRunning',label,done,total:targets.length};
      await check(host);
      done++;
      if (states.get(host)?.ip) echoes++;
    }
  }
  try {
    await Promise.all(Array.from({length:Math.min(4,targets.length)},runNext));
    const status=done===targets.length?'checkBatchFinished':'checkBatchStopped';
    batchRun.progress={status,label,done,total:targets.length,echoes};
  } finally { batchRun.batch=false; batchRun.stopRequested=false; render(); }
}
function runEnvironmentChecks() {
  if (!navigator.onLine) return;
  if (!$('checkBaseline')?.disabled) void detectBaseline();
  for (const id of ['runDns','runRtc','runRelay']) {
    const button=$(id);
    if (button && !button.disabled) button.click();
  }
}
$('refreshServiceAvailability').onclick=$('runAll').onclick=()=>{
  runEnvironmentChecks();
  return runBatch(profileHosts().map(h=>h.host),'fullBatch');
};
$('stop').onclick=$('stopOverview').onclick=()=>{batchRun.stopRequested=true; render();};
function startOverview(targets, baselineCheck = false) {
  navigate(viewHref('network'));
  if (baselineCheck) runEnvironmentChecks();
  void runBatch(targets,'overviewBatch');
}
$('runOverview').onclick=()=>startOverview(overviewHosts,true);
$('runQuick').onclick=()=>startOverview(hosts.filter(host=>host.region || profiles[host.profile].core.includes(host.host)).map(host=>host.host),true);
$('runSelected').onclick=()=>startOverview([...serviceCards.values()]
  .filter(card=>card.choice.checked).flatMap(card=>card.hosts.map(host=>host.host)),true);
function resetList(){hostList.page=1; render();}
function updateDirectoryLink(replace) {
  const {parts:[view,pane],params}=route();
  if (view!=='mine' || pane!=='dir') return false;
  const values={q:$('search').value,kind:$('ruleScope').value==='all'?'':$('ruleScope').value,page:hostList.page>1?String(hostList.page):''};
  for (const [key,value] of Object.entries(values)) {
    if (value) params.set(key,value);
    else params.delete(key);
  }
  const address=viewHref('mine/dir',params);
  if (replace) setAddress(address,{replace});
  else navigate(address);
  return true;
}
$('search').oninput=()=>{resetList();updateDirectoryLink(true);};
$('scope').onchange=resetList;
$('ruleScope').onchange=()=>{resetList();updateDirectoryLink(false);};
$('prev').onclick=()=>{hostList.page--; if(!updateDirectoryLink(false)) render();};
$('next').onclick=()=>{hostList.page++; if(!updateDirectoryLink(false)) render();};
for (const key of ['hosts','rules']) $(key+'Tab').onclick=()=>{
  hostList.tab=key; $('search').value=''; resetList();
  if (window.matchMedia('(max-width: 780px)').matches) $('directory').scrollIntoView({block:'start'});
};

function switchProfile(key) {
  if (!Object.hasOwn(profiles,key)) return;
  profile=key;
  hostList.tab='hosts';
  $('search').value='';
  $('scope').value='all';
  resetList();
}
for (const [key, service] of Object.entries(profiles)) {
  const choice=button(service.name,'service-pill',()=>{
    navigate(viewHref('network/'+key));
  });
  choice.dataset.profile=key;
  $('profiles').append(choice);
}
document.addEventListener('service-profile',event=>switchProfile(event.detail));
onRoute(()=>{renderMineRoute();render();});
document.addEventListener('isup-settings',()=>{
  render();
  renderServiceAssessment();
  renderMineRoute();
  renderBaseline();
  renderProbeResults();
});
const {parts:[initialView,initialService]} = route();
if (initialView === 'network' && Object.hasOwn(profiles,initialService)) profile = initialService;
mountDnsComparison({normalize:address,isPublic:publicAddress,lookupOrigins:async ip=>originAsns((await routingInfo(ip)).data)});
mountSplit({readEcho,openManual,exitColor,egressMetadata});
renderBaseline();
renderProbeResults();
renderMineRoute();
render();