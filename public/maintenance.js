import {byId as $,element as node} from './dom.js';
import {route,viewHref} from './routes.js';
import {onRoute} from './navigation.js';
import {regionalEvent,regionIds} from './region-history.js';
import {t,formatTime,timeZonePreference} from './shell.js';
import {cloudIds,cloudName,regionName,subRegionParent} from './registry.js';
import {joinNames} from './labels.js';

const dayMs = 86400000;
const regions = {na:'northAmerica',sa:'southAmerica',eu:'europe',mea:'mea',asia:'asia',oc:'oceania',global:'worldwide',unspecified:'noLocation'};
let sources=new Map();
let focusRequested;
let request;
let lastRequest = 0;

function daysFrom(now) {
  const timeZone = timeZonePreference();
  const dayKey = new Intl.DateTimeFormat('sv-SE',{timeZone,dateStyle:'short'});
  const dayLabel = new Intl.DateTimeFormat(document.documentElement.lang,{timeZone:'UTC',weekday:'short'});
  const dateLabel = new Intl.DateTimeFormat(document.documentElement.lang,{timeZone:'UTC',month:'numeric',day:'numeric'});
  const today = dayKey.format(now);
  const relativeLabels = [t('maintToday'),t('maintTomorrow')];
  return {
    today,dayKey,
    days:Array.from({length:7},(_,index)=>{
      const noon = new Date(Date.parse(today+'T12:00:00Z')+index*dayMs);
      return {id:noon.toISOString().slice(0,10),weekday:relativeLabels[index] ?? dayLabel.format(noon),date:dateLabel.format(noon)};
    }),
  };
}
function coveredDates(event,calendar) {
  const start = calendar.dayKey.format(new Date(event.scheduledFor));
  const end = calendar.dayKey.format(Date.parse(event.scheduledUntil)-1);
  return calendar.days.filter(day=>start<=day.id &&
    (day.id<=end || event.status!=='scheduled' && day.id===calendar.today)).map(day=>day.id);
}
// A site region, "global", "unspecified", or a sub-region such as mainland China.
const knownRegion = region=>regionIds.includes(region) || Boolean(subRegionParent(region));
function matchingRegion(event,region) {
  return !knownRegion(region) || regionalEvent(event,region);
}
// A notice can name dozens of places; past eight its row counts the rest, and the whole list is inside the notice.
const placeLimit=8;
const manyPlaces=event=>!event.global && event.locations.length>placeLimit;
function scope(event) {
  if (manyPlaces(event)) return [...event.locations.slice(0,placeLimit-2),'+'+(event.locations.length-placeLimit+2)].join(' · ');
  return event.global ? t('worldwide') : event.locations.join(' · ') ||
    event.regions.map(region=>t(regions[region])).join(' · ') || t('noLocation');
}
function maintLink({day,region,event} = {}) {
  const params = new URLSearchParams();
  if (day) params.set('day',day);
  if (region) params.set('region',region);
  if (event) params.set('event',event);
  return viewHref('maint',params);
}
const longWindowMinutes=3*1440;
function durationMinutes(event) {
  return Math.round((Date.parse(event.scheduledUntil)-Date.parse(event.scheduledFor))/60000);
}
// 270 minutes reads as "4 hr 30 min", not "270 min"; whole days and hours stay short.
export function formatDuration(minutes,lang) {
  if (!Number.isFinite(minutes) || minutes<0) return '';
  const parts=[['day',Math.floor(minutes/1440)],['hour',Math.floor(minutes%1440/60)],['minute',minutes%60]].filter(([,value])=>value);
  const shown=parts.length ? parts.slice(0,parts[0][0]==='day'?2:parts.length) : [['minute',0]];
  return shown.map(([unit,value])=>new Intl.NumberFormat(lang,{style:'unit',unit,unitDisplay:'short'}).format(value)).join(' ');
}
function metaTime(event) {
  return formatTime(event.scheduledFor,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})+' · '+
    formatDuration(durationMinutes(event),document.documentElement.lang);
}
// Notices spanning more than three days would repeat in every day tile and hide the real windows.
function longWindow({event}) {
  return durationMinutes(event)>longWindowMinutes;
}
function longWindows(target,items,region) {
  const strip=$(target);
  strip.hidden=!items.length;
  if (!items.length) return;
  const links=items.map(({event})=>{
    const link=node('a',null,'maint-long-item');
    link.href=maintLink({region,event:event.id});
    link.dataset.vendor=event.provider;
    const title=node('span',event.title);
    title.lang='en';
    link.append(vendorMark(event),title,node('small',metaTime(event)));
    return link;
  });
  strip.replaceChildren(node('strong',t('maintLongWindows',{n:items.length}),'maint-long-title'),...links);
}
function eventStatus(event,now) {
  if (event.status==='window') return t('maintWindowOpen');
  if (event.status==='verifying') return t('maintVerifying');
  if (event.status==='in_progress') return t('maintInProgress');
  const mins = Math.ceil((Date.parse(event.scheduledFor)-now)/60000);
  if (mins<=0) return t('maintWaiting');
  const formatter = new Intl.RelativeTimeFormat(document.documentElement.lang,{numeric:'always'});
  // Under two days, hours read better than a rounded number of days.
  return mins<60 ? formatter.format(mins,'minute') : mins<2880 ? formatter.format(Math.ceil(mins/60),'hour') : formatter.format(Math.round(mins/1440),'day');
}
function vendorName(id) { return cloudName(id,document.documentElement.lang); }
function vendorMark(event) {
  const label=node('strong',vendorName(event.provider),'maint-vendor');
  label.dataset.vendor=event.provider;
  return label;
}

function calendarTile(day,events,selected,calendar,region) {
  const card = node('article',null,'reading maint-day');
  const dayLink = node('a',null,'maint-day-head');
  dayLink.href = maintLink({day:day.id,region});
  if (selected===day.id) dayLink.setAttribute('aria-current','page');
  if (day.id===calendar.today) card.dataset.today = '';
  dayLink.append(node('strong',day.weekday),node('small',day.date));
  card.append(dayLink);
  for (const {event} of events.slice(0,2)) {
    const link = node('a',null,'maint-calendar-item');
    link.href = maintLink({day:day.id,region,event:event.id});
    link.dataset.vendor=event.provider;
    const title = node('span',event.title);
    title.lang = 'en';
    link.append(vendorMark(event),title,node('small',metaTime(event)));
    card.append(link);
  }
  if (events.length>2) {
    const link = node('a',t('maintMore',{n:events.length-2}),'maint-more');
    link.href = maintLink({day:day.id,region});
    card.append(link);
  }
  return card;
}
function fullRow(event,now) {
  const item = node('article',null,'maint-row');
  item.id = 'maintenance-'+event.id;
  item.dataset.vendor=event.provider;
  item.tabIndex = -1;
  const content = node('div');
  const meta = node('div',null,'maint-meta');
  meta.append(vendorMark(event),node('span',event.status==='scheduled'?t('maintPlanned'):eventStatus(event,now),'maint-tag'),node('small',scope(event)));
  if (event.availability==='stale') meta.append(node('span',t('dataStale'),'maint-tag maint-stale'));
  const title = node('h3',event.title);
  title.lang = 'en';
  const time = node('p',metaTime(event));
  const official = node('a',t('aiOfficialLink'));
  official.href = event.url;
  official.target = '_blank';
  official.rel = 'noopener noreferrer';
  content.append(meta,title,time);
  const notice = [event.summary,manyPlaces(event) && event.locations.join(' · ')].filter(Boolean).map(text=>{
    const paragraph = node('p',text);
    paragraph.lang = 'en';
    return paragraph;
  });
  if (notice.length) {
    const details = node('details');
    details.append(node('summary',t('maintImpact')),...notice,official);
    content.append(details);
  } else content.append(official);
  item.append(content,node('small',eventStatus(event,now),'maint-relative'));
  return item;
}
function previews(target,events,region) {
  const rows = events.slice(0,3).map(event=>{
    const link = node('a',null,'incident-preview');
    link.href = maintLink({region,event:event.id});
    const title = node('strong',event.title);
    title.lang = 'en';
    link.append(node('small',vendorName(event.provider)+' · '+metaTime(event)),title);
    return link;
  });
  $(target).replaceChildren(...(rows.length ? rows : [node('p',t(emptyKey()))]));
}
function emptyKey() {
  if (!sources.size && request) return 'loading';
  return [...sources.values()].some(source=>source.availability==='fresh')?'maintEmpty':'maintUnavailable';
}
function sourceBadges() {
  const wrap=$('maintSource');
  if (!sources.size) {
    wrap.replaceChildren(node('span',t(request?'loading':'maintUnavailable')));
    return;
  }
  wrap.replaceChildren(...[...sources.values()].map(source=>{
    const key=source.availability==='stale'?'dataStale':source.availability!=='fresh'?'sourceUnavailable':
      source.partial?'maintSourcePartial':'updated';
    const label=node('span',vendorName(source.id)+' · '+t(key),'service-status '+(key==='updated'?'operational':'unknown'));
    label.dataset.source=source.availability;
    if (source.fetchedAt) label.title=formatTime(source.fetchedAt,{dateStyle:'medium',timeStyle:'short'});
    return label;
  }));
}
// What the page cannot show: the cloud providers whose maintenance this site does not read (worker/maintenance.mjs).
function coverage() {
  const missing=cloudIds.filter(id=>!sources.has(id)).map(vendorName);
  $('maintCoverage').textContent=sources.size && missing.length ?
    t('maintCoverage',{n:sources.size,total:cloudIds.length,list:joinNames(missing)}) : '';
}
function render() {
  const now = Date.now();
  const calendar = daysFrom(now);
  const {parts:[page,slug,part],params} = route();
  const region = page==='region'?(subRegionParent(part)===slug ? part : slug):params.get('region');
  const day = params.get('day');
  const selectedDay = calendar.days.some(entry=>entry.id===day)?day:null;
  const events=[...sources.values()].flatMap(source=>source.events.map(event=>({...event,availability:source.availability,provider:source.id})));
  // Every window still to come or under way; the ones that start after the calendar's seven days cover none of them.
  const upcoming=events.filter(event=>event.status==='in_progress' || event.status==='verifying' || Date.parse(event.scheduledUntil)>now)
    .sort((a,b)=>a.scheduledFor.localeCompare(b.scheduledFor))
    .map(event=>({event,days:coveredDates(event,calendar)}));
  const planned=upcoming.filter(({event})=>event.status==='scheduled' && Date.parse(event.scheduledFor)>now);
  const matching = upcoming.filter(({event})=>matchingRegion(event,region));
  $('regionMaintenance').hidden = page!=='region' || !knownRegion(region);
  $('regionMaintLink').href = maintLink({region});
  previews('cloudMaintList',planned.filter(({event})=>matchingRegion(event,region)).map(entry=>entry.event),region);
  if (!$('regionMaintenance').hidden) {
    const windows=matching.filter(({event})=>event.status==='window');
    previews('regionMaintList',[...planned.filter(({event})=>matchingRegion(event,region)),...windows].map(entry=>entry.event),region);
  }
  if (page !== 'maint') return;
  sourceBadges();
  coverage();
  const soon=matching.filter(item=>item.days.length);
  const later=selectedDay?[]:matching.filter(item=>!item.days.length);
  const calendarGrid=$('maintCalendar');
  const calendarFocus=calendarGrid.contains(document.activeElement)?document.activeElement.getAttribute('href'):null;
  longWindows('maintLongWindows',soon.filter(longWindow),region);
  calendarGrid.replaceChildren(...calendar.days.map(entry=>calendarTile(
    entry,soon.filter(item=>!longWindow(item) && item.days.includes(entry.id)),selectedDay,calendar,region)));
  if (calendarFocus) [...calendarGrid.querySelectorAll('a')].find(link=>link.getAttribute('href')===calendarFocus)?.focus({preventScroll:true});
  const selected = calendar.days.find(entry=>entry.id===selectedDay);
  const filters = [subRegionParent(region)?regionName(region,document.documentElement.lang):Object.hasOwn(regions,region)?t(regions[region]):'',selected?.date].filter(Boolean);
  $('maintListTitle').textContent = [t('maintAll'),...filters].join(' · ');
  $('maintSort').hidden = Boolean(filters.length);
  $('maintClearDay').hidden = !filters.length;
  $('maintClearDay').href = viewHref('maint');
  const visible = soon.filter(item=>!selectedDay || item.days.includes(selectedDay));
  const opened = new Set([...document.querySelectorAll('.maint-row:has(details[open])')].map(item=>item.id));
  const focusedElement=document.activeElement;
  const focused=focusedElement.closest('.maint-row')?.id;
  const focusTarget=focusedElement.matches('summary, a') ? focusedElement.localName : null;
  const rowsOf = entries=>entries.map(({event})=>{
    const row = fullRow(event,now);
    const details = row.querySelector('details');
    if (details && opened.has(row.id)) details.open = true;
    return row;
  });
  const empty = later.length ? 'maintNoneSoon' : emptyKey();
  $('maintList').replaceChildren(...(visible.length ? rowsOf(visible) : [node('p',t(empty),'maint-empty')]));
  const laterBox = $('maintLater');
  laterBox.hidden = !later.length;
  $('maintLaterTitle').textContent = t('maintLater',{n:later.length});
  $('maintLaterList').replaceChildren(...rowsOf(later));
  // With nothing sooner the later windows are the answer, so they start open; after that the visitor decides.
  const view = [region,selectedDay].join();
  if (sources.size && laterBox.dataset.view!==view) {
    laterBox.dataset.view = view;
    laterBox.open = !soon.length;
  }
  if (focused) {
    const row=$(focused);
    (focusTarget?row?.querySelector(focusTarget):row)?.focus({preventScroll:true});
  }
}
function updateRoute() {
  const {parts:[page],params} = route();
  const event=params.get('event');
  focusRequested=page==='maint' && /^[a-z0-9-]{6,56}$/i.test(event || '') ? event : null;
  render();
  focusEvent();
  void refresh();
}
function focusEvent() {
  if (!focusRequested) return;
  const row=$('maintenance-'+focusRequested);
  if (!row) return;
  focusRequested=null;
  const later=row.closest('#maintLater');
  if (later) later.open=true;
  const details=row.querySelector('details');
  if (details) details.open=true;
  row.focus({preventScroll:true});
  row.scrollIntoView({block:'nearest'});
}
async function refresh() {
  if (!navigator.onLine || !['cloud','region','maint'].includes(route().parts[0]) || request || Date.now()-lastRequest<55000) return;
  const controller=new AbortController();
  request=controller;
  lastRequest=Date.now();
  if (!sources.size) render();
  try {
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(20000)]);
    const response=await fetch('/api/maintenance',{signal});
    if (!response.ok) throw Error('Unavailable');
    const data=await response.json();
    if (!Array.isArray(data.sources) || !data.sources.length) throw Error('Invalid response');
    if (request!==controller || !navigator.onLine) return;
    sources=new Map(data.sources.filter(source=>cloudIds.includes(source.id) && Array.isArray(source.events))
      .map(source=>[source.id,source]));
  } catch {
    if (request===controller) retainSources();
  } finally {
    if (request===controller) {
      request=null;
      render();
      if (route().parts[0]==='maint') focusEvent();
    }
  }
}
function retainSources() {
  sources=new Map([...sources].map(([id,source])=>[id,{...source,availability:source.fetchedAt?'stale':'unavailable'}]));
}
const subscribeDialog = $('maintenanceSubscribe');
const calendarAddress = $('maintenanceCalendarUrl');
const calendarCopyStatus = $('maintenanceCopyStatus');

$('openMaintenanceSubscribe').addEventListener('click',()=>{
  const region=route().params.get('region');
  const url=new URL('/maintenance.ics',location.origin);
  if (knownRegion(region)) url.searchParams.set('region',region);
  calendarAddress.value=url.href;
  $('downloadMaintenanceCalendar').href=url.href;
  calendarCopyStatus.textContent='';
  subscribeDialog.showModal();
});
$('copyMaintenanceCalendar').addEventListener('click',async ()=>{
  try {
    await navigator.clipboard.writeText(calendarAddress.value);
    calendarCopyStatus.textContent=t('shareCopied');
  } catch {
    calendarAddress.focus();
    calendarAddress.select();
    calendarCopyStatus.textContent=t('shareCopyManually');
  }
});
$('maintenanceWatch').addEventListener('click',()=>subscribeDialog.close());
onRoute(()=>{
  if (subscribeDialog.open) subscribeDialog.close();
  updateRoute();
});
document.addEventListener('isup-settings',render);
window.addEventListener('offline',()=>{
  request?.abort();
  request=null;
  retainSources();
  render();
});
window.addEventListener('online',()=>{lastRequest=0;void refresh();});
document.addEventListener('visibilitychange',()=>{if (!document.hidden) void refresh();});
setInterval(()=>{if(!document.hidden) void refresh();},60000);
updateRoute();
