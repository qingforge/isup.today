// /check/<service>: one service's exits, its trust score, supported-region verdict and the evidence beside them. Also
// the region badge the overview shows per service.
import {serviceLogo} from './logos.js';
import {byId as $,element} from './dom.js';
import {t,formatTime} from './shell.js';
import {route,viewHref} from './routes.js';
import {countryLabel,countryList,joinNames} from './labels.js';
import {responseDetails} from './fact-list.js';
import {networkVerdict} from './network-verdict.js';
import {egressConsistency} from './egress-pools.js';
import {browserEnvironment,displayFingerprints} from './device-info.js';
import {exitRegions,placeable,regionPolicies,servicePolicies} from './service-regions.js';
import {assessmentRows,clearEgressHistory,egressHistory,trustScore} from './egress-assessment.js';
import {openShare} from './sharing.js';
import {serviceProfiles as profiles} from './service-profiles.js';
import {ipListSources,listMatch} from './ip-lists.js';
import {geoInfo,inlineProfile,json,relayFindings} from './ip-lookup.js';
import {drawRing,exitColor,formatConnectionMs,hostDependency,hosts,isBusy,observed,probeStatuses,states,traceSource} from './check-state.js';

// The overview marks each service with the summary of its page (renderRegionSupport): every exit IP its hosts saw,
// placed by Cloudflare at those hosts and, once the lookup returns, by the IP database too.
const regionSummaryKey=(policy,state)=>state==='unknown' ? 'regionUnknown' : state==='partial' ? 'regionPartial' :
  state==='covered' ? (policy.kind==='deny' ? 'regionClear' : 'regionCovered') : (policy.kind==='deny' ? 'regionRestricted' : 'regionOutside');
// The countries a summary names: those that decided it.
const regionDeciding={covered:['listed','territory','clear'],outside:['unlisted','restricted'],partial:['partial']};
const regionCountries=(state,rows)=>joinNames([...new Set(rows.filter(row=>regionDeciding[state]?.includes(row.state))
  .map(row=>row.country))].map(countryLabel));
const regionResolved=new Map();
// One database lookup per IP, and one redraw of every badge per burst of answers. Redrawing from each answer, and
// asking again on each redraw, multiplied the callbacks with every IP in a rotating pool until the tab hung.
const regionRequested=new Set();
let regionBadgeRedraw=null;
let redrawRegionBadges=()=>{};
// The overview redraws its badges when a country arrives.
export function onRegionPlaced(redraw) { redrawRegionBadges=redraw; }
function requestRegionPlacement(ip) {
  if (regionRequested.has(ip)) return;
  regionRequested.add(ip);
  void ipdbCountry(ip).then(country=>{
    regionResolved.set(ip,country);
    regionBadgeRedraw??=setTimeout(()=>{
      regionBadgeRedraw=null;
      redrawRegionBadges();
    },150);
  });
}
// Declared here, before the first render reaches them. Every exit IP should be placed by both sources, so the cap only
// guards against runaway pools: 60 IPs are six batched /api/ip/bulk requests, well inside its 30-a-minute limit.
const regionLookupLimit=60;
const regionIpdb=new Map();
export function showRegionBadge(badge,service,hosts) {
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

const factorSources = {hosting:'isup.today IPDB / PeeringDB / PTR',rtc:'Cloudflare STUN',timezone:'Intl / IANA tzdb',dns:'DNS Leak',language:'Navigator / Unicode CLDR',relay:'Mullvad / Tor / Apple'};

export function renderHistory(targets, output = 'serviceHistory', clear = 'clearServiceHistory') {
  const rows = egressHistory(new Set(targets));
  $(clear).disabled = !rows.length;
  $(output).replaceChildren(...(rows.length ? rows.map(record=>{
    const row = element('div',undefined,'history-row');
    const date = element('time',formatTime(record.time,{dateStyle:'medium',timeStyle:'short'}));
    date.dateTime = new Date(record.time).toISOString();
    row.append(date,element('small',record.target),element('strong',record.ip,'mono'),element('small',record.source === 'ipify' ? 'ipify' : record.source === 'manual' ? t('manualEcho') : t('directEcho')));
    if (record.previous) {
      const change = element('small',t('exitChanged',{ip:record.previous}));
      change.dataset.change = '';
      row.append(change);
    }
    return row;
  }) : [element('p',t('noExitHistory'))]));
}

export function loadRegionHeuristics() {
  if (!regionHeuristics) regionHeuristics=json('/data/region-heuristics.json').catch(()=>{regionHeuristics=null;return {};});
  return regionHeuristics;
}
export function observedCountry(info,records) {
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
    box.append(element('p',t(observed.relay?'scoreUnknown':'listsNotChecked'),'list-summary-line skip'));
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
  $('assessmentSecurity').replaceChildren(listSummary(relayFindings(ip,observed.relay)));
  return score;
}

// The seven services sit in one row of logos on the single-check page, instead of a second row of tabs.
function renderServicePicker(service) {
  const picker = $('servicePicker');
  picker.hidden = !service;
  if (!service) return;
  picker.replaceChildren(...Object.entries(profiles).map(([key, profile]) => {
    const link = document.createElement('a');
    link.href = viewHref('network/' + key);
    link.className = 'service-pill';
    link.append(serviceLogo(profile), profile.name);
    if (key === service) link.setAttribute('aria-current', 'page');
    return link;
  }));
}

export function renderServiceAssessment() {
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
  if (view==='network') document.title=$('networkTitle').textContent+' · isup.today';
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
    entry.asn=info.asns?.[0];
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
  const relaySources=probeStatuses.has('relayResult')?undefined:observed.relay?.filter(source=>!ipListSources[source.kind].crawler);
  const availableRelay=relaySources?.filter(source=>source.entries?.length);
  const relay = availableRelay?.some(source=>listMatch(ip,source)) ? true :
    availableRelay?.length && availableRelay.length===relaySources?.length ? false : null;
  const common = {ip,rtc:probeStatuses.has('rtcResult')?undefined:observed.rtc,relay};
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
    const dnsObserved = !probeStatuses.has('dnsResult') && Array.isArray(observed.resolvers) && observed.resolvers.length > 0;
    const dns = dnsObserved ? observed.resolvers.filter(item=>!item.anycast && /^[A-Z]{2}$/.test(item.country)).map(item=>item.country) : undefined;
    if (!multi) drawScore(assessmentRows({...common,country,zones:possibleZones,dns,dnsObserved,
      hosting:info.hosting,languageMatch:listed?.length ? listed.includes(language) : null}));
    const mono=value=>value ? element('span',value,'mono') : '';
    $('assessmentProperties').replaceChildren(networkVerdict(info.profile),responseDetails([
      [t('exitRegion'),country ? countryLabel(country) : countryList(info.countries)], [t('exitCity'),info.city], ['ASN',mono(joinNames(info.asns || []))],
      [t('exitOperator'),joinNames(info.operators || [])],[t('ipRoutingPrefix'),mono(info.prefix)],
      // The country also counts what the checked hosts themselves reported.
      [t('exitGeoSource'),[info.countries?.length || info.city ? info.geoSource : '',groups.get(ip).some(record=>record.country) ? t('exitTargetHost') : '']
        .filter(Boolean).join(' / ')],
      [t('exitRouteSource'),info.asns?.length || info.prefix ? info.routingSource : ''],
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
  const countries=joinNames([...new Set(result.outside.map(item=>item.country))].map(countryLabel));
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
    if (groups.length) nodes.push(element('small',t('regionMethod',{hosts:joinNames(hosts.slice(0,3)) || '—'})));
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
  refresh.disabled=isBusy();
  const list=element('ul',undefined,'assessment-host-status');
  for (const host of info.core) {
    const reading=states.get(host);
    const direct=reading?.ip && reading.source==='direct';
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
    [t('resolverSource'),dnsStatus?t(dnsStatus):observed.resolvers===undefined?t('unchecked'):observed.resolvers.length ?
       t('serviceObservedAddresses',{n:observed.resolvers.length}):t('noResolverObserved')],
    ...(dnsStatus?[]:observed.resolvers || []).slice(0,3).map(item=>[
      item.ip,[item.operator,item.anycast?t('resolverAnycast'):countryLabel(item.country)].filter(Boolean).join(' · '),
    ]),
  ]));
  const comparable=observed.rtc?.filter(value=>value.includes(':')===ip.includes(':')) || [];
  const rtcState=observed.rtc===undefined?'unchecked':!observed.rtc.length?'stunNoResponse':
    !comparable.length?'serviceRtcOtherFamily':comparable.some(address=>address!==ip)?'serviceRtcDifferent':'serviceRtcSame';
  $('assessmentRtc').replaceChildren(responseDetails([
    ['Cloudflare STUN',t(rtcStatus || rtcState)],
    ...(!rtcStatus && observed.rtc?.length?[[t('servicePublicAddresses'),observed.rtc.join(' · ')]]:[]),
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
function showConnectionQuality(hostsForService,ip) {
  const observations = hostsForService.map(host=>[host,states.get(host)]).filter(([,record])=>record?.ip===ip);
  const measured=observations.filter(([,record])=>record.source==='direct');
  const newest=rows=>rows.reduce((latest,entry)=>!latest || entry[1].time>latest[1].time ? entry : latest,null);
  const sample=newest(measured.filter(([,record])=>record.timing?.tls!==undefined || record.timing?.ttfb!==undefined)) ||
    newest(measured) || newest(observations);
  if (!sample) {
    $('connectionDetails').textContent=t('scoreUnknown');
    return;
  }
  const [host,record]=sample;
  const hiddenTiming=record.source==='direct' ? t('connectionCrossOriginTiming') : t('scoreUnknown');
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
export function deviceRows(environment,samples,country,data) {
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

$('assessmentSelect').onchange = event=>{ selectedAssessmentIp=event.target.value; renderServiceAssessment(); };
$('clearServiceHistory').onclick = ()=>{
  const service = route().parts[1];
  clearEgressHistory(new Set(hosts.filter(host=>host.profile===service).map(host=>host.host)));
  renderServiceAssessment();
};
// The self-checks a service page repeats: redrawn while one runs.
export function refreshServiceEvidence() {
  if (selectedAssessmentIp && !$('assessmentResult').hidden) renderServiceEvidence(selectedAssessmentIp);
}
