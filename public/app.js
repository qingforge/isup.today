import {classifyNetwork} from './network-profile.js';
import {networkVerdict} from './network-verdict.js';
import {egressConsistency} from './egress-pools.js';
import './toolbox.js';
import {mountDnsComparison} from './dns-compare.js';
import {mountSplit} from './split.js';
import {t,formatTime} from './shell.js';
import {route} from './routes.js';
import {countryName,listSeparator,withNote} from './registry.js';
import {browserEnvironment,displayFingerprints,readConnectionDetails} from './device-info.js';
import {exitCountry,siteViewRows} from './site-view.js';
import {exitRegions,placeable,regionPolicies,servicePolicies} from './service-regions.js';
import {assessmentRows,trustScore,rememberEgress,egressHistory,clearEgressHistory} from './egress-assessment.js';
import {catalog} from './catalog.js';
import {discovery} from './discovery.js';
import {probeDns,probeWebRtc} from './probes.js';
import {openShare} from './sharing.js';
import {serviceProfiles as profiles} from './service-profiles.js';
import {mountIpOwnership,rawIpResponses} from './ip-ownership.js';
import {ipFacts,renderFacts} from './ip-facts.js';
import {address,ipBits,matchingRanges,ptrName,publicAddress} from './ip-address.js';
import {ipListSources,listMatch,normalizeList} from './ip-lists.js';
import {dualStackFindings} from './dual-stack.js';
import {renderCloudLatency} from './cloud-latency.js';
const $ = id => document.getElementById(id);
let profile = 'claude';
const core = profiles.claude.core;
const hosts = [...catalog.hosts].sort((a,b) => {
  const rank = h => core.includes(h.host) ? core.indexOf(h.host) : 3;
  return rank(a)-rank(b);
}).map(host => ({...host, profile:'claude', scope:'global'}));
for (const [key, service] of Object.entries(profiles)) {
  if (key === 'claude') continue;
  const endpoints=service.endpoints || service.core.map(host=>({host,scope:'global'}));
  hosts.push(...endpoints.map(endpoint=>({...endpoint,service:service.name,profile:key})));
}
const hostProfile = new Map(hosts.map(host=>[host.host,host.profile]));
const echoFor = host => profiles[hostProfile.get(host)]?.echo;
const profileHosts = () => hosts.filter(host => host.profile === profile);
const states = new Map();
const baseline = new Map();
const overviewHosts = hosts.map(host => host.host);
let page = 1;
const pageSize = 8;
let tab = 'hosts', parseManual, onManual, onNetworkEvidence, batch = false, stopRequested = false;
let batchProgress;
let echoSequence=0;

const traceSource = source => t(source === '手动录入' ? 'manualEcho' : 'directEcho');

function parseTrace(text, host) {
  const keys = new Map();
  if (text.length>8192) throw Error(t('traceTooLong'));
  for (const line of text.trim().split(/\r?\n/)) {
    const pos=line.indexOf('='), key=line.slice(0,pos);
    if (pos<1 || !['h','ip','colo','loc','tls','kex','http','warp','sni'].includes(key)) continue;
    if (keys.has(key)) throw Error(t('traceDuplicate'));
    keys.set(key,line.slice(pos+1).trim());
  }
  const ip=address(keys.get('ip') || '');
  if (keys.get('h')?.toLowerCase()!==host || !publicAddress(ip) || !/^[A-Z]{3}$/.test(keys.get('colo') || '')) {
    throw Error(t('traceInvalid'));
  }
  return {
    ip, colo:keys.get('colo'),
    country:/^[A-Z]{2}$/.test(keys.get('loc') || '') ? keys.get('loc') : '',
    tls:keys.get('tls'), kex:keys.get('kex'), http:keys.get('http'), warp:keys.get('warp'), sni:keys.get('sni'),
  };
}
function parseBusinessIp(text,format) {
  if (text.length>8192) throw Error(t('traceTooLong'));
  let value;
  if (format==='plainIp') value=text.trim();
  else if (format==='googleVideo') value=text.trim().match(/^([0-9a-f:.]+)[ \t]+=>[ \t]+\S/i)?.[1];
  else if (format==='bilibiliLive') {
    const data=JSON.parse(text);
    if (data?.code===0) value=data.data?.addr;
  } else if (format==='ipipJson') {
    const data=JSON.parse(text);
    if (data?.ret==='ok') value=data.data?.ip;
  } else if (format==='mir6Json') {
    const data=JSON.parse(text);
    if (data?.code===200) value=data.data?.ip;
  }
  const ip=typeof value==='string'?address(value):'';
  if (!publicAddress(ip)) throw Error(t('splitBusinessInvalid'));
  return {ip};
}
function expected() {
  return '';
}
function element(tag, text, cls) {
  const el=document.createElement(tag);
  if (text!==undefined) el.textContent=text;
  if (cls) el.className=cls;
  return el;
}
function button(label,cls,handler) {
  const el=element('button',label,cls);
  el.addEventListener('click',handler);
  return el;
}
function view(host) {
  const r=states.get(host);
  if (!r) return [t('unchecked'),''];
  if (!r.ip) return [t(r.message),''];
  const wanted=expected();
  if (!wanted) return ['',''];
  return r.ip===wanted ? [t('expectedMatch'),'good'] : [t('expectedMismatch'),'bad'];
}
function hostDependency(host) {
  return host.service==='搜索'?t('splitSearch'):host.service;
}
function hostRow(h) {
  const row=element('div',undefined,'row');
  const target=element('div',undefined,'target'), rec=states.get(h.host);
  const icon=element('span',h.service==='Anthropic'?'✳':h.service.slice(0,1),'service-icon');
  icon.setAttribute('aria-hidden','true');
  icon.dataset.color=h.service==='Anthropic'?'clay':h.service==='WorkOS'?'violet':'blue';
  target.append(element('div',h.host,'mono'),element('div',(h.region || hostDependency(h))+(profiles[h.profile].core.includes(h.host)?t('coreHostSuffix'):''),'sub'));
  const [label,cls]=view(h.host), state=element('div',label,'state '+cls);
  if (rec?.ip) {
    state.append(button(rec.ip+' · '+rec.colo,'ip-result mono',()=>openDetails(rec.ip,h.host,rec)),
      element('small',traceSource(rec.source)+(rec.echoHost?' · '+rec.echoHost:'')+' · '+formatTime(rec.time,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})));
  }
  const go=button(rec?.busy?t('checkRunning'):t('checkAction'),'action',()=>check(h.host));
  go.dataset.onlineAction='';
  go.disabled=Boolean(rec?.busy || batch);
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
  const kind=element('span',e.kind==='模板' ? t('tenantTemplate') : e.kind,'kind');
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

for (const [id, service] of Object.entries(profiles)) {
  const row = element('tr');
  const heading = element('th');
  heading.scope = 'row';
  const choice = element('input');
  choice.type = 'checkbox';
  choice.checked = true;
  choice.setAttribute('aria-label', service.name);
  const link = element('a', undefined, 'service-heading');
  link.href = '#network/' + id;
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
  choice.addEventListener('change',()=>updateServiceCards(batch || [...states.values()].some(record=>record.busy)));
}

const exitColors = ['var(--exit-blue)','var(--exit-orange)','var(--exit-green)','var(--exit-purple)'];
const colorByIp = new Map();
function exitColor(ip) {
  if (!colorByIp.has(ip)) colorByIp.set(ip,exitColors[colorByIp.size % exitColors.length]);
  return colorByIp.get(ip);
}
function drawRing(ring,groups,total,label) {
  let position = 0;
  const stops = [...groups].map(([ip,matches])=>{
    const start = position;
    position += matches.length / total * 100;
    return exitColor(ip) + ' ' + start + '% ' + position + '%';
  });
  if (position < 100) stops.push('var(--soft) '+position+'% 100%');
  ring.style.background = stops.length > 1 ? 'conic-gradient('+stops.join(',')+')' : stops[0].split(' ')[0];
  ring.textContent = label;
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
// The overview marks each service with the summary of its page (renderRegionSupport): every exit IP its hosts saw,
// placed by Cloudflare at those hosts and, once the lookup returns, by the IP database too.
const regionSummaryKey=(policy,state)=>state==='unknown' ? 'regionUnknown' : state==='partial' ? 'regionPartial' :
  state==='covered' ? (policy.kind==='deny' ? 'regionClear' : 'regionCovered') : (policy.kind==='deny' ? 'regionRestricted' : 'regionOutside');
// The countries a summary names: those that decided it.
const regionDeciding={covered:['listed','territory','clear'],outside:['unlisted','restricted'],partial:['partial']};
const regionCountries=(state,rows)=>[...new Set(rows.filter(row=>regionDeciding[state]?.includes(row.state))
  .map(row=>row.country))].map(countryLabel).join('、');
const regionResolved=new Map();
// One database lookup per IP, and one redraw of every badge per burst of answers. Redrawing from each answer, and
// asking again on each redraw, multiplied the callbacks with every IP in a rotating pool until the tab hung.
const regionRequested=new Set();
let regionBadgeRedraw=null;
function requestRegionPlacement(ip) {
  if (regionRequested.has(ip)) return;
  regionRequested.add(ip);
  void ipdbCountry(ip).then(country=>{
    regionResolved.set(ip,country);
    regionBadgeRedraw??=setTimeout(()=>{
      regionBadgeRedraw=null;
      for (const card of serviceCards.values()) showRegionBadge(card.regionBadge,card.hosts[0].profile,card.hosts.map(host=>host.host));
    },150);
  });
}
// Declared here, before the first render reaches them. Every exit IP should be placed by both sources, so the cap only
// guards against runaway pools: 60 IPs are six batched /api/ip/bulk requests, well inside its 30-a-minute limit.
const regionLookupLimit=60;
const regionIpdb=new Map();
function showRegionBadge(badge,service,hosts) {
  const policy=regionPolicies[servicePolicies[service]];
  if (!policy) { badge.hidden=true; return; }
  const exits=regionExits(hosts);
  for (const exit of exits.slice(0,regionLookupLimit)) {
    if (regionResolved.has(exit.ip)) exit.ipdb=regionResolved.get(exit.ip);
    else requestRegionPlacement(exit.ip);
  }
  const result=exitRegions(policy,exits);
  badge.hidden=result.state==='unknown';
  if (badge.hidden) return;
  badge.dataset.state=result.state;
  badge.textContent=t('regionBadge_'+regionSummaryKey(policy,result.state));
  badge.title=regionSummary(policy,service,result)+' · '+t('regionSource',{name:policy.name,date:policy.checked});
}
let selectedAssessmentIp;
let assessmentGeneration = 0;
let regionHeuristics;

const factorSources = {hosting:'RIPEstat / ASN / CIDR',rtc:'Cloudflare STUN',timezone:'Intl / IANA tzdb',dns:'DNS Leak',language:'Navigator / Unicode CLDR',relay:'Mullvad / Tor / Apple'};

function renderHistory(targets, output = 'serviceHistory', clear = 'clearServiceHistory') {
  const rows = egressHistory(new Set(targets));
  $(clear).disabled = !rows.length;
  $(output).replaceChildren(...(rows.length ? rows.map(record=>{
    const row = element('div',undefined,'history-row');
    const date = element('time',formatTime(record.time,{dateStyle:'medium',timeStyle:'short'}));
    date.dateTime = new Date(record.time).toISOString();
    row.append(date,element('small',record.target),element('strong',record.ip,'mono'),element('small',record.source === 'ipify' ? 'ipify' : record.source === '手动录入' ? t('manualEcho') : t('directEcho')));
    if (record.previous) {
      const change = element('small',t('exitChanged',{ip:record.previous}));
      change.dataset.change = '';
      row.append(change);
    }
    return row;
  }) : [element('p',t('noExitHistory'))]));
}

function loadRegionHeuristics() {
  if (!regionHeuristics) regionHeuristics=json('/data/region-heuristics.json').catch(()=>{regionHeuristics=null;return {};});
  return regionHeuristics;
}
function observedCountry(info,records) {
  const countries=[...new Set([...records.map(record=>record.country),info.countryCode].filter(Boolean))];
  return countries.length===1 ? countries[0] : undefined;
}

// Public list checks: one reassuring line when nothing matches, the matches up front when something does.
function listSummary(findings) {
  const hits=findings.filter(item=>item.match===true);
  const clear=findings.filter(item=>item.match===false);
  const unknown=findings.filter(item=>item.match==null);
  const box=element('div',undefined,'list-summary');
  if (!clear.length && !hits.length) {
    box.append(element('p',t(relayData?'scoreUnknown':'listsNotChecked'),'list-summary-line skip'));
    return box;
  }
  for (const item of hits) {
    box.append(element('p','⚠ '+t('listsHit',{list:t(item.label)})+(item.range?.includes('/')?' · '+item.range:''),'list-summary-line fail'));
  }
  if (!hits.length) box.append(element('p','✓ '+t('listsAllClear',{n:clear.length}),'list-summary-line pass'));
  const details=element('details');
  details.append(element('summary',t('listsDetails',{n:findings.length})));
  details.append(responseDetails(findings.map(({label,match,availability})=>[t(label),
    [t(match===true?'publicListHit':match===false?'publicListNoHit':'scoreUnknown'),
      availability==='stale' || availability==='snapshot'?t('ipList_'+availability):''].filter(Boolean).join(' · ')])));
  box.append(details);
  if (unknown.length && !hits.length) box.append(element('p',t('listsPartial',{n:unknown.length}),'list-summary-note'));
  return box;
}

// `region` is the service's supported-region verdict (exitRegions), or undefined for services with no published list.
function drawAssessment(rows, ip, multi, region) {
  const outsideRegion = region?.state === 'outside';
  const {score, evaluated, grade} = trustScore(rows, multi, outsideRegion);
  const scoreValue = $('scoreValue');
  scoreValue.replaceChildren(document.createTextNode(score == null ? '—' : String(score)));
  if (grade) scoreValue.append(element('small',t(grade)));
  scoreValue.dataset.grade = multi || grade === 'scoreRisk' ? 'risk' : grade === 'scoreFair' ? 'fair' : '';
  const meter = $('scoreMeter');
  const gauge = $('scoreGauge');
  gauge.hidden = score == null;
  meter.value = score ?? 0;
  meter.setAttribute('aria-label',t('trustScore'));
  gauge.style.setProperty('--score',(score ?? 0)+'%');
  $('scoreCoverage').textContent = outsideRegion ? t('scoreRegionZero',{n:region.ips}) : multi ? t('scoreOnlyConsistency') :
    t('scoreCoverage',{n:evaluated,total:rows.length});
  const pill=(state,text)=>element('span',text,'factor-pill '+state);
  const details = [[t('exitConsistency'),multi ? pill('fail',t('scoreZero')) : pill('pass','✓ '+t('oneObservedExit'))]];
  const deducted = multi ? [details[0]] : [];
  if (region) {
    const regionRow=[t('regionFactor')+' · '+region.source,outsideRegion ? pill('fail',t('scoreZero')) :
      region.state==='covered' ? pill('pass','✓ '+t('scorePass')) : pill('skip',t('scoreNotEvaluated'))];
    details.push(regionRow);
    if (outsideRegion) deducted.unshift(regionRow);
  }
  for (const [key,points,finding] of rows) {
    const row=[t('factor_'+key)+' · '+factorSources[key],
      finding == null ? pill('skip',t('scoreNotEvaluated')) : finding ? pill('fail','−'+points) : pill('pass','✓ '+t('scorePass'))];
    details.push(row);
    if (finding) deducted.push(row);
  }
  // Only what cost points stays in view; every factor and its source sits one click away.
  const all=element('details',undefined,'score-factors');
  all.append(element('summary',t('scoreFactorsDetails',{n:details.length})),responseDetails(details));
  $('assessmentReasons').replaceChildren(...(deducted.length ? [responseDetails(deducted)] : []),all);
  const fixes = [...(outsideRegion ? [t('fix_region')] : []),
    ...(multi ? [t('fix_consistency')] : rows.filter(([, , finding])=>finding).map(([key])=>t('fix_'+key)))];
  $('assessmentFixes').hidden = !fixes.length;
  $('assessmentFixes').querySelector('div').replaceChildren(...fixes.map(text=>element('p',text)));
  $('assessmentSecurity').replaceChildren(listSummary(relayFindings(ip,relayData)));
  return score;
}

// The seven services sit in one row of logos on the single-check page, instead of a second row of tabs.
function renderServicePicker(service) {
  const picker = $('servicePicker');
  picker.hidden = !service;
  if (!service) return;
  picker.replaceChildren(...Object.entries(profiles).map(([key, profile]) => {
    const link = document.createElement('a');
    link.href = '#network/' + key;
    link.className = 'service-pill';
    const logo = document.createElement('img');
    logo.src = '/media/' + profile.logo + '.svg';
    logo.alt = '';
    logo.width = logo.height = 16;
    link.append(logo, profile.name);
    if (key === service) link.setAttribute('aria-current', 'page');
    return link;
  }));
}

function renderServiceAssessment() {
  const generation = ++assessmentGeneration;
  const panel = $('serviceAssessment');
  const {parts:[view,service]} = route();
  const current = view === 'network' && Object.hasOwn(profiles,service);
  const overview=view==='network' && !current && !['hosts','checks'].includes(service);
  $('networkView').classList.toggle('service-overview-view',overview);
  const workspace=$(overview?'overviewHostSlot':'hostWorkspaceSlot');
  if ($('networkWorkspace').parentElement!==workspace) workspace.append($('networkWorkspace'));
  panel.hidden = !current;
  const slot = $(current ? 'serviceControls' : 'configurationSlot');
  if ($('detectionConfig').parentElement !== slot) slot.append($('detectionConfig'));
  $('networkTitle').textContent = current?t('serviceHeading',{name:profiles[service].name}):t('networkTitle');
  $('networkView').classList.toggle('single-service-view',current);
  $('runOverview').hidden = $('overviewRequestService').hidden = !overview;
  $('networkIntroText').textContent = current
    ? profiles[service].core.join(' · ') + ' · ' + t('serviceHostCount',{n:hosts.filter(host=>host.profile===service).length})
    : t('networkOverviewIntro');
  $('serviceShare').hidden=true;
  renderServicePicker(current ? service : null);
  if (!current) return;
  renderServiceHostGroups(service);
  const candidates = hosts.filter(host=>host.profile === service).map(host=>host.host);
  const records = candidates.map(host=>states.get(host)).filter(record=>record?.ip);
  const groups = new Map();
  for (const record of records) {
    if (!groups.has(record.ip)) groups.set(record.ip,[]);
    groups.get(record.ip).push(record);
  }
  const count = records.length;
  const consistency = egressConsistency(records.map(record=>record.ip));
  const multi = consistency.state === 'different';
  const pooled = consistency.state === 'pool' || consistency.state === 'dualStack';
  const summary = t(multi ? 'serviceMultiple' : pooled ? 'serviceOnePool' : count ? 'serviceOne' : 'serviceWaiting',
    {name:profiles[service].name,n:multi?consistency.pools.size:groups.size,ip:records[0]?.ip,pool:[...consistency.pools.keys()].join(' · ')});
  $('assessmentTitle').textContent = summary;
  const verdict = $('assessmentVerdict');
  verdict.dataset.state = multi ? 'different' : 'partial';
  verdict.textContent = (multi ? '0 '+t('scoreUnit')+' · ' : '') + t('serviceCoverage',{n:count,total:candidates.length-count});
  drawRing($('serviceRing'),groups,candidates.length,count+'/'+candidates.length);
  $('assessmentAddresses').replaceChildren(...[...groups].map(([ip,matches])=>{
    const item=element('li',ip+' · '+matches.length,'mono');
    item.style.setProperty('--exit-color',exitColor(ip));
    return item;
  }));
  renderHistory(candidates);
  $('assessmentResult').hidden = !count;
  if (!count) return;
  const report={kind:'egress',service,checked:count,total:candidates.length,exits:[...groups].map(([ip,matches])=>({
    ip,hosts:matches.length,country:observedCountry({},matches),
  }))};
  $('serviceShare').hidden=false;
  $('serviceShare').onclick=()=>openShare(report);
  for (const entry of report.exits) void inlineProfile(entry.ip).then(info=>{
    entry.asn=info.asns?.match(/\bAS\d+\b/)?.[0];
    entry.country=observedCountry(info,groups.get(entry.ip));
  });
  const select = $('assessmentSelect');
  if (!groups.has(selectedAssessmentIp)) selectedAssessmentIp = records[0].ip;
  const ip = selectedAssessmentIp;
  if ([...select.options].map(option=>option.value).join() !== [...groups.keys()].join()) {
    select.replaceChildren(...[...groups.keys()].map(address=>new Option(address,address)));
  }
  select.value = ip;
  $('assessmentPicker').hidden = !multi;
  $('assessmentIp').textContent = ip;
  renderServiceAvailability(service);
  let scoreRows=[], regionVerdict;
  const drawScore=rows=>{ scoreRows=rows; report.score=drawAssessment(rows,ip,multi,regionVerdict); };
  renderRegionSupport(service,candidates,generation,verdict=>{ regionVerdict=verdict; drawScore(scoreRows); });
  showConnectionQuality(candidates,ip);
  renderServiceEvidence(ip);
  const placeholder = responseDetails([['IP',ip],[t('loading'),'…']]);
  $('assessmentProperties').replaceChildren(placeholder);
  const relaySources=probeStatuses.has('relayResult')?undefined:relayData?.filter(source=>!ipListSources[source.kind].crawler);
  const availableRelay=relaySources?.filter(source=>source.entries?.length);
  const relay = availableRelay?.some(source=>listMatch(ip,source)) ? true :
    availableRelay?.length && availableRelay.length===relaySources?.length ? false : null;
  const common = {ip,rtc:probeStatuses.has('rtcResult')?undefined:rtcAddresses,relay};
  drawScore(multi ? [] : assessmentRows(common));
  const profileData=Promise.all([inlineProfile(ip),loadRegionHeuristics()]);
  const environment=browserEnvironment();
  $('assessmentDevice').replaceChildren(responseDetails(deviceRows(environment)));
  void Promise.all([profileData,displayFingerprints()]).then(([[info,data],samples])=>{
    if (generation!==assessmentGeneration) return;
    const country=observedCountry(info,groups.get(ip));
    $('assessmentDevice').replaceChildren(responseDetails(deviceRows(environment,samples,country,data)));
  });
  void profileData.then(([info,data])=>{
    if (generation !== assessmentGeneration) return;
    const country=observedCountry(info,groups.get(ip));
    const language = new Intl.Locale(navigator.language).language;
    const listed = data.languages?.[country];
    const possibleZones = data.zones?.[Intl.DateTimeFormat().resolvedOptions().timeZone];
    const dnsObserved = !probeStatuses.has('dnsResult') && Array.isArray(dnsResolvers) && dnsResolvers.length > 0;
    const dns = dnsObserved ? dnsResolvers.filter(item=>!item.anycast && /^[A-Z]{2}$/.test(item.country)).map(item=>item.country) : undefined;
    if (!multi) drawScore(assessmentRows({...common,country,zones:possibleZones,dns,dnsObserved,
      hosting:info.hosting,languageMatch:listed?.length ? listed.includes(language) : null}));
    const mono=value=>value ? element('span',value,'mono') : '';
    $('assessmentProperties').replaceChildren(networkVerdict(info.profile),responseDetails([
      [t('exitRegion'),country ? countryLabel(country) : countryList(info.countries)], [t('exitCity'),info.city], ['ASN',mono(info.asns)],
      [t('exitOperator'),info.operator],[t('ipRoutingPrefix'),mono(info.prefix)],
    ]));
  });
}

// Each exit IP the service saw, against the provider's published region policy (service-regions.js): placed by
// Cloudflare at the service's own hosts (trace `loc`) and by the IP database. One IP placed outside the policy by
// either source puts the service outside, and `onVerdict` passes that on to the trust score. Services with no policy
// by country show nothing.
function regionExits(candidates) {
  const byIp=new Map();
  for (const host of candidates) {
    const record=states.get(host);
    if (!record?.ip || record.busy) continue;
    const exit=byIp.get(record.ip) || {ip:record.ip,hosts:[]};
    if (!exit.edge && placeable(record.country)) exit.edge=record.country;
    exit.hosts.push(host);
    byIp.set(record.ip,exit);
  }
  return [...byIp.values()];
}
// The IP database's country for an exit, or undefined when it gives none or one country cannot be named.
function ipdbCountry(ip) {
  if (!regionIpdb.has(ip)) regionIpdb.set(ip,geoInfo(ip).then(geo=>geo?.countries?.length===1 ? geo.countries[0] : undefined)
    .catch(()=>undefined));
  return regionIpdb.get(ip);
}
function regionSummary(policy,service,result) {
  const name=profiles[service].name;
  if (result.state!=='outside') return t(regionSummaryKey(policy,result.state),{service:name,countries:regionCountries(result.state,result.groups)});
  const ips=new Set(result.outside.map(item=>item.ip)).size;
  const countries=[...new Set(result.outside.map(item=>item.country))].map(countryLabel).join('、');
  return t(policy.kind==='deny' ? 'regionRestrictedIps' : 'regionOutsideIps',{service:name,n:ips,countries});
}
function renderRegionSupport(service,candidates,generation,onVerdict) {
  const box=$('serviceRegionSupport');
  const policy=regionPolicies[servicePolicies[service]];
  box.hidden=!policy;
  if (!policy) return;
  const link=$('regionSupportSource');
  link.href=policy.source;
  link.textContent=t('regionSource',{name:policy.name,date:policy.checked});
  const exits=regionExits(candidates);
  const lookedUp=new Set(exits.slice(0,regionLookupLimit).map(exit=>exit.ip));
  const draw=pending=>{
    if (generation!==assessmentGeneration) return;
    const result=exitRegions(policy,exits);
    const {state,groups}=result;
    const waiting=pending && state==='unknown';
    box.dataset.state=waiting ? '' : state;
    const nodes=[element('p',waiting ? t('regionIpdbPending') : regionSummary(policy,service,result),'region-support-summary')];
    if (pending && !waiting && state!=='outside') nodes.push(element('small',t('regionIpdbWaiting')));
    if (groups.length) {
      const table=element('table',undefined,'region-exits');
      const head=element('tr');
      head.append(...['regionColumnIp','regionColumnEdge','regionColumnIpdb','regionColumnList'].map(key=>element('th',t(key))));
      const thead=element('thead');
      thead.append(head);
      const body=element('tbody');
      for (const group of groups) {
        const row=element('tr');
        row.dataset.state=group.outside ? 'unlisted' : group.state;
        const ips=element('td',group.ips[0]+(group.ips.length>1 ? ' '+t('regionMoreIps',{n:group.ips.length-1}) : ''),'mono');
        const ipdb=group.ipdb ? countryLabel(group.ipdb) : pending && group.ips.some(ip=>lookedUp.has(ip)) ? t('regionIpdbPending') : '—';
        const verdict=group.outside && !['unlisted','restricted'].includes(group.state) ?
          t('regionRow_'+group.ipdbState)+' · '+t('regionByIpdb') :
          t('regionRow_'+group.state)+(group.state==='territory' ? ' · '+countryLabel(group.via) : '');
        row.append(ips,element('td',group.edge ? countryLabel(group.edge) : '—'),element('td',ipdb),element('td',verdict));
        body.append(row);
      }
      table.append(thead,body);
      const scroll=element('div',undefined,'matrix-scroll');
      scroll.append(table);
      nodes.push(scroll);
    }
    if (exits.length>lookedUp.size) nodes.push(element('p',t('regionUnchecked',{n:exits.length-lookedUp.size}),'region-support-conflict'));
    for (const group of groups.filter(group=>group.conflict)) {
      nodes.push(element('p',t('regionConflict',{ip:group.ips[0],edge:countryLabel(group.edge),ipdb:countryLabel(group.ipdb),
        edgeVerdict:t('regionRow_'+group.state),ipdbVerdict:t('regionRow_'+group.ipdbState)}),'region-support-conflict'));
    }
    for (const group of groups.filter(group=>group.state==='territory')) {
      nodes.push(element('p',t('regionTerritory',{country:countryLabel(group.country),owner:countryLabel(group.via)})));
    }
    const hosts=[...new Set(exits.filter(exit=>exit.edge).flatMap(exit=>exit.hosts))];
    if (groups.length) nodes.push(element('small',t('regionMethod',{hosts:hosts.slice(0,3).join('、') || '—'})));
    nodes.push(element('small',t(policy.caveat)));
    $('regionSupportBody').replaceChildren(...nodes);
    // Outside is final as soon as one IP is placed outside; anything else waits for every database placement.
    if (state==='outside' || !pending) onVerdict?.({state,ips:new Set(result.outside.map(item=>item.ip)).size,source:policy.name});
  };
  draw(true);
  void Promise.all(exits.filter(exit=>lookedUp.has(exit.ip)).map(exit=>ipdbCountry(exit.ip).then(country=>{ exit.ipdb=country; })))
    .then(()=>draw(false));
}

function renderServiceAvailability(service) {
  const info=profiles[service];
  $('assessmentAvailabilityTitle').textContent=t('serviceAvailabilityTitle',{name:info.name});
  const refresh=$('refreshServiceAvailability');
  refresh.disabled=batch || [...states.values()].some(record=>record.busy);
  const list=element('ul',undefined,'assessment-host-status');
  for (const host of info.core) {
    const reading=states.get(host);
    const direct=reading?.ip && reading.source==='浏览器直测';
    const value=reading?.busy?t('checkPending'):reading?.ip || t(reading?'serviceEchoUnconfirmed':'unchecked');
    const row=element('li');
    const detail=element('span');
    detail.append(element('span',value,reading?.ip && !reading.busy?'mono':'service-status unknown'));
    if (direct && !reading.busy && Number.isFinite(reading.elapsed)) {
      detail.append(element('small',formatConnectionMs(reading.elapsed),'mono'));
    }
    row.append(element('span',host,'mono'),detail);
    list.append(row);
  }
  $('assessmentAvailability').replaceChildren(list);
}

function renderServiceEvidence(ip) {
  const dnsStatus=probeStatuses.get('dnsResult');
  const rtcStatus=probeStatuses.get('rtcResult');
  $('assessmentDns').replaceChildren(responseDetails([
    [t('resolverSource'),dnsStatus?t(dnsStatus):dnsResolvers===undefined?t('unchecked'):dnsResolvers.length ?
       t('serviceObservedAddresses',{n:dnsResolvers.length}):t('noResolverObserved')],
    ...(dnsStatus?[]:dnsResolvers || []).slice(0,3).map(item=>[
      item.ip,[item.operator,item.anycast?t('resolverAnycast'):countryLabel(item.country)].filter(Boolean).join(' · '),
    ]),
  ]));
  const comparable=rtcAddresses?.filter(value=>value.includes(':')===ip.includes(':')) || [];
  const rtcState=rtcAddresses===undefined?'unchecked':!rtcAddresses.length?'stunNoResponse':
    !comparable.length?'serviceRtcOtherFamily':comparable.some(address=>address!==ip)?'serviceRtcDifferent':'serviceRtcSame';
  $('assessmentRtc').replaceChildren(responseDetails([
    ['Cloudflare STUN',t(rtcStatus || rtcState)],
    ...(!rtcStatus && rtcAddresses?.length?[[t('servicePublicAddresses'),rtcAddresses.join(' · ')]]:[]),
  ]));
}

function renderServiceHostGroups(service) {
  const docs=$('serviceEndpointDocs');
  docs.hidden=!profiles[service].docs;
  if (profiles[service].docs) docs.href=profiles[service].docs;
  const groups=new Map();
  for (const host of hosts.filter(entry=>entry.profile===service)) {
    const label=host.region || hostDependency(host);
    if (!groups.has(label)) groups.set(label,[]);
    groups.get(label).push(host);
  }
  const sections=[...groups].map(([label,candidates])=>{
    const section=element('section',undefined,'service-host-set');
    const list=element('ul');
    for (const {host} of candidates) {
      const record=states.get(host);
      const item=element('li');
      if (record?.ip) item.style.setProperty('--exit-color',exitColor(record.ip));
      const state=record?.ip || t(record?.busy?'checkPending':record?'noEcho':'unchecked');
      item.append(element('span',host,'mono'),element('small',state));
      list.append(item);
    }
    section.append(element('h4',label),list);
    return section;
  });
  $('serviceHostGroups').replaceChildren(...sections);
}
const mineSections = {exit:'mineExit',speed:'mineSpeed',cloud:'mineCloud',leak:'mineLeak',device:'mineDevice',dir:'mineDir'};
const mineLabels = {exit:'exit',speed:'speed',cloud:'cloudLatency',leak:'leaks',device:'device',dir:'directory'};
const baselineKeys = new Set(['IPv4','IPv6']);
const baselineAttempts = new Map();
let lastMineTab;
let deviceGeneration = 0;
let deviceConnectionRequest;

function renderMineRoute() {
  const {parts:[view,slug],params} = route();
  const active = view === 'mine' ? (Object.hasOwn(mineSections,slug) ? slug : 'exit') : null;
  for (const [tab,id] of Object.entries(mineSections)) $(id).hidden = active !== tab;
  const checksSlot = $(active==='leak'?'mineLeak':'networkChecksSlot');
  const directorySlot = $(active==='dir'?'mineDir':'networkWorkspace');
  if ($('checksPane').parentElement!==checksSlot) {
    checksSlot.append($('checksPane'));
  }
  $('checksPane').hidden = active!=='leak' && !(view==='network' && slug==='checks');
  renderSiteView();
  if ($('directory').parentElement!==directorySlot) {
    if (active==='dir') directorySlot.prepend($('directory'));
    else directorySlot.append($('directory'));
  }
  if (lastMineTab !== active && (lastMineTab==='dir' || active==='dir')) {
    tab = active==='dir'?'rules':'hosts';
    page = 1;
    $('search').value = '';
    $('ruleScope').value = 'all';
  }
  if (active==='dir') {
    const query=(params.get('q') || '').slice(0,254);
    if ($('search').value!==query) $('search').value=query;
    const kind=params.get('kind');
    $('ruleScope').value=['domain','ip','template'].includes(kind)?kind:'all';
    const requested=Number(params.get('page'));
    page=Number.isSafeInteger(requested) && requested>0?requested:1;
  }
  lastMineTab = active;
  if (active!=='device') {
    deviceConnectionRequest=undefined;
    $('deviceConnection').hidden=true;
  }
  if (!active) { deviceGeneration++; return; }
  const label=t(mineLabels[active]);
  const title=active==='dir'?t('checkDirectory'):label;
  $('mineTitle').textContent=title;
  $('mineEyebrow').textContent=t('mine')+' · '+label;
  $('mineIntro').textContent=t('mineIntro_'+active,{n:discovery.entries.length});
  document.title=title+' · isup.today';
  if (active==='exit') renderMineExit(observedGroups());
  if (active==='device') void renderDevice();
  if (active==='cloud') renderCloudLatency();
  if (active==='dir') $('directoryHistory').replaceChildren(responseDetails(discovery.history.map(entry=>[
    entry.date+' · '+entry.revision,t(entry.description),
  ])));
}

function observedGroups() {
  const groups = new Map();
  for (const [host,result] of states) {
    if (!result.ip || result.busy) continue;
    if (!groups.has(result.ip)) groups.set(result.ip,[]);
    groups.get(result.ip).push([host,result]);
  }
  return groups;
}

function baselineRow(cell,version,url) {
  const ip=baseline.get(version);
  if (ip) {
    const value=button(ip,'ip-result mono',()=>openDetails(ip,new URL(url).hostname));
    value.style.setProperty('--exit-color',exitColor(ip));
    cell.replaceChildren(value);
  } else cell.textContent=t(baselineAttempts.get(version) || 'unchecked');
}

// What the site knows about one egress address: the network verdict, then routing, location, registration and
// host facts from the IP database. Egress cards show the identifying rows; the local egress page shows them all.
function egressMetadata(ip,traces=[],leading=[],{full=false,compact=false}={}) {
  const wrapper=element('div',undefined,'egress-profile');
  let verdict=networkVerdict(null);
  let facts=element('p',t('ipLookupRunning'),'egress-pending');
  wrapper.append(verdict,facts);
  void Promise.all([inlineProfile(ip),ipdbProfile(ip).catch(()=>null),reverseDns(ip).catch(()=>null),
    full ? registrationData(ip).catch(()=>null) : null]).then(([info,record,ptr,registration])=>{
    const traceCountries=countryList([...new Set(traces.map(trace=>trace.country).filter(Boolean))]);
    const recorded=[countryList(info.countries),info.city].filter(Boolean).join(' · ');
    const groups=ipFacts({record,country:countryLabel,ptr,brief:!full,
      registration:registration?.fields,registrationSource:registration?.source,
      fallback:{asns:String(info.asns || '').split('、').map(asn=>asn.replace(/^AS/,'')).filter(Boolean),
        operators:info.operator?[info.operator]:[],prefix:info.prefix,
        location:recorded || (traceCountries ? traceCountries+t('traceLocationSource') : ''),locationSource:'RIPEstat · MaxMind GeoLite'}});
    if (leading.length) groups[0].rows.unshift(...leading.filter(([,value])=>value).map(([label,value])=>[{text:label},value,'','']));
    let next=renderFacts(groups,{headings:full});
    const more=element('a',t('ipFullDetails')+' →','egress-more');
    more.href='#tools/ip?target='+encodeURIComponent(ip);
    next.append(more);
    // Overview: one line (origin AS, operator, place) with the fact table one click away.
    if (compact) {
      const origin=record?.routing?.origins?.[0];
      const asn=origin?.asn?'AS'+origin.asn:String(info.asns || '').split('、')[0];
      const operator=origin?.org || origin?.name || info.operator;
      const place=record?.geo?.cc?[countryLabel(record.geo.cc),record.geo.city].filter(Boolean).join(' · '):recorded;
      const details=element('details',undefined,'egress-facts');
      details.append(element('summary',[asn,operator,place].filter(Boolean).join(' · ') || t('ipFullDetails')),next);
      next=details;
    }
    facts.replaceWith(next);
    facts=next;
    const nextVerdict=networkVerdict(info.profile);
    verdict.replaceWith(nextVerdict);
    verdict=nextVerdict;
  });
  return wrapper;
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

// IPv4 and IPv6 side by side, once both default exits are known: one network, two, or the split a VPN carrying
// only one family leaves open (dual-stack.js).
let dualStackGeneration=0;
function renderDualStack() {
  const box=$('dualStackFinding');
  const v4=baseline.get('IPv4'), v6=baseline.get('IPv6');
  const generation=++dualStackGeneration;
  if (!v4 || !v6) {
    box.hidden=true;
    box.replaceChildren();
    return;
  }
  void Promise.all([inlineProfile(v4),inlineProfile(v6)]).then(([first,second])=>{
    if (generation!==dualStackGeneration) return;
    const result=dualStackFindings({...first,ip:v4},{...second,ip:v6});
    box.hidden=!result;
    if (!result) return;
    box.dataset.state=result.state;
    box.replaceChildren(element('h3',t('dualStackTitle')),...result.lines.map(({key,values})=>element('p',t(key,
      key==='dualStackCountries'?{v4:countryLabel(values.v4),v6:countryLabel(values.v6)}:values))));
  });
}

// What any site can read, side by side with the HTTP exit (site-view.js). Rows wait for their probe; nothing is scored.
const siteViewSources={exit:'ipify · IPDB',dns:'DNS Leak',rtc:'Cloudflare STUN',zone:'Intl / IANA tzdb',language:'Navigator / Unicode CLDR'};
const siteViewPills={match:['pass','siteViewMatch'],differs:['warn','siteViewDiffers'],unknown:['skip','siteViewUnknown'],
  unchecked:['skip','unchecked'],quiet:['pass','siteViewRtcQuiet']};
let siteViewGeneration=0;
function siteViewValue({key,values,state}) {
  const countries=list=>list.map(countryLabel).join(' / ');
  if (key==='exit') return state==='unchecked' ? t('siteViewExitPending') :
    element('span',[values.ips.join(' · '),countries(values.countries)].filter(Boolean).join(' · '),'mono');
  if (state==='unchecked') return t('siteViewRunProbe');
  if (key==='dns') return [countries(values.countries),values.anycast ? t('siteViewDnsAnycast',{n:values.anycast}) : '',
    !values.total ? t('siteViewDnsNone') : ''].filter(Boolean).join(' · ');
  if (key==='rtc') return values.ips.length ? element('span',values.ips.join(' · '),'mono') : t('siteViewRtcNone');
  return key==='zone' ? values.name : values.tag;
}
function renderSiteView() {
  if ($('checksPane').hidden) return;
  const generation=++siteViewGeneration;
  const ips=['IPv4','IPv6'].map(version=>baseline.get(version)).filter(Boolean);
  const environment=browserEnvironment();
  void Promise.all([Promise.all(ips.map(ip=>inlineProfile(ip).then(info=>({ip,countryCode:info?.countryCode})))),
    loadRegionHeuristics()]).then(([exits,data])=>{
    if (generation!==siteViewGeneration) return;
    let base;
    try { base=new Intl.Locale(environment.language).language; } catch { /* No valid browser language. */ }
    const {rows}=siteViewRows({exits,
      dns:probeStatuses.has('dnsResult') ? undefined : dnsResolvers,
      rtc:probeStatuses.has('rtcResult') ? undefined : rtcAddresses,
      zone:{name:environment.zone,countries:data?.zones?.[environment.zone]},
      language:{tag:environment.language,base,spoken:data?.languages?.[exitCountry(exits)]}});
    $('siteViewRows').replaceChildren(responseDetails(rows.map(row=>{
      const pill=siteViewPills[row.state];
      return [t('siteView_'+row.key)+' · '+siteViewSources[row.key],siteViewValue(row),
        pill && element('span',t(pill[1]),'factor-pill '+pill[0])];
    })));
  });
}

function renderMineBaselineProfiles() {
  renderDualStack();
  const container=$('mineBaselineProfiles');
  const cards=[...baseline.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([version,ip])=>{
    const panel=element('section',undefined,'mine-baseline-profile');
    const title=element('h3',version);
    title.style.setProperty('--exit-color',exitColor(ip));
    panel.append(title,egressMetadata(ip,[],[],{full:true}));
    return panel;
  });
  container.hidden=!cards.length;
  container.replaceChildren(...cards);
}

function renderMineExit(groups) {
  renderMineBaselineProfiles();
  const rows=egressHistory(baselineKeys);
  renderHistory([...baselineKeys],'baselineHistory','clearBaselineHistory');
  const latestChanges=[...baselineKeys].map(version=>rows.find(row=>row.target===version && row.source==='ipify'))
    .filter(row=>row?.previous && baseline.get(row.target)===row.ip);
  $('baselineChanges').hidden=!latestChanges.length;
  $('baselineChanges').replaceChildren(...latestChanges.map(row=>element('p',t('mineExitChanged',{
    version:row.target,previous:row.previous,current:row.ip,
  }))));
  const sorted=[...groups].sort((a,b)=>b[1].length-a[1].length);
  const cards=sorted.map(([ip,matches])=>{
    const card=element('article',undefined,'reading mine-ip');
    const [host,record]=matches[0];
    const providers=[...new Set(matches.map(([name])=>hosts.find(item=>item.host===name)?.profile).filter(Boolean))];
    const identity=button(ip,'ip-result mono',()=>openDetails(ip,host,record));
    identity.style.setProperty('--exit-color',exitColor(ip));
    const sources=element('div',undefined,'mine-services-links');
    for (const id of providers) {
      const link=element('a',profiles[id].name,'service-pill');
      link.href='#network/'+id;
      sources.append(link);
    }
    const version=ip.includes(':')?'IPv6':'IPv4';
    const reference=baseline.get(version);
    const tags=[version,t('mineHostCount',{n:matches.length})];
    if (reference) tags.push(t(ip===reference?'sameAsIpify':'differsFromIpify'));
    card.append(identity,element('small',tags.join(' · ')),sources,egressMetadata(ip,matches.map(([,trace])=>trace)));
    return card;
  });
  const empty=element('div',undefined,'reading mine-egress-empty');
  empty.append(element('strong',t('mineNoServiceExit')),element('p',t('mineNoServiceHelp')));
  $('mineEgressGroups').replaceChildren(...(cards.length?cards:[empty]));
}

function deviceRows(environment,samples,country,data) {
  function compare(choices,value) {
    if (!choices?.length || !value) return;
    const match=choices.includes(value);
    return element('span',t(match?'deviceRegionMatch':'deviceRegionDiff'),
      'service-status device-region-tag '+(match?'operational':'unknown'));
  }
  let language;
  try { language=new Intl.Locale(environment.language).language; } catch { /* No valid browser language. */ }
  const rows=[
    [t('deviceZone'),environment.zone,compare(data?.zones?.[environment.zone],country)],
    [t('language'),environment.language,compare(data?.languages?.[country],language)],
    [t('deviceOs'),[environment.platform,environment.browser].filter(Boolean).join(' / ')],
    ['Cookie',t(environment.cookies?'deviceCookiesOn':'deviceCookiesOff')],
  ];
  if (samples) rows.push([t('deviceRenderer'),samples.renderer],[t('deviceCanvas'),samples.canvas],[t('deviceWebgl'),samples.webgl]);
  return rows;
}

async function renderDevice() {
  if (route().parts.join('/')!=='mine/device') return;
  const generation=++deviceGeneration;
  const currentView=()=>generation===deviceGeneration && route().parts.join('/')==='mine/device';
  deviceConnectionRequest??=readConnectionDetails();
  void deviceConnectionRequest.then(data=>{
    if (!currentView()) return;
    const keys=['tlsVersion','tlsCipher','httpProtocol','ja3','ja4','tlsClientCiphersSha1','tlsClientExtensionsSha1'];
    const rows=keys.filter(key=>typeof data?.[key]==='string' && data[key]).map(key=>[t('deviceConnection_'+key),data[key]]);
    $('deviceConnection').hidden=false;
    if (rows.length) {
      $('deviceConnectionDetails').replaceChildren(responseDetails(rows));
    } else {
      const empty=document.createElement('p');
      empty.className='tool-result-note';
      empty.textContent=t('deviceConnectionUnavailable');
      $('deviceConnectionDetails').replaceChildren(empty);
    }
  });
  const environment=browserEnvironment();
  const target=$('mineDeviceDetails');
  const groups=[...observedGroups()].sort((a,b)=>b[1].length-a[1].length);
  const hasPrimary=groups.length===1 || groups.length>1 && groups[0][1].length>groups[1][1].length;
  const [ip,matches]=hasPrimary?groups[0]:[];
  $('deviceComparison').textContent=t(ip?'mineCompareDevice':'mineNoDeviceReference',{ip});
  target.replaceChildren(responseDetails(deviceRows(environment)));
  const fingerprintsPromise=displayFingerprints();
  const profilePromise=ip?Promise.all([inlineProfile(ip),loadRegionHeuristics()]):[];
  const [samples,[info,data]]=await Promise.all([fingerprintsPromise,profilePromise]);
  if (!currentView()) return;
  const country=info && observedCountry(info,matches.map(([,record])=>record));
  if (country) $('deviceComparison').textContent=t('mineCompareDevice',{ip})+' · '+countryLabel(country);
  target.replaceChildren(responseDetails(deviceRows(environment,samples,country,data)));
}

function renderOverview(busy) {
  renderServiceAssessment();
  const wanted = expected();
  const detected = [...states.entries()].filter(([, result]) => !result.busy);
  const groups = observedGroups();
  let direct = 0, manual = 0, matched = 0, missing = 0;
  for (const [, result] of detected) {
    if (!result.ip) { missing++; continue; }
    if (result.source === '浏览器直测') direct++;
    else manual++;
    if (wanted && result.ip === wanted) matched++;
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
  if (wanted) counts.push(t('expectedMatchCount',{n:matched}), t('expectedMismatchCount',{n:direct+manual-matched}));
  if (batch) counts.unshift($('progress').textContent);
  $('egressCounts').textContent = counts.join(' · ');
  $('egressCounts').hidden = !detected.length && !batch;
  $('runOverview').disabled = busy || $('checkBaseline').disabled;
  $('stopOverview').hidden = !batch;
  $('stopOverview').disabled = stopRequested;
  updateServiceCards(busy);
  if (rtcAddresses && !probeStatuses.has('rtcResult')) showRtc();
  if (relayData && !probeStatuses.has('relayResult')) showRelay();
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
    if (wanted) tags.push(ip === wanted ? t('matchesExpectedIp') : t('differsExpectedIp'));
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
  $('progress').textContent=batchProgress ? t(batchProgress.status,{
    ...batchProgress,label:t(batchProgress.label),
  }) : t('checkReady');
  const {parts:[view,slug]}=route();
  const overview=view==='network' && !Object.hasOwn(profiles,slug) && !['hosts','checks'].includes(slug);
  const testing=overview || !(view==='mine' && slug==='dir') && tab==='hosts';
  const query=$('search').value.trim().toLowerCase().replace(/^(\S+)\.$/,'$1');
  $('hostsTab').setAttribute('aria-pressed',testing);
  $('rulesTab').setAttribute('aria-pressed',!testing);
  $('scope').hidden=!testing; $('ruleScope').hidden=testing;
  $('sectionName').textContent=t(testing?'checkHosts':view==='mine' && slug==='dir'?'directoryEntries':'checkDirectory');
  $('sectionDesc').textContent=testing?t('checkHostsIntro'):t('checkDirectoryIntro');
  const searchLabel=t(testing?'searchCheckHosts':'searchDirectoryEntries');
  $('search').placeholder=searchLabel;
  $('search').setAttribute('aria-label',searchLabel);
  const busy=batch || [...states.values()].some(record=>record.busy);
  $('runAll').disabled=busy;
  renderOverview(busy);
  $('stop').hidden=!batch; $('stop').disabled=stopRequested;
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
      return (kind==='all'||(kind==='domain'&&!ip)||(kind==='ip'&&ip)||(kind==='template'&&e.kind==='模板')) &&
        ([e.target,e.group,e.kind,e.note,directoryGroup(e.group),t(e.note)].join(' ').toLowerCase().includes(query) ||
          (ip && searchIp && matchingRanges(searchIp,[{prefixes:[e.target]}]).length>0));
    });
  const pages=Math.max(1,Math.ceil(rows.length/pageSize));
  page=Math.min(page,pages);
  const start=(page-1)*pageSize, end=Math.min(start+pageSize,rows.length);
  $('count').textContent=rows.length;
  $('range').textContent=rows.length?t('directoryRowRange',{start:start+1,end,n:rows.length}):t('zeroDirectoryRows');
  $('pageNum').textContent=page+' / '+pages;
  $('prev').disabled=page===1; $('next').disabled=page===pages;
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
function save(host, fields, source) {
  rememberEgress(host,fields.ip,source);
  states.set(host,{...fields,source,time:Date.now()});
}
function formatConnectionMs(value) {
  return Number.isFinite(value) ? new Intl.NumberFormat(document.documentElement.lang).format(value)+' ms' : t('scoreUnknown');
}
function showConnectionQuality(hostsForService,ip) {
  const observations = hostsForService.map(host=>[host,states.get(host)]).filter(([,record])=>record?.ip===ip);
  const measured=observations.filter(([,record])=>record.source==='浏览器直测');
  const newest=rows=>rows.reduce((latest,entry)=>!latest || entry[1].time>latest[1].time ? entry : latest,null);
  const sample=newest(measured.filter(([,record])=>record.timing?.tls!==undefined || record.timing?.ttfb!==undefined)) ||
    newest(measured) || newest(observations);
  if (!sample) {
    $('connectionDetails').textContent=t('scoreUnknown');
    return;
  }
  const [host,record]=sample;
  const hiddenTiming=record.source==='浏览器直测' ? t('connectionCrossOriginTiming') : t('scoreUnknown');
  $('connectionDetails').replaceChildren(responseDetails([
    [t('connectionHost'),host],
    [t('connectionEvidence'),traceSource(record.source)],
    [t('requestTotal'),formatConnectionMs(record.elapsed)],
    [t('tlsVersion'),record.tls || t('scoreUnknown')],
    [t('keyExchange'),record.kex || t('scoreUnknown')],
    [t('httpVersion'),record.http || record.timing?.protocol || t('scoreUnknown')],
    [t('exitIpVersion'),ip.includes(':') ? 'IPv6' : 'IPv4'],
    [t('tlsHandshake'),record.timing?.reused?t('connectionReused'):Number.isFinite(record.timing?.tls)?formatConnectionMs(record.timing.tls):hiddenTiming],
    ['TTFB',Number.isFinite(record.timing?.ttfb)?formatConnectionMs(record.timing.ttfb):hiddenTiming],
  ]));
}
function resourceTiming(url) {
  const entry = performance.getEntriesByName(url,'resource').at(-1);
  if (!entry) return {};
  const reused = entry.connectStart>0 && entry.connectStart===entry.connectEnd;
  const tls = !reused && entry.secureConnectionStart > 0 && entry.connectEnd > entry.secureConnectionStart
    ? Math.round(entry.connectEnd-entry.secureConnectionStart) : undefined;
  const firstByte=entry.finalResponseHeadersStart || entry.responseStart;
  const ttfb = entry.requestStart>0 && firstByte>=entry.requestStart ? Math.round(firstByte-entry.requestStart) : undefined;
  return {tls,ttfb,reused,protocol:entry.nextHopProtocol || undefined};
}
async function readEcho(host,endpoint) {
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),8000);
  const started=performance.now();
  try {
    const target=new URL(endpoint?.path || '/cdn-cgi/trace','https://'+host);
    target.searchParams.set('ipcheck',Date.now()+'-'+(++echoSequence));
    const url=target.href;
    const response=await fetch(url,
      {cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'manual',signal:controller.signal});
    if (response.type==='opaqueredirect') {
      throw Error(t('splitFailureRedirect'),{cause:{traceReason:'splitFailureRedirect'}});
    }
    if (response.status!==200) {
      throw Error('HTTP '+response.status,{cause:{traceReason:'splitFailureHttp',status:response.status}});
    }
    const body=await response.text();
    let trace;
    try { trace=endpoint?parseBusinessIp(body,endpoint.format):parseTrace(body,host); }
    catch(error) { throw Error(error.message,{cause:{traceReason:'splitFailureFormat'}}); }
    return {...trace,timing:resourceTiming(url),elapsed:Math.round(performance.now()-started)};
  } finally {clearTimeout(timer);}
}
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
    save(host,{...await readEcho(echo?.host || host,echo?.format?echo:undefined),...(echo?{echoHost:echo.host}:{})},'浏览器直测');
  } catch (error) {
    const message=error.name==='AbortError'?'checkRequestTimeout':error instanceof TypeError?'checkResponseUnreadable':error.message;
    states.set(host,{message});
  } finally {render();}
}
function openManual(host,callback=trace=>{save(host,trace,'手动录入');render();},{primaryHost=host,split=false,endpoint,networkEvidence,recordOnly=false}={}) {
  $('manualHost').textContent=host;
  $('manualIntro').textContent=t(recordOnly?'manualRecordOnlyIntro':'manualIntro');
  $('manualSteps').hidden=recordOnly;
  $('manualVerifyForm').hidden=recordOnly;
  parseManual=text=>endpoint?parseBusinessIp(text,endpoint.format):parseTrace(text,host);
  onManual=callback;
  const url=new URL(endpoint?.path || '/cdn-cgi/trace','https://'+host);
  $('raw').textContent=url.href;
  url.searchParams.set('ipcheck',Date.now());
  $('raw').href=url.href;
  $('manualTraceSteps').hidden=Boolean(endpoint);
  $('manualTraceRequire').hidden=Boolean(endpoint);
  $('manualBusinessSteps').hidden=!endpoint;
  $('paste').placeholder=endpoint?'':$('paste').dataset.tracePlaceholder;
  $('targetSite').href='https://'+primaryHost+'/';
  $('manualSplitHelp').hidden=!split;
  const network=$('manualNetworkEvidence');
  network.hidden=!networkEvidence;
  network.open=recordOnly || Boolean(networkEvidence?.ip);
  $('manualNetworkHost').textContent=host;
  $('manualNetworkIp').value=networkEvidence?.ip || '';
  $('manualNetworkError').textContent='';
  $('manualNetworkIp').removeAttribute('aria-invalid');
  $('removeManualNetworkIp').hidden=!networkEvidence?.removable;
  onNetworkEvidence=networkEvidence?.save;
  $('paste').value='';
  $('paste').removeAttribute('aria-invalid');
  $('manualError').textContent='';
  $('manual').showModal();
  (recordOnly?$('manualNetworkIp'):$('paste')).focus();
}
// Services whose own hosts have no echo: verify through the provider echo, or from a proxy or gateway log. One
// result fills every host of the service because they all share that echo.
function openServiceManual(host) {
  const echo=echoFor(host);
  if (!echo) { openManual(host); return; }
  const targets=hosts.filter(entry=>entry.profile===hostProfile.get(host)).map(entry=>entry.host);
  const fill=(fields,source)=>{ for (const target of targets) save(target,fields,source); render(); };
  const recorded=states.get(host);
  openManual(echo.host || host,trace=>fill({...trace,echoHost:echo.host},'手动录入'),{
    primaryHost:host,endpoint:echo.format?echo:undefined,recordOnly:!echo.host,
    networkEvidence:{
      ip:recorded?.networkRecord?recorded.ip:'',
      removable:Boolean(recorded?.networkRecord),
      save(ip) {
        if (ip) fill({ip,networkRecord:true},'手动录入');
        else { for (const target of targets) states.delete(target); render(); }
      },
    },
  });
}
$('paste').oninput=()=>{
  $('paste').removeAttribute('aria-invalid');
  $('manualError').textContent='';
};
$('manualNetworkForm').onsubmit=event=>{
  event.preventDefault();
  if (!onNetworkEvidence) return;
  const input=$('manualNetworkIp');
  const ip=address(input.value);
  if (!publicAddress(ip)) {
    input.setAttribute('aria-invalid','true');
    $('manualNetworkError').textContent=t('splitNetworkInvalid');
    input.focus();
    return;
  }
  $('manual').close();
  onNetworkEvidence(ip);
};
$('manualNetworkIp').oninput=()=>{
  $('manualNetworkIp').removeAttribute('aria-invalid');
  $('manualNetworkError').textContent='';
};
$('removeManualNetworkIp').onclick=()=>{
  if (!onNetworkEvidence) return;
  $('manual').close();
  onNetworkEvidence(null);
};
$('manualVerifyForm').onsubmit=event=>{
  event.preventDefault();
  try {
    const result=parseManual($('paste').value);
    $('manual').close();
    onManual(result);
  } catch (error) {
    $('paste').setAttribute('aria-invalid','true');
    $('manualError').textContent=error instanceof SyntaxError?t('splitBusinessInvalid'):error.message;
    $('paste').focus();
  }
};
async function runBatch(targets, label) {
  if (batch || [...states.values()].some(r=>r.busy)) return;
  batch=true; stopRequested=false; tab='hosts'; page=1; $('scope').value='all'; $('search').value='';
  let done=0, echoes=0, next=0;
  async function runNext() {
    while (!stopRequested && next<targets.length) {
      const host=targets[next++];
      batchProgress={status:'checkBatchRunning',label,done,total:targets.length};
      await check(host);
      done++;
      if (states.get(host)?.ip) echoes++;
    }
  }
  try {
    await Promise.all(Array.from({length:Math.min(4,targets.length)},runNext));
    const status=done===targets.length?'checkBatchFinished':'checkBatchStopped';
    batchProgress={status,label,done,total:targets.length,echoes};
  } finally { batch=false; stopRequested=false; render(); }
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
$('stop').onclick=$('stopOverview').onclick=()=>{stopRequested=true; render();};
function startOverview(targets, baselineCheck = false) {
  location.hash='network';
  if (baselineCheck) runEnvironmentChecks();
  void runBatch(targets,'overviewBatch');
}
$('runOverview').onclick=()=>startOverview(overviewHosts,true);
$('runQuick').onclick=()=>startOverview(hosts.filter(host=>host.region || profiles[host.profile].core.includes(host.host)).map(host=>host.host),true);
$('runSelected').onclick=()=>startOverview([...serviceCards.values()]
  .filter(card=>card.choice.checked).flatMap(card=>card.hosts.map(host=>host.host)),true);
$('manual').addEventListener('close',()=>{$('paste').value='';});
function resetList(){page=1; render();}
function updateDirectoryLink(replace) {
  const {parts:[view,pane],params}=route();
  if (view!=='mine' || pane!=='dir') return false;
  const values={q:$('search').value,kind:$('ruleScope').value==='all'?'':$('ruleScope').value,page:page>1?String(page):''};
  for (const [key,value] of Object.entries(values)) {
    if (value) params.set(key,value);
    else params.delete(key);
  }
  const hash='#mine/dir'+(params.size?'?'+params:'');
  if (replace) history.replaceState(history.state,'',hash);
  else location.hash=hash;
  return true;
}
$('search').oninput=()=>{resetList();updateDirectoryLink(true);};
$('scope').onchange=resetList;
$('ruleScope').onchange=()=>{resetList();updateDirectoryLink(false);};
$('prev').onclick=()=>{page--; if(!updateDirectoryLink(false)) render();};
$('next').onclick=()=>{page++; if(!updateDirectoryLink(false)) render();};
for (const key of ['hosts','rules']) $(key+'Tab').onclick=()=>{
  tab=key; $('search').value=''; resetList();
  if (window.matchMedia('(max-width: 780px)').matches) $('directory').scrollIntoView({block:'start'});
};
$('info').onclick=$('footerPrivacy').onclick=()=>$('guide').showModal();

function switchProfile(key) {
  if (!Object.hasOwn(profiles,key)) return;
  profile=key;
  tab='hosts';
  $('search').value='';
  $('scope').value='all';
  resetList();
}
for (const [key, service] of Object.entries(profiles)) {
  const choice=button(service.name,'service-pill',()=>{
    if(location.hash==='#network/'+key) switchProfile(key);
    else location.hash='network/'+key;
  });
  choice.dataset.profile=key;
  $('profiles').append(choice);
}
document.addEventListener('service-profile',event=>switchProfile(event.detail));
window.addEventListener('hashchange',()=>{renderMineRoute();render();});
window.addEventListener('online',()=>{
  deviceConnectionRequest=undefined;
  void renderDevice();
});

// "ASN · RIPEstat" -> <dt>ASN <span class="source-tag">RIPEstat</span></dt>: the source is metadata, not part of the name.
function factLabel(label) {
  const term=element('dt');
  const [name,...source]=String(label).split(' · ');
  term.append(name);
  if (source.length) term.append(element('span',source.join(' · '),'source-tag'));
  return term;
}
function responseDetails(rows) {
  const list=element('dl',undefined,'detail-metrics');
  for(const [label,value,badge] of rows) {
    const item=element('div');
    const detail=element('dd');
    if (value instanceof Node) detail.append(value);
    else detail.textContent=value || t('fieldUnavailable');
    if (!value) detail.classList.add('fact-missing');
    if (badge) detail.append(' ',badge);
    item.append(factLabel(label),detail);
    list.append(item);
  }
  return list;
}
async function json(url, headers, redirect='follow') {
  const response=await fetch(url,{headers,credentials:'omit',referrerPolicy:'no-referrer',redirect,signal:AbortSignal.timeout(9000)});
  if(!response.ok) throw Error(t('lookupRequestFailed'));
  return response.json();
}
function ripe(endpoint, resource) {
  return json('https://stat.ripe.net/data/'+endpoint+'/data.json?resource='+encodeURIComponent(resource));
}
function valueOf(result) {
  return result.status === 'fulfilled' ? result.value.data : null;
}
function countryLabel(country) {
  const lang=document.documentElement.lang;
  const name=countryName(country,lang);
  return name ? withNote(name,country,lang) : '';
}
const countryList = codes => (codes || []).map(countryLabel).join(listSeparator(document.documentElement.lang));
function registrationKeys(data) {
  const records=Array.isArray(data?.records)?data.records:[];
  const entries=items=>Array.isArray(items)?items.filter(item=>typeof item?.key==='string' && typeof item.value==='string'):[];
  const normalized=records.map(entries);
  const network=normalized.find(record=>record.some(item=>/^(inetnum|inet6num|netrange)$/i.test(item.key)));
  const fields=new Map((network || []).map(item=>[item.key.toLowerCase(),item.value]));
  const org=fields.get('org') || fields.get('organisation');
  if (org && !fields.has('org-name')) {
    const authority=normalized.find(record=>record.some(item=>/^(organisation|org-id)$/i.test(item.key) && item.value===org));
    const name=authority?.find(item=>/^org-name$/i.test(item.key))?.value;
    if (name) fields.set('org-name',name);
  }
  return fields;
}
function lookupSection(label, action) {
  const result = element('div');
  result.setAttribute('role','status');
  const trigger = button(label,'secondary',async()=>{
    trigger.disabled=true;
    result.textContent=t('ipLookupRunning');
    try {
      const details = await action();
      if (Array.isArray(details)) result.replaceChildren(responseDetails(details));
      else result.replaceChildren(responseDetails(details.rows),...details.extra);
    } catch {
      result.textContent=t('ipLookupUnavailable');
      trigger.disabled=false;
    }
  });
  trigger.dataset.onlineAction='';
  return {trigger,result};
}
function originAsns(data) {
  return Array.isArray(data?.asns) ? data.asns.filter(asn=>/^\d+$/.test(String(asn))) : [];
}
// The site's IP database (POST /api/ip/bulk). Lookups made within a short window are sent together, at most ten per
// request. Resolves to the database record, or null when the database is unavailable so callers fall back to the
// bundled snapshots. Addresses sent here are not logged or cached by the Worker.
const ipdbPending=[];
const ipdbResults=new Map();
let ipdbTimer=null;
let ipdbDownUntil=0;
let ipdbBuild=null;
function ipdbProfile(ip) {
  if (Date.now()<ipdbDownUntil) return Promise.resolve(null);
  if (!ipdbResults.has(ip)) {
    ipdbResults.set(ip,new Promise(resolve=>{
      ipdbPending.push({ip,resolve,attempts:0});
      scheduleIpdb();
    }));
  }
  return ipdbResults.get(ip);
}
function scheduleIpdb() {
  if (ipdbPending.length>=10) { clearTimeout(ipdbTimer); ipdbTimer=null; flushIpdb(); }
  else if (!ipdbTimer) ipdbTimer=setTimeout(()=>{ ipdbTimer=null; flushIpdb(); },30);
}
async function flushIpdb() {
  const batch=ipdbPending.splice(0,10);
  if (!batch.length) return;
  if (ipdbPending.length) scheduleIpdb();
  let results=null;
  try {
    const response=await fetch('/api/ip/bulk',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',
      referrerPolicy:'no-referrer',body:JSON.stringify({ips:[...new Set(batch.map(item=>item.ip))]}),signal:AbortSignal.timeout(9000)});
    if (response.ok) {
      const body=await response.json();
      results=body?.results || null;
      ipdbBuild=body?.build || ipdbBuild;
    }
    else if (response.status===503) ipdbDownUntil=Date.now()+60000;
  } catch {}
  for (const item of batch) {
    const record=results?.[item.ip];
    if (record?.deferred && item.attempts<3) {
      ipdbPending.push({...item,attempts:item.attempts+1});
      scheduleIpdb();
    } else {
      if (!record || record.error || record.deferred) ipdbResults.delete(item.ip);
      item.resolve(record && !record.error && !record.deferred ? record : null);
    }
  }
}
const routeCache=new Map();
const geoCache=new Map();
const asnCache=new Map();
const inlineCache=new Map();
const lookupLanes=[Promise.resolve(),Promise.resolve(),Promise.resolve()];
let scheduled=0;

function memoRequest(cache, key, lookup) {
  if (!cache.has(key)) {
    cache.set(key,lookup().catch(error=>{cache.delete(key);throw error;}));
  }
  return cache.get(key);
}
// Origin ASNs and the routed prefix. The site's IP database answers first (RIS and RouteViews full tables, RPKI
// checked); RIPEstat is the fallback. Both resolve to RIPEstat's {data:{asns, prefix}} shape.
function routingInfo(ip) {
  return memoRequest(routeCache,ip,async()=>{
    const routing=(await ipdbProfile(ip).catch(()=>null))?.routing;
    if (routing?.origins?.length) return {source:'ipdb',routing,data:{asns:routing.origins.map(origin=>String(origin.asn)),prefix:routing.prefix}};
    return ripe('network-info',ip);
  });
}
// "AS-NAME - Organisation", like RIPEstat's holder field.
function holderName(origin) {
  return origin.name && origin.org ? origin.name+' - '+origin.org : origin.org || origin.name || '';
}
// Operator names for the origin ASNs: from the IP database when it named them, otherwise RIPEstat.
async function operatorNames(asns,route) {
  const known=new Map((route?.routing?.origins || []).map(origin=>[String(origin.asn),holderName(origin)]).filter(([,name])=>name));
  const responses=await Promise.allSettled(asns.slice(0,3).map(asn=>known.has(String(asn)) ?
    Promise.resolve({data:{holder:known.get(String(asn))}}) : memoRequest(asnCache,asn,()=>ripe('as-overview','AS'+asn))));
  return [...new Set(responses.map(valueOf).flatMap(data=>data?.holder ? [data.holder] : []))];
}
const rpkiKeys={valid:'rpkiValid',invalid:'rpkiInvalid','not-found':'rpkiUnknown'};
function rpkiSummary(route) {
  const origins=route?.routing?.origins || [];
  return origins.map(origin=>'AS'+origin.asn+' · '+t(rpkiKeys[origin.rov] || 'scoreUnknown')).join(' · ');
}
const ipdbRoutingSource='isup.today IPDB · RIS / RouteViews · rpki-client';
// Location: the IP database's fused estimate (operator geofeeds, DB-IP, IP2Location, IPinfo, registry), with
// RIPEstat's MaxMind GeoLite answer as the fallback when the database has none.
const geoSourceNames={dbip:'DB-IP',ip2location:'IP2Location LITE',ipinfo:'IPinfo Lite',registry:'RIR',cloud:'Cloudflare'};
function geoSourceLabel(geo) {
  const names=(geo.sources || []).map(source=>source.startsWith('geofeed:')?'Geofeed · '+source.slice(8):geoSourceNames[source] || source);
  return 'isup.today IPDB · '+names.join(' / ');
}
function geoInfo(ip) {
  return memoRequest(geoCache,ip,async()=>{
    const geo=(await ipdbProfile(ip).catch(()=>null))?.geo;
    if (geo?.level==='anycast') return {countries:[],city:'',anycast:true,source:geoSourceLabel(geo),geo};
    if (geo?.cc) return {countries:[geo.cc],city:geo.city || geo.region || '',radiusKm:geo.radiusKm,source:geoSourceLabel(geo),geo};
    const response=await ripe('maxmind-geo-lite',ip);
    const {data}=response;
    const locations=(data.located_resources || []).flatMap(resource=>resource.locations || []);
    return {
      countries:[...new Set(locations.map(entry=>entry.country).filter(code=>/^[A-Z]{2}$/.test(code)))],
      city:[...new Set(locations.map(entry=>entry.city).filter(Boolean))].join('、'),
      response,
    };
  });
}
const peeringCache=new Map();
function peeringDbType(asn) {
  return memoRequest(peeringCache,String(asn),()=>json('/api/tools/asn?asn='+encodeURIComponent(asn)));
}
async function networkEvidence(ip) {
  const [routing, database]=await Promise.allSettled([routingInfo(ip),ipdbProfile(ip)]);
  const record=database.status==='fulfilled' ? database.value : null;
  // Published cloud ranges and ASN classes both come from the IP database.
  const cloud=record?.network?.cloud;
  const matches=cloud ? [{name:cloud.provider,region:cloud.region}] : [];
  const asns=originAsns(valueOf(routing));
  const origins=routing.status==='fulfilled' ? routing.value?.routing?.origins || [] : [];
  const hosting=origins.filter(origin=>origin.type==='hosting').map(origin=>String(origin.asn));
  const access=origins.filter(origin=>origin.type==='isp').map(origin=>String(origin.asn));
  let kind='scoreUnknown';
  let evidence='ipNetworkEvidenceUnknown';
  let peeringType='';
  if (matches.length) {
    kind='ipNetworkCloud';
    evidence='ipNetworkEvidenceCloud';
  } else if (hosting.length && !access.length) {
    kind='ipNetworkHosting';
    evidence='ipNetworkEvidenceHosting';
  } else if (access.length && !hosting.length) {
    kind='ipNetworkAccess';
    evidence='ipNetworkEvidenceAccess';
  } else if (access.length && hosting.length) {
    evidence='ipNetworkEvidenceMixed';
  } else if (asns.length) {
    try {
      const pdb=await peeringDbType(asns[0]);
      peeringType=pdb?.infoType || '';
      if (/^(?:Cable\/DSL\/ISP|NSP)$/i.test(peeringType)) {
        kind='ipNetworkAccess';
        evidence='ipNetworkEvidencePeeringDb';
      } else if (/^(?:Content|Enterprise|Network Services|Educational\/Research|Non-Profit|Hosting)$/i.test(peeringType)) {
        kind='ipNetworkHosting';
        evidence='ipNetworkEvidencePeeringDb';
      }
    } catch {}
  }
  return {kind,evidence,cloud:matches.map(item=>item.region ? item.name+' · '+item.region : item.name).join('、'),
    cloudNames:matches.map(item=>item.name),cloudRegion:matches[0]?.region || null,peeringType,
    rangesAvailable:Boolean(record),hosting,access,version:ipdbBuild?.version,
    asnClass:hosting.length && access.length?'mixed':hosting.length?'hosting':access.length?'isp':null};
}
// Public lists are matched in the browser so egress addresses are not sent anywhere for this.
let relayListsCache;
function cachedRelayLists() {
  if (!relayListsCache) relayListsCache=loadRelayLists().catch(()=>{relayListsCache=null;return [];});
  return relayListsCache;
}
function matchedListKinds(ip,lists) {
  return (lists || []).filter(list=>list.entries?.length && listMatch(ip,list)).map(list=>list.kind);
}
function placeLabel({country,region,city}={}) {
  return [countryLabel(country),region && !/^[A-Z]{2}-/.test(region) ? region : '',city].filter(Boolean).join(' · ');
}
// Apple states each relay slice's location. Only addresses already matched to Apple's list are sent, and those
// are Apple's shared egress addresses, not the visitor's own.
async function relayLocation(ip) {
  try {
    const data=await json('/api/ip-lists?'+new URLSearchParams({ip}));
    const geo=data?.findings?.find(item=>item.kind==='relay' && item.match)?.geo;
    return geo ? {kind:'relay',place:placeLabel(geo),geo} : null;
  } catch { return null; }
}
async function networkProfile(ip,{network,asns,holders,lists}) {
  const [names,peering]=await Promise.allSettled([
    reverseDns(ip),
    !network?.peeringType && !network?.asnClass && asns[0] ? peeringDbType(asns[0]) : Promise.resolve(null),
  ]);
  const profile=classifyNetwork({
    lists,cloud:network?.cloudNames,asns,holders,asnClass:network?.asnClass,
    peeringdb:network?.peeringType || peering.value?.infoType || '',ptr:names.value || [],
  });
  if (profile.category==='relay') profile.location=await relayLocation(ip);
  return profile;
}
function networkRows({kind,evidence,cloud,rangesAvailable,hosting,access,version}) {
  return [
    [t('ipNetworkType'),t(kind)], [t('ipNetworkBasis'),t(evidence)],
    [t('ipNetworkMatchedRanges'),cloud || t(rangesAvailable ? 'ipNetworkNoMatch' : 'ipNetworkRangesUnavailable')],
    [t('ipNetworkHostingAsns'),hosting.map(asn=>'AS'+asn).join('、')],
    [t('ipNetworkIspAsns'),access.map(asn=>'AS'+asn).join('、')],
    [t('ipNetworkClassSource'),version ? t('ipNetworkClassSnapshot',{version}) : t('fieldUnavailable')],
  ];
}
function inlineProfile(ip) {
  if (inlineCache.has(ip)) return inlineCache.get(ip);
  const slot=scheduled++%lookupLanes.length;
  const task=lookupLanes[slot].then(async()=>{
    const [route,geo,type,lists]=await Promise.allSettled([routingInfo(ip),geoInfo(ip),networkEvidence(ip),cachedRelayLists()]);
    const routeInfo=valueOf(route);
    const asns=originAsns(routeInfo);
    const operator=await operatorNames(asns,route.value);
    const location=geo.status==='fulfilled' ? geo.value : {};
    const {kind,cloud,peeringType}=type.status==='fulfilled' ? type.value : {};
    const profile=await networkProfile(ip,{network:type.value,asns,holders:operator,lists:matchedListKinds(ip,lists.value)})
      .catch(()=>null);
    return {
      profile,
      asns:asns.map(asn=>'AS'+asn).join('、'), operator:operator.join('、'),
      prefix:routeInfo?.prefix,
      countries:location.countries,city:location.city,
      countryCode:location.countries?.length === 1 ? location.countries[0] : undefined,
      hosting:profile ? ['cloud','hosting','cdn','vpn','tor','crawler'].includes(profile.category) ? true :
        ['residential','mobile','isp','education','enterprise'].includes(profile.category) ? false : null :
        (cloud || kind === 'ipNetworkHosting') ? true : kind === 'ipNetworkAccess' ? false : null,
      kind,cloud,peeringType,
    };
  }).catch(()=>({}));
  inlineCache.set(ip,task);
  lookupLanes[slot]=task;
  return task;
}
async function reverseDns(ip) {
  const result=await json('https://cloudflare-dns.com/dns-query?name='+encodeURIComponent(ptrName(ip))+'&type=PTR',
    {Accept:'application/dns-json'});
  if (![0,3].includes(result.Status)) throw Error(t('lookupRequestFailed'));
  return (result.Answer || []).filter(answer=>answer.type===12 && typeof answer.data==='string').map(answer=>answer.data);
}
const ipRdapAuthorities={
  afrinic:'https://rdap.afrinic.net/rdap/',
  apnic:'https://rdap.apnic.net/',
  arin:'https://rdap.arin.net/registry/',
  lacnic:'https://rdap.lacnic.net/rdap/',
  ripe:'https://rdap.db.ripe.net/',
};
// Registration details: the site's live RDAP lookup first (server side, cached per /24 or /48, with RIPEstat as its
// own fallback); the browser's RIPEstat whois and RIR RDAP calls below only run when that is unavailable.
const rirLabels={arin:'ARIN',ripencc:'RIPE',apnic:'APNIC',lacnic:'LACNIC',afrinic:'AFRINIC'};
async function serverRegistration(ip) {
  const body=await json('/api/ip/'+encodeURIComponent(ip)+'?live=1');
  const live=body?.live?.registration;
  if (!live) return null;
  const values={netrange:live.range,netname:live.name,organization:live.registrant,source:rirLabels[body.registry?.rir] || '',
    country:live.country || body.registry?.cc,status:live.type};
  const fields=new Map(Object.entries(values).filter(([,value])=>typeof value==='string' && value));
  return fields.size ? {fields,rdap:live,record:body,source:'RDAP · '+live.source+' · isup.today'} : null;
}
async function registrationData(ip,signal) {
  const server=await serverRegistration(ip).catch(()=>null);
  signal?.throwIfAborted();
  if (server) return server;
  const whois=await ripe('whois',ip);
  signal?.throwIfAborted();
  const fields=registrationKeys(whois.data);
  if (fields.size) return {fields,whois};
  const authorities=Array.isArray(whois.data?.authorities)?whois.data.authorities:[];
  const authority=authorities.find(id=>Object.hasOwn(ipRdapAuthorities,id));
  if (!authority) return {fields,whois};
  const url=new URL('ip/'+ip,ipRdapAuthorities[authority]);
  try {
    const rdap=await json(url.href,{Accept:'application/rdap+json, application/json'},'error');
    const start=address(String(rdap.startAddress || ''));
    const end=address(String(rdap.endAddress || ''));
    const ipv6=ip.includes(':');
    if (rdap.objectClassName!=='ip network' || !start || !end || start.includes(':')!==ipv6 || end.includes(':')!==ipv6 ||
        ipBits(start)>ipBits(ip) || ipBits(end)<ipBits(ip)) return {fields,whois};
    const registrant=(Array.isArray(rdap.entities)?rdap.entities:[]).find(entity=>entity.roles?.includes('registrant'));
    const vcard=registrant?.vcardArray?.[1];
    const name=Array.isArray(vcard)?vcard.find(item=>item[0]==='fn' && typeof item[3]==='string')?.[3]:null;
    const values={netrange:start+' – '+end,netname:rdap.name,organization:name,
      source:authority.toUpperCase(),country:rdap.country,status:rdap.type};
    for (const [key,value] of Object.entries(values)) if (typeof value==='string' && value) fields.set(key,value);
    return {fields,whois,rdap,source:'RDAP · '+url.hostname};
  } catch { return {fields,whois}; }
}
// The single-address answer adds upstreams and live registration to the batch answer; either may be missing.
function mergeRecords(batch,full) {
  if (!batch && !full) return undefined;
  const merged={...batch};
  for (const [key,value] of Object.entries(full || {})) if (value!=null) merged[key]=value;
  return merged;
}
async function lookupIpOwnership(ip,signal) {
  const [routing,whois,geo,network,reverse,lists,operatorGeo]=await Promise.allSettled([
    routingInfo(ip),registrationData(ip,signal),geoInfo(ip),networkEvidence(ip),reverseDns(ip),listFindings(ip,signal),
    json('/api/tools/geofeed?'+new URLSearchParams({ip})),
  ]);
  signal.throwIfAborted();
  const data=valueOf(routing);
  const asns=originAsns(data);
  const operators=await operatorNames(asns,routing.value);
  const fromIpdb=routing.value?.source==='ipdb';
  const responses={
    whois:whois.value?.whois,rdap:whois.value?.rdap,routing:fromIpdb?undefined:routing.value,
    ipdb:mergeRecords(await ipdbProfile(ip).catch(()=>null),whois.value?.record),geo:geo.value?.response,
  };
  const available=Boolean(data || whois.value?.whois || geo.value || reverse.value || network.value?.cloud);
  const findings=lists.value || relayFindings(ip,null);
  const profile=classifyNetwork({lists:findings.filter(item=>item.match===true).map(item=>item.kind),cloud:network.value?.cloudNames,
    asns,holders:operators,asnClass:network.value?.asnClass,ptr:reverse.value || [],
    peeringdb:network.value?.peeringType || (!network.value?.asnClass && asns[0] ? (await peeringDbType(asns[0]).catch(()=>null))?.infoType : '') || ''});
  // Location stated by the operator (geofeed) or by Apple for its relay slices outranks database estimates.
  const relayMatch=findings.find(item=>item.kind==='relay' && item.match);
  // A cold server may answer before Apple's geography is ready; one follow-up request is then usually warm.
  const relayGeo=relayMatch?.geo || (relayMatch ? (await relayLocation(ip))?.geo : null);
  const feed=operatorGeo.value;
  if (relayGeo) profile.location={kind:'relay',place:placeLabel(relayGeo)};
  else if (feed?.status==='found') profile.location={kind:'operator',place:placeLabel(feed.entry)};
  // A list match or an operator-stated location is real data even when every estimate source failed.
  const listed=findings.some(item=>item.match===true);
  return {available:available || listed || feed?.status==='found',profile,geofeed:feed ? {...feed,place:feed.entry ? placeLabel(feed.entry) : ''} : null,partial:[routing,geo,network,reverse].some(result=>result.status==='rejected') || !whois.value?.fields.size,
    prefix:data?.prefix,asns,operators,registration:whois.value?.fields || new Map(),registrationSource:whois.value?.source,
    routingSource:fromIpdb?ipdbRoutingSource:null,rpki:fromIpdb?rpkiSummary(routing.value):null,geoSource:geo.value?.source || null,
    location:geo.value,ptr:reverse.value,network:network.value,responses,
    lists:findings};
}
// A looked-up address is matched against the public lists on the server (one small request) rather than
// downloading every list; the full download remains a fallback if that endpoint is unavailable.
async function listFindings(ip,signal) {
  try {
    const data=await json('/api/ip-lists?'+new URLSearchParams({ip}));
    if (data?.ip===ip && Array.isArray(data.findings)) {
      return Object.entries(ipListSources).map(([kind,{label}])=>{
        const finding=data.findings.find(item=>item.kind===kind);
        return {kind,label,date:finding?.checkedAt,availability:finding?.availability,match:finding?.match ?? null,range:finding?.range ?? null,
          geo:finding?.geo || null};
      });
    }
  } catch { signal?.throwIfAborted(); }
  return relayFindings(ip,await loadRelayLists());
}
function openDetails(ip, host, trace={}) {
  const body=$('ipDetailsBody');
  const source=element('p',t('ipDetailTraceSource',{host}));
  const route=lookupSection(t('ipRouteRegistry'),async()=>{
    const [routing,registration]=await Promise.allSettled([routingInfo(ip),registrationData(ip)]);
    if (routing.status==='rejected' && registration.status==='rejected') throw Error('来源不可用');
    const data=valueOf(routing);
    const asns=originAsns(data);
    const names=await operatorNames(asns,routing.value);
    const fromIpdb=routing.value?.source==='ipdb';
    const keys=registration.value?.fields || new Map();
    const rows=[
      [t('ipRoutingPrefix'),data?.prefix], [t('ipOriginAsn'),asns.map(asn=>'AS'+asn).join('、')],
      [t('ipAsnOperator'),names.join('、')], ...(fromIpdb?[[t('ipRoutingRpki'),rpkiSummary(routing.value)]]:[]), [t('ipRegistryRange'),keys.get('netrange') || keys.get('inetnum') || keys.get('inet6num')],
      [t('ipRegistryNetname'),keys.get('netname')], [t('ipRegistryOrg'),keys.get('organization') || keys.get('org-name')],
      [t('ipRegistryAuthority'),keys.get('source')], [t('ipRegistryCountry'),keys.get('country')], [t('ipRegistryAllocation'),keys.get('nettype') || keys.get('status')],
      ...(registration.value?.source?[[t('ipFactSource'),registration.value.source]]:[]),
    ];
    const raw=rawIpResponses({whois:registration.value?.whois,rdap:registration.value?.rdap,
      routing:fromIpdb?undefined:routing.value,ipdb:fromIpdb?routing.value.routing:undefined});
    return {rows,extra:raw?[raw]:[]};
  });
  const network=lookupSection(t('ipNetworkClues'),async()=>networkRows(await networkEvidence(ip)));
  const geo=lookupSection(t('ipGeoTitle'),async()=>{
    const location=await geoInfo(ip);
    return [
      [t('ipGeoCountry'),countryList(location.countries)],
      [t('ipGeoCity'),location.city],
      [t('ipFactSource'),t('ipGeoSource')],
    ];
  });
  const dns=lookupSection(t('ipReverseDns'),async()=>{
    const names=await reverseDns(ip);
    return [[t('ptrHostLabel'),names.join('、') || t('ptrHostUnavailable')]];
  });
  const details=[network,route,geo,dns];
  const actions=element('div',undefined,'detail-actions');
  const all=button(t('lookupAllIpFacts'),'primary',()=>{
    for(const section of details) if (!section.trigger.disabled) section.trigger.click();
  });
  all.dataset.onlineAction='';
  const full=element('a',t('completeIpLookup'),'quiet-action');
  full.href='#tools/ip?'+new URLSearchParams({target:ip});
  full.onclick=()=>$('ipDetails').close();
  actions.append(all,...details.map(section=>section.trigger),full);
  const matches=[...states.entries()].filter(([, result])=>result.ip===ip).map(([name])=>name);
  body.replaceChildren(source,responseDetails([
    [t('publicIpLabel'),ip],[t('ipTypeLabel'),ip.includes(':')?'IPv6':'IPv4'],...(host ? [[t('traceRegion'),countryLabel(trace.country)],
    [t('traceTargets'),matches.join('、')], [t('traceMethod'),trace.source?traceSource(trace.source):''],
    [t('traceTime'),trace.time==null?'':formatTime(trace.time,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})],
    [t('traceColo'),trace.colo],[t('traceHttpsDuration'),trace.elapsed===undefined?'':trace.elapsed+' ms'],
    [t('traceHttpVersion'),trace.http],[t('traceTlsVersion'),trace.tls],['Cloudflare WARP',trace.warp],[t('traceSniMode'),trace.sni]] : []),
  ]),actions,network.result,route.result,geo.result,dns.result);
  $('ipDetails').showModal();
}
const baselineTargets = [
  ['ipv4','mineIpv4','https://api.ipify.org/?format=json','IPv4'],
  ['ipv6','mineIpv6','https://api6.ipify.org/?format=json','IPv6'],
];
function renderBaseline() {
  for (const [id,copy,url,version] of baselineTargets) {
    for (const field of [id,copy]) baselineRow($(field),version,url);
  }
  const {parts:[view,tab]}=route();
  if (view==='mine' && (!tab || tab==='exit')) renderMineBaselineProfiles();
  renderSiteView();
}
async function detectBaseline() {
  if ($('checkBaseline').disabled) return;
  $('checkBaseline').disabled=$('checkMineBaseline').disabled=true;
  for (const [, , ,version] of baselineTargets) {
    baseline.delete(version);
    baselineAttempts.set(version,'checkPending');
  }
  renderBaseline();
  renderOverview(batch || [...states.values()].some(record=>record.busy));
  await Promise.all(baselineTargets.map(async ([, ,url,version])=>{
    try {
      const ip=address(String((await json(url)).ip || ''));
      if(!publicAddress(ip)||ip.includes(':')!==(version==='IPv6')) throw Error('地址无效');
      baseline.set(version,ip);
      rememberEgress(version,ip,'ipify');
    } catch {
      baselineAttempts.set(version,'noEcho');
    }
    renderBaseline();
  }));
  $('checkBaseline').disabled=$('checkMineBaseline').disabled=false;
  renderOverview(batch || [...states.values()].some(record=>record.busy));
}
$('checkBaseline').onclick=$('checkMineBaseline').onclick=detectBaseline;
$('clearBaselineHistory').onclick=()=>{clearEgressHistory(baselineKeys);renderMineExit(observedGroups());};

let rtcAddresses;
let dnsResolvers;
let dnsObservation;
let relayData;
const probeStatuses=new Map();

function probeOutput(id, headline, lines=[]) {
  const target=$(id);
  target.replaceChildren(element('strong',headline));
  if (!lines.length) return;
  const list=element('ul');
  list.append(...lines.map(line=>element('li',line)));
  target.append(list);
}
function wireProbe(buttonId, resultId, task, assessmentButtonId) {
  const trigger=$(buttonId);
  const buttons=[trigger,assessmentButtonId && $(assessmentButtonId)].filter(Boolean);
  const run=async()=>{
    if (!navigator.onLine || trigger.disabled) return;
    for (const button of buttons) button.disabled=true;
    probeStatuses.set(resultId,'probeChecking');
    probeOutput(resultId,t('probeChecking'));
    if (selectedAssessmentIp && !$('assessmentResult').hidden) renderServiceEvidence(selectedAssessmentIp);
    try {
      await task();
      probeStatuses.delete(resultId);
    } catch (error) {
      const status=error.message?.startsWith('probe') ? error.message : 'probeFailed';
      probeStatuses.set(resultId,status);
      probeOutput(resultId,t(status));
    } finally {
      for (const button of buttons) button.disabled=false;
      renderServiceAssessment();
      renderSiteView();
    }
  };
  for (const button of buttons) button.onclick=run;
}
wireProbe('runDns','dnsResult',async()=>{
  const result=await probeDns();
  dnsResolvers=result.records.filter(item=>publicAddress(address(item.ip)));
  dnsObservation=result;
  showDns();
},'assessmentRunDns');
function showDns() {
  const result=dnsObservation;
  const resolvers=dnsResolvers;
  const coverage=t('resolverProbeCoverage',{n:result.lookups,total:result.expected});
  if (!resolvers.length) {
    probeOutput('dnsResult',t('noResolverObserved'),[coverage]);
    return;
  }
  const limited=result.lookups<result.expected?t('resolverPartial'):'';
  probeOutput('dnsResult',t('resolverObserved',{n:resolvers.length,coverage,limited}),resolvers.map(item=>[
    item.ip,item.operator,item.asn ? 'AS'+item.asn : '',item.anycast ? t('resolverAnycast') :
      [countryLabel(item.country),item.city].filter(Boolean).join(' · '),item.hostname,
  ].filter(Boolean).join(' · ')).concat(result.truncated?[t('resolverTruncated')]:[]));
}
function showRtc() {
  if (!rtcAddresses.length) {
    probeOutput('rtcResult',t('stunNoResponse'));
    return;
  }
  probeOutput('rtcResult',t('stunAddressCount',{n:rtcAddresses.length}),rtcAddresses.map(ip=>{
    const version=ip.includes(':') ? 'IPv6' : 'IPv4';
    const reference=baseline.get(version);
    return ip+' · '+version+' · '+(reference ? ip===reference ?
      t('stunSameBaseline') : t('stunDiffersBaseline') : t('stunNoBaseline'));
  }));
}
wireProbe('runRtc','rtcResult',async()=>{
  rtcAddresses=await probeWebRtc(address,publicAddress);
  showRtc();
},'assessmentRunRtc');
function matchingRelayLists(ip) {
  return (relayData || []).filter(list=>listMatch(ip,list));
}
function relayFindings(ip, lists) {
  return Object.entries(ipListSources).map(([kind,{label}])=>{
    const list=lists?.find(source=>source.kind===kind);
    const range=listMatch(ip,list);
    return {kind,label,date:list?.date,availability:list?.availability,match:list?.entries?.length ? Boolean(range) : null,range};
  });
}
function showRelay() {
  const ips=[...new Set([...baseline.values(),...[...states.values()].map(result=>result.ip).filter(Boolean)])];
  if (!ips.length) {
    probeOutput('relayResult',t('relayNoIps'));
    return;
  }
  const missing=relayData.filter(list=>!list.entries?.length).map(list=>t(ipListSources[list.kind].label));
  const verdicts=ips.map(ip=>{
    const matched=matchingRelayLists(ip);
    return ip+' · '+(matched.length ? t('relayMatchedList',{lists:matched.map(list=>t(ipListSources[list.kind].label)).join(", ")}) :
      missing.length===relayData.length ? t('relayNoSources') : t('relayNoMatch'));
  });
  if(missing.length) verdicts.push(t('relayListUnavailable',{lists:missing.join(", ")}));
  const stale=relayData.filter(list=>list.availability==='stale').map(list=>t(ipListSources[list.kind].label));
  if (stale.length) verdicts.push(t('relayStaleLists',{lists:stale.join(', ')}));
  const apple=relayData.find(list=>list.kind==='relay' && list.availability==='snapshot');
  if (apple?.date) verdicts.push(t('relayAppleSnapshot',{date:apple.date}));
  probeOutput('relayResult',t('relayCheckedCount',{n:ips.length}),verdicts);
}
let relayListsRequest;
function loadRelayLists() {
  if (relayListsRequest) return relayListsRequest;
  relayListsRequest=(async()=>{
    const live=await json('/api/diagnostics/relays').catch(()=>null);
    const lists=Array.isArray(live?.lists) ? live.lists : [];
    const apple=lists.find(list=>list.kind==='relay');
    if (!apple?.entries?.length) {
      const backup=await json('/data/apple-relay.json').catch(()=>null);
      if (backup?.entries?.length) {
        lists.unshift({kind:'relay',entries:backup.entries,checkedAt:backup.date,availability:'snapshot'});
      }
    }
    return Object.keys(ipListSources).map(kind=>{
      const record=lists.find(list=>list.kind===kind);
      const entries=normalizeList(kind,record?.entries);
      const availability=entries.length ? record.availability || 'fresh' : 'unavailable';
      return {kind,entries,date:record?.checkedAt,availability};
    });
  })().finally(()=>{ relayListsRequest=null; });
  return relayListsRequest;
}
wireProbe('runRelay','relayResult',async()=>{
  relayData=await loadRelayLists();
  if (!baseline.size && ![...states.values()].some(result=>result.ip)) await detectBaseline();
  showRelay();
});
$('assessmentSelect').onchange = event=>{ selectedAssessmentIp=event.target.value; renderServiceAssessment(); };
$('clearServiceHistory').onclick = ()=>{
  const service = route().parts[1];
  clearEgressHistory(new Set(hosts.filter(host=>host.profile===service).map(host=>host.host)));
  renderServiceAssessment();
};
function renderProbeResults() {
  for(const [id,render,observed] of [
    ['dnsResult',showDns,dnsObservation], ['rtcResult',showRtc,rtcAddresses], ['relayResult',showRelay,relayData],
  ]) {
    const status=probeStatuses.get(id);
    if (status) probeOutput(id,t(status));
    else if (observed) render();
    else $(id).textContent=t('unchecked');
  }
}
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
mountIpOwnership({
  normalize:input=>{const ip=address(input);return publicAddress(ip)?ip:null;},
  lookup:lookupIpOwnership,
  country:countryLabel,
  formatLocation:location=>location.anycast ? t('ipGeoAnycast') :
    [countryList(location.countries),location.city,location.radiusKm?'±'+location.radiusKm+' km':''].filter(Boolean).join(' · '),
});
renderBaseline();
renderProbeResults();
renderMineRoute();
render();
// One action for the three independent self-checks on the leak page.
$('runAllProbes').onclick=()=>{ for (const id of ['runDns','runRtc','runRelay']) if (!$(id).disabled) $(id).click(); };
