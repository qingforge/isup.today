// Official status for services tracked as a whole (AI APIs, developer and infrastructure services).
// Each source has read() -> {state, description, headline, components} and, unless it is derived from a cloud
// provider's feed (`source`), readIncidents() -> [{id, title, startedAt, updatedAt, status, active, kind, ...}].
import {serviceCatalog} from '../public/service-catalog.js';
import {isChronic} from '../public/incident-tiers.js';
import {everydaySources} from './everyday-status.mjs';
import {components,getJSON,getText,iso,plain,txt,worst} from './status-read.mjs';

// Status pages sometimes publish a link as a component, e.g. "Visit www.githubstatus.com for more information".
const pseudoComponent=/^(visit|see|go to)\b.*\b(for more|more information|details)\b/i;
const statuses = new Set(['none','minor','major','critical','maintenance']);
// Above this many components a page lists one row per group instead, so large providers stay readable.
const groupThreshold = 40;

export function statusPageComponents(all) {
  const usable = all.filter(component=>txt(component?.name) && txt(component.status) && !pseudoComponent.test(txt(component.name)));
  const leaves = usable.filter(component=>!component.group);
  if (leaves.length <= groupThreshold) return components(leaves.map(component=>({name:txt(component.name),status:txt(component.status)})));
  const members = new Map();
  for (const component of leaves) {
    if (!component.group_id) continue;
    if (!members.has(component.group_id)) members.set(component.group_id,[]);
    members.get(component.group_id).push(component.status);
  }
  return components(usable.filter(component=>component.group || !component.group_id).map(component=>({
    name:txt(component.name),
    status:component.group ? worst(members.get(component.id) || [component.status]) : txt(component.status),
  })));
}

const statusPage = (name,url,base=url) => ({
  name,url,
  async readIncidents(fetcher) {
    const body=await getJSON(fetcher,base+'api/v2/incidents.json');
    if (!body?.page?.id || !Array.isArray(body.incidents)) throw Error('Unexpected incident history');
    return body.incidents.slice(0,35).filter(item=>txt(item?.id) && txt(item?.name)).map(item=>({
      id:txt(item.id),title:txt(item.name),updatedAt:new Date(item.updated_at || item.created_at).toJSON(),
      startedAt:new Date(item.started_at || item.created_at).toJSON(),...(iso(item.created_at) ? {postedAt:iso(item.created_at)} : {}),status:txt(item.status),
      active:!['resolved','postmortem','completed'].includes(item.status),
      kind:item.impact==='maintenance'?'maintenance':'incident',
      ...(['minor','major','critical'].includes(item.impact) ? {severity:item.impact} : {}),
      summary:txt(item.incident_updates?.[0]?.body),
      services:Array.isArray(item.components)?item.components.map(component=>txt(component?.name)).filter(Boolean).slice(0,20):[],
      url:new URL('incidents/'+encodeURIComponent(item.id),url).href,
    }));
  },
  async read(fetcher) {
    const body = await getJSON(fetcher,base + 'api/v2/summary.json');
    const indicator = body?.status?.indicator;
    if (!body?.page?.id || !statuses.has(indicator) || !Array.isArray(body.components)) throw Error('Unexpected statuspage response');
    const incident = Array.isArray(body.incidents) ? body.incidents.find(item=>txt(item?.name)) : undefined;
    return {
      state:indicator,
      description:txt(body.status.description),
      headline:txt(incident?.name),
      components:statusPageComponents(body.components),
    };
  },
});

// status.io pages (https://kb.status.io/developers/public-status-api/). Only current incidents and maintenance are public.
const statusIoStates = {100:'none',200:'maintenance',300:'minor',400:'major',500:'critical',600:'major'};
const statusIoComponents = {100:'operational',200:'under_maintenance',300:'degraded_performance',400:'partial_outage',500:'major_outage',600:'partial_outage'};
export const statusIo = (name,url,page) => {
  const load = async fetcher=>{
    const body = await getJSON(fetcher,'https://api.status.io/1.0/status/'+page);
    const result = body?.result;
    if (!Object.hasOwn(statusIoStates,result?.status_overall?.status_code) || !Array.isArray(result.status)) throw Error('Unexpected status.io response');
    return result;
  };
  const latest = item=>Array.isArray(item?.messages) ? item.messages.at(-1) : undefined;
  return {
    name,url,
    async read(fetcher) {
      const result = await load(fetcher);
      const notice = (result.incidents || []).find(item=>txt(item?.name)) || (result.maintenance?.active || []).find(item=>txt(item?.name));
      return {
        state:statusIoStates[result.status_overall.status_code],
        description:txt(result.status_overall.status),
        headline:txt(notice?.name),
        components:components(result.status.filter(item=>txt(item?.name)).map(item=>({
          name:txt(item.name),status:statusIoComponents[item.status_code] || 'operational',
        }))),
      };
    },
    async readIncidents(fetcher) {
      const result = await load(fetcher);
      const event = (item,kind,status)=>{
        const id = txt(item?._id || item?.id);
        const message = latest(item);
        const started = iso(item.datetime_open || item.datetime_planned_start || message?.datetime);
        return id && txt(item.name) ? {
          id,title:txt(item.name),startedAt:started,updatedAt:iso(message?.datetime) || started,status,active:true,kind,
          summary:plain(message?.details),
          services:(item.components_affected || []).map(component=>txt(component?.name)).filter(Boolean).slice(0,20),
          url:new URL('pages/'+(kind==='maintenance'?'maintenance':'incident')+'/'+page+'/'+encodeURIComponent(id),url).href,
        } : null;
      };
      return [
        ...(result.incidents || []).map(item=>event(item,'incident','investigating')),
        ...(result.maintenance?.active || []).map(item=>event(item,'maintenance','in_progress')),
        ...(result.maintenance?.upcoming || []).map(item=>event(item,'maintenance','scheduled')),
      ].filter(Boolean).slice(0,35);
    },
  };
};

// Better Stack status pages publish their whole state as JSON:API at /index.json.
const betterStackStates = {operational:'none',degraded:'minor',downtime:'major',maintenance:'maintenance'};
const betterStackComponents = {operational:'operational',degraded:'degraded_performance',downtime:'major_outage',maintenance:'under_maintenance'};
export const betterStack = (name,url) => {
  const load = async fetcher=>{
    const body = await getJSON(fetcher,url+'index.json');
    const state = body?.data?.attributes?.aggregate_state;
    if (!Object.hasOwn(betterStackStates,state) || !Array.isArray(body.included)) throw Error('Unexpected Better Stack response');
    return {state,included:body.included.filter(item=>item && typeof item==='object' && item.attributes)};
  };
  const reports = included=>included.filter(item=>item.type==='status_report' && txt(item.id) && txt(item.attributes.title));
  return {
    name,url,
    async read(fetcher) {
      const {state,included} = await load(fetcher);
      const open = reports(included).find(item=>item.attributes.aggregate_state!=='resolved');
      const seen = new Set();
      return {
        state:betterStackStates[state],
        description:'',
        headline:txt(open?.attributes.title),
        components:components(included.filter(item=>item.type==='status_page_resource' && txt(item.attributes.public_name))
          .filter(item=>!seen.has(item.attributes.public_name) && seen.add(item.attributes.public_name))
          .map(item=>({name:txt(item.attributes.public_name),status:betterStackComponents[item.attributes.status] || 'operational'}))),
      };
    },
    async readIncidents(fetcher) {
      const {included} = await load(fetcher);
      const updates = included.filter(item=>item.type==='status_update').sort((a,b)=>
        String(b.attributes.published_at).localeCompare(String(a.attributes.published_at)));
      return reports(included).slice(0,35).map(item=>{
        const {title,starts_at:start,ends_at:end,report_type:type,aggregate_state:state}=item.attributes;
        const update = updates.find(entry=>String(entry.attributes.status_report_id)===item.id);
        return {
          id:txt(item.id),title:txt(title),startedAt:iso(start),updatedAt:iso(update?.attributes.published_at) || iso(end) || iso(start),
          status:txt(state),active:state!=='resolved',kind:type==='maintenance'?'maintenance':'incident',
          summary:plain(update?.attributes.message),services:[],
          url:new URL('incident/'+encodeURIComponent(item.id),url).href,
        };
      });
    },
  };
};

// Heroku's own status API (https://devcenter.heroku.com/articles/heroku-status#heroku-status-api-v4).
const herokuComponents = {green:'operational',yellow:'degraded_performance',red:'major_outage',blue:'under_maintenance'};
const herokuEvent = item=>{
  const updates = Array.isArray(item.updates) ? item.updates : [];
  const last = updates[0];
  const maintenance = updates.some(update=>update?.update_type==='scheduled') || /maintenance/i.test(item.title || '');
  // Heroku leaves past maintenance listed as "upcoming", so a maintenance notice silent for two days counts as over.
  const quiet = maintenance && Date.now()-Date.parse(last?.created_at || item.updated_at || item.created_at)>2*86400000;
  const done = quiet || ['resolved','completed'].includes(item.state) || ['resolved','completed'].includes(last?.update_type);
  return {
    id:String(item.id),title:txt(item.title),startedAt:iso(item.created_at),updatedAt:iso(last?.created_at || item.updated_at),
    status:txt(last?.update_type || item.state),active:!done,kind:maintenance?'maintenance':'incident',summary:plain(last?.contents),
    services:(item.systems || []).map(system=>txt(system?.name)).filter(Boolean).slice(0,20),
    url:/^https:\/\/status\.heroku\.com\//.test(item.full_url || '') ? item.full_url : 'https://status.heroku.com/',
  };
};
export const heroku = {
  name:'Heroku',url:'https://status.heroku.com/',
  async read(fetcher) {
    const body = await getJSON(fetcher,'https://status.heroku.com/api/v4/current-status');
    if (!Array.isArray(body?.status) || !Array.isArray(body.incidents)) throw Error('Unexpected Heroku response');
    const list = body.status.filter(item=>txt(item?.system)).map(item=>({name:txt(item.system),status:herokuComponents[item.status] || 'operational'}));
    const level = worst(list.map(item=>item.status));
    const incidents = body.incidents.filter(item=>txt(item?.title)).map(herokuEvent).filter(item=>item.active);
    const maintenance = (body.scheduled || []).filter(item=>txt(item?.title)).map(herokuEvent)
      .filter(item=>item.active && Date.parse(item.startedAt)<=Date.now());
    const state = level==='major_outage' ? 'major' : level==='degraded_performance' || incidents.length ? 'minor' :
      level==='under_maintenance' || maintenance.length ? 'maintenance' : 'none';
    return {state,description:'',headline:(incidents[0] || maintenance[0])?.title || '',components:components(list)};
  },
  async readIncidents(fetcher) {
    const list = await getJSON(fetcher,'https://status.heroku.com/api/v4/incidents?limit=35');
    if (!Array.isArray(list)) throw Error('Unexpected Heroku incident history');
    return list.filter(item=>item?.id != null && txt(item.title)).slice(0,35).map(herokuEvent);
  },
};

// Slack's status API (https://docs.slack.dev/reference/slack-status-api).
const slackEvent = item=>{
  const notes = Array.isArray(item.notes) ? item.notes : [];
  const status = txt(item.status);
  return {
    id:String(item.id),title:txt(item.title),startedAt:iso(item.date_created),updatedAt:iso(item.date_updated || item.date_created),
    status,active:!['resolved','completed','ok'].includes(status),kind:item.type==='maintenance'?'maintenance':'incident',
    summary:plain(notes.at(-1)?.body),services:(item.services || []).map(txt).filter(Boolean).slice(0,20),
    url:/^https:\/\/slack-status\.com\//.test(item.url || '') ? item.url : 'https://slack-status.com/',
  };
};
export const slack = {
  name:'Slack',url:'https://slack-status.com/',
  async read(fetcher) {
    const body = await getJSON(fetcher,'https://slack-status.com/api/v2.0.0/current');
    if (!['ok','active','broken'].includes(body?.status) || !Array.isArray(body.active_incidents)) throw Error('Unexpected Slack response');
    const active = body.active_incidents.filter(item=>txt(item?.title));
    const outage = active.find(item=>item.type==='outage');
    const incident = active.find(item=>item.type==='incident');
    const state = outage ? 'major' : incident ? 'minor' : active.some(item=>item.type==='maintenance') ? 'maintenance' : 'none';
    const services = [...new Set(active.flatMap(item=>item.services || []).map(txt).filter(Boolean))];
    return {
      state,description:'',headline:txt((outage || incident || active[0])?.title),
      components:components(services.map(name=>({name,status:outage?'major_outage':'degraded_performance'}))),
    };
  },
  async readIncidents(fetcher) {
    const list = await getJSON(fetcher,'https://slack-status.com/api/v2.0.0/history');
    if (!Array.isArray(list)) throw Error('Unexpected Slack history');
    return list.filter(item=>item?.id != null && txt(item.title)).slice(0,35).map(slackEvent);
  },
};

// The open incident a feed without a machine-readable severity is described by: a recent one first. An incident open
// for weeks is reported as long-running, as everywhere else on the site, not as a current problem.
function openIncident(events) {
  const open = events.filter(event=>event.active && event.kind!=='maintenance');
  const event = open.find(item=>!isChronic(item)) || open[0];
  if (!event) return null;
  return {headline:txt(event.title),...(isChronic(event) ? {state:'longRunning',openCount:open.length} : {state:'reported'})};
}
// Such a feed reports "reported" / "longRunning" / "maintenance" / "noReports", like cloudNotice below. One document
// holds both the state and the incidents.
function noticeState(events) {
  const maintenance = events.find(event=>event.active && event.kind==='maintenance' && Date.parse(event.startedAt)<=Date.now());
  return {description:'',components:[],
    ...(openIncident(events) || {state:maintenance ? 'maintenance' : 'noReports',headline:txt(maintenance?.title)})};
}
const noticeFeed = (name,url,readIncidents)=>{
  const readAll = async fetcher=>{
    const incidents = await readIncidents(fetcher);
    return {status:noticeState(incidents),incidents};
  };
  return {name,url,readAll,readIncidents,read:async fetcher=>(await readAll(fetcher)).status};
};
const cdata = value=>value.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/,'$1');
const tag = (item,name)=>cdata(new RegExp('<'+name+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+name+'>','i').exec(item)?.[1] || '');

// IBM Cloud's notification feed is mostly release notes; only incidents and security notices describe service health.
// An incident whose title does not start with RESOLVED is treated as ongoing for up to three days after it was posted.
const ibmFinished = /^\s*(resolved|completed|closed|cancel+ed)\b/i;
export function ibmEvents(xml,now=Date.now()) {
  const events = [];
  for (const [,item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const category = tag(item,'category').trim();
    if (!['incident','maintenance'].includes(category)) continue;
    const title = plain(tag(item,'title'));
    const id = txt(tag(item,'guid'));
    const posted = iso(tag(item,'pubDate'));
    if (!title || !id || !posted) continue;
    const link = tag(item,'link').replace(/&amp;/g,'&');
    events.push({
      id,title,startedAt:posted,updatedAt:posted,status:ibmFinished.test(title)?'resolved':'ongoing',
      active:!ibmFinished.test(title) && now-Date.parse(posted)<3*86400000,kind:category,
      summary:plain(tag(item,'description')),services:[],
      url:/^https:\/\/cloud\.ibm\.com\/status/.test(link) ? link : 'https://cloud.ibm.com/status',
    });
    if (events.length>=35) break;
  }
  return events;
}

// Hetzner's Atom feed does not say what a notice is, so shorter support hours or a limit that starts next month would
// read as outages. The status page does: its own data types every notice as outage, warning, maintenance or other
// ("Information"). Information is not an incident and is left out.
const hetznerKinds = {outage:'incident',warning:'incident',maintenance:'maintenance'};
export function hetznerEvents(html,now=Date.now()) {
  let page;
  try { page = JSON.parse(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? 'null')?.props?.pageProps; } catch {}
  const lists = ['topNotification','maintenanceList','incidentHistory'].map(key=>page?.incidents?.[key]);
  if (!lists.every(Array.isArray)) throw Error('Unexpected Hetzner status page');
  const systems = new Map((page.systems || []).map(system=>[system?.['@id'],txt(system?.titleEn)]));
  return lists.flat().filter(item=>Object.hasOwn(hetznerKinds,item?.incidentType) && txt(item.uuid) && txt(item.titleEn) && iso(item.startTime)).slice(0,35).map(item=>{
    const kind = hetznerKinds[item.incidentType];
    const update = (item.incidentUpdates || []).filter(entry=>entry?.visible && iso(entry.updatedAt))
      .sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt))[0];
    // Planned work ends at its fixed time; an incident ends when Hetzner says so.
    const over = ['resolved','post_mortem'].includes(item.incidentState) || Boolean(item.endTimeFixed) && Date.parse(item.endTime)<=now;
    return {
      // The id the feed gave a notice before its first update: it stays the same, and the site's records already use it.
      id:'https://status.hetzner.com/'+txt(item.uuid)+'/0',title:txt(item.titleEn),startedAt:iso(item.startTime),
      ...(iso(item.createdAt) ? {postedAt:iso(item.createdAt)} : {}),updatedAt:iso(update?.updatedAt) || iso(item.updatedAt) || iso(item.startTime),
      status:txt(item.incidentState),active:!over && (kind==='maintenance' || Date.parse(item.startTime)<=now),kind,
      summary:plain(update?.descriptionEn || item.descriptionEn),services:[systems.get(item.system)].filter(Boolean),
      url:'https://status.hetzner.com/incident/'+encodeURIComponent(txt(item.uuid)),
    };
  });
}

// A service whose official status is (part of) a cloud provider's feed: the events naming a matching product, or every
// event when the service is the provider itself (match omitted).
function cloudNotice(name,url,source,match) {
  const forService=events=>match ? events.filter(event=>event.services?.some(service=>match.test(service))) : events;
  return {name,url,source,forService,fromEvents(events) {
    const active = forService(events).filter(event=>event.active);
    return {components:[],...(openIncident(active) || {state:active.length ? 'maintenance' : 'noReports',headline:txt(active[0]?.title)})};
  }};
}

const special = {
  ...everydaySources,
  aws:url=>cloudNotice('AWS',url,'aws'),
  azure:url=>cloudNotice('Microsoft Azure',url,'azure'),
  gcp:url=>cloudNotice('Google Cloud',url,'gcp'),
  cloudflare:url=>cloudNotice('Cloudflare',url,'cloudflare'),
  alibaba:url=>cloudNotice('Alibaba Cloud',url,'alibaba'),
  tencent:url=>cloudNotice('Tencent Cloud',url,'tencent'),
  roblox:url=>statusIo('Roblox',url,'59db90dbcdeb2f04dadcf16d'),
  google:url=>cloudNotice('Google AI / Vertex',url,'gcp',/vertex|gemini on agent platform|agent platform online inference/i),
  bedrock:url=>cloudNotice('Amazon Bedrock',url,'aws',/bedrock/i),
  oracle:url=>cloudNotice('Oracle Cloud (OCI)',url,'oracle'),
  huawei:url=>cloudNotice('Huawei Cloud',url,'huawei'),
  deepseek:url=>statusPage('DeepSeek',url,'https://deepseek.statuspage.io/'),
  together:url=>betterStack('Together AI',url),
  huggingface:url=>betterStack('Hugging Face',url),
  gitlab:url=>statusIo('GitLab',url,'5b36dc6502d06804c08349f7'),
  coreweave:url=>statusIo('CoreWeave',url,'5e126e998f2f032e1f8f0f4b'),
  letsencrypt:url=>statusIo("Let's Encrypt",url,'55957a99e800baa4470002da'),
  heroku:()=>heroku,
  slack:()=>slack,
  ibm:url=>noticeFeed('IBM Cloud',url,async fetcher=>ibmEvents(await getText(fetcher,'https://cloud.ibm.com/status/api/notifications/feed.rss'))),
  hetzner:url=>noticeFeed('Hetzner',url,async fetcher=>hetznerEvents(await getText(fetcher,'https://status.hetzner.com/'))),
};

// Every other catalogued service runs an Atlassian Statuspage (or incident.io's compatible API) at its status URL.
export const aiSources = Object.fromEntries(Object.entries(serviceCatalog).map(([id,{name,url}])=>
  [id,special[id] ? special[id](url) : statusPage(name,url)]));
