import {route} from './routes.js';
import {t,formatTime,isFollowed,toggleFollow} from './shell.js';
import {serviceProfiles} from './service-profiles.js';
import {probeOnlyCatalog,serviceCatalog,serviceCategories,serviceNames as names,servicesIn} from './service-catalog.js';

const $ = id=>document.getElementById(id);
const healthy = new Set(['none','noReports']);
const stateKeys = {none:'aiOperational',minor:'aiMinor',major:'aiMajor',critical:'aiCritical',maintenance:'aiMaintenance',reported:'aiReported',noReports:'aiNoReports',
  operational:'aiOperational',degraded_performance:'aiMinor',partial_outage:'aiMajor',major_outage:'aiCritical',under_maintenance:'aiMaintenance'};
let sources;
let probeOnly;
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
    card.append(probeLine(source?.probe));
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
    card.append(probeLine(probe));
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
  return [...serviceCategories.filter(category=>category!=='ai').map(category=>{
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
  $('servicesSummary').replaceChildren(servicesSummary());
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
  render();
  void refresh();
  const {parts:[page],params} = route();
  const provider = params.get('provider');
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
