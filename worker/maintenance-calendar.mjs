import {regionalEvent,regionIds} from '../public/region-history.js';
import {subRegionIds} from '../public/registry.js';

const day=86400000;
const encoder=new TextEncoder();
const providerNames={cloudflare:'Cloudflare',alibaba:'Alibaba Cloud'};
const headers={'Cache-Control':'public, max-age=60','X-Content-Type-Options':'nosniff','Content-Type':'text/calendar; charset=utf-8'};
const errorHeaders={'Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8'};

function quoted(value) {
  return String(value || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'')
    .replace(/\\/g,'\\\\').replace(/\r\n?|\n/g,'\\n').replace(/[;,]/g,char=>'\\'+char);
}
function calendarTime(value) {
  return new Date(value).toISOString().replace(/[-:]|\.\d{3}/g,'');
}
function fold(line) {
  if (encoder.encode(line).length<=75) return line;
  const parts=[];
  let current='', bytes=0;
  for (const char of line) {
    const size=encoder.encode(char).length;
    if (bytes+size>75) {
      parts.push(current);
      current=' ';
      bytes=1;
    }
    current+=char;
    bytes+=size;
  }
  return [...parts,current].join('\r\n');
}

export function calendarRegion(searchParams) {
  const values=searchParams.getAll('region');
  if (values.length>1 || values[0] && !regionIds.includes(values[0]) && !subRegionIds.includes(values[0])) return null;
  return values[0] || '';
}

function calendarEntries(sources,region,now) {
  return sources.flatMap(source=>{
    const provider=Object.hasOwn(providerNames,source.id)?providerNames[source.id]:null;
    if (!provider || source.availability==='unavailable' || !Array.isArray(source.events)) return [];
    return source.events.flatMap(event=>{
      const start=Date.parse(event.scheduledFor);
      const end=Date.parse(event.scheduledUntil);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end<=start || end<=now || start>=now+7*day ||
          region && !regionalEvent(event,region) || !/^[a-z0-9-]{6,56}$/i.test(event.id || '')) return [];
      let url;
      try {
        const parsed=new URL(event.url);
        if (parsed.protocol==='https:' && !parsed.username && !parsed.password) url=parsed.href;
      } catch { /* Keep the schedule if its official URL is unavailable. */ }
      const modified=Date.parse(event.updatedAt);
      const checked=Date.parse(source.fetchedAt);
      return [{...event,provider,uid:source.id+'-'+event.id+'@isup.today',start,end,url,
        stamp:Number.isFinite(modified)?modified:Number.isFinite(checked)?checked:now,
        snapshot:source.availability==='stale'}];
    });
  }).sort((a,b)=>a.start-b.start || a.uid.localeCompare(b.uid));
}
function eventLines(event) {
  const descriptions=[
    event.snapshot?'Source snapshot may be out of date.':'',
    event.status==='window'?'Within the published window. Execution timing may be confirmed separately.':'',
    event.summary,
  ].filter(Boolean);
  return [
    'BEGIN:VEVENT',
    'UID:'+event.uid,
    'DTSTAMP:'+calendarTime(event.stamp),
    'DTSTART:'+calendarTime(event.start),
    'DTEND:'+calendarTime(event.end),
    'SUMMARY:'+quoted(event.provider+' · '+event.title),
    ...(event.locations.length?['LOCATION:'+quoted(event.locations.join(' · '))]:[]),
    ...(descriptions.length?['DESCRIPTION:'+quoted(descriptions.join('\n'))]:[]),
    ...(event.url?['URL:'+event.url]:[]),
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
  ];
}
export function maintenanceCalendar(request,sources,region,now=Date.now()) {
  if (region===null) return new Response('Invalid region',{status:400,headers:errorHeaders});
  if (!sources.some(source=>source.availability==='fresh' || source.availability==='stale')) {
    return new Response('Maintenance sources temporarily unavailable',{status:503,headers:{...errorHeaders,'Retry-After':'60'}});
  }
  const rows=calendarEntries(sources,region,now);
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//isup.today//Maintenance Calendar//EN','CALSCALE:GREGORIAN',
    'X-WR-CALNAME:isup.today maintenance'+(region?' · '+region:''),
    ...rows.flatMap(eventLines),'END:VCALENDAR'];
  const name='isup-maintenance'+(region?'-'+region:'')+'.ics';
  return new Response(request.method==='HEAD'?null:lines.map(fold).join('\r\n')+'\r\n',
    {headers:{...headers,'Content-Disposition':'inline; filename="'+name+'"'}});
}
