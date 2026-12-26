import {siteRegionIds,subRegionParent} from './registry.js';
import {areas,titlePlaces} from './region-classification.js';
import {chronicDays} from './incident-tiers.js';
const maxGap=45*60000;
export const regionIds=[...siteRegionIds,'global','unspecified'];
// An event's sub-regions. Events archived before sub-regions existed carry none, so they come from its locations.
export const eventSubregions=event=>event.subregions ?? areas(event.locations || []).subregions;
// An archived event as this site reads it today. Cloudflare names the place of many incidents only in the title; events
// archived before titles were read this way have no region although their title names one.
export function placedEvent(event) {
  const places=event.provider==='cloudflare' && event.unspecified && !event.regions.length ? titlePlaces(event.title) : null;
  return places ? {...event,...areas(places),locationSource:'title'} : event;
}
// Whether an event concerns a site region, a sub-region (public/registry.js subRegions), "global" or "unspecified".
// Global events concern every region and sub-region.
export function regionalEvent(event,id) {
  if (subRegionParent(id)) return Boolean(event.global) || eventSubregions(event).includes(id);
  if (id==='global') return event.global;
  if (id==='unspecified') return event.unspecified && !event.global && !event.regions.length;
  return event.global || event.regions.includes(id);
}

export function calendarDays(now,utc=false) {
  const midnight=new Date(now);
  if (utc) midnight.setUTCHours(0,0,0,0);
  else midnight.setHours(0,0,0,0);
  function boundary(offset) {
    const date=new Date(midnight);
    if (utc) date.setUTCDate(date.getUTCDate()+offset);
    else date.setDate(date.getDate()+offset);
    return date.getTime();
  }
  return Array.from({length:30},(_,index)=>({start:boundary(index-29),end:index===29?now:boundary(index-28)}));
}

const timestamp=value=>Date.parse(value);
// How long an event lasted, as far as this site knows: one that was never seen to end lasted until it was last listed.
function extent(event,now) {
  const from=timestamp(event.startedAt);
  const to=event.active?now:timestamp(event.endedAt);
  const latest=Number.isFinite(to)?to:event.lastKnownEnd ?? (event.archivedActive?event.archivedSeenAt:undefined);
  return {from,to,latest,known:Number.isFinite(from) && Number.isFinite(latest) && latest>=from};
}
// "In the last N days" means the same on every page: the event was open at some time since `start`. One without a known
// start and end counts by the dates it has.
export function openSince(event,start,now) {
  const {from,latest,known}=extent(event,now);
  if (known) return latest>start && from<now;
  return !(from>now) && (event.active || [timestamp(event.updatedAt),from,latest].some(value=>value>=start && value<=now));
}

// One provider's figures over the daily window. `availability` is null until the archive covers the window (`readyOn`:
// noon of the first day it will), and where the reports cannot support an estimate (`estimable`): an incident without a
// known start and end, or one that lasted for weeks, which says that something was affected, not that all was down.
export function regionalMetrics(events,coverage,days,now) {
  const start=days[0].start;
  const kept=Number.isFinite(coverage?.coverageStart) && now-coverage.sampledAt<maxGap;
  const wait=kept?days.findIndex(day=>day.start>=coverage.coverageStart):-1;
  const complete=wait===0;
  const readyOn=kept && !complete?days.at(-1).start+((wait<0?days.length:wait)+.5)*86400000:null;
  const intervals=[];
  const recovered=[];
  const daily=days.map(({start})=>coverage?.coverageStart<=start && now-coverage.sampledAt<maxGap?'observed':'unknown');
  let estimable=true, count=0;
  for (const event of events) {
    if (!openSince(event,start,now)) continue;
    const {from,to,latest,known:observed}=extent(event,now);
    count++;
    const isIncident=event.kind==='incident';
    if (isIncident && (!observed || !Number.isFinite(to) || event.dateOnly || latest-from>chronicDays*86400000)) estimable=false;
    for (const [index,range] of days.entries()) {
      const instant=timestamp(event.updatedAt);
      const visible=observed?from<range.end && latest>range.start:instant>=range.start && instant<range.end;
      if (visible && (isIncident || daily[index]!=='incident')) daily[index]=isIncident?'incident':'maintenance';
    }
    if (isIncident && observed && Number.isFinite(to) && !event.dateOnly) {
      intervals.push([Math.max(start,from),Math.min(now,to)]);
      if (!event.active && to>=from) recovered.push(to-from);
    }
  }
  let lost=0;
  let coveredUntil=start;
  for (const [begin,end] of intervals.sort((a,b)=>a[0]-b[0])) {
    lost+=Math.max(0,end-Math.max(begin,coveredUntil));
    coveredUntil=Math.max(end,coveredUntil);
  }
  return {count,daily,covered:complete,estimable,readyOn,availability:complete && estimable && now>start?100*(1-lost/(now-start)):null,
    recovery:recovered.length?recovered.reduce((sum,value)=>sum+value,0)/recovered.length:null,recovered:recovered.length};
}
