import {route} from './routes.js';
import {incidentPath} from './incident-path.js';
import {vendors} from './watch-targets.js';
import {t,formatTime,isFollowed,toggleFollow} from './shell.js';
import {serviceProfiles} from './service-profiles.js';
import {probeOnlyCatalog,reachRegions,reachTargets,serviceCatalog,serviceCategories,serviceHref,serviceNames as names,servicesIn} from './service-catalog.js';

const $ = id=>document.getElementById(id);
const healthy = new Set(['none','noReports']);
const stateKeys = {none:'aiOperational',minor:'aiMinor',major:'aiMajor',critical:'aiCritical',maintenance:'aiMaintenance',reported:'aiReported',noReports:'aiNoReports',
  operational:'aiOperational',degraded_performance:'aiMinor',partial_outage:'aiMajor',major_outage:'aiCritical',under_maintenance:'aiMaintenance'};
let sources;
let probeOnly;
let reach;
let upstream;
let request;
let lastRequest = 0;

function node(tag,text,className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}
function providerText(tag,text,className) {
  const element=node(tag,text,className);
  if (text) {
    element.lang=/\p{Script=Han}/u.test(text)?'zh-CN':'en';
    element.dataset.providerText='';
  }
  return element;
}
function badge(source) {
  const key = !source ? (request ? 'loading' : 'unavailable') :
    source.availability === 'stale' ? 'stale' : source.availability === 'unavailable' ? 'unavailable' : stateKeys[source.state] || 'scoreUnknown';
  const tone = key === 'aiOperational' || key === 'aiNoReports' ? 'operational' :
    ['aiMinor','aiMajor','aiCritical','aiReported'].includes(key) ? 'degraded' : 'unknown';
  return node('span',t(key),'service-status '+tone);
}
function official(source) {
  const link = node('a',new URL(source.url).hostname+' ↗','ai-external');
  link.setAttribute('aria-label',t('aiOfficialLink'));
  link.href = source.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}
const probeTone = {up:'operational',suspect:'unknown',down:'degraded',stale:'unknown'};
function probeBadge(probe) {
  const state = probe?.state || 'waiting';
  return node('span',t('probeState_'+state),'service-status '+(probeTone[state] || 'unknown'));
}
function probeReason(probe) {
  return probe.error ? t('probeReason_'+probe.error) : t('probeReason_http',{status:probe.status});
}
// One line under a card: what the independent probe from Cloudflare's edge saw.
function probeLine(probe) {
  const line = node('div',null,'probe-line');
  line.append(node('span',t('probeLabel'),'probe-label'),probeBadge(probe));
  if (!probe) return line;
  const parts = [];
  if (probe.state === 'up' || probe.state === 'stale') parts.push(t('edgeProbeLatency',{ms:probe.ms}));
  else if (probe.state === 'suspect') parts.push(t('probeFailedOnce',{reason:probeReason(probe)}));
  else parts.push(t('probeFailedRun',{n:probe.fails,reason:probeReason(probe),
    time:formatTime(probe.since || probe.checkedAt,{timeStyle:'short'})}));
  if (probe.samples) parts.push(t('probeUptime',{n:probe.samples,pct:Math.round(probe.uptime*1000)/10}));
  const detail = node('small',parts.join(' · '),'probe-detail');
  detail.title = t('probeVantage')+' · '+formatTime(probe.checkedAt,{dateStyle:'medium',timeStyle:'short'});
  line.append(detail);
  return line;
}
const probeDown = probe=>probe?.state === 'down';
const reachTone = {reachable:'operational',mixed:'degraded',partial:'degraded',blocked:'degraded',stale:'unknown',unknown:'unknown',waiting:'unknown'};
const regionLabel = region=>t(region==='cn' ? 'reachRegion_cn' : 'navRegion_'+region);
const listRegions = regions=>regions.map(regionLabel).join(document.documentElement.lang==='en' ? ', ' : '、');
// A host across all regions: which regions it is unreachable from, partly reachable from, or refused in.
function reachOverview(entry) {
  const measured = reachRegions.filter(region=>entry?.regions?.[region]?.total);
  const of = state=>measured.filter(region=>entry.regions[region].state===state);
  const blocked = measured.length ? of('blocked') : [];
  const partial = measured.length ? of('partial') : [];
  const forbidden = measured.filter(region=>entry.regions[region].forbidden);
  const state = !entry ? 'waiting' : measured.some(region=>entry.regions[region].state==='stale') ? 'stale' : !measured.length ? 'unknown' :
    blocked.length===measured.length ? 'blocked' : blocked.length || partial.length ? 'mixed' : 'reachable';
  return {state,measured,blocked,partial,forbidden};
}
function reachBadge(state) {
  return node('span',t('reachState_'+state),'service-status '+(reachTone[state] || 'unknown'));
}
function reachSummaryText(overview) {
  const parts = [];
  if (overview.blocked.length) parts.push(t('reachBlockedIn',{regions:listRegions(overview.blocked)}));
  if (overview.partial.length) parts.push(t('reachPartialIn',{regions:listRegions(overview.partial)}));
  if (overview.forbidden.length) parts.push(t('reachForbiddenIn',{regions:listRegions(overview.forbidden)}));
  if (!parts.length && overview.measured.length) parts.push(t('reachAll',{n:overview.measured.length}));
  return parts.join(' · ');
}
// Every probe behind one cell, for its tooltip.
function cellTitle(entry,region) {
  const cell = entry.regions[region];
  return [regionLabel(region)+' · '+t('reachProbes',{n:cell.reachable,total:cell.total})+(cell.ms?' · '+t('reachAverage',{ms:cell.ms}):''),
    ...(cell.runs > 1 ? [t('reachRate',{runs:cell.runs,pct:Math.round(cell.rate*1000)/10})] : []),
    ...cell.results.map(result=>[result.city,result.country,result.network,result.ok?'HTTP '+result.status+(result.ms?' · '+result.ms+' ms':''):result.error]
      .filter(Boolean).join(' · ')),
    formatTime(entry.checkedAt,{dateStyle:'medium',timeStyle:'short'})].join('\n');
}
function reachLines(id) {
  return Object.entries(reachTargets).filter(([,target])=>target.service===id).map(([key,target])=>{
    const entry = reach?.get(key);
    const overview = reachOverview(entry);
    const line = node('div',null,'probe-line reach-line');
    line.append(node('span',t('reachLabel',{host:target.host}),'probe-label'),reachBadge(overview.state));
    const text = entry && reachSummaryText(overview);
    if (text) line.append(node('small',text,'probe-detail'));
    return line;
  });
}
const providerName = id=>['alibaba','tencent'].includes(id) ? t('aboutProvider_'+id) : vendors[id] || id;
const serviceName = id=>Object.hasOwn(probeOnlyCatalog,id) ? displayName(id) : names[id] || id;
const cardHref = id=>Object.hasOwn(probeOnlyCatalog,id) ? '#services?provider='+id : serviceHref(id);
const evidenceKey = item=>item.evidence === 'mentioned' ? 'upstreamMentioned' : item.evidence === 'upstream' ? 'upstreamBlamed' :
  item.source === 'probe' ? 'upstreamConcurrentProbe' : 'upstreamConcurrentOfficial';
function incidentLink(cluster) {
  const link = node('a',null,'upstream-incident');
  link.href = incidentPath(cluster.incident.id);
  const where = cluster.incident.locations.filter(location=>location!=='global').slice(0,3).join(', ');
  link.append(node('strong',providerName(cluster.provider)+(where?' · '+where:'')),' ',providerText('span',cluster.incident.title));
  return link;
}
// Cloud incidents that tracked services name, or that their problems began alongside. `ids` limits it to one page.
function upstreamPanel(ids) {
  const clusters = (upstream?.clusters || []).map(cluster=>({...cluster,services:cluster.services.filter(item=>ids.includes(item.id))}))
    .filter(cluster=>cluster.services.length);
  if (!clusters.length) return [];
  const panel = node('section',null,'reading upstream-panel');
  panel.setAttribute('aria-labelledby','upstreamHeading-'+ids[0]);
  const heading = node('h2',t('upstreamTitle'));
  heading.id = 'upstreamHeading-'+ids[0];
  panel.append(heading);
  for (const cluster of clusters) {
    const row = node('div',null,'upstream-row');
    const since = cluster.incident.startedAt ? node('small',t('upstreamSince',{time:formatTime(cluster.incident.startedAt,{dateStyle:'medium',timeStyle:'short'})})) : '';
    const affected = node('ul',null,'upstream-services');
    for (const item of cluster.services) {
      const entry = node('li');
      const link = node('a',serviceName(item.id));
      link.href = cardHref(item.id);
      entry.append(link,node('small',t(evidenceKey(item))));
      affected.append(entry);
    }
    row.append(incidentLink(cluster),since,affected);
    panel.append(row);
  }
  panel.append(node('p',t('upstreamCaveat'),'service-group-note'));
  return [panel];
}
// On a card: which provider incident this service's problem may be tied to.
function upstreamLines(id) {
  const lines = (upstream?.clusters || []).flatMap(cluster=>cluster.services.filter(item=>item.id===id).map(item=>{
    const line = node('p',null,'upstream-line');
    line.append(node('span',t('upstreamMaybe')),incidentLink(cluster),node('small',t(evidenceKey(item))));
    return line;
  }));
  for (const item of (upstream?.unmatched || []).filter(entry=>entry.id===id)) {
    lines.push(node('p',t('upstreamNamedOnly',{provider:providerName(item.provider),regions:item.regions.join(', ')||'—'}),'upstream-line'));
  }
  return lines;
}
// Followed-only view: the services this visitor follows ("ai:<id>" watch keys).
let followedOnly = false;
function buildCards(ids,heading='h2') {
  return ids.map(id=>{
    const name = names[id];
    const source = sources?.get(id);
    const card = node('article',null,'reading ai-card');
    card.id = 'ai-provider-'+id;
    card.dataset.service = id;
    card.tabIndex = -1;
    const header = node('div',null,'ai-card-header');
    const mark = node('span',serviceCatalog[id].mark,'ai-mark');
    mark.setAttribute('aria-hidden','true');
    mark.dataset.vendor = id;
    const identity = node('div',null,'ai-identity');
    identity.append(node(heading,name));
    if (source?.url) identity.append(official(source));
    header.append(mark,identity,badge(source));
    card.append(header);
    if (probeDown(source?.probe)) {
      card.append(node('p',t(problem(source)?'probeConfirms':'probeUnreported'),'ai-notice probe-alert'));
    }
    if (source?.headline || source?.description && source.state !== 'none') {
      card.append(providerText('p',source.headline || source.description,'ai-notice'));
    }
    card.append(...upstreamLines(id));
    function componentRow(component) {
      const row = node('div',null,'ai-component');
      const bilingual=component.name.match(/^(.+?)\s*\(([^()]+)\)$/u);
      const localized=bilingual && /\p{Script=Han}/u.test(bilingual[1]) && /^[\p{Script=Latin}\d]/u.test(bilingual[2]) &&
        !/\p{Script=Han}/u.test(bilingual[2]);
      const name=localized?bilingual[document.documentElement.lang==='en'?2:1]:component.name;
      const label=providerText('span',name);
      if (localized) label.title=component.name;
      row.append(label,badge({availability:source.availability,state:component.status}));
      return row;
    }
    if (source?.components?.length) {
      const components = [...source.components].sort((a,b)=>Number(a.status==='operational')-Number(b.status==='operational'));
      card.append(...components.slice(0,4).map(componentRow));
      if (components.length > 4) {
        const details = node('details');
        details.append(node('summary',t('aiComponents',{n:components.length-4})),...components.slice(4).map(componentRow));
        card.append(details);
      }
    } else if (source?.fetchedAt) {
      card.append(node('small',t('aiChecked',{time:formatTime(source.fetchedAt,{dateStyle:'medium',timeStyle:'short'})})));
    }
    card.append(probeLine(source?.probe),...reachLines(id));
    const links = node('div',null,'ai-links');
    for (const [slug,profile] of Object.entries(serviceProfiles).filter(([,profile])=>profile.provider===id)) {
      const link = node('a',profile.name+' →');
      link.href = '#network/'+slug;
      links.append(link);
    }
    const follow = node('button',null,'quiet-action ai-follow');
    follow.type = 'button';
    const key = 'ai:'+id;
    const showFollow = ()=> {
      const active = isFollowed(key);
      follow.textContent = (active?'★ ':'☆ ') + t(active?'following':'follow');
      follow.setAttribute('aria-pressed',String(active));
      follow.setAttribute('aria-label',t(active?'following':'follow')+' '+name);
    };
    follow.onclick = ()=>{toggleFollow(key);showFollow();};
    showFollow();
    links.append(follow);
    card.append(links);
    return card;
  });
}
function problem(source) {
  return Boolean(source && (source.availability==='fresh' || source.availability==='stale') && !healthy.has(source.state));
}
const issue = id=>Object.hasOwn(probeOnlyCatalog,id) ? probeDown(probeOnly?.get(id)?.probe) :
  problem(sources?.get(id)) || probeDown(sources?.get(id)?.probe);
const infraIds = ()=>[...Object.keys(names).filter(id=>serviceCatalog[id].category!=='ai'),...Object.keys(probeOnlyCatalog)];
const displayName = id=>Object.hasOwn(probeOnlyCatalog,id) ?
  (document.documentElement.lang==='en' ? '' : probeOnlyCatalog[id].zh) || probeOnlyCatalog[id].name : names[id];
const statusBadge = id=>Object.hasOwn(probeOnlyCatalog,id) ? probeBadge(probeOnly?.get(id)?.probe) :
  problem(sources?.get(id)) || !probeDown(sources?.get(id)?.probe) ? badge(sources?.get(id)) : probeBadge(sources?.get(id)?.probe);
// Providers without readable official status: only what the independent probe saw.
function probeOnlyCards() {
  return Object.entries(probeOnlyCatalog).map(([id,entry])=>{
    const probe = probeOnly?.get(id)?.probe;
    const card = node('article',null,'reading ai-card');
    card.id = 'ai-provider-'+id;
    card.dataset.service = id;
    card.tabIndex = -1;
    const header = node('div',null,'ai-card-header');
    const mark = node('span',entry.mark,'ai-mark');
    mark.setAttribute('aria-hidden','true');
    const identity = node('div',null,'ai-identity');
    identity.append(node('h3',displayName(id)),official({url:entry.url}));
    header.append(mark,identity,probeBadge(probe));
    card.append(header);
    if (probeDown(probe)) card.append(node('p',t('probeOnlyDown'),'ai-notice probe-alert'));
    card.append(...upstreamLines(id),probeLine(probe));
    return card;
  });
}
function serviceSections() {
  const probeSection = node('section',null,'service-group');
  probeSection.id = 'service-group-probe';
  probeSection.setAttribute('aria-labelledby','service-group-heading-probe');
  const probeHeading = node('h2',t('serviceGroup_probe'),'service-group-heading');
  probeHeading.id = 'service-group-heading-probe';
  const probeGrid = node('div',null,'service-grid');
  probeGrid.append(...probeOnlyCards());
  probeSection.append(probeHeading,node('p',t('probeOnlyNote'),'service-group-note'),probeGrid);
  if (followedOnly) {
    const ids = Object.keys(names).filter(id=>isFollowed('ai:'+id));
    const section = node('section',null,'service-group');
    const grid = node('div',null,'service-grid');
    grid.append(...buildCards(ids,'h3'));
    section.append(ids.length ? grid : node('p',t('servicesFollowedEmpty'),'service-group-note'));
    return [section];
  }
  return [reachSection(),...serviceCategories.filter(category=>category!=='ai').map(category=>{
    const ids = servicesIn(category);
    const section = node('section',null,'service-group');
    section.id = 'service-group-'+category;
    section.setAttribute('aria-labelledby','service-group-heading-'+category);
    const heading = node('h2',t('serviceGroup_'+category),'service-group-heading');
    heading.id = 'service-group-heading-'+category;
    const grid = node('div',null,'service-grid');
    grid.append(...buildCards(ids,'h3'));
    section.append(heading,grid);
    return section;
  }),probeSection];
}
// Key hosts against every region: one row per host, one cell per region, each cell's probes in its tooltip.
function reachSection() {
  const section = node('section',null,'service-group');
  section.id = 'service-group-reach';
  section.setAttribute('aria-labelledby','service-group-heading-reach');
  const heading = node('h2',t('reachTitle'),'service-group-heading');
  heading.id = 'service-group-heading-reach';
  const table = node('table',null,'reach-table');
  const head = node('tr');
  head.append(node('th',t('reachHost')),...reachRegions.map(region=>node('th',regionLabel(region))));
  const thead = node('thead');
  thead.append(head);
  const body = node('tbody');
  for (const [key,target] of Object.entries(reachTargets)) {
    const entry = reach?.get(key);
    const row = node('tr');
    const name = node('th');
    name.scope = 'row';
    const link = node('a',null,'reach-host');
    link.href = serviceHref(target.service);
    link.append(node('strong',target.host,'mono'),node('small',names[target.service]));
    name.append(link);
    row.append(name);
    for (const region of reachRegions) {
      const cell = entry?.regions?.[region];
      const state = !entry ? 'waiting' : cell?.total ? cell.state : 'unknown';
      const td = node('td',null,'reach-cell');
      td.dataset.state = state;
      const mark = {reachable:'✓',partial:'◐',blocked:'✕',stale:'…',unknown:'–',waiting:'…'}[state];
      td.append(node('span',mark,'reach-mark'),node('small',cell?.total ? cell.reachable+'/'+cell.total+(cell.forbidden?' · 403':'') : t('reachState_'+state)));
      td.setAttribute('aria-label',regionLabel(region)+': '+t('reachState_'+state)+(cell?.forbidden?' · HTTP 403':''));
      if (cell?.total) td.title = cellTitle(entry,region);
      row.append(td);
    }
    body.append(row);
  }
  table.append(thead,body);
  const scroller = node('div',null,'reading reach-scroll');
  scroller.append(table);
  const checked = [...(reach?.values() || [])].map(entry=>entry.checkedAt).sort().at(-1);
  section.append(heading,node('p',t('reachNote')+(checked?' '+t('aiChecked',{time:formatTime(checked,{dateStyle:'medium',timeStyle:'short'})}):''),
    'service-group-note'),scroller);
  return section;
}
function filterBar() {
  const bar = node('div',null,'services-filter');
  const count = Object.keys(names).filter(id=>isFollowed('ai:'+id)).length;
  for (const [mine,label] of [[false,t('servicesAll')],[true,t('servicesFollowed',{n:count})]]) {
    const button = node('button',label,'quiet-action');
    button.type = 'button';
    button.setAttribute('aria-pressed',String(followedOnly===mine));
    button.onclick = ()=>{
      followedOnly = mine;
      const params = new URLSearchParams(route().params);
      if (mine) params.set('mine','1');
      else params.delete('mine');
      history.replaceState(null,'','#services'+(params.size?'?'+params:''));
      render();
    };
    bar.append(button);
  }
  return bar;
}
function servicesSummary() {
  const ids = infraIds();
  const issues = ids.filter(issue);
  const summary = node('p',sources ? t(issues.length ? 'servicesIssues' : 'servicesAllClear',{n:ids.length,issues:issues.length}) : t('loading'),'services-summary');
  if (issues.length) {
    const list = node('span',null,'services-issue-links');
    for (const id of issues) {
      const link = node('a',displayName(id));
      link.href = '#services?provider='+id;
      list.append(link);
    }
    summary.append(' ',list);
  }
  return summary;
}
// Home page: every AI service, and only the infrastructure services that currently report something.
function homeLists() {
  $('cloudAiList').replaceChildren(...servicesIn('ai').map(id=>{
    const item = node('div',null,'ai-component');
    item.append(node('span',names[id]),statusBadge(id));
    return item;
  }));
  const ids = infraIds();
  const issues = ids.filter(issue);
  const rows = issues.map(id=>{
    const item = node('a',null,'ai-component');
    item.href = '#services?provider='+id;
    item.append(node('span',displayName(id)),statusBadge(id));
    return item;
  });
  const clusters = (upstream?.clusters || []).filter(cluster=>cluster.services.some(item=>ids.includes(item.id)));
  if (clusters.length) {
    const hint = node('a',null,'ai-component upstream-home');
    hint.href = '#services';
    hint.append(node('span',t('upstreamHome',{provider:clusters.map(cluster=>providerName(cluster.provider))
      .filter((name,index,all)=>all.indexOf(name)===index).join(' / '),
      services:[...new Set(clusters.flatMap(cluster=>cluster.services.map(item=>serviceName(item.id))))].join(', ')})));
    rows.unshift(hint);
  }
  const rest = node('div',null,'ai-component services-rest');
  rest.append(node('span',sources ? t(issues.length ? 'servicesOthersClear' : 'servicesAllClearShort',{n:ids.length-issues.length}) : t('loading')));
  $('cloudInfraList').replaceChildren(...rows,rest);
}
function render() {
  if (sources) document.dispatchEvent(new CustomEvent('isup-ai-data',{detail:[...sources.values()]}));
  const active=document.activeElement;
  const focused=active?.closest('#aiStatusGrid .ai-card, #servicesGrid .ai-card');
  const href=active?.getAttribute('href');
  const selector=active?.matches('summary')?'summary':active?.matches('.ai-follow')?'.ai-follow':null;
  const opened = new Set([...document.querySelectorAll('#aiStatusGrid details[open], #servicesGrid details[open]')]
    .map(details=>details.closest('article').dataset.service));
  $('aiStatusGrid').replaceChildren(...buildCards(servicesIn('ai')));
  $('servicesSummary').replaceChildren(servicesSummary(),filterBar(),...upstreamPanel(infraIds()));
  $('aiUpstream').replaceChildren(...upstreamPanel(servicesIn('ai')));
  $('servicesGrid').replaceChildren(...serviceSections());
  for (const id of opened) {
    const details = $('ai-provider-'+id)?.querySelector('details');
    if (details) details.open = true;
  }
  if (focused) {
    const card=$(focused.id);
    const target=selector?card?.querySelector(selector):href?
      [...(card?.querySelectorAll('a') || [])].find(link=>link.getAttribute('href')===href):card;
    target?.focus({preventScroll:true});
  }
  homeLists();
  const [page,service] = route().parts;
  const strip = $('serviceOfficial');
  const assessment=$('assessmentOfficial');
  const profile=page==='network' && Object.hasOwn(serviceProfiles,service)?serviceProfiles[service]:null;
  const provider=profile?.provider;
  strip.hidden = !provider;
  if (!provider) {
    assessment.replaceChildren(node('span',t('aiOfficialLabel')),node('span',t('scoreUnknown'),'service-status unknown'));
    return;
  }
  const source = sources?.get(provider);
  const scoped=profile.component;
  const component=scoped && source?.components?.find(item=>item.name===scoped);
  const status=scoped && source ? {...source,state:component?.status} : source;
  const text = providerText('span',scoped?'':source?.headline || source?.description || '', 'service-official-note');
  strip.replaceChildren(node('strong',(scoped?profile.name:names[provider])+' · '+t('aiOfficialLabel')),badge(status),text);
  assessment.replaceChildren(node('span',(scoped?profile.name:names[provider])+' · '+t('aiOfficialLabel')),badge(status));
  if (source?.url) strip.append(official(source));
}
function relevant() {
  const [page,service] = route().parts;
  return ['cloud','ai','services','region','watch'].includes(page) || (page==='network' && Object.hasOwn(serviceProfiles,service) && serviceProfiles[service].provider);
}
async function refresh() {
  if (!navigator.onLine || !relevant() || request || Date.now()-lastRequest<55000) return;
  const controller=new AbortController();
  request=controller;
  lastRequest = Date.now();
  if (!sources) render();
  try {
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(22000)]);
    const response = await fetch('/api/ai-status',{signal});
    if (!response.ok) throw Error('Unavailable');
    const body = await response.json();
    if (!Array.isArray(body.services) || !body.services.some(service=>Object.hasOwn(names,service?.id))) throw Error('Invalid response');
    if (request!==controller || !navigator.onLine) return;
    sources = new Map(body.services.filter(service=>Object.hasOwn(names,service?.id)).map(source=>[source.id,source]));
    probeOnly = new Map((Array.isArray(body.probeOnly) ? body.probeOnly : [])
      .filter(entry=>Object.hasOwn(probeOnlyCatalog,entry?.id)).map(entry=>[entry.id,entry]));
    upstream = body.upstream && Array.isArray(body.upstream.clusters) && Array.isArray(body.upstream.unmatched) ? body.upstream : null;
    reach = new Map((Array.isArray(body.reach) ? body.reach : [])
      .filter(entry=>Object.hasOwn(reachTargets,entry?.id) && entry.regions && typeof entry.regions==='object').map(entry=>[entry.id,entry]));
  } catch {
    if (request===controller) retainSources();
  } finally {
    if (request===controller) {request=null;render();}
  }
}
function retainSources() {
  if (sources) sources=new Map([...sources].map(([id,source])=>[id,{...source,availability:source.fetchedAt?'stale':'unavailable'}]));
}
function renderRoute() {
  const {parts:[page],params} = route();
  followedOnly = page === 'services' && params.get('mine') === '1';
  render();
  void refresh();
  const provider = params.get('provider');
  // Older links pointed at the mainland-China-only section this replaced.
  const group = params.get('group')==='china' ? 'reach' : params.get('group');
  if (page === 'services' && /^[a-z]+$/.test(group || '')) {
    requestAnimationFrame(()=>$('service-group-'+group)?.scrollIntoView({block:'start'}));
  }
  // Older links pointed every service at the AI page.
  if (page === 'ai' && Object.hasOwn(names,provider) && serviceCatalog[provider].category !== 'ai') {
    location.replace('#services?provider='+encodeURIComponent(provider));
    return;
  }
  if ((page === 'ai' || page === 'services') && (Object.hasOwn(names,provider) || Object.hasOwn(probeOnlyCatalog,provider))) {
    requestAnimationFrame(()=>{
      const card = $('ai-provider-'+provider);
      card?.focus({preventScroll:true});
      card?.scrollIntoView({block:'nearest'});
    });
  }
}
window.addEventListener('hashchange',renderRoute);
document.addEventListener('isup-watch',()=>{if (followedOnly || route().parts[0]==='services') render();});
window.addEventListener('offline',()=>{
  request?.abort();
  request=null;
  retainSources();
  render();
});
window.addEventListener('online',()=>{lastRequest=0;void refresh();});
document.addEventListener('isup-settings',render);
document.addEventListener('visibilitychange',()=>{if (!document.hidden) void refresh();});
setInterval(()=>{if (!document.hidden) void refresh();},60000);
renderRoute();
