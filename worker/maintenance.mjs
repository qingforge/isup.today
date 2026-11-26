import {areas} from './regions.mjs';

const base = 'https://www.cloudflarestatus.com/api/v2/scheduled-maintenances/';
const target = 'https://www.cloudflarestatus.com/';
const states = new Set(['scheduled','in_progress','verifying']);
const clean = value => typeof value === 'string' ? value.trim().slice(0,1400) : '';

async function feed(fetcher, scope) {
  const response = await fetcher(base+scope+'.json',{
    headers:{Accept:'application/json','User-Agent':'isup.today/1.0 (+https://isup.today/about)'},
    redirect:'manual',signal:AbortSignal.timeout(9000),
  });
  if (!response.ok) throw Error('HTTP '+response.status);
  const payload = await response.json();
  if (!Array.isArray(payload?.scheduled_maintenances)) throw Error('Expected scheduled_maintenances');
  return payload.scheduled_maintenances;
}

function normalize(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const {id,status,scheduled_for:start,scheduled_until:end}=entry;
  const title=clean(entry.name);
  if (!/^[a-z0-9]{6,40}$/i.test(id || '') || !states.has(status) || !title ||
      !Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end)) || Date.parse(end)<=Date.parse(start)) return null;
  const updates = Array.isArray(entry.incident_updates) ? entry.incident_updates : [];
  const affected = updates.find(item=>Array.isArray(item?.affected_components) && item.affected_components.length)?.affected_components || [];
  const locations = affected.map(item=>clean(item?.name)).filter(Boolean);
  const components = Array.isArray(entry.components) ? entry.components : [];
  const descriptions = locations.length ? locations : components.map(item=>clean(item?.name));
  return {
    id,title,status,scheduledFor:new Date(start).toISOString(),scheduledUntil:new Date(end).toISOString(),
    updatedAt:Number.isFinite(Date.parse(entry.updated_at))?new Date(entry.updated_at).toISOString():null,
    ...areas(descriptions),url:target+'incidents/'+id,
    summary:clean(updates.find(item=>item?.status==='scheduled' && clean(item.body).length>100)?.body || updates[0]?.body),
  };
}
export async function cloudflareMaintenance(fetcher) {
  const results=await Promise.allSettled([feed(fetcher,'upcoming'),feed(fetcher,'active')]);
  const received=results.filter(result=>result.status==='fulfilled');
  if (!received.length) throw Error('Cloudflare maintenance feeds unavailable');
  const rows = new Map();
  for (const entry of received.flatMap(result=>result.value)) {
    const item = normalize(entry);
    if (item) rows.set(item.id,item);
  }
  return {events:[...rows.values()].sort((a,b)=>a.scheduledFor.localeCompare(b.scheduledFor)),partial:received.length<results.length};
}

const alibabaFeed='https://file-intl.alicdn.com/stmt/2/alibabacloud/notice/feed/1.0/en/rss';
const alibabaOrigin='https://www.alibabacloud.com';
const windowPattern=/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?)\s*[~–—-]\s*(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?)\s*\(\s*(?:UTC|GMT)(?:\s*([+-])(\d{1,2})(?::?(\d{2}))?)?\s*\)\s*(.*)$/i;

function decodeEntities(input) {
  return input.replace(/&(nbsp|amp|lt|gt|quot|apos|#39|#x27);/gi,(_,entity)=>
    ({nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",'#39':"'",'#x27':"'"})[entity.toLowerCase()]);
}
function rssValue(item,field) {
  const raw=new RegExp('<'+field+'(?:\\s[^>]*)?>([\\s\\S]*?)<\\/'+field+'>','i').exec(item)?.[1]?.trim() || '';
  return raw.startsWith('<![CDATA[') && raw.endsWith(']]>') ? raw.slice(9,-3) : decodeEntities(raw);
}
function prose(input) {
  return decodeEntities(input.replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim();
}
function noticeHeading(html,label) {
  const headings=[...html.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi)];
  const index=headings.findIndex(match=>label.test(prose(match[1])));
  if (index<0) return '';
  const heading=headings[index];
  return html.slice(heading.index+heading[0].length,headings[index+1]?.index);
}
function parseNoticeWindow(value) {
  const match=windowPattern.exec(value);
  if (!match) return null;
  const [,begin,beginTime,end,endTime,sign='+',hours='00',minutes='00',scope]=match;
  if (Number(hours)>14 || Number(minutes)>59 || Number(hours)===14 && Number(minutes)>0) return null;
  const offset=sign+hours.padStart(2,'0')+':'+minutes;
  function timestamp(day,time) {
    const value=Date.parse(day+'T'+time+offset);
    const local=Date.parse(day+'T'+time+'Z');
    return Number.isFinite(local) && new Date(local).toISOString().startsWith(day+'T'+time) ? value : NaN;
  }
  const start=timestamp(begin,beginTime);
  const finish=timestamp(end,endTime);
  return Number.isFinite(start) && Number.isFinite(finish) && finish>start ? {start,finish,scope}:null;
}
const regionNames={'北京':'Beijing','香港':'Hong Kong','上海':'Shanghai','广州':'Guangzhou','深圳':'Shenzhen'};
function normalizeAlibabaEntry(item,now) {
  const title=clean(prose(rssValue(item,'title')));
  if (!/\b(?:maintenance|upgrades?)\b/i.test(title) || /vulnerability|security advisory/i.test(title)) return [];
  let url;
  try { url=new URL(prose(rssValue(item,'link'))); } catch { return []; }
  const notice=url.searchParams.get('id');
  if (url.origin!==alibabaOrigin || !/^\/(?:en\/)?notice\/detail$/.test(url.pathname) ||
      !/^\d{1,12}$/.test(notice || '')) return [];
  const published=Date.parse(rssValue(item,'pubDate'));
  const body=rssValue(item,'content:encoded');
  const windows=noticeHeading(body,/^affected time$/i);
  if (!windows) return [];
  const impact=noticeHeading(body,/^(?:upgrade )?impacts?$|^change and impact$/i);
  const rows=[...windows.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(([,raw])=>prose(raw));
  const seen=new Map();
  for (const row of rows.length?rows:[prose(windows)]) {
    const times=parseNoticeWindow(row);
    if (!times || times.finish<=now) continue;
    const {start,finish,scope}=times;
    const locations=scope.replace(/^\[|\]$/g,'').split(/[,，、]/).map(part=>{
      const label=part.trim();
      return Object.hasOwn(regionNames,label)?regionNames[label]:label;
    }).filter(label=>label && label.length<=80);
    const key=start+'-'+finish;
    const prior=seen.get(key);
    if (prior) {
      const merged=[...prior.locations,...locations];
      seen.set(key,{...prior,...areas(merged)});
      continue;
    }
    const bounds=locations.length ? areas(locations) : {...areas([title]),locations:[]};
    seen.set(key,{
      id:'alibaba-'+notice+'-'+key, title,status:start>now?'scheduled':'window',...bounds,
      scheduledFor:new Date(start).toISOString(),scheduledUntil:new Date(finish).toISOString(),
      updatedAt:Number.isFinite(published)?new Date(published).toISOString():null,
      url:url.href,summary:clean(prose(impact)),
    });
  }
  return [...seen.values()];
}

export async function alibabaMaintenance(fetcher,now=Date.now()) {
  const response=await fetcher(alibabaFeed,{headers:{Accept:'application/rss+xml, application/xml, text/xml'},
    redirect:'manual',signal:AbortSignal.timeout(9000)});
  if (!response.ok) throw Error('HTTP '+response.status);
  const xml=await response.text();
  if (xml.length>2000000 || !/<rss\b/i.test(xml) || !/<channel\b/i.test(xml) || !/<\/rss>/i.test(xml)) {
    throw Error('Invalid Alibaba Cloud service notices feed');
  }
  const events=[...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].flatMap(([,item])=>normalizeAlibabaEntry(item,now));
  return {events:events.sort((a,b)=>a.scheduledFor.localeCompare(b.scheduledFor))};
}

export const maintenanceAdapters={cloudflare:cloudflareMaintenance,alibaba:alibabaMaintenance};
