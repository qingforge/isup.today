import {byId,element as node} from './dom.js';
import {cloudName,cloudProviders,listSeparator,regionName as placeName,siteRegions,subRegionParent} from './registry.js';
import {chronicDays,isAcute,isChronic,officialState,officialStateLabel} from './incident-tiers.js';
const chronicDaysLabel=chronicDays;
import mapPaths from './map-paths.js';
import {route,viewHref} from './routes.js';
import {navigate as navigateTo,onRoute,setAddress} from './navigation.js';
import {t, formatTime, isFollowed, timeZonePreference, toggleFollow} from './shell.js';
import {refreshAboutHealth,renderAboutCopy,renderAboutSources} from './about.js';
import {readStatusSnapshot,saveStatusSnapshot} from './console-state.js';
import {openIncidentShare} from './sharing.js';
import {calendarDays,openSince,regionalEvent} from './region-history.js';
import {eventTime,regionColors,renderIncidentTrend,trendData,vendorColors} from './incident-trends.js';
import {serviceProfiles} from './service-profiles.js';
import {vendorMark} from './logos.js';
const providers = cloudProviders.map(({id,name,names,url})=>({id,name,names,url}));
const regions = siteRegions.map(({id,labelKey,lon,lat})=>({id,label:labelKey,lon,lat}));
let selectedRegion = null;
let currentView;
let sources = new Map();
let loading = true;
const narrowScreen=matchMedia('(max-width:640px)');
let filterDrawerTouched=false;
let statusRequest;

// The provider's official logo (logos.js); a provider without one keeps a two-letter monogram.
function logo(id) {
  if (id==='external-link') {
    const img = node('img', '', 'provider-logo');
    img.src = '/media/external-link.svg';
    img.alt = '';
    return img;
  }
  const word = cloudName(id,'en').split(/\s+/)[0];
  const capitals = word.match(/[A-Z]/g) || [];
  return vendorMark(id,(capitals.length>1?capitals[0]+capitals[1]:word.slice(0,2)).toUpperCase(),'provider-logo provider-monogram');
}
const specialRegions=[{id:'global',label:'regionGlobalOnly'},{id:'unspecified',label:'regionUnspecified'}];
// A sub-region (mainland China, East Asia…) filters the incident list like a region; its name comes from the registry.
const regionById = id=>[...regions,...specialRegions].find(region=>region.id===id) || (subRegionParent(id) ? {id,parent:subRegionParent(id)} : null);
const regionName = region => region?.parent ? placeName(region.id,document.documentElement.lang) : t(region?.label || 'worldwide');
const providerName=provider=>cloudName(provider.id,document.documentElement.lang);
function inRegion(event, region) {
  return !region || regionalEvent(event,region.id);
}
function incidents(provider, region = selectedRegion) {
  return (sources.get(provider.id)?.incidents || []).filter(event => inRegion(event, region));
}
// Acute outages drive the headline, map and counts; long-running ones are reported separately.
function outage(event) {
  return isAcute(event);
}
function chronic(event) {
  return isChronic(event);
}
function countAsActive(provider,event,hasFresh) {
  return event.active && sources.get(provider.id)?.availability===(hasFresh?'fresh':'stale');
}
const joinNames = names => names.join(listSeparator(document.documentElement.lang));
function eventScope(event) {
  const locations = event.locations.filter(location => location !== event.title);
  const groups = regions.filter(region => event.regions.includes(region.id)).map(regionName);
  return event.global ? t('worldwide') : joinNames(locations) || joinNames(groups) || t('noLocation');
}
function eventLabel(event) {
  if (event.kind==='maintenance') return t(event.active?'incidentMaintenance':'incidentMaintenanceDone');
  return t(event.active?'incidentActive':'incidentResolved');
}
function status(label, tone) {
  return node('span', label, 'service-status ' + tone);
}
// An incident known only from this site's archive that was still open when last seen. If the provider's current list was
// read and no longer has it, say that; otherwise all that is known is the archived state.
const unfinished=event=>t(sources.get(event.provider)?.availability==='fresh'?'incidentDelisted':'incidentLastActive');
const eventStatus=(event,stale)=>event.archivedActive?unfinished(event):event.active && stale?t('incidentLastActive'):
  chronic(event)?t('incidentLongRunning'):eventLabel(event);
// An open incident's colour: red for a current outage, amber for a long-running one; null when it is neither.
const openTone=(event,stale)=>stale?null:outage(event)?'degraded':chronic(event)?'long-running':null;
function vendorStatus(source, events) {
  if (loading) return status(t('getting'), 'unknown');
  const [key, tone] = officialStateLabel[officialState(source,events,{region:selectedRegion})];
  return status(t(key,{n:events.filter(chronic).length}), tone);
}
function official(provider, event) {
  const link = node('a',t(event && event.url!==provider.url?'incidentOfficialNotice':'incidentOfficialStatus'),'official-link');
  link.href = event?.url || provider.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.append(logo('external-link'));
  return link;
}
function timeLabel(value) {
  const time = new Date(value || NaN);
  return Number.isNaN(time.valueOf()) ? t('timelineUnknown') : formatTime(time, {year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',timeZoneName:'short'});
}
function incidentTime(event) {
  const value = event.updatedAt;
  const formatted = event.dateOnly && value ? value.slice(0, 10) : timeLabel(value);
  const el = node('time', formatted);
  if (value) el.dateTime = event.dateOnly ? formatted : value;
  return el;
}
function metrics(pairs) {
  const list = node('dl', '', 'detail-metrics');
  for (const [label, value] of pairs) {
    const group = node('div');
    group.append(node('dt', label), node('dd', value));
    list.append(group);
  }
  return list;
}
function eventTimeline(event,stale) {
  const timeline = node('ol','','event-timeline');
  for (const [label,value] of [['timelineStart',event.startedAt],['timelineUpdate',event.updatedAt],
    event.archivedActive ? ['timelineLastSeen',new Date(event.archivedSeenAt).toISOString()] :
      [event.active ? (stale?'incidentLastActive':'timelineOngoing') : 'timelineEnd',event.active ? null : event.endedAt]]) {
    const step = node('li');
    if (label==='timelineUpdate') step.dataset.step='update';
    if (label==='timelineOngoing') step.dataset.step='ongoing';
    if (label==='timelineEnd' && value) step.dataset.step='resolved';
    const time = value && node('time',event.dateOnly?value.slice(0,10):timeLabel(value));
    if (time) time.dateTime = event.dateOnly?value.slice(0,10):value;
    step.append(node('strong',t(label)));
    if (time) step.append(time);
    else if (!['timelineOngoing','incidentLastActive'].includes(label)) step.append(node('span',t('timelineUnknown')));
    timeline.append(step);
  }
  return timeline;
}
function followButton(button,key) {
  const show=()=>{
    const active=isFollowed(key);
    button.textContent=(active?'★ ':'☆ ')+t(active?'following':'follow');
    button.setAttribute('aria-pressed',String(active));
  };
  button.onclick=()=>{toggleFollow(key);show();};
  show();
  return button;
}
let archivedIncident,currentArchivedId,missingIncidentId;
async function ensureArchivedIncident(id) {
  if (!id || id===currentArchivedId) return;
  currentArchivedId=id;
  archivedIncident=null;
  try {
    const response=await fetch('/api/region-history?'+new URLSearchParams({event:id}),{signal:AbortSignal.timeout(12000)});
    if (response.status===404 && currentArchivedId===id) {
      missingIncidentId=id;
      showIncidents();
    }
    if (!response.ok) return;
    const {event}=await response.json();
    if (currentArchivedId!==id || event?.id!==id || !providers.some(provider=>provider.id===event.provider)) return;
    archivedIncident=event;
    showIncidents();
  } catch { /* The official event list is still available. */ }
}
let incidentArchive=new Map(), archiveRequest=false, lastArchiveRequest=0;
const incidentPageSize=25;
let incidentPages=1;
let incidentSignature, requestedIncidentId, pendingIncident;
const scopes=['active','week',''];
function eventEntries() {
  return providers.flatMap(provider=>{
    const source=sources.get(provider.id);
    const records=new Map((incidentArchive.get(provider.id) || []).map(event=>[
      event.id,{...event,archivedActive:event.active,active:false},
    ]));
    for (const event of source?.incidents || []) records.set(event.id,event);
    return [...records.values()].map(event=>({provider,event}));
  });
}
async function refreshIncidentArchive() {
  const [page]=route().parts;
  if (!['cloud','incidents'].includes(page) || archiveRequest || Date.now()-lastArchiveRequest<55000 || !navigator.onLine) return;
  lastArchiveRequest=Date.now();
  archiveRequest=true;
  try {
    const response=await fetch('/api/region-history?region=all',{signal:AbortSignal.timeout(12000)});
    if (!response.ok) return;
    const data=await response.json();
    if (data.region!=='all' || !Array.isArray(data.providers)) return;
    incidentArchive=new Map(data.providers.map(source=>[source.id,source.events]));
    showIncidents();
    showCloudTrend();
  } catch { /* Current public feeds remain usable. */ }
  finally {
    archiveRequest=false;
    requestAnimationFrame(releaseIncident);
  }
}
function showCloudTrend() {
  const entries=eventEntries();
  const scoped=scopedEvents(entries);
  renderIncidentTrend(byId('cloudTrend'),byId('cloudTrendCaption'),scoped,providers.map(provider=>({...provider,name:providerName(provider)})));
  renderRegionMatrix(entries);
  renderVendorCards(scoped);
  byId('cloudRecentLink').href=regionFiltersHref(selectedRegion);
  renderCloudRecent(scoped);
}
function renderCloudRecent(entries) {
  const now=Date.now();
  const live=entry=>outage(entry.event) && countAsActive(entry.provider,entry.event,true);
  const active=entries.filter(live).length;
  const [week]=timedCounts(entries,now);
  byId('cloudRecentHeading').textContent=loading?t('loading'):t('cloudRecentSummary',{region:regionName(selectedRegion),active,week});
  const cards=[...entries].sort((a,b)=>Number(live(b))-Number(live(a)) ||
    (eventTime(b.event) || 0)-(eventTime(a.event) || 0)).slice(0,6).map(({provider,event})=>{
    const link=node('a',null,'cloud-recent-card');
    link.href=regionFiltersHref(selectedRegion,provider.id)+'&event='+encodeURIComponent(event.id);
    link.dataset.event=event.id;
    const header=node('span',null,'cloud-recent-meta');
    const identity=node('strong',providerName(provider),'incident-provider');
    identity.style.setProperty('--facet-color',vendorColors[provider.id]);
    const stale=sources.get(provider.id)?.availability==='stale';
    header.append(identity,status(eventStatus(event,stale),openTone(event,stale) || 'unknown'),incidentTime(event));
    if (stale) header.append(status(t('dataStale'),'unknown'));
    const title=node('strong',event.title);
    title.lang='en';
    link.append(header,title,node('small',eventScope(event)+' · '+incidentDuration(event,now,provider)));
    return link;
  });
  byId('recentEvents').replaceChildren(...(cards.length?cards:[node('p',t(loading?'loading':'incidentEmpty'),'tool-result-note')]));
}
function incidentFilters(ids,entries) {
  const search=byId('incidentQuery').value.trim().toLocaleLowerCase();
  const now=Date.now();
  const weekStart=calendarDays(now,timeZonePreference()==='UTC').at(-7).start;
  const anyFresh=[...sources.values()].some(source=>source.availability==='fresh');
  const timeFilter=({provider,event},scope)=>scope==='active'?countAsActive(provider,event,anyFresh):scope==='week'?openSince(event,weekStart,now):true;
  const vendorFilter=({provider},vendor)=>!vendor || provider.id===vendor;
  const regionFilter=({event},id)=>!id || regionalEvent(event,id);
  const matching=entries.filter(({provider,event})=>(!ids.kind || ids.kind===event.kind) && (!search ||
    [provider.name,...Object.values(provider.names || {}),providerName(provider),provider.id,event.title,event.summary,...event.locations,...event.services]
      .join(' ').toLocaleLowerCase().includes(search)));
  const press=(container,key,value,label,count,color)=>{
    const button=node('button',null,'incident-filter-choice');
    button.type='button';
    button.dataset.filter=key;
    button.dataset.value=value;
    button.setAttribute('aria-pressed',String(ids[key]===value));
    if (color) button.style.setProperty('--facet-color',color);
    // Until the official feeds arrive only archived events are known, so a count would be misleadingly low.
    const counter=node('small',loading?'':String(count),loading?'count-pending':null);
    if (loading) counter.setAttribute('aria-label',t('loading'));
    button.append(node('span',label),counter);
    button.onclick=()=>setIncidentFilter(key,ids[key]===value?'':value);
    container.append(button);
  };
  const focused=document.activeElement?.dataset.filter;
  const chosen=document.activeElement?.dataset.value;
  const when=byId('incidentTimeFilters');
  const vendors=byId('incidentVendorFilters');
  const places=byId('incidentRegionFilters');
  for (const container of [when,vendors,places]) container.replaceChildren();
  const scoped=matching.filter(entry=>vendorFilter(entry,ids.vendor) && regionFilter(entry,ids.region));
  scopes.forEach((scope,index)=>press(when,'scope',scope,t(['ongoing','last7','allEventsFilter'][index]),scoped.filter(entry=>timeFilter(entry,scope)).length));
  const byTime=matching.filter(entry=>timeFilter(entry,ids.scope));
  const options=byTime.filter(entry=>regionFilter(entry,ids.region));
  press(vendors,'vendor','',t('allVendors'),options.length);
  for (const vendor of providers) press(vendors,'vendor',vendor.id,providerName(vendor),options.filter(entry=>vendorFilter(entry,vendor.id)).length,vendorColors[vendor.id]);
  const available=byTime.filter(entry=>vendorFilter(entry,ids.vendor));
  press(places,'region','',t('incidentAllRegions'),available.length);
  // A sub-region is chosen from its page or by address; its own button, after its parent, shows it and clears it.
  const chosenPart=subRegionParent(ids.region) ? regionById(ids.region) : null;
  const choices=[...regions,...specialRegions].flatMap(region=>region.id===chosenPart?.parent ? [region,chosenPart] : [region]);
  for (const region of choices) press(places,'region',region.id,regionName(region),available.filter(entry=>regionFilter(entry,region.id)).length,regionColors[region.parent || region.id]);
  const clear=byId('clearIncidentFacets');
  const clearing=document.activeElement===clear;
  clear.hidden=!(ids.vendor || ids.region || ids.kind);
  if (clear.hidden && clearing) vendors.querySelector('button').focus({preventScroll:true});
  if (focused) [...document.querySelectorAll('.incident-filter-choice')].find(button=>button.dataset.filter===focused && button.dataset.value===chosen)?.focus({preventScroll:true});
  return {events:scoped.filter(entry=>timeFilter(entry,ids.scope)),trend:scoped};
}
function incidentDuration(event,now,provider) {
  const start=Date.parse(event.startedAt);
  const source=sources.get(provider?.id);
  const since=source?.availability==='stale'?Date.parse(source.fetchedAt):now;
  const end=event.active?since:Date.parse(event.endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end<start || event.dateOnly) return '—';
  const minutes=Math.round((end-start)/60000);
  // Under two days, hours read better than a rounded-down "1 days".
  if (minutes>=2880) return t('incidentDurationDays',{n:Math.floor(minutes/1440)});
  if (minutes>=60) return t('regionHoursMinutes',{hours:Math.floor(minutes/60),minutes:minutes%60});
  return t('regionMinutes',{minutes});
}
function incidentCard(provider,event,open) {
  const item=node('article',null,'incident-item');
  item.dataset.eventId=event.id;
  const stale=sources.get(provider.id)?.availability==='stale';
  if (outage(event) && !stale) item.dataset.ongoing='true';
  if (chronic(event) && !stale) item.dataset.chronic='true';
  // Resolved incidents start as one compact row (provider, status, region, time, title) and expand on click.
  if (!event.active && !open) item.dataset.compact='true';
  const details=node('details');
  details.dataset.event=event.id;
  details.open=open;
  const trigger=node('summary');
  const heading=node('div',null,'incident-card-top');
  const providerTag=node('span',providerName(provider),'incident-provider');
  providerTag.style.setProperty('--facet-color',vendorColors[provider.id]);
  heading.append(providerTag,status(eventStatus(event,stale),openTone(event,stale) || (event.active || event.archivedActive?'unknown':'operational')));
  const places=event.global ? [specialRegions[0]] : event.unspecified ? [specialRegions[1]] :
    regions.filter(region=>event.regions.includes(region.id));
  for (const place of places) {
    const pill=node('span',regionName(place),'incident-place-pill');
    pill.style.setProperty('--facet-color',regionColors[place.id]);
    if (event.locationSource==='title') pill.title=t('incidentScopeTitle');
    heading.append(pill);
  }
  if (event.archivedSeenAt) heading.append(status(t('regionArchivedEvent'),'unknown'));
  else if (stale) heading.append(status(t('dataStale'),'unknown'));
  heading.append(incidentTime(event));
  const title=node('strong',event.title,'incident-card-title');
  title.lang='en';
  const scope=eventScope(event);
  const start=Date.parse(event.startedAt);
  const time=Number.isFinite(start)?event.dateOnly?event.startedAt.slice(0,10):
    formatTime(start,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'—';
  const facts=metrics([
    [t('timelineStart'),time],
    [t('incidentDuration'),incidentDuration(event,Date.now(),provider)],
    [t('region'),scope],[t('incidentAffectedServices'),event.services.join(' · ') || '—'],
  ]);
  facts.classList.add('incident-card-facts');
  facts.children[1].querySelector('dd').dataset.incidentDuration='';
  // Compact rows still show the key facts on one line: duration, region and affected services.
  const compactMeta=node('span',[incidentDuration(event,Date.now(),provider),scope,event.services.join(' · ')]
    .filter(value=>value && value!=='—').join(' · '),'incident-compact-meta');
  trigger.append(heading,title,compactMeta,facts);
  if (event.summary) {
    const text=node('span',event.summary,'incident-card-excerpt');
    text.lang='en';
    trigger.append(text);
  }
  const expand=node('span',null,'incident-expand');
  expand.append(node('span',t('incidentExpand')),node('span',t('incidentCollapse')));
  trigger.append(expand);
  const body=node('div',null,'incident-content');
  body.append(node('h3',t('incidentTimeline')),eventTimeline(event,stale));
  body.append(node('p',t(/\b(?:root cause analysis|post[ -]?incident review|postmortem)\b/i.test(event.title)?'timelineReview':'incidentRcaHint')));
  details.append(trigger,body);
  details.addEventListener('toggle',()=>{ if (details.open) delete item.dataset.compact; });
  const actions=node('div',null,'incident-card-actions');
  const share=node('button',t('shareTitle'),'quiet-action event-follow');
  share.type='button';
  share.dataset.action='share';
  share.onclick=()=>openIncidentShare(event);
  const follow=followButton(node('button',null,'quiet-action event-follow'),'event:'+event.id);
  follow.dataset.action='follow';
  const link=official(provider,event);
  link.dataset.action='official';
  actions.append(link,follow,share);
  item.append(details,actions);
  return item;
}
function showIncidents() {
  const current=route();
  if (current.parts[0]!=='incidents') return;
  const ids=Object.fromEntries(['scope','vendor','region'].map(key=>[key,current.params.get(key) || '']));
  ids.kind=current.params.get('kind')==='incident'?'incident':'';
  const entries=eventEntries();
  const {events,trend}=incidentFilters(ids,entries);
  renderIncidentTrend(byId('incidentTrend'),byId('incidentTrendCaption'),trend,providers.map(provider=>({...provider,name:providerName(provider)})));
  const direct=current.params.get('event');
  if (direct && !events.some(({event})=>event.id===direct)) {
    const selected=entries.find(({event})=>event.id===direct);
    if (selected) events.unshift(selected);
    else if (archivedIncident?.id===direct) events.unshift({
      provider:providers.find(provider=>provider.id===archivedIncident.provider),
      event:{...archivedIncident,archivedActive:archivedIncident.active,active:false},
    });
    else if (!loading) void ensureArchivedIncident(direct);
  }
  const list=byId('incidentsList');
  const expanded=new Set([...list.querySelectorAll('details[open]')].map(element=>element.dataset.event));
  byId('incidentsTitle').textContent=loading?t('incidentsHeading'):t('eventCount',{n:events.length});
  // Explain where the total comes from: vendors only list recent events, the rest is this site's archive.
  const archived=events.filter(({event})=>'archivedActive' in event).length;
  byId('incidentFilterSummary').textContent=[
    ids.vendor?providerName(providers.find(provider=>provider.id===ids.vendor) || {id:ids.vendor,name:ids.vendor}):'',
    ids.region?regionName(regionById(ids.region)):'',
  ].filter(Boolean).join(' · ') || t('incidentNoFacet');
  syncFilterDrawer(Boolean(ids.vendor || ids.region));
  byId('eventScope').textContent=[
    ids.region?regionName(regionById(ids.region)):'',
    ids.kind?t('activeIncidentsOnly'):'',
    !loading && archived?t('eventComposition',{live:events.length-archived,archived}):'',
  ].filter(Boolean).join(' · ');
  // Neither the provider's list nor this site's archive has the incident the address names.
  const missing=Boolean(direct) && missingIncidentId===direct && !events.some(({event})=>event.id===direct);
  byId('incidentMissing').hidden=!missing;
  const signature=JSON.stringify([document.documentElement.lang,timeZonePreference(),loading,direct,
    events.map(({provider,event})=>[sources.get(provider.id)?.availability,event,isFollowed('event:'+event.id)])]);
  const reveal=pendingIncident?.id===direct && events.some(({event})=>event.id===direct) ? pendingIncident : null;
  if (signature===incidentSignature && (!reveal || reveal.shown)) {
    const ongoing=new Map(events.filter(({event})=>event.active).map(entry=>[entry.event.id,entry]));
    for (const card of list.querySelectorAll('.incident-item')) {
      const entry=ongoing.get(card.dataset.eventId);
      if (entry) card.querySelector('[data-incident-duration]').textContent=incidentDuration(entry.event,Date.now(),entry.provider);
    }
    return;
  }
  incidentSignature=signature;
  const active=document.activeElement;
  const focused=active?.closest('.incident-item')?.dataset.eventId;
  const action=active?.dataset.action;
  if (!events.length) {
    const empty=node('div',null,'reading empty');
    empty.append(node('p',t(loading?'loading':'incidentEmpty')));
    if (!loading && ids.scope==='active') {
      const params=current.params;
      params.set('scope','week');
      params.delete('event');
      const week=node('a',t('incidentViewWeek'));
      week.href=viewHref('incidents',params);
      empty.append(week);
    }
    list.replaceChildren(empty);
    return;
  }
  const grouped=new Map();
  for (const entry of events.sort((a,b)=>(eventTime(b.event) || 0)-(eventTime(a.event) || 0))) {
    const {event}=entry;
    const time=eventTime(event);
    const day=event.active?(sources.get(entry.provider.id)?.availability==='stale'?'cached':'active'):!Number.isFinite(time)?'unknown':
      event.dateOnly?new Date(time).toISOString().slice(0,10):formatTime(time,{dateStyle:'medium'});
    if (!grouped.has(day)) grouped.set(day,[]);
    grouped.get(day).push(entry);
  }
  const feed=document.createDocumentFragment();
  const place=day=>day==='active'?2:day==='cached'?1:0;
  const ordered=[...grouped].sort(([a],[b])=>place(b)-place(a));
  // Ongoing incidents are always shown; resolved ones are paged so the list stays scannable.
  let budget=incidentPageSize*incidentPages;
  let hidden=0;
  for (const [day,entries] of ordered) {
    const always=day==='active' || day==='cached';
    const shown=always?entries:entries.filter(({event})=>reveal?.id===event.id || expanded.has(event.id) || budget-->0);
    hidden+=entries.length-shown.length;
    if (!shown.length) continue;
    const label={active:'ongoing',cached:'activeSnapshotGroup',unknown:'incidentDateUnknown'}[day];
    feed.append(node('h2',(label?t(label):day)+' · '+entries.length,'incident-day'));
    for (const {provider,event} of shown) {
      feed.append(incidentCard(provider,event,expanded.has(event.id) || reveal?.id===event.id));
    }
  }
  if (hidden) {
    const more=node('button',t('incidentShowMore',{n:Math.min(hidden,incidentPageSize),total:hidden}),'quiet-action incident-more');
    more.type='button';
    more.onclick=()=>{incidentPages++;incidentSignature=null;showIncidents();};
    feed.append(more);
  }
  list.replaceChildren(feed);
  if (focused) {
    const card=[...list.querySelectorAll('.incident-item')].find(item=>item.dataset.eventId===focused);
    (action?card?.querySelector('[data-action="'+action+'"]'):card?.querySelector('summary'))?.focus({preventScroll:true});
  }
  if (reveal) {
    requestAnimationFrame(()=>{
      if (pendingIncident!==reveal) return;
      const summary=[...list.querySelectorAll('details')].find(item=>item.dataset.event===reveal.id)?.querySelector('summary');
      if (!summary) return;
      if (!reveal.shown) {
        if (document.activeElement!==document.body && document.activeElement!==reveal.origin) {
          pendingIncident=null;
          return;
        }
        reveal.shown=true;
        summary.focus({preventScroll:true});
      }
      summary.scrollIntoView({block:'start'});
      releaseIncident();
    });
  }
}
// The official lists and the archive arrive in either order, and the later one can move the incident a link names to
// another group. So the page returns to it each time the list is drawn, until both are in (or given up on) or the reader
// does something.
function releaseIncident() {
  if (pendingIncident?.shown && !loading && !archiveRequest) pendingIncident=null;
}
for (const type of ['wheel','touchstart','pointerdown','keydown']) {
  window.addEventListener(type,()=>{ if (pendingIncident?.shown) pendingIncident=null; },{passive:true});
}
// These views name their pages themselves: one title per tool, service, region or report.
const selfTitled = new Set(['mine','network','region','shared','split','tools']);
function titlePage(view) {
  if (!selfTitled.has(view)) document.title = byId(view + 'Title').textContent + ' · isup.today';
}
// Scrolls a section to the top and keeps it there while what is above it loads and grows, until the reader scrolls,
// clicks, presses a key or opens another page.
let keepingInView;
function keepInView(section) {
  const stop=keepingInView=new AbortController();
  const scroll=()=>section.scrollIntoView({block:'start'});
  const resized=new ResizeObserver(scroll);
  stop.signal.addEventListener('abort',()=>resized.disconnect());
  for (const type of ['wheel','touchstart','pointerdown','keydown']) {
    window.addEventListener(type,()=>stop.abort(),{signal:stop.signal,passive:true});
  }
  scroll();
  for (const card of section.parentElement.children) resized.observe(card);
}
function navigate() {
  keepingInView?.abort();
  const {parts: [target, slug], params} = route();
  const views = ['cloud', 'incidents', 'network', 'split', 'tools', 'watch', 'about', 'services', 'maint', 'mine','shared','observe','region','notfound'];
  const view = !target ? 'cloud' : views.includes(target) ? target : 'notfound';
  const service = slug;
  if (currentView && currentView !== view) window.scrollTo(0, 0);
  const incidentId=view==='incidents' ? params.get('event') : null;
  if (requestedIncidentId!==incidentId) {
    requestedIncidentId=incidentId;
    pendingIncident=incidentId?{id:incidentId,origin:document.activeElement}:null;
  }
  for (const id of views) byId(id + 'View').hidden = id !== view;
  if (view === 'cloud' || view === 'incidents' || view === 'region') {
    const region = target === 'region' ? slug : params.get('region');
    if (view==='incidents') {
      const query=byId('incidentQuery');
      if (query.value!==(params.get('q') || '')) query.value=params.get('q') || '';
    }
    setRegion([...regions,...specialRegions].find(item => item.id === region) || null);
  }
  currentView = view;
  if (view === 'about') {
    void refreshAboutHealth();
    const sections={api:'aboutApi',privacy:'aboutPrivacy',health:'aboutHealthCard',reliability:'aboutReliability'};
    if (Object.hasOwn(sections,slug)) keepInView(byId(sections[slug]));
  }
  if (view === 'network') {
    const isService = Object.hasOwn(serviceProfiles,service);
    const pane = isService || service === 'hosts' ? 'hosts' : service === 'checks' ? service : 'overview';
    // The section navigation above the page picks the pane; the page carries no second row of tabs.
    for (const id of ['overview','hosts','checks']) byId(id + 'Pane').hidden = id !== pane;
    if (isService) document.dispatchEvent(new CustomEvent('service-profile', {detail: service}));
  }
  void refreshIncidentArchive();
  titlePage(view);
}
function mapState(region) {
  let active = 0;
  let stale = 0;
  let fresh = 0;
  let unlocated = 0;
  let longRunning = 0;
  for (const provider of providers) {
    const source = sources.get(provider.id);
    if (source?.availability === 'fresh') fresh++;
    if (source?.availability === 'fresh') longRunning += incidents(provider, region).filter(chronic).length;
    const count = incidents(provider, region).filter(outage).length;
    if (source?.availability === 'fresh') active += count;
    if (source?.availability === 'stale') stale += count;
    if (source?.availability === 'fresh') {
      unlocated += source.incidents.filter(event => outage(event) && event.unspecified).length;
    }
  }
  const description = loading ? t('getting') : active ? t('countOutages',{n:active}) : stale ? t('staleOutages') :
    longRunning ? t('longRunningOnly',{n:longRunning}) :
    fresh === 0 ? t('noSources') : fresh < providers.length ? t('incomplete') : region ? t('noLocatedOutage') : t('noPublicOutage');
  return {active, stale, fresh, unlocated, longRunning, description};
}
function scopedEvents(entries) {
  return entries.filter(({event})=>inRegion(event,selectedRegion));
}
// Events of the last 7 and 30 days, counted as the region pages and the incident filter count them.
function timedCounts(events,now) {
  const days=calendarDays(now,timeZonePreference()==='UTC');
  return [7,30].map(length=>events.filter(({event})=>openSince(event,days.at(-length).start,now)).length);
}
function regionFiltersHref(region,vendor,scope,kind) {
  const params=new URLSearchParams();
  if (vendor) params.set('vendor',vendor);
  if (region) params.set('region',region.id);
  if (scope) params.set('scope',scope);
  if (kind) params.set('kind',kind);
  return viewHref('incidents',params);
}
function renderRegionMatrix(entries) {
  const table=byId('regionMatrix');
  const head=node('thead');
  const header=head.insertRow();
  header.append(node('th',t('region')));
  for (const provider of providers) {
    // Twelve columns: short names (GCP, Azure), with the full name on hover and for screen readers.
    const cell=node('th',cloudName(provider.id,document.documentElement.lang,{short:true}));
    cell.title=providerName(provider);
    cell.setAttribute('aria-label',providerName(provider));
    cell.scope='col';
    cell.dataset.vendor=provider.id;
    cell.style.setProperty('--facet-color',vendorColors[provider.id]);
    header.append(cell);
  }
  const body=node('tbody');
  const now=Date.now();
  const timeline=[...regions,...specialRegions].map(region=>{
    const filtered=entries.filter(({event})=>inRegion(event,region));
    return {region,entries:filtered,counts:timedCounts(filtered,now),active:mapState(region).active};
  });
  const max=Math.max(1,...timeline.map(item=>item.counts[1]));
  const overview=[];
  for (const {region,entries,counts,active} of timeline) {
    const row=body.insertRow();
    const heading=node('th');
    heading.scope='row';
    const detail=node('a',regionName(region));
    detail.href=viewHref('region/'+region.id);
    heading.append(detail);
    row.append(heading);
    for (const provider of providers) {
      const cell=node('td');
      const source=sources.get(provider.id);
      const filtered=entries.filter(entry=>entry.provider.id===provider.id);
      const live=(source?.incidents || []).filter(event=>outage(event) && inRegion(event,region)).length;
      const [recent]=timedCounts(filtered,now);
      const active=live && source?.availability==='fresh';
      const cached=live && source?.availability==='stale';
      const value=active || cached?live:recent;
      const link=node('a',value?String(value):source?.fetchedAt?'':'—');
      if (active) link.dataset.active='true';
      else if (cached) link.dataset.cached='true';
      else if (recent) link.dataset.recent='true';
      link.href=regionFiltersHref(region,provider.id,active || cached?'active':'week');
      link.setAttribute('aria-label',providerName(provider)+' · '+regionName(region)+' · '+(value?t('eventCount',{n:value}):
        source?.fetchedAt?t('eventCount',{n:0}):t('sourceUnavailable')));
      cell.append(link);
      row.append(cell);
    }
    const link=node('a',null,'cloud-region-link');
    link.href=detail.getAttribute('href');
    link.style.setProperty('--facet-color',regionColors[region.id]);
    const summary=node('span',null,'cloud-region-label');
    summary.append(node('strong',regionName(region)));
    if (active) summary.append(node('small',String(active),'cloud-region-active'));
    const numbers=node('small',t('cloudRegionCounts',{week:counts[0],month:counts[1]}));
    const track=node('span',null,'cloud-region-track');
    const bar=node('span');
    bar.style.width=(counts[1]/max*100)+'%';
    track.append(bar);
    track.setAttribute('aria-hidden','true');
    link.append(summary,numbers,track);
    overview.push(link);
  }
  table.replaceChildren(head,body);
  byId('cloudRegionList').replaceChildren(...overview);
}
function renderVendorCards(entries) {
  const dates=calendarDays(Date.now()+1,timeZonePreference()==='UTC').slice(-14);
  const now=Date.now();
  const focused=document.activeElement?.closest('#cloudVendorCards [data-card-control]');
  const controlFocus=focused?.dataset.cardControl;
  const cards=providers.map(provider=>{
    const scoped=entries.filter(entry=>entry.provider.id===provider.id);
    const source=sources.get(provider.id);
    const events=incidents(provider);
    const card=node('article',null,'cloud-provider-card');
    card.style.setProperty('--facet-color',vendorColors[provider.id]);
    card.dataset.vendor=provider.id;
    const header=node('div',null,'cloud-provider-heading');
    const identity=node('a',null,'cloud-provider-link');
    identity.href=regionFiltersHref(selectedRegion,provider.id);
    identity.dataset.cardControl=provider.id+'-events';
    identity.append(logo(provider.id),node('strong',providerName(provider)));
    const follow=node('button',null,'quiet-action cloud-follow');
    follow.type='button';
    follow.dataset.cardControl=provider.id+'-follow';
    const sync=()=>{
      const watching=isFollowed(provider.id);
      follow.textContent=watching?'★':'☆';
      follow.setAttribute('aria-pressed',String(watching));
      follow.setAttribute('aria-label',t(watching?'cloudUnfollowVendor':'cloudFollowVendor',{name:providerName(provider)}));
    };
    follow.onclick=()=>{toggleFollow(provider.id);sync();};
    sync();
    header.append(identity,follow);
    const chart=node('a',null,'cloud-sparkline');
    chart.href=identity.getAttribute('href');
    chart.dataset.cardControl=provider.id+'-trend';
    chart.setAttribute('aria-label',t('cloudVendorTrend',{name:providerName(provider)}));
    const counts=trendData(scoped,dates);
    const max=Math.max(1,...counts.map(day=>day.total));
    for (const day of counts) {
      const bar=node('span');
      bar.style.setProperty('--day-height',day.total/max*100+'%');
      bar.title=formatTime(day.start,{month:'short',day:'numeric'})+' · '+t('eventCount',{n:day.total});
      bar.dataset.hasEvents=String(Boolean(day.total));
      chart.append(bar);
    }
    const [week]=timedCounts(scoped,now);
    const footer=node('div',null,'cloud-provider-foot');
    const active=source?.availability==='fresh'?events.filter(outage).length:0;
    footer.append(active?status(t('countOutages',{n:active}),'degraded'):vendorStatus(source,events),
      node('small',t('cloudVendorCounts',{week,total:scoped.length})));
    card.append(header,chart,footer);
    return card;
  });
  const panel=byId('cloudVendorCards');
  panel.replaceChildren(...cards);
  if (controlFocus) panel.querySelector('[data-card-control="'+controlFocus+'"]')?.focus({preventScroll:true});
}
// Service sources (official status pages) count towards the header's source total alongside the cloud feeds.
let serviceSources=[];
document.addEventListener('isup-ai-data',event=>{
  serviceSources=Array.isArray(event.detail)?event.detail:[];
  showStatusTag();
});
function showStatusTag(global=mapState(null)) {
  const times = [...sources.values()].map(source => source.fetchedAt).filter(Boolean).sort();
  const last = times.at(-1);
  const statusTag = byId('statusTag');
  const offline = !navigator.onLine;
  const quota=!offline && !loading && document.documentElement.hasAttribute('data-probe-quota');
  const serviceFresh=serviceSources.filter(source=>source.availability==='fresh').length;
  const total=providers.length+serviceSources.length;
  statusTag.textContent = offline ? t(last?'offlineCached':'offlineLabel') : loading ? t('looking') : t('healthy',{n:global.fresh+serviceFresh,total});
  if (quota) statusTag.append(' · '+t('probeQuotaTag'));
  else if (last && !offline) {
    const seconds = Math.max(0,Math.round((Date.now() - Date.parse(last))/1000));
    const relative = new Intl.RelativeTimeFormat(document.documentElement.lang,{numeric:'auto'});
    statusTag.append(' · ' + (seconds < 10 ? t('justNow') : seconds < 60 ? relative.format(-seconds,'second') : relative.format(-Math.floor(seconds/60),'minute')));
  }
  byId('statusUpdated').textContent = last && !offline ? t('statusUpdatedAt',{time:timeLabel(last)}) : '';
  // A few stale service pages are normal; most of them failing, or any cloud feed, is worth a warning.
  statusTag.dataset.signal = offline ? 'bad' : loading ? 'loading' : !global.fresh ? 'bad' :
    global.fresh<providers.length || quota || serviceFresh<serviceSources.length*0.8 ? 'warn' : 'good';
  // The header keeps only a dot and an info button; the count and age live in its popover and its label.
  const info=byId('statusInfo');
  info.dataset.signal=statusTag.dataset.signal;
  info.setAttribute('aria-label',statusTag.textContent);
  info.title=statusTag.textContent;
  return last;
}
document.addEventListener('isup-probe-quota',()=>showStatusTag());
const announceSources=()=>document.dispatchEvent(new CustomEvent('isup-cloud-data',{detail:[...sources.values()]}));
document.addEventListener('isup-cloud-data-request',announceSources);
function showMap() {
  announceSources();
  renderAboutSources(providers,sources,loading);
  const global=mapState(null);
  const last=showStatusTag(global);
  const offline=!navigator.onLine;
  const banner = byId('sourceBanner');
  banner.hidden = !offline && (loading || global.fresh === providers.length);
  banner.dataset.signal = offline || !global.fresh ? 'bad' : 'warn';
  byId('sourceRetry').hidden = offline || global.fresh === providers.length;
  byId('sourceRetry').disabled = Boolean(statusRequest);
  byId('sourceBannerText').textContent = offline ? t(last?'offlineSnapshot':'offlineBanner',{time:timeLabel(last)}) :
    global.fresh ? t('staleBanner') : t(last?'downSnapshot':'downBanner',{time:timeLabel(last)});
  const recent = providers.flatMap(provider => incidents(provider).map(event=>({provider,event}))).sort((a,b)=>(b.event.updatedAt || '').localeCompare(a.event.updatedAt || ''));
  const active = recent.filter(({provider,event})=>outage(event) && countAsActive(provider,event,global.fresh));
  const hasObservations=global.fresh || last;
  const cached=!global.fresh && Boolean(last);
  byId('activeEventsLink').href=regionFiltersHref(selectedRegion,null,'active','incident');
  byId('activeOutages').textContent = hasObservations ? active.length : '—';
  byId('activeOutageLabel').textContent=t(cached?'activeSnapshotCount':'activeCount');
  byId('activeOutages').closest('.active-total').toggleAttribute('data-cached',cached);
  byId('activeOutages').closest('.active-total').toggleAttribute('data-zero',hasObservations && !active.length);
  // Unknown is not an outage: without observations the headline is neutral, not red.
  byId('activeOutages').closest('.active-total').toggleAttribute('data-unknown',!hasObservations);
  byId('newOutages').textContent = hasObservations ? active.filter(({provider,event})=>{
    const reference=cached?Date.parse(sources.get(provider.id)?.fetchedAt):Date.now();
    return Date.parse(event.startedAt)>reference-86400000 && Date.parse(event.startedAt)<=reference;
  }).length : '—';
  const longRunning=global.fresh ? recent.filter(({provider,event})=>chronic(event) && countAsActive(provider,event,true)) : [];
  const chronicLine=byId('chronicOutages');
  chronicLine.hidden=!longRunning.length;
  if (!loading) chronicLine.parentElement.classList.remove('awaiting-cloud');
  chronicLine.textContent=longRunning.length?t('chronicCount',{n:longRunning.length,days:chronicDaysLabel}):'';
  chronicLine.href=regionFiltersHref(selectedRegion,null,'active','incident');
  byId('activeVendors').textContent = hasObservations ? new Set(active.map(({provider})=>provider.id)).size : '—';
  const impacted=new Set(active.flatMap(({event})=>regions.filter(region=>inRegion(event,region)).map(region=>region.id)));
  byId('activeRegions').textContent = hasObservations ? impacted.size : '—';
  for (const [id, entries] of [['liveEvents',active]]) {
    const rows = entries.slice(0,6).map(({provider,event})=>{
      const link = node('a','','incident-preview');
      link.href = viewHref('incidents',{vendor:provider.id,...(selectedRegion && {region:selectedRegion.id}),event:event.id});
      const title = node('strong',event.title);
      title.lang = 'en';
      const metadata=node('small',null,'incident-preview-meta');
      const vendor=node('span',providerName(provider),'incident-preview-provider');
      vendor.style.setProperty('--facet-color',vendorColors[provider.id]);
      metadata.append(vendor,node('span',eventScope(event)+' · '+incidentDuration(event,Date.now(),provider)));
      link.append(metadata,title);
      return link;
    });
    byId(id).replaceChildren(...(rows.length ? rows : [node('p', t(loading ? 'loading' : !hasObservations ? 'downBanner' : !global.fresh ? 'noneCached' : 'noneLive'))]));
  }
  byId('cloudSourceCount').replaceChildren(status(t('sourcesUpdated',{n:global.fresh,total:providers.length}),global.fresh===providers.length?'operational':'unknown'));
  byId('sourceList').replaceChildren(...providers.map(provider=>{
    const source=sources.get(provider.id);
    const row=node('div',null,'source-line');
    const name=official(provider);
    name.textContent=providerName(provider);
    name.classList.add('source-vendor');
    name.style.setProperty('--facet-color',vendorColors[provider.id]);
    const at=Date.parse(source?.fetchedAt);
    const seconds=Number.isFinite(at)?Math.max(0,Math.floor((Date.now()-at)/1000)):null;
    const relative=new Intl.RelativeTimeFormat(document.documentElement.lang,{numeric:'auto'});
    const fetched=node('small',seconds===null?'—':seconds<60?relative.format(-seconds,'second'):relative.format(-Math.floor(seconds/60),'minute'));
    if (source?.fetchedAt) fetched.title=timeLabel(source.fetchedAt);
    const key=loading?'looking':source?.availability==='fresh'?'updated':source?.availability==='stale'?'dataStale':'sourceUnavailable';
    row.append(name,fetched, status(t(key),source?.availability==='fresh'?'operational':'unknown'));
    return row;
  }));
  showCloudTrend();
  const world = selectedRegion ? mapState(selectedRegion) : global;
  const parts = [regionName(selectedRegion), world.description, t('sourcesUpdated',{n:world.fresh,total:providers.length})];
  if (world.unlocated) parts.push(t('unlocatedCount',{n:world.unlocated}));
  if (world.stale) parts.push(t('staleCount',{n:world.stale}));
  byId('mapSummary').textContent = parts.join(' · ');
  const mapScopes=[
    [byId('mapGlobalScope'),specialRegions[0]],
    [byId('mapUnlocatedScope'),specialRegions[1]],
  ];
  for (const [link,region] of mapScopes) {
    const state=mapState(region);
    const present=region===selectedRegion;
    const count=cached?state.stale:state.active;
    link.hidden=!(count || present);
    link.textContent=regionName(region)+' · '+count;
    if (present) link.setAttribute('aria-current','true');
    else link.removeAttribute('aria-current');
  }
  byId('mapSpecialScopes').hidden=mapScopes.every(([link])=>link.hidden);
  for (const region of regions) {
    const state = mapState(region);
    const shape = byId('map-shape-' + region.id);
    shape.dataset.active = String(state.active > 0);
    shape.dataset.cached = String(!state.active && state.stale > 0);
    shape.dataset.chronic = String(!state.active && !state.stale && state.longRunning > 0);
    shape.dataset.selected = String(region === selectedRegion);
    for (const control of document.querySelectorAll('[data-region="' + region.id + '"]')) {
      control.classList.toggle('map-disturbed', state.active > 0);
      control.classList.toggle('map-unknown', !state.active && (state.stale > 0 || state.fresh < providers.length));
      control.setAttribute('aria-label', regionName(region) + ', ' + state.description);
      const regionLabel = control.querySelector('.region-label');
      if (regionLabel) regionLabel.textContent = regionName(region);
      control.setAttribute('aria-pressed', String(region === selectedRegion));
      const label = control.querySelector('small');
      if (label) label.textContent = state.description;
    }
  }
}
function setRegion(region) {
  selectedRegion = region;
  byId('allRegions').hidden = !region;
  byId('allRegions').setAttribute('aria-pressed', String(!region));
  showMap();
  showIncidents();
}
const map = byId('worldDots');
for (const region of regions) {
  const shape = document.createElementNS(map.namespaceURI,'path');
  shape.id = 'map-shape-' + region.id;
  shape.setAttribute('d',mapPaths[region.id]);
  const areaLink=document.createElementNS(map.namespaceURI,'a');
  areaLink.setAttribute('href',viewHref('cloud',{region:region.id}));
  areaLink.setAttribute('tabindex','-1');
  areaLink.addEventListener('pointerdown',event=>event.preventDefault());
  areaLink.append(shape);
  map.append(areaLink);
  const marker = node('button', '', 'map-marker');
  const row = node('button', '', 'map-region');
  marker.style.setProperty('--marker-x', (region.lon + 180) / 360 * 100 + '%');
  marker.style.setProperty('--marker-y', (80 - region.lat) / 136 * 100 + '%');
  marker.append(node('span', '', 'map-dot'));
  row.append(node('span', '', 'map-dot'), node('span', '', 'region-label'), node('small'));
  for (const control of [marker, row]) {
    control.type = 'button';
    control.dataset.region = region.id;
    control.onclick = () => { navigateTo(viewHref('cloud',{region:region.id})); };
  }
  byId('mapMarkers').append(marker);
  byId('mapRegions').append(row);
}
byId('allRegions').onclick=()=>{
  const region=selectedRegion?.id;
  const control=region==='global'?byId('mapGlobalScope'):region==='unspecified'?byId('mapUnlocatedScope'):
    document.querySelector('.map-marker[data-region="'+region+'"]');
  (control || byId('mapTitle')).focus({preventScroll:true});
  navigateTo(viewHref('cloud'));
};
byId('clearIncidentFacets').onclick=()=>{
  const {params}=route();
  for (const key of ['vendor','region','kind','event']) params.delete(key);
  navigateTo(viewHref('incidents',params));
};
function setIncidentFilter(key,value,replace=false) {
  incidentPages=1;
  const params=route().params;
  params.delete('event');
  if (value) params.set(key,value);
  else params.delete(key);
  const address=viewHref('incidents',params);
  if (replace) {
    setAddress(address,{replace});
    requestedIncidentId=null;
    pendingIncident=null;
    showIncidents();
  } else navigateTo(address);
}
byId('incidentQuery').oninput=()=>setIncidentFilter('q',byId('incidentQuery').value,true);
window.addEventListener('online',()=>{
  statusRequest?.abort();
  statusRequest=undefined;
  showMap();
  void refresh();
});
window.addEventListener('offline',()=>{
  statusRequest?.abort();
  statusRequest=undefined;
  sources = new Map([...sources].map(([id,source])=>[id,retained(source)]));
  showMap();
  showIncidents();
  if (loading) void refresh();
});
document.addEventListener('isup-settings',()=>{
  renderAboutCopy();
  showMap();
  showIncidents();
  titlePage(currentView);
});
onRoute(navigate);
renderAboutCopy();
setRegion(null);
navigate();

function retained(source) {
  return {...source,availability:source.fetchedAt?'stale':'unavailable'};
}

async function refresh() {
  if (statusRequest) return;
  const request=new AbortController();
  statusRequest=request;
  let received=[];
  if (navigator.onLine) {
    try {
      const signal=AbortSignal.any([request.signal,AbortSignal.timeout(24000)]);
      const response = await fetch('/api/status', {cache:'no-store',signal});
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const payload = await response.json();
      // Each provider is checked on its own: one this page does not know (a newer deployment) is ignored, and one
      // missing from the answer (an older one) reads as unavailable below, instead of discarding the whole answer.
      if (!Array.isArray(payload.providers)) throw new Error('Invalid status payload');
      received=payload.providers.filter(source=>providers.some(provider=>provider.id===source?.id) &&
        ['fresh', 'stale', 'unavailable'].includes(source.availability) && Array.isArray(source.incidents));
      if (!received.length) throw new Error('Invalid status payload');
    } catch { /* Reuse the most recent observations below. */ }
  }
  if (statusRequest!==request) return;
  const snapshot = received.every(source=>source.availability==='fresh') && received.length ? null : await readStatusSnapshot();
  if (statusRequest!==request) return;
  const incoming = new Map(received.map(source=>[source.id,source]));
  const saved = new Map((snapshot?.providers || []).map(source=>[source.id,source]));
  sources = new Map(providers.map(({id})=>{
    const live=incoming.get(id);
    if (live?.availability==='fresh' && navigator.onLine) return [id,live];
    const latest=[live,sources.get(id),saved.get(id)].filter(source=>source?.fetchedAt)
      .sort((a,b)=>b.fetchedAt.localeCompare(a.fetchedAt))[0];
    return [id,latest?retained(latest):{id,availability:'unavailable',fetchedAt:null,incidents:[]}];
  }));
  if (received.some(source=>source.fetchedAt) && navigator.onLine) void saveStatusSnapshot([...sources.values()]);
  loading = false;
  statusRequest=undefined;
  showMap();
  showIncidents();
  void refreshIncidentArchive();
}
refresh();
setInterval(() => { if (!document.hidden) refresh(); }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
// Retry always starts a fresh request; a slow request still in flight would otherwise swallow the click.
byId('sourceRetry').addEventListener('click',()=>{
  byId('sourceRetry').disabled=true;
  statusRequest?.abort();
  statusRequest=undefined;
  void refresh();
});
// Phones: vendor and region filters collapse behind one summary row so results start near the top.
byId('incidentMoreFilters').querySelector('summary').addEventListener('click',()=>{filterDrawerTouched=true;});
function syncFilterDrawer(filtered) {
  const drawer=byId('incidentMoreFilters');
  if (!narrowScreen.matches) drawer.open=true;
  else if (!filterDrawerTouched) drawer.open=filtered;
}
narrowScreen.addEventListener('change',()=>{filterDrawerTouched=false;syncFilterDrawer(false);});
