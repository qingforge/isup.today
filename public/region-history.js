import {siteRegionIds,subRegionParent} from './registry.js';
import {areas,titlePlaces} from './region-classification.js';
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
export function regionalMetrics(events,coverage,days,now) {
  const start=days[0].start;
  const complete=Number.isFinite(coverage?.coverageStart) && coverage.coverageStart<=start && now-coverage.sampledAt<maxGap;
  const intervals=[];
  const recovered=[];
  const daily=days.map(({start})=>coverage?.coverageStart<=start && now-coverage.sampledAt<maxGap?'observed':'unknown');
  let ambiguous=false, count=0;
  for (const event of events) {
    const from=timestamp(event.startedAt);
    const previous=event.lastKnownEnd;
    const to=event.active?now:timestamp(event.endedAt);
    const observed=Number.isFinite(from) && (Number.isFinite(to) || Number.isFinite(previous)) && (to || previous)>=from;
    const latest=Number.isFinite(to)?to:previous;
    const recent=observed?latest>start && from<now:
      event.active || [timestamp(event.updatedAt),from,latest].some(value=>value>=start && value<=now);
    if (!recent) continue;
    count++;
    const isIncident=event.kind==='incident';
    if (isIncident && (!observed || !Number.isFinite(to) || event.dateOnly)) ambiguous=true;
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
  return {count,daily,availability:complete && !ambiguous && now>start?100*(1-lost/(now-start)):null,
    recovery:recovered.length?recovered.reduce((sum,value)=>sum+value,0)/recovered.length:null,recovered:recovered.length};
}
