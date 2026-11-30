import {cloudProviders} from '../public/registry.js';
import {eventMatches,feedFilterLimit,feedTokenLimit,targetForToken,vendors,watchBadgeStyles,watchRegions,watchState} from '../public/watch-targets.js';
import {matchesServiceIncident,serviceProfiles} from '../public/service-profiles.js';

const clean = value=>String(value ?? '').replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,'');
const escapeXML = value=>clean(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[char]);
const responseHeaders={'Cache-Control':'public, max-age=60','X-Content-Type-Options':'nosniff'};
const vendorNamesZh=Object.fromEntries(cloudProviders.filter(provider=>provider.names?.zh).map(provider=>[provider.id,provider.names.zh]));
const label = (target,zh)=>target.type==='r'?watchRegions[target.id][zh?2:1]:
  zh && target.type==='v' && vendorNamesZh[target.id] || target.name;
const cloudIds = targets=>new Set(targets.flatMap(target=>target.type==='r' ? Object.keys(vendors) : target.ai ? [] : [target.provider || target.id]));

export async function statusFeed(url,cloud,aiIncidents) {
  const filter=url.searchParams.get('w');
  if (filter!==null && filter.length>feedFilterLimit) return new Response('Invalid subscription',{status:400});
  const tokens=filter?filter.split(','):[];
  // Commas in source incident IDs are encoded inside the individual token.
  const targets=tokens.map(token=>{
    try { return targetForToken(decodeURIComponent(token)); } catch { return null; }
  });
  if (targets.length>feedTokenLimit || targets.some(target=>!target)) return new Response('Invalid subscription',{status:400});
  const ids=filter?cloudIds(targets):Object.keys(vendors);
  const aiIds=new Set(targets.map(target=>target.ai).filter(Boolean));
  const [cloudSources,aiSources]=await Promise.all([
    Promise.all([...ids].map(cloud)),Promise.all([...aiIds].map(aiIncidents)),
  ]);
  const sources=[...cloudSources,...aiSources];
  if (sources.every(source=>source.availability==='unavailable')) {
    return new Response('Official sources temporarily unavailable',{status:503,headers:{'Retry-After':'60','Cache-Control':'no-store'}});
  }
  const visible = new Map();
  for (const source of sources) for (const event of source.incidents || []) {
    if (!filter || targets.some(target=>target.ai ?
      target.ai===event.ai && (target.type!=='s' || matchesServiceIncident(serviceProfiles[target.id],event)) : eventMatches(target,event))) {
      const previous=visible.get(event.id);
      const stale=source.availability==='stale';
      if (!previous || (stale===previous.stale ? previous.ai && !event.ai : !stale)) {
        visible.set(event.id,{...event,stale});
      }
    }
  }
  const events=[...visible.values()].filter(event=>Number.isFinite(Date.parse(event.updatedAt)))
    .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,60);
  const site=new URL('/',url.origin);
  const linkForEvent = event=>{
    if (event.ai) return event.url;
    const params=new URLSearchParams({vendor:event.provider,event:event.id});
    return new URL('/status/incidents?'+params,url.origin).href;
  };
  const items=events.map(event=>{
    const date=new Date(event.updatedAt).toUTCString();
    const category=event.kind==='maintenance'?'Maintenance':event.active?'Ongoing':event.dateOnly?'Public incident report':'Resolved';
    const detail=[event.stale?'Cached official data.':'',event.summary,event.url].filter(Boolean).join('\n\n');
    return '<item><title>'+escapeXML(event.title)+'</title><link>'+escapeXML(linkForEvent(event))+
      '</link><guid isPermaLink="false">'+escapeXML(event.id+'@'+event.updatedAt)+'</guid><pubDate>'+date+
      '</pubDate><category>'+category+'</category><description>'+escapeXML(escapeXML(detail))+'</description></item>';
  });
  const description=sources.some(source=>source.availability!=='fresh')?'Official cloud and AI incidents. Some sources are stale or unavailable.':'Official cloud and AI incidents.';
  const xml='<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>'+
    '<title>isup.today · Official incidents</title><link>'+escapeXML(site.href)+'</link><description>'+description+
    '</description><atom:link href="'+escapeXML(url.href)+'" rel="self" type="application/rss+xml"/><ttl>1</ttl>'+items.join('')+'</channel></rss>';
  return new Response(xml,{headers:{...responseHeaders,'Content-Type':'application/rss+xml; charset=utf-8'}});
}

const details = {
  normal:['Normal','正常','#10604a'], noReports:['No incidents reported','无公开事件','#10604a'],
  resolved:['Resolved','已恢复','#10604a'], active:['{n} ongoing','{n} 起进行中','#ac303a'],
  minor:['Degraded','轻微故障','#7b5200'], major:['Disruption','服务中断','#ac303a'], critical:['Major outage','严重故障','#ac303a'],
  reported:['Incident reported','有故障通报','#7b5200'],
  maintenance:['Maintenance','维护中','#705300'], stale:['Stale source','来源过期','#705300'],
  incomplete:['Partial coverage','覆盖不完整','#41495c'], unavailable:['Unavailable','来源不可用','#41495c'],
  unreachable:['Unreachable (probe)','探测不可达','#ac303a'],
};

export async function statusBadge(url,cloud,ai) {
  const match=url.pathname.match(/^\/badge\/([vrsai])\/([^/]+)\.svg$/);
  let target;
  try { if (match) target=targetForToken(match[1]+'-'+decodeURIComponent(match[2])); } catch {}
  const style=url.searchParams.get('style') || 'flat';
  if (!target || !watchBadgeStyles.has(style)) return new Response('Badge not found',{status:404});
  const [cloudSources,aiSources]=await Promise.all([
    Promise.all([...cloudIds([target])].map(cloud)),target.ai?[await ai(target.ai)]:[],
  ]);
  const zh=url.searchParams.get('lang')==='zh';
  const {code,count}=watchState(target,cloudSources,aiSources);
  const actual=target.type==='i'?cloudSources[0]?.incidents.find(event=>event.id===target.id)?.title:label(target,zh);
  const name=Array.from(actual || (zh?'事件':'Incident')).slice(0,35).join('');
  const [english,chinese,color]=details[code];
  const value=(zh?chinese:english).replace('{n}',count);
  const measure=text=>Array.from(text).reduce((length,char)=>length+(char.codePointAt(0)>255?12:7),0)+16;
  const left=measure(name), right=measure(value)+(style==='dot'?10:0), width=left+right, radius=style==='flat'?2:11;
  const dot=style==='dot'?'<circle cx="'+(left+10)+'" cy="11" r="3" fill="'+color+'"/>':'';
  const title=escapeXML(name+' · '+value);
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="22" viewBox="0 0 '+width+
    ' 22" role="img" aria-label="'+title+'"><title>'+title+'</title><defs><clipPath id="shape"><rect width="'+width+
    '" height="22" rx="'+radius+'"/></clipPath></defs><g clip-path="url(#shape)"><rect width="'+left+
    '" height="22" fill="#303743"/><rect x="'+left+'" width="'+right+'" height="22" fill="'+(style==='dot'?'#f3f5f8':color)+
    '"/>'+dot+'</g><g fill="#fff" font-family="Arial, sans-serif" font-size="11" font-weight="600" text-anchor="middle"><text x="'+
    left/2+'" y="15">'+escapeXML(name)+'</text><text x="'+(left+right/2+(style==='dot'?5:0))+'" y="15" fill="'+
    (style==='dot'?'#172034':'#fff')+'">'+escapeXML(value)+'</text></g></svg>';
  return new Response(svg,{headers:{...responseHeaders,'Content-Type':'image/svg+xml; charset=utf-8','Content-Security-Policy':"default-src 'none'"}});
}
