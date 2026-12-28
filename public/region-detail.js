import {byId as $,element as node} from './dom.js';
import {cloudName,regionName,subRegionParent,subRegionsOf} from './registry.js';
import {incidentPath} from './incident-path.js';
import {formatTime,isFollowed,t,timeZonePreference,toggleFollow} from './shell.js';
import {route,viewHref} from './routes.js';
import {onRoute} from './navigation.js';
import {calendarDays,eventSubregions,openSince,regionalEvent,regionalMetrics,regionIds} from './region-history.js';
import {vendors,watchRegions} from './watch-targets.js';
import {vendorColors,regionColors} from './incident-trends.js';
import {areas} from './region-classification.js';
import {chronicDays,isAcute,isChronic,officialState,officialStateLabel} from './incident-tiers.js';

let region;
// A sub-region of `region` (public/registry.js subRegions) narrowing the page, or null for the whole region.
let sub=null;
let current=new Map();
let archive=new Map();
let state='waiting';
let lastRequest=0;
let controller;

function label(id) {
  if (subRegionParent(id)) return regionName(id,document.documentElement.lang);
  return t(watchRegions[id]?.[0] || (id==='global'?'regionGlobalOnly':'regionUnspecified'));
}
function vendorName(id) {
  return cloudName(id,document.documentElement.lang);
}
const eventDate=event=>Math.max(...[event.endedAt,event.updatedAt,event.startedAt].map(value=>Date.parse(value) || 0));
const duration=value=>{
  if (!Number.isFinite(value)) return '—';
  const minutes=Math.round(value/60000);
  const hours=Math.floor(minutes/60);
  return hours?t('regionHoursMinutes',{hours,minutes:minutes%60}):t('regionMinutes',{minutes});
};
function calendarStrip(days,levels) {
  const strip=node('div',null,'region-strip');
  strip.setAttribute('role','img');
  const labels=[];
  const dateOptions={month:'short',day:'numeric'};
  for (const [{start},level] of days.map((day,index)=>[day,levels[index]])) {
    const point=node('span');
    point.dataset.level=level;
    const description=formatTime(start,dateOptions)+' · '+t('regionDay_'+level);
    point.title=description;
    point.setAttribute('aria-hidden','true');
    labels.push(description);
    strip.append(point);
  }
  strip.setAttribute('aria-label',labels.join('; '));
  return strip;
}
function mergedEvents(vendor,now) {
  const history=archive.get(vendor);
  const live=current.get(vendor);
  const result=new Map((history?.events || []).map(event=>{
    const stillObserved=live?.availability!=='fresh' && event.archivedSeenAt===history.sampledAt && now-history.sampledAt<45*60000;
    const active=event.active && stillObserved;
    return [event.id,{...event,active,lastKnownEnd:event.active && !active?event.archivedSeenAt:undefined}];
  }));
  for (const event of live?.incidents || []) {
    if (!regionalEvent(event,region)) continue;
    const cached=live.availability!=='fresh' && event.active;
    if (!cached || !result.has(event.id)) result.set(event.id,{
      ...event,active:event.active && !cached,lastKnownEnd:cached?Date.parse(live.fetchedAt):undefined,
    });
  }
  return [...result.values()];
}
function trendTable(rows,days) {
  const table=$('regionTrendTable');
  const selected=table.contains(document.activeElement)?document.activeElement.dataset.vendor:null;
  const head=node('thead');
  head.setAttribute('role','rowgroup');
  const headers=head.insertRow();
  headers.setAttribute('role','row');
  for (const field of ['vendor','serviceState','last30','regionEstimatedAvailability','regionRecovery','incidents']) {
    const th=node('th',t(field));
    th.scope='col';
    th.setAttribute('role','columnheader');
    headers.append(th);
  }
  const body=node('tbody');
  body.setAttribute('role','rowgroup');
  function cell(value,field) {
    const td=node('td');
    td.setAttribute('role','cell');
    if (field) {
      const key=node('span',t(field),'region-cell-key');
      key.setAttribute('aria-hidden','true');
      td.append(key);
    }
    td.append(value);
    return td;
  }
  for (const {vendor,live,events,stats} of rows) {
    const row=body.insertRow();
    row.setAttribute('role','row');
    const name=node('th');
    name.scope='row';
    name.setAttribute('role','rowheader');
    const link=node('a',vendorName(vendor),'region-vendor-link');
    link.href=viewHref('incidents',{vendor,region:sub || region});
    link.dataset.vendor=vendor;
    link.style.setProperty('--vendor-color',vendorColors[vendor]);
    name.append(link);
    // The same answer, words and colour as the overview's vendor cards. "Global" and "unspecified" are not places, so an
    // incident without a place is not missing from them.
    const [statusKey,tone]=live ? officialStateLabel[officialState(live,events,{region:watchRegions[region] ? region : null})] : ['getting','unknown'];
    const state=node('span',t(statusKey,{n:events.filter(event=>isChronic(event)).length}),'service-status '+tone);
    const statusCell=cell(state);
    const stripCell=cell(calendarStrip(days,stats.daily));
    stripCell.className='region-strip-cell';
    const availability=cell(stats.availability!==null?
      new Intl.NumberFormat(document.documentElement.lang,{style:'percent',maximumFractionDigits:2}).format(stats.availability/100):
      stats.estimable && stats.readyOn?node('small',t('regionAvailableFrom',{date:formatTime(stats.readyOn,{month:'short',day:'numeric'})})):'—','regionEstimatedAvailability');
    if (!stats.estimable) availability.title=t('regionNoEstimate',{days:chronicDays});
    const recovery=cell(duration(stats.recovery),'regionRecovery');
    if (stats.recovered) recovery.title=t('regionRecoveredSamples',{n:stats.recovered});
    row.append(name,statusCell,stripCell,availability,recovery,cell(String(stats.count),'incidents'));
  }
  table.replaceChildren(head,body);
  if (selected) table.querySelector('[data-vendor="'+selected+'"]')?.focus({preventScroll:true});
}
function recentAndLocations(events,start,now) {
  const list=$('regionRecent');
  const focused=list.contains(document.activeElement)?document.activeElement.href:null;
  const latest=events.filter(event=>openSince(event,start,now))
    .sort((a,b)=>Number(b.active)-Number(a.active) || eventDate(b)-eventDate(a));
  const links=latest.slice(0,8).map(event=>{
    const link=node('a',null,'region-recent-row');
    link.href=incidentPath(event.id);
    const title=node('strong',event.title);
    title.lang='en';
    const date=eventDate(event);
    const shown=date?(event.dateOnly?new Date(date).toISOString().slice(0,10):
      formatTime(date,{dateStyle:'medium',timeStyle:'short'})):t('timelineUnknown');
    link.append(node('small',vendorName(event.provider)+' · '+shown),title);
    return link;
  });
  list.replaceChildren(...(links.length?links:[node('p',t('regionNoEvents'),'tool-result-note')]));
  if (focused) links.find(link=>link.href===focused)?.focus({preventScroll:true});
  const places=new Map();
  for (const event of latest) {
    for (const location of new Set(event.locations || [])) {
      if (!location || location.length>96 || /[[\]\r\n]/.test(location) || location===event.title) continue;
      const place=areas([location]);
      if (sub ? !place.subregions.includes(sub) : watchRegions[region] && !place.regions.includes(region)) continue;
      places.set(location,(places.get(location) || 0)+1);
    }
  }
  const tags=[...places].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0])).slice(0,14).map(([place,count])=>{
    const tag=node('span',place+' ');
    tag.append(node('strong',count));
    return tag;
  });
  $('regionLocations').replaceChildren(...(tags.length?tags:[node('p',t('noLocation'),'tool-result-note')]));
}
function render() {
  if (!region) return;
  const title=$('regionTitle');
  title.textContent=label(sub || region);
  title.style.setProperty('--region-color',regionColors[region]);
  document.title=title.textContent+' · isup.today';
  const tabs=$('regionDetailTabs');
  const focused=tabs.contains(document.activeElement)?document.activeElement.getAttribute('href'):null;
  tabs.replaceChildren(...regionIds.map(id=>{
    const link=node('a',label(id),'service-pill');
    link.href=viewHref('region/'+id);
    if (region===id) link.setAttribute('aria-current','page');
    return link;
  }));
  if (focused) [...tabs.children].find(link=>link.getAttribute('href')===focused)?.focus({preventScroll:true});
  // Sub-regions: the whole region first, then each part (mainland China, East Asia…).
  const subTabs=$('regionSubTabs');
  const parts=subRegionsOf(region);
  subTabs.hidden=!parts.length;
  const subFocused=subTabs.contains(document.activeElement)?document.activeElement.getAttribute('href'):null;
  subTabs.replaceChildren(...[null,...parts.map(part=>part.id)].map(id=>{
    const link=node('a',id?label(id):t('regionWhole'),'service-pill');
    link.href=viewHref('region/'+region+(id?'/'+id:''));
    if (sub===id) link.setAttribute('aria-current','page');
    return link;
  }));
  if (subFocused) [...subTabs.children].find(link=>link.getAttribute('href')===subFocused)?.focus({preventScroll:true});
  const follow=$('regionFollow');
  const key='region:'+region;
  const starred=isFollowed(key);
  // Alerts follow whole regions, so a sub-region page offers no follow button rather than a misleading one.
  follow.hidden=!watchRegions[region] || Boolean(sub);
  follow.textContent=(starred?'★ ':'☆ ')+t(starred?'following':'follow');
  follow.setAttribute('aria-pressed',String(starred));
  follow.onclick=()=>toggleFollow(key);
  $('regionEvents').href=viewHref('incidents',{region:sub || region});
  const now=Date.now();
  const days=calendarDays(now,timeZonePreference()==='UTC');
  let unplaced=0;
  const tracked=Object.keys(vendors).map(vendor=>{
    const all=mergedEvents(vendor,now);
    const events=sub ? all.filter(event=>regionalEvent(event,sub)) : all;
    // Events in the region that name no more specific place: left out of a sub-region, and said so.
    if (sub) unplaced+=all.filter(event=>!event.global && !eventSubregions(event).length && openSince(event,days[0].start,now)).length;
    const live=current.get(vendor);
    return {vendor,live,events,stats:regionalMetrics(events,archive.get(vendor),days,now)};
  });
  const events=tracked.flatMap(row=>row.events);
  const fresh=tracked.filter(row=>row.live?.availability==='fresh');
  // Current outages and long-running incidents are counted apart, as on the overview, and so are their providers.
  const open=fresh.flatMap(row=>row.events);
  const ongoing=open.filter(event=>isAcute(event));
  const longRunning=open.filter(event=>isChronic(event));
  const affected=new Set(ongoing.map(event=>event.provider));
  const lasting=new Set(longRunning.map(event=>event.provider).filter(provider=>!affected.has(provider))).size;
  const figures=[
    [t('ongoing'),fresh.length?ongoing.length:'—',longRunning.length?t('regionLongRunning',{n:longRunning.length}):''],
    [t('last7'),events.filter(event=>openSince(event,days.at(-7).start,now)).length],
    // The table's own column, so the figure is its sum.
    [t('last30'),tracked.reduce((sum,row)=>sum+row.stats.count,0)],
    [t('regionAffectedVendors'),fresh.length?affected.size+'/'+fresh.length:'—',lasting?t('regionLongRunningVendors',{n:lasting}):''],
  ];
  $('regionMetrics').replaceChildren(...figures.map(([name,value,note])=>{
    const section=node('div');
    section.append(node('strong',value),node('span',name));
    if (note) section.append(node('small',note));
    return section;
  }));
  $('regionHistoryNote').textContent=[t(state==='waiting'?'loading':state==='error'?'regionArchiveUnavailable':
    tracked.every(row=>row.stats.covered)?'regionWindowReady':'regionCoveragePending'),
  tracked.some(row=>!row.stats.estimable)?t('regionNoEstimate',{days:chronicDays}):'',
  unplaced?t('regionSubUnplaced',{n:unplaced,region:label(region)}):''].filter(Boolean).join(' ');
  trendTable(tracked,days);
  recentAndLocations(events,days[0].start,now);
}
async function refresh() {
  if (!navigator.onLine || !region || controller || document.hidden || Date.now()-lastRequest<45000) return;
  const id=region;
  lastRequest=Date.now();
  const request=new AbortController();
  controller=request;
  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(15000)]);
  try {
    const response=await fetch('/api/region-history?region='+id,{signal});
    if (!response.ok) throw Error('Region history unavailable');
    const result=await response.json();
    if (controller!==request || signal.aborted) return;
    if (result.region!==id || !Array.isArray(result.providers)) throw Error('Invalid region history');
    archive=new Map(result.providers.map(source=>[source.id,source]));
    state='ready';
  } catch {
    if (controller===request) state='error';
  } finally {
    if (controller===request) {controller=null;render();}
  }
}
function navigate() {
  const [page,slug,part]=route().parts;
  const next=page==='region'?(regionIds.includes(slug)?slug:'asia'):null;
  const nextSub=next && subRegionParent(part)===next ? part : null;
  if (next===region && nextSub!==sub) {
    // Another part of the same region: the loaded history covers it.
    sub=nextSub;
    render();
    return;
  }
  if (next===region) return;
  sub=nextSub;
  controller?.abort();
  controller=null;
  region=next;
  archive=new Map();
  state=navigator.onLine?'waiting':'error';
  lastRequest=0;
  render();
  void refresh();
}
onRoute(navigate);
window.addEventListener('offline',()=>{
  controller?.abort();
  controller=null;
  if (state==='waiting') state='error';
  render();
});
window.addEventListener('online',()=>{lastRequest=0;void refresh();});
document.addEventListener('visibilitychange',refresh);
document.addEventListener('isup-settings',render);
document.addEventListener('isup-watch',render);
document.addEventListener('isup-cloud-data',event=>{
  current=new Map(event.detail.map(source=>[source.id,source]));
  render();
});
// dashboard.js announced the sources before this section was loaded; ask it to repeat them.
document.dispatchEvent(new CustomEvent('isup-cloud-data-request'));
setInterval(refresh,60000);
navigate();
