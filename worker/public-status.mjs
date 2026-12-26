import {baseLanguage,cloudName,defaultLanguage,regionName} from '../public/registry.js';
import {message} from './messages.mjs';
import {eventMatches,feedFilterLimit,feedTokenLimit,targetForToken,vendors,watchBadgeStyles,watchState} from '../public/watch-targets.js';
import {toneOf} from '../public/status-tone.js';
import {matchesServiceIncident,serviceProfiles} from '../public/service-profiles.js';

const clean = value=>String(value ?? '').replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,'');
const escapeXML = value=>clean(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[char]);
const responseHeaders={'Cache-Control':'public, max-age=60','X-Content-Type-Options':'nosniff'};
const label = (target,lang)=>target.type==='r' ? regionName(target.id,lang) : target.type==='v' ? cloudName(target.id,lang) : target.name;
const cloudIds = targets=>new Set(targets.flatMap(target=>target.type==='r' ? Object.keys(vendors) : target.ai ? [] : [target.provider || target.id]));

// Commas in source incident IDs are encoded inside the individual token.
const feedTarget=token=>{
  try { return targetForToken(decodeURIComponent(token)); } catch { return null; }
};
// The one URL for a subscription: its valid tokens, each once and in a fixed order, and nothing else; null when a
// token is unknown or there are too many. The response is cached under it.
export function feedUrl(url) {
  const filter=url.searchParams.get('w');
  const canonical=new URL('/feed.xml',url.origin);
  if (!filter) return canonical;
  if (filter.length>feedFilterLimit) return null;
  const tokens=[...new Set(filter.split(','))].sort();
  if (tokens.length>feedTokenLimit || !tokens.every(feedTarget)) return null;
  canonical.searchParams.set('w',tokens.join(','));
  return canonical;
}
// The one URL for a badge: a known target, style and language, defaults left out; null when there is no such badge.
export function badgeUrl(url) {
  const match=url.pathname.match(/^\/badge\/([vrsai])\/([^/]+)\.svg$/);
  let id;
  try { id=decodeURIComponent(match[2]); } catch { return null; }
  const style=url.searchParams.get('style') || 'flat';
  if (!targetForToken(match[1]+'-'+id) || !watchBadgeStyles.has(style)) return null;
  const canonical=new URL('/badge/'+match[1]+'/'+encodeURIComponent(id)+'.svg',url.origin);
  const lang=baseLanguage(url.searchParams.get('lang')) || defaultLanguage;
  if (style!=='flat') canonical.searchParams.set('style',style);
  if (lang!==defaultLanguage) canonical.searchParams.set('lang',lang);
  return canonical;
}

export async function statusFeed(url,cloud,aiIncidents) {
  if (!feedUrl(url)) return new Response('Invalid subscription',{status:400});
  const filter=url.searchParams.get('w');
  const targets=filter?filter.split(',').map(feedTarget):[];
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
    if (event.ai) return new URL(event.url,url.origin).href;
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
  // Without a filter the feed is every cloud provider; AI services are in it only when subscribed to.
  const description=(filter?'Official incidents of the subscribed providers, regions and services.':'Official cloud incidents.')+
    (sources.some(source=>source.availability!=='fresh')?' Some sources are stale or unavailable.':'');
  const xml='<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>'+
    '<title>isup.today · Official incidents</title><link>'+escapeXML(site.href)+'</link><description>'+description+
    '</description><atom:link href="'+escapeXML(url.href)+'" rel="self" type="application/rss+xml"/><ttl>1</ttl>'+items.join('')+'</channel></rss>';
  return new Response(xml,{headers:{...responseHeaders,'Content-Type':'application/rss+xml; charset=utf-8'}});
}

// Each tone's colour (public/status-tone.js, the table the pages use); the words are the interface's watchState_<code>
// strings, in the badge's language.
const colors = {operational:'#10604a', degraded:'#ac303a', minor:'#7b5200', 'long-running':'#7b5200', maintenance:'#0b56ab', unknown:'#41495c'};

// A README is read anywhere, so its times are in UTC; the date is left out on the day itself.
function badgeTime(time,lang) {
  const today=new Date(time).toISOString().slice(0,10)===new Date().toISOString().slice(0,10);
  return new Intl.DateTimeFormat(lang,{...(today?{}:{month:'short',day:'numeric'}),hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'UTC'})
    .format(new Date(time))+' UTC';
}

export async function statusBadge(url,cloud,ai) {
  const match=url.pathname.match(/^\/badge\/([vrsai])\/([^/]+)\.svg$/);
  let target;
  try { if (match) target=targetForToken(match[1]+'-'+decodeURIComponent(match[2])); } catch {}
  const style=url.searchParams.get('style') || 'flat';
  if (!target || !watchBadgeStyles.has(style)) return new Response('Badge not found',{status:404});
  const [cloudSources,aiSources]=await Promise.all([
    Promise.all([...cloudIds([target])].map(cloud)),target.ai?[await ai(target.ai)]:[],
  ]);
  const lang=baseLanguage(url.searchParams.get('lang')) || defaultLanguage;
  const {code,count,asOf}=watchState(target,cloudSources,aiSources);
  const actual=target.type==='i'?cloudSources[0]?.incidents.find(event=>event.id===target.id)?.title:label(target,lang);
  const name=Array.from(actual || message(lang,'watchTypeIncident')).slice(0,35).join('');
  const color=colors[toneOf(code,Boolean(asOf))];
  const value=message(lang,'watchState_'+code,{n:count})+(asOf?' · '+message(lang,'statusAsOf',{time:badgeTime(asOf,lang)}):'');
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
