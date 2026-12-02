import {calendarDays} from './region-history.js';
import {cloudProviders,providerColor} from './registry.js';
import {formatTime,t,timeZonePreference} from './shell.js';

export const vendorColors=Object.fromEntries(cloudProviders.map(provider=>[provider.id,providerColor(provider.id)]));
// Stacking order: providers with their own series slot, in slot order, then one shared "other" segment.
const seriesOf=id=>cloudProviders.find(provider=>provider.id===id)?.series;
export const regionColors={na:'#65a5ff',sa:'#2bc899',eu:'#a986f4',mea:'#f6c838',asia:'#ed75b8',oc:'#16c5dc',global:'#a4afbd',unspecified:'#718097'};

export function eventTime(event) {
  return Date.parse(event.updatedAt || event.startedAt);
}

export function trendData(entries,days) {
  const buckets=days.map(day=>({...day,counts:new Map(),total:0}));
  for (const {provider,event} of entries) {
    const time=eventTime(event);
    const day=buckets.find(day=>time>=day.start && time<day.end);
    if (!day) continue;
    day.counts.set(provider.id,(day.counts.get(provider.id) || 0)+1);
    day.total++;
  }
  return buckets;
}

export function renderIncidentTrend(chart,caption,entries,providers) {
  const days=trendData(entries,calendarDays(Date.now(),timeZonePreference()==='UTC'));
  const max=Math.max(1,...days.map(day=>day.total));
  const count=days.reduce((sum,day)=>sum+day.total,0);
  const ordered=providers.map(provider=>provider.id);
  const own=ordered.filter(seriesOf).sort((a,b)=>seriesOf(a)-seriesOf(b));
  const others=ordered.filter(id=>!seriesOf(id));
  const elements=days.map(day=>{
    const column=document.createElement('span');
    column.className='trend-column';
    const summary=ordered.flatMap(id=>day.counts.has(id)?[providers.find(item=>item.id===id).name+' '+day.counts.get(id)]:[]);
    const date=formatTime(day.start,{month:'short',day:'numeric'});
    column.title=[date,t('eventCount',{n:day.total}),...summary].join(' · ');
    column.setAttribute('role','img');
    column.setAttribute('aria-label',column.title);
    column.dataset.count=day.total;
    const segments=[...own.map(id=>[id,day.counts.get(id) || 0,vendorColors[id]]),
      ['other',others.reduce((sum,id)=>sum+(day.counts.get(id) || 0),0),'var(--series-other)']];
    for (const [id,count,color] of segments) {
      if (!count) continue;
      const segment=document.createElement('span');
      segment.dataset.vendor=id;
      segment.style.backgroundColor=color;
      segment.style.height=(count/max*100)+'%';
      segment.setAttribute('aria-hidden','true');
      column.append(segment);
    }
    return column;
  });
  chart.replaceChildren(...elements);
  caption.textContent=t('eventCount',{n:count})+' · '+t('incidentTrendDay');
}
