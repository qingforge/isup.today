// Official status of everyday services whose pages have their own formats (Apple, Microsoft, Google Workspace, PayPal…).
// Each publishes one JSON or XML document with both its current state and its events, so a source here has one reader,
// readAll() -> {status, incidents}, and costs one fetch.
//
// A page that lists components says "none" when all are fine. One that lists only incidents says "noReports". Only a
// severity the page itself publishes becomes minor/major; everything else is "reported".
import {components,getJSON,getText,iso,plain,txt} from './status-read.mjs';

const source = (name,url,readAll)=>({
  name,url,readAll,
  read:async fetcher=>(await readAll(fetcher)).status,
  readIncidents:async fetcher=>(await readAll(fetcher)).incidents,
});
// The state of a page whose component list is complete: `bad` components make it "reported" unless the page grades them.
const componentStatus = (list,headline='',state)=>({
  state:state || (list.some(item=>!['operational','under_maintenance'].includes(item.status)) ? 'reported' :
    list.some(item=>item.status==='under_maintenance') ? 'maintenance' : 'none'),
  description:'',headline:txt(headline),components:components(list),
});
const incidentStatus = (events,state)=>{
  const active = events.filter(event=>event.active);
  const outage = active.find(event=>event.kind !== 'maintenance');
  const maintenance = active.find(event=>event.kind === 'maintenance' && Date.parse(event.startedAt)<=Date.now());
  return {state:outage ? state?.(active) || 'reported' : maintenance ? 'maintenance' : 'noReports',description:'',
    headline:txt((outage || maintenance)?.title),components:[]};
};
const newest = events=>events.sort((a,b)=>Number(b.active)-Number(a.active) || String(b.startedAt).localeCompare(String(a.startedAt))).slice(0,35);

// https://www.apple.com/support/systemstatus/ — every service, each with its own events.
export function appleStatus(body) {
  if (!Array.isArray(body?.services) || body.services.length<10) throw Error('Unexpected Apple response');
  const events = new Map();
  const list = body.services.filter(item=>txt(item?.serviceName)).map(item=>{
    let status = 'operational';
    for (const event of Array.isArray(item.events) ? item.events : []) {
      const started = Number.isFinite(event?.epochStartDate) ? new Date(event.epochStartDate).toJSON() : iso(event?.startDate);
      if (!started) continue;
      const kind = /maintenance/i.test(event.statusType || '') ? 'maintenance' : 'incident';
      const active = !/resolved|completed/i.test(event.eventStatus || '') && !(event.epochEndDate && event.epochEndDate<Date.now());
      if (active && Date.parse(started)<=Date.now()) status = kind==='maintenance' ? 'under_maintenance' : /outage/i.test(event.statusType || '') ? 'partial_outage' : 'degraded_performance';
      // One event is repeated under every service it affects.
      const id = String(event.messageId || item.serviceName+':'+started);
      const known = events.get(id);
      if (known) known.services.push(txt(item.serviceName));
      else events.set(id,{id,title:txt(item.serviceName)+' · '+(txt(event.statusType) || 'Issue'),startedAt:started,
        updatedAt:Number.isFinite(event.epochEndDate) ? new Date(event.epochEndDate).toJSON() : started,status:txt(event.eventStatus),active,kind,
        summary:plain(event.message),services:[txt(item.serviceName)],url:'https://www.apple.com/support/systemstatus/'});
    }
    return {name:txt(item.serviceName),status};
  });
  const incidents = newest([...events.values()].map(event=>({...event,services:event.services.slice(0,20)})));
  return {status:componentStatus(list,incidents.find(event=>event.active && event.kind==='incident')?.title),incidents};
}

// https://status.cloud.microsoft/ — Microsoft publishes the personal products only; business tenants see theirs signed in.
export function microsoftStatus(body) {
  if (!Array.isArray(body) || !body.some(item=>item?.ServiceWorkloadName==='M365Consumer')) throw Error('Unexpected Microsoft 365 response');
  const items = body.filter(item=>txt(item?.ServiceDisplayName) && txt(item.Status));
  const bad = items.filter(item=>item.Status!=='Operational');
  const list = items.map(item=>({name:txt(item.ServiceDisplayName),status:item.Status==='Operational' ? 'operational' : 'degraded_performance'}));
  // An unset date is the year 1.
  const real = value=>Date.parse(value)>Date.UTC(2020) ? iso(value) : null;
  const incidents = new Map();
  for (const item of bad) {
    const started = real(item.AuthoredDateTime) || real(item.InternalDateTime);
    const id = txt(item.Id);
    if (!id || !started) continue;
    if (incidents.has(id)) incidents.get(id).services.push(txt(item.ServiceDisplayName));
    else incidents.set(id,{id,title:plain(item.Title) || txt(item.ServiceDisplayName)+' · '+txt(item.Status),startedAt:started,updatedAt:real(item.LastUpdatedTime) || started,
      status:txt(item.Status),active:true,kind:'incident',summary:plain(item.Message),services:[txt(item.ServiceDisplayName)],url:'https://status.cloud.microsoft/'});
  }
  return {status:componentStatus(list,bad[0] && (plain(bad[0].Title) || bad[0].ServiceDisplayName+' · '+bad[0].Status)),incidents:[...incidents.values()]};
}

// https://www.google.com/appsstatus/dashboard/ — recent incidents, each graded by Google.
const googleSeverity = {SERVICE_OUTAGE:'major',SERVICE_DISRUPTION:'minor'};
export function googleWorkspaceStatus(body) {
  if (!Array.isArray(body) || body.some(item=>!item?.id || !item.begin)) throw Error('Unexpected Google Workspace response');
  const incidents = newest(body.map(item=>{
    const lines = String(item.external_desc || '').split('\n').map(line=>line.replace(/\*\*/g,'').trim())
      .filter(line=>line && !/^(title|summary|description|symptoms?|workaround)\s*:?$/i.test(line));
    return {id:txt(item.id),title:txt(lines[0]) || txt(item.service_name),startedAt:iso(item.begin),...(iso(item.created) ? {postedAt:iso(item.created)} : {}),updatedAt:iso(item.modified) || iso(item.begin),
      status:item.end ? 'resolved' : 'ongoing',active:!item.end,kind:'incident',
      ...(googleSeverity[item.status_impact] ? {severity:googleSeverity[item.status_impact]} : {}),
      summary:txt(lines.slice(1).join(' ')),services:(item.affected_products || []).map(product=>txt(product?.title)).filter(Boolean).slice(0,20),
      url:new URL(/^incidents\/[\w-]+$/.test(item.uri || '') ? item.uri : '','https://www.google.com/appsstatus/dashboard/').href};
  }));
  return {status:incidentStatus(incidents,active=>active.some(event=>event.severity==='major') ? 'major' :
    active.some(event=>event.severity==='minor') ? 'minor' : 'reported'),incidents};
}

// https://www.paypal-status.com/ — production events with a start, an end and a state.
export function paypalStatus(body) {
  if (!Array.isArray(body?.result)) throw Error('Unexpected PayPal response');
  const incidents = newest(body.result.filter(item=>item?.environment==='production' && item.id!=null && iso(item.startDate)).map(item=>{
    const kind = /maintenance/i.test(item.type || '') ? 'maintenance' : 'incident';
    const over = item.state==='closed' || Boolean(item.endDate) && Date.parse(item.endDate)<Date.now();
    return {id:String(item.id),title:txt(item.summary),startedAt:iso(item.startDate),updatedAt:iso(item.pubDate) || iso(item.startDate),status:txt(item.state),
      active:!over,kind,summary:plain(item.body),
      services:(item.impactedComponents || []).map(component=>txt(component?.name)).filter(Boolean).slice(0,20),url:'https://www.paypal-status.com/'};
  }));
  return {status:incidentStatus(incidents),incidents};
}

// https://status.salesforce.com/ — incidents name the instances they affect; most touch a few of hundreds, so an open
// one is "reported", never an outage of Salesforce as a whole.
export function salesforceStatus(body) {
  if (!Array.isArray(body) || body.some(item=>item?.id==null || !item.createdAt)) throw Error('Unexpected Salesforce response');
  const incidents = newest(body.map(item=>{
    const instances = (item.instanceKeys || []).map(txt).filter(Boolean);
    return {id:String(item.id),title:(txt(item.type) || 'Incident')+(instances.length ? ' · '+instances.slice(0,3).join(', ')+(instances.length>3 ? ' +'+(instances.length-3) : '') : ''),
      startedAt:iso(item.IncidentImpacts?.[0]?.startTime) || iso(item.createdAt),postedAt:iso(item.createdAt),updatedAt:iso(item.updatedAt) || iso(item.createdAt),status:txt(item.status),
      active:item.status!=='Resolved',kind:'incident',summary:plain(item.IncidentEvents?.[0]?.message),
      services:(item.serviceKeys || []).map(txt).filter(Boolean).slice(0,20),url:'https://status.salesforce.com/incidents/'+encodeURIComponent(item.id)};
  }));
  return {status:incidentStatus(incidents),incidents};
}

// https://metastatus.com/ — Meta's business products. The page says nothing about the consumer apps, which the site
// tracks with independent probes only.
export function metaStatus(body) {
  if (!Array.isArray(body) || !body.some(item=>Array.isArray(item?.services) && item.services.length)) throw Error('Unexpected Meta response');
  const fine = status=>/^(no known issues|resolved)$/i.test(txt(status));
  const incidents = [];
  const list = body.filter(item=>txt(item?.name) && Array.isArray(item.services)).map(item=>{
    const bad = item.services.filter(service=>txt(service?.status) && !fine(service.status));
    for (const service of bad) {
      const started = iso(service.time);
      if (started) incidents.push({id:txt(item.id)+':'+service.id+':'+started,title:txt(item.name)+' · '+txt(service.name)+' · '+txt(service.status),
        startedAt:started,updatedAt:started,status:'ongoing',active:true,kind:'incident',summary:'',services:[txt(item.name)],url:'https://metastatus.com/'});
    }
    return {name:txt(item.name),status:bad.length ? 'degraded_performance' : 'operational',bad};
  });
  const first = list.find(item=>item.bad.length);
  return {status:componentStatus(list.map(({name,status})=>({name,status})),first && first.name+' · '+txt(first.bad[0].name)+' · '+txt(first.bad[0].status)),
    incidents:newest(incidents)};
}

// https://status.playstation.com/ — a region document: each country repeats the same services. The first is the US.
export function playstationStatus(body) {
  const country = body?.countries?.find(item=>item?.countryCode==='US');
  if (!Array.isArray(country?.services) || !country.services.length) throw Error('Unexpected PlayStation response');
  const incidents = new Map();
  const list = country.services.filter(service=>txt(service?.serviceName)).map(service=>{
    const notices = [...(service.status || []),...(service.resources || []).flatMap(resource=>resource?.status || [])].filter(Boolean);
    let status = 'operational';
    for (const notice of notices) {
      const maintenance = /maintenance/i.test(notice.statusType || '');
      const started = iso(notice.startDate);
      if (started && Date.parse(started)>Date.now()) continue;
      if (status!=='degraded_performance') status = maintenance ? 'under_maintenance' : 'degraded_performance';
      const id = txt(String(notice.statusId || ''));
      if (!id || !started) continue;
      if (incidents.has(id)) incidents.get(id).services.add(txt(service.serviceName));
      else incidents.set(id,{id,title:txt(service.serviceName)+' · '+(txt(notice.statusType) || 'Issue'),startedAt:started,updatedAt:started,status:txt(notice.statusType),
        active:true,kind:maintenance ? 'maintenance' : 'incident',summary:'',services:new Set([txt(service.serviceName)]),url:'https://status.playstation.com/'});
    }
    return {name:txt(service.serviceName),status};
  });
  const events = [...incidents.values()].map(event=>({...event,services:[...event.services].slice(0,20)}));
  return {status:componentStatus(list,events.find(event=>event.kind==='incident')?.title),incidents:newest(events)};
}

// https://support.xbox.com/xbox-live-status — each category's state is "None" when nothing is wrong. The document gives
// no time an incident began, so the site shows the state and claims no incident history.
export function xboxStatus(xml) {
  const categories = [...xml.matchAll(/<Category>\s*<Id>\d+<\/Id>\s*<Name>([^<]*)<\/Name>\s*<Status>\s*<Name>([^<]*)<\/Name>/g)];
  if (!/<ServiceStatus\b/.test(xml) || !categories.length) throw Error('Unexpected Xbox response');
  const list = categories.map(([,name,state])=>({name:plain(name),status:state==='None' ? 'operational' : 'degraded_performance'}));
  return {status:componentStatus(list,list.filter(item=>item.status!=='operational').map(item=>item.name).join(', ')),incidents:[]};
}

const json = (address,parse)=>async fetcher=>parse(await getJSON(fetcher,address));
export const everydaySources = {
  apple:url=>source('Apple',url,json('https://www.apple.com/support/systemstatus/data/system_status_en_US.js',appleStatus)),
  microsoft365:url=>source('Microsoft 365',url,json('https://status.cloud.microsoft/api/posts/m365Consumer',microsoftStatus)),
  googleworkspace:url=>source('Google Workspace',url,json('https://www.google.com/appsstatus/dashboard/incidents.json',googleWorkspaceStatus)),
  paypal:url=>source('PayPal',url,json('https://www.paypal-status.com/api/v1/events',paypalStatus)),
  salesforce:url=>source('Salesforce',url,json('https://api.status.salesforce.com/v1/incidents?limit=30&sort=createdAt&order=desc',salesforceStatus)),
  meta:url=>source('Meta',url,json('https://metastatus.com/data/orgs.json',metaStatus)),
  playstation:url=>source('PlayStation Network',url,json('https://status.playstation.com/data/statuses/region/SCEA.json',playstationStatus)),
  xbox:url=>source('Xbox',url,async fetcher=>xboxStatus(await getText(fetcher,'https://xnotify.xboxlive.com/servicestatusv6/US/en-US'))),
};
