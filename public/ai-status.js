import {byId as $,element as node} from './dom.js';
import {certificateReason} from './certificate.js';
import {cloudName,countryName,listSeparator,localName} from './registry.js';
import {route,viewHref} from './routes.js';
import {onRoute,setAddress} from './navigation.js';
import {incidentPath} from './incident-path.js';
import {asOf,t,formatTime,isFollowed,toggleFollow} from './shell.js';
import {serviceProfiles} from './service-profiles.js';
import {vendorMark} from './logos.js';
import {probeOnlyCatalog,reachRegions,reachTargets,serviceCatalog,serviceCategories,serviceHref,serviceNames as names} from './service-catalog.js';
import {diagnosisRows,reachOverview} from './service-diagnosis.js';
import {serviceStateCode,toneOf} from './status-tone.js';

const healthy = new Set(['none','noReports']);
const stateKeys = {none:'aiOperational',minor:'aiMinor',major:'aiMajor',critical:'aiCritical',maintenance:'aiMaintenance',reported:'watchState_reported',longRunning:'watchState_longRunning',noReports:'watchState_noReports',
  operational:'aiOperational',degraded_performance:'aiMinor',partial_outage:'aiMajor',major_outage:'aiCritical',under_maintenance:'aiMaintenance'};
let sources;
let probeOnly;
let reach;
let upstream;
// This browser's checks of the open service's hosts, from check.js (`isup-browser-checks`).
let browserChecks = {service:null,records:[]};
let request;
let lastRequest = 0;
// The list and the home page need only the summary; component lists and per-probe details load with the full payload
// when a service or a reachability cell is opened, or a service check page shows its components.
let detailed = false;
// The reachability cell whose probes are listed under its host: {id, region}, or null.
let openCell = null;
// The service a link opened, until its details have arrived: rows sort by state, so the first answer can move it.
let awaited = null;

function providerText(tag,text,className) {
  const element=node(tag,text,className);
  if (text) {
    element.lang=/\p{Script=Han}/u.test(text)?'zh-CN':'en';
    element.dataset.providerText='';
  }
  return element;
}
const officialTone = source=>source?.availability === 'unavailable' ? 'unknown' : toneOf(serviceStateCode[source?.state],source?.availability === 'stale');
// One status scale everywhere: Operational, Degraded, Partial outage, Major outage, Maintenance. Sources that publish
// only incidents, or no severity, say just that ("No incidents reported", "Incident reported"): they never claimed the
// service works, or how bad an incident is. A late source keeps its last state, with the time unless it is said nearby.
function badge(source,{time=true}={}) {
  const key = !source ? (request ? 'loading' : 'unavailable') : source.availability === 'unavailable' ? 'unavailable' : stateKeys[source.state] || 'scoreUnknown';
  const tone = officialTone(source);
  const element = node('span',t(key,{n:source?.openCount || 1}),'service-status '+tone);
  if (source?.state === 'noReports') element.title = t('aiNoReportsHint');
  if (source?.state === 'reported') element.title = t('aiReportedHint');
  return asOf(element,time && source?.availability === 'stale' ? source.fetchedAt : null);
}
function official(source) {
  const link = node('a',new URL(source.url).hostname+' ↗','ai-external');
  link.setAttribute('aria-label',t('aiOfficialLink'));
  link.href = source.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}
const probeTone = {up:'operational',partial:'minor',suspect:'unknown',down:'degraded',stale:'unknown',unverified:'unknown'};
function probeBadge(probe) {
  const state = probe?.state || 'waiting';
  return node('span',t('probeState_'+state),'service-status '+(probeTone[state] || 'unknown'));
}
function probeReason(probe) {
  return probe.error ? t('probeReason_'+probe.error) : t('probeReason_http',{status:probe.status});
}
// Where one answer of a run came from: the region asked for and the Cloudflare data centre it really left from (an
// airport code), or only the latter when the Worker probed by itself.
const probePlace = ({region,colo})=>[region && t('navRegion_'+region),colo].filter(Boolean).join(' ') || t('probePlaceUnknown');
const placeList = places=>places.map(probePlace).join(listSeparator(document.documentElement.lang));
// What the last run says, in words. An answer from the entrance alone (401, a robots.txt) is said to be only that.
function probeSentence(probe) {
  const failing = probe.places?.filter(place=>!place.ok) || [];
  if (probe.state === 'unverified') return t('probeUnverified',{reason:probeReason(probe)});
  if (probe.state === 'down') return t('probeFailedRun',{n:probe.fails,reason:probeReason(probe),time:formatTime(probe.since || probe.checkedAt,{timeStyle:'short'})});
  if (probe.state === 'suspect') return t('probeFailedOnce',{reason:probeReason(probe)});
  if (probe.state === 'partial') return t('probeFailedFrom',{places:placeList(failing.filter(place=>place.row >= 2))});
  return t('edgeProbeLatency',{ms:probe.ms})+' · '+(probe.depth === 'live' ? t('probeDepthLive') : t('probeDepthEntrance',{status:probe.status}));
}
// One line under a card: what the independent probes saw, and from where.
function probeLine(probe,id) {
  const line = node('div',null,'probe-line');
  line.append(node('span',t('probeLabel'),'probe-label'),probeBadge(probe));
  if (!probe) return line;
  const parts = [probeSentence(probe)];
  if (probe.samples && probe.state !== 'unverified') parts.push(t('probeUptime',{n:probe.samples,pct:Math.round(probe.uptime*1000)/10}));
  if (probe.places?.length) parts.push(t('probeReachedFrom',{n:probe.reachable,total:probe.total,places:placeList(probe.places)}));
  const detail = node('small',parts.join(' · '),'probe-detail');
  detail.title = [...(probe.places || []).map(place=>probePlace(place)+' · '+(place.ok ? 'HTTP '+place.status+' · '+place.ms+' ms' : probeReason(place))),
    t(probe.total > 1 ? 'probeVantageMany' : 'probeVantage'),formatTime(probe.checkedAt,{dateStyle:'medium',timeStyle:'short'})].join('\n');
  line.append(detail);
  // Cloudflare is probed from its own network: say so instead of presenting it as outside evidence.
  if (serviceCatalog[id]?.selfHosted) line.append(node('small',t('probeSelfHosted'),'probe-detail'));
  return line;
}
const probeDown = probe=>probe?.state === 'down';
const reachTone = {reachable:'operational',mixed:'degraded',partial:'degraded',blocked:'degraded',refused:'unknown',stale:'unknown',unknown:'unknown',waiting:'unknown'};
const regionLabel = region=>t(region==='cn' ? 'reachRegion_cn' : 'navRegion_'+region);
const listRegions = regions=>regions.map(regionLabel).join(listSeparator(document.documentElement.lang));
function reachBadge(state) {
  return node('span',t('reachState_'+state),'service-status '+(reachTone[state] || 'unknown'));
}
function reachSummaryText(overview) {
  const parts = [];
  if (overview.blocked.length) parts.push(t('reachBlockedIn',{regions:listRegions(overview.blocked)}));
  if (overview.partial.length) parts.push(t('reachPartialIn',{regions:listRegions(overview.partial)}));
  if (overview.forbidden.length) parts.push(t('reachForbiddenIn',{regions:listRegions(overview.forbidden)}));
  if (!parts.length && overview.measured.length) parts.push(t('reachAll',{n:overview.measured.length}));
  return parts.join(' · ');
}
// What a cell adds up: this run, the runs before it, and when.
function cellFacts(entry,region) {
  const cell = entry.regions[region];
  return [t('reachProbes',{n:cell.reachable,total:cell.total}),cell.ms && t('reachAverage',{ms:cell.ms}),
    cell.runs > 1 && t('reachRate',{runs:cell.runs,pct:Math.round(cell.rate*1000)/10}),
    t('aiChecked',{time:formatTime(entry.checkedAt,{dateStyle:'medium',timeStyle:'short'})})].filter(Boolean);
}
// One probe behind a cell: where it ran, and what it got. A 5xx answer and a failed certificate have a status too.
function probeResult({city,country,network,ok,status,ms,certificate,error}) {
  const line = node('li');
  const answered = Number.isInteger(status);
  const answer = answered || certificate ? node('span',[answered && 'HTTP '+status,certificate && t('certLabel',{reason:t(certificateReason(certificate))}),
    answered && ms && ms+' ms'].filter(Boolean).join(' · ')) : providerText('span',error || t('probeWebFailed'));
  answer.dataset.ok = String(Boolean(ok));
  const place = node('span');
  place.append(node('strong',[city,countryName(country,document.documentElement.lang)].filter(Boolean).join(' · ') || t('probeUnknownPlace')));
  if (network) place.append(' ',node('small',network));
  line.append(place,answer);
  return line;
}
// The row under a host that lists the probes behind its open cell.
function reachDetail(entry,region) {
  const {results} = entry.regions[region];
  const row = node('tr',null,'reach-detail');
  const cell = node('td');
  cell.colSpan = reachRegions.length+1;
  const panel = node('div');
  panel.id = 'reachDetail';
  panel.append(node('strong',regionLabel(region)+' → '+entry.host),node('small',cellFacts(entry,region).join(' · ')));
  if (results) {
    const list = node('ul');
    list.append(...results.map(probeResult));
    panel.append(list);
  } else panel.append(node('p',t(request ? 'diagnosisLoading' : 'ipLookupUnavailable')));
  cell.append(panel);
  row.append(cell);
  return row;
}
function reachLines(id) {
  return Object.entries(reachTargets).filter(([,target])=>target.service===id).map(([key,target])=>{
    const entry = reach?.get(key);
    const overview = reachOverview(entry);
    const line = node('div',null,'probe-line reach-line');
    line.append(node('span',t('reachLabel',{host:target.host}),'probe-label'),reachBadge(overview.state));
    const text = entry && reachSummaryText(overview);
    if (text) line.append(node('small',text,'probe-detail'));
    return line;
  });
}
const providerName = id=>cloudName(id,document.documentElement.lang);
const serviceName = id=>displayName(id);
const evidenceKey = item=>item.evidence === 'mentioned' ? 'upstreamMentioned' : item.evidence === 'upstream' ? 'upstreamBlamed' :
  item.source === 'probe' ? 'upstreamConcurrentProbe' : 'upstreamConcurrentOfficial';
function incidentLink(cluster) {
  const link = node('a',null,'upstream-incident');
  link.href = incidentPath(cluster.incident.id);
  const where = cluster.incident.locations.filter(location=>location!=='global').slice(0,3).join(', ');
  link.append(node('strong',providerName(cluster.provider)+(where?' · '+where:'')),' ',providerText('span',cluster.incident.title));
  return link;
}
// Cloud incidents that tracked services name, or that their problems began alongside. `ids` limits it to one page.
function upstreamPanel(ids) {
  const clusters = (upstream?.clusters || []).map(cluster=>({...cluster,services:cluster.services.filter(item=>ids.includes(item.id))}))
    .filter(cluster=>cluster.services.length);
  if (!clusters.length) return [];
  const panel = node('section',null,'reading upstream-panel');
  panel.setAttribute('aria-labelledby','upstreamHeading-'+ids[0]);
  const heading = node('h2',t('upstreamTitle'));
  heading.id = 'upstreamHeading-'+ids[0];
  panel.append(heading);
  for (const cluster of clusters) {
    const row = node('div',null,'upstream-row');
    const since = cluster.incident.startedAt ? node('small',t('upstreamSince',{time:formatTime(cluster.incident.startedAt,{dateStyle:'medium',timeStyle:'short'})})) : '';
    const affected = node('ul',null,'upstream-services');
    for (const item of cluster.services) {
      const entry = node('li');
      const link = node('a',serviceName(item.id));
      link.href = serviceHref(item.id);
      entry.append(link,node('small',t(evidenceKey(item))));
      affected.append(entry);
    }
    row.append(incidentLink(cluster),since,affected);
    panel.append(row);
  }
  panel.append(node('p',t('upstreamCaveat'),'service-group-note'));
  return [panel];
}
// On a card: which provider incident this service's problem may be tied to.
function upstreamLines(id) {
  const lines = (upstream?.clusters || []).flatMap(cluster=>cluster.services.filter(item=>item.id===id).map(item=>{
    const line = node('p',null,'upstream-line');
    line.append(node('span',t('upstreamMaybe')),incidentLink(cluster),node('small',t(evidenceKey(item))));
    return line;
  }));
  for (const item of (upstream?.unmatched || []).filter(entry=>entry.id===id)) {
    lines.push(node('p',t('upstreamNamedOnly',{provider:providerName(item.provider),regions:item.regions.join(', ')||'—'}),'upstream-line'));
  }
  return lines;
}
function buildCards(ids,heading='h2') {
  return ids.map(id=>{
    const name = displayName(id);
    const source = sources?.get(id);
    const card = node('article',null,'reading ai-card');
    card.id = 'ai-provider-'+id;
    card.dataset.service = id;
    card.tabIndex = -1;
    const header = node('div',null,'ai-card-header');
    const mark = vendorMark(id,serviceCatalog[id].mark,'ai-mark');
    const identity = node('div',null,'ai-identity');
    identity.append(node(heading,name));
    if (source?.url) identity.append(official(source));
    header.append(mark,identity,badge(source));
    card.append(header);
    if (probeDown(source?.probe)) {
      card.append(node('p',t(reported(source)?'probeConfirms':'probeUnreported'),'ai-notice probe-alert'));
    }
    if (source?.headline || source?.description && source.state !== 'none') {
      card.append(providerText('p',source.headline || source.description,'ai-notice'));
    }
    card.append(...upstreamLines(id));
    function componentRow(component) {
      const row = node('div',null,'ai-component');
      const bilingual=component.name.match(/^(.+?)\s*\(([^()]+)\)$/u);
      const localized=bilingual && /\p{Script=Han}/u.test(bilingual[1]) && /^[\p{Script=Latin}\d]/u.test(bilingual[2]) &&
        !/\p{Script=Han}/u.test(bilingual[2]);
      const name=localized?localName({zh:bilingual[1],en:bilingual[2]},document.documentElement.lang):component.name;
      const label=providerText('span',name);
      if (localized) label.title=component.name;
      row.append(label,badge({availability:source.availability,state:component.status},{time:false}));
      return row;
    }
    if (source?.components?.length) {
      const components = [...source.components].sort((a,b)=>Number(a.status==='operational')-Number(b.status==='operational'));
      card.append(...components.slice(0,4).map(componentRow));
      if (components.length > 4) {
        const details = node('details');
        details.append(node('summary',t('aiComponents',{n:components.length-4})),...components.slice(4).map(componentRow));
        card.append(details);
      }
    } else if (source?.componentCount) {
      card.append(node('small',t('loading'),'components-loading'));
    } else if (source?.fetchedAt) {
      card.append(node('small',t('aiChecked',{time:formatTime(source.fetchedAt,{dateStyle:'medium',timeStyle:'short'})})));
    }
    card.append(probeLine(source?.probe,id),...reachLines(id));
    const links = node('div',null,'ai-links');
    for (const [slug,profile] of Object.entries(serviceProfiles).filter(([,profile])=>profile.provider===id)) {
      const link = node('a',profile.name+' →');
      link.href = viewHref('network/'+slug);
      links.append(link);
    }
    const follow = node('button',null,'quiet-action ai-follow');
    follow.type = 'button';
    const key = 'ai:'+id;
    const showFollow = ()=> {
      const active = isFollowed(key);
      follow.textContent = (active?'★ ':'☆ ') + t(active?'following':'follow');
      follow.setAttribute('aria-pressed',String(active));
      follow.setAttribute('aria-label',t(active?'following':'follow')+' '+name);
    };
    follow.onclick = ()=>{toggleFollow(key);showFollow();};
    showFollow();
    links.append(follow);
    card.append(links);
    return card;
  });
}
// Maintenance is announced work, not a problem being reported; it keeps its own badge.
const reported = source=>Boolean(source && (source.availability==='fresh' || source.availability==='stale') && !healthy.has(source.state));
const inMaintenance = source=>['maintenance','under_maintenance'].includes(source?.state);
// Nor is an incident that has been open for weeks: it has its own badge, as on the overview.
const problem = source=>reported(source) && !inMaintenance(source) && source.state !== 'longRunning';
const isProbeOnly = id=>Object.hasOwn(probeOnlyCatalog,id);
const probeOf = id=>isProbeOnly(id) ? probeOnly?.get(id)?.probe : sources?.get(id)?.probe;
const issue = id=>isProbeOnly(id) ? probeDown(probeOf(id)) : problem(sources?.get(id)) || probeDown(probeOf(id));
const allIds = ()=>[...Object.keys(names),...Object.keys(probeOnlyCatalog)];
const categoryOf = id=>isProbeOnly(id) ? probeOnlyCatalog[id].category || 'probe' : serviceCatalog[id].category;
// A service's name in the interface language, where the catalog has one (华为云), else its own name.
const displayName = id=>{
  const entry = isProbeOnly(id) ? probeOnlyCatalog[id] : serviceCatalog[id];
  return localName(entry?.names,document.documentElement.lang,entry?.name || names[id] || id);
};
const statusBadge = id=>isProbeOnly(id) ? probeBadge(probeOf(id)) :
  reported(sources?.get(id)) || !probeDown(probeOf(id)) ? badge(sources?.get(id)) : probeBadge(probeOf(id));
// How bad a service looks right now, for putting problems first: official severity, then failing probes.
const severityRank = {critical:5,major_outage:5,major:4,partial_outage:4,minor:3,degraded_performance:3,reported:3,maintenance:1,under_maintenance:1};
function severity(id) {
  const official = isProbeOnly(id) ? 0 : reported(sources?.get(id)) ? severityRank[sources.get(id).state] || 2 : 0;
  return Math.max(official,probeDown(probeOf(id)) ? 4 : 0);
}

// Providers without readable official status: only what the independent probe saw.
function probeOnlyCard(id) {
  const entry = probeOnlyCatalog[id];
  const probe = probeOf(id);
  const card = node('article',null,'reading ai-card');
  card.id = 'ai-provider-'+id;
  card.dataset.service = id;
  card.tabIndex = -1;
  const header = node('div',null,'ai-card-header');
  const mark = vendorMark(id,entry.mark,'ai-mark');
  const identity = node('div',null,'ai-identity');
  identity.append(node('h3',displayName(id)),official({url:entry.url}));
  header.append(mark,identity,probeBadge(probe));
  card.append(header);
  if (probeDown(probe)) card.append(node('p',t('probeOnlyDown'),'ai-notice probe-alert'));
  card.append(...upstreamLines(id),probeLine(probe,id),node('p',t('probeOnlyNote'),'service-group-note'));
  return card;
}

// Directory state: filters live in the URL so a view can be shared; expanded rows survive refreshes.
const directory = {query:'',category:'',problems:false,mine:false,all:false};
const expanded = new Set();
const pageSize = 24;
function directoryIds() {
  const query = directory.query.trim().toLowerCase();
  const order = allIds();
  return order.filter(id=>{
    if (directory.category && categoryOf(id)!==directory.category) return false;
    if (directory.problems && !issue(id)) return false;
    if (directory.mine && (isProbeOnly(id) || !isFollowed('ai:'+id))) return false;
    if (!query) return true;
    const entry = isProbeOnly(id) ? probeOnlyCatalog[id] : serviceCatalog[id];
    return [id,entry.name,...Object.values(entry.names || {}),displayName(id),t('serviceGroup_'+categoryOf(id)),new URL(entry.url).hostname,
      ...Object.values(reachTargets).filter(target=>target.service===id).map(target=>target.host)]
      .some(value=>value?.toLowerCase().includes(query));
  }).sort((a,b)=>severity(b)-severity(a) || order.indexOf(a)-order.indexOf(b));
}
function syncUrl() {
  const params = new URLSearchParams();
  if (directory.category) params.set('category',directory.category);
  if (directory.problems) params.set('problems','1');
  if (directory.mine) params.set('mine','1');
  if (directory.query) params.set('q',directory.query);
  setAddress(viewHref('services',params),{replace:true});
}
// Compact columns for one row: independent probe and reachability by region.
function probeCell(id) {
  const probe = probeOf(id);
  const cell = node('span',null,'dir-probe');
  if (!probe) cell.append(node('small',t('probeState_waiting')));
  else if (probe.state==='up') cell.append(node('small',t('edgeProbeLatency',{ms:probe.ms})));
  else cell.append(probeBadge(probe));
  cell.title = t('probeLabel');
  return cell;
}
function reachCell(id) {
  const cell = node('span',null,'dir-reach');
  const hosts = Object.entries(reachTargets).filter(([,target])=>target.service===id);
  if (!hosts.length) return cell;
  const overviews = hosts.map(([key])=>reachOverview(reach?.get(key)));
  const blocked = [...new Set(overviews.flatMap(overview=>[...overview.blocked,...overview.partial]))];
  const refused = [...new Set(overviews.flatMap(overview=>overview.forbidden))];
  const measured = Math.max(0,...overviews.map(overview=>overview.measured.length));
  cell.title = t('reachTitle');
  if (!measured) cell.append(node('small',t('reachState_waiting')));
  else if (!blocked.length && refused.length) cell.append(node('small',t('dirReachRefused',{regions:listRegions(refused)})));
  else if (!blocked.length) cell.append(node('small',t('dirReachAll',{n:measured})));
  else cell.append(node('small',t('dirReachLimited',{regions:listRegions(blocked)}),'dir-reach-limited'));
  return cell;
}
function followButton(id) {
  const follow = node('button',null,'quiet-action ai-follow dir-follow');
  follow.type = 'button';
  const key = 'ai:'+id;
  const active = isFollowed(key);
  follow.textContent = active?'★':'☆';
  follow.setAttribute('aria-pressed',String(active));
  follow.setAttribute('aria-label',t(active?'following':'follow')+' '+displayName(id));
  follow.title = t(active?'following':'follow');
  follow.onclick = ()=>toggleFollow(key);
  return follow;
}
function directoryRow(id) {
  const row = node('article',null,'dir-row');
  row.id = 'service-row-'+id;
  row.dataset.service = id;
  // The row's tint is its worst reading: red for an outage or a failed probe, amber for a minor problem.
  if (issue(id)) row.dataset.issue = !probeDown(probeOf(id)) && officialTone(sources?.get(id)) === 'minor' ? 'minor' : 'outage';
  const main = node('div',null,'dir-main');
  const toggle = node('button',null,'dir-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-expanded',String(expanded.has(id)));
  toggle.setAttribute('aria-controls','service-detail-'+id);
  const mark = vendorMark(id,isProbeOnly(id) ? probeOnlyCatalog[id].mark : serviceCatalog[id].mark,'ai-mark');
  const label = node('span',null,'dir-name');
  label.append(node('strong',displayName(id)),node('small',t('serviceGroup_'+categoryOf(id))));
  toggle.append(mark,label);
  toggle.onclick = ()=>{
    if (expanded.has(id)) expanded.delete(id);
    else expanded.add(id);
    renderDirectory();
    if (expanded.has(id) && sources && !detailed) void refresh({force:true});
    $('service-row-'+id)?.querySelector('.dir-toggle')?.focus({preventScroll:true});
  };
  main.append(toggle,node('span',null,'dir-official'),probeCell(id),reachCell(id));
  // Each column says one thing: the official page here, the independent probe in its own column.
  main.querySelector('.dir-official').append(isProbeOnly(id) ? node('small',t('dirNoOfficial')) : badge(sources?.get(id)));
  if (!isProbeOnly(id)) main.append(followButton(id));
  row.append(main);
  if (expanded.has(id)) {
    const detail = node('div',null,'dir-detail');
    detail.id = 'service-detail-'+id;
    detail.append(isProbeOnly(id) ? probeOnlyCard(id) : buildCards([id],'h3')[0]);
    row.append(detail);
  }
  return row;
}
// The toolbar is built once and kept, so typing and focus survive the minute-by-minute refresh.
let toolbar;
function buildToolbar() {
  toolbar = node('div',null,'dir-toolbar');
  const search = node('input',null,'dir-search');
  search.type = 'search';
  search.id = 'directorySearch';
  search.placeholder = t('dirSearch');
  search.setAttribute('aria-label',t('dirSearch'));
  search.value = directory.query;
  search.oninput = ()=>{
    directory.query = search.value;
    syncUrl();
    renderDirectory();
  };
  const chips = node('div',null,'dir-chips');
  chips.setAttribute('role','group');
  chips.setAttribute('aria-label',t('navServiceGroups'));
  const toggles = node('div',null,'dir-chips dir-toggles');
  toolbar.append(search,chips,toggles);
  $('servicesToolbar').replaceChildren(toolbar);
}
function updateToolbar() {
  if (!toolbar) buildToolbar();
  const search = toolbar.querySelector('.dir-search');
  if (document.activeElement!==search && search.value!==directory.query) search.value = directory.query;
  search.placeholder = t('dirSearch');
  const [chips,toggles] = toolbar.querySelectorAll('.dir-chips');
  const ids = allIds();
  const chip = (label,pressed,onclick,count)=>{
    const button = node('button',label,'quiet-action dir-chip');
    button.type = 'button';
    button.setAttribute('aria-pressed',String(pressed));
    if (count) button.append(node('span',String(count),'dir-chip-count'));
    button.onclick = onclick;
    return button;
  };
  const pick = category=>()=>{
    directory.category = directory.category===category ? '' : category;
    syncUrl();
    render();
  };
  chips.replaceChildren(chip(t('servicesAll'),!directory.category,pick('')),
    ...[...serviceCategories,'probe'].map(category=>chip(t('serviceGroup_'+category),directory.category===category,pick(category),
      ids.filter(id=>categoryOf(id)===category && issue(id)).length)));
  const followed = Object.keys(names).filter(id=>isFollowed('ai:'+id)).length;
  toggles.replaceChildren(
    chip(t('dirProblems',{n:ids.filter(issue).length}),directory.problems,()=>{directory.problems=!directory.problems;syncUrl();renderDirectory();}),
    chip(t('servicesFollowed',{n:followed}),directory.mine,()=>{directory.mine=!directory.mine;syncUrl();renderDirectory();}));
}
function renderDirectory() {
  updateToolbar();
  const ids = directoryIds();
  const filtered = directory.query || directory.category || directory.problems || directory.mine;
  const shown = filtered || directory.all ? ids : ids.slice(0,pageSize);
  const list = node('div',null,'dir-list');
  list.setAttribute('aria-live','polite');
  const head = node('div',null,'dir-head');
  head.setAttribute('aria-hidden','true');
  head.append(node('span',t('dirService')),node('span',t('aiOfficialLabel')),node('span',t('probeLabel')),node('span',t('reachNav')),node('span'));
  list.append(head,...shown.map(directoryRow));
  if (!ids.length) list.append(node('p',directory.mine ? t('servicesFollowedEmpty') : t('noMatch'),'service-group-note'));
  if (shown.length<ids.length) {
    const more = node('button',t('dirShowAll',{n:ids.length}),'quiet-action dir-more');
    more.type = 'button';
    more.onclick = ()=>{directory.all=true;renderDirectory();};
    list.append(more);
  }
  // The reachability table is rebuilt too: it keeps the focused cell and, on a phone, how far it was scrolled.
  const table = $('service-group-reach');
  const left = table?.querySelector('.reach-scroll').scrollLeft || 0;
  const focused = table?.contains(document.activeElement) && document.activeElement.dataset.cell;
  $('servicesGrid').replaceChildren(list,reachSection());
  $('service-group-reach').querySelector('.reach-scroll').scrollLeft = left;
  if (focused) $('service-group-reach').querySelector('[data-cell="'+focused+'"]')?.focus({preventScroll:true});
}
// Key hosts against every region: one row per host, one cell per region. A measured cell opens the list of its probes.
function reachSection() {
  const section = node('section',null,'service-group');
  section.id = 'service-group-reach';
  section.setAttribute('aria-labelledby','service-group-heading-reach');
  const heading = node('h2',t('reachTitle'),'service-group-heading');
  heading.id = 'service-group-heading-reach';
  const table = node('table',null,'reach-table');
  const head = node('tr');
  head.append(node('th',t('reachHost')),...reachRegions.map(region=>node('th',regionLabel(region))));
  const thead = node('thead');
  thead.append(head);
  const body = node('tbody');
  for (const [key,target] of Object.entries(reachTargets)) {
    const entry = reach?.get(key);
    const row = node('tr');
    const name = node('th');
    name.scope = 'row';
    const link = node('a',null,'reach-host');
    link.href = serviceHref(target.service);
    link.dataset.cell = key;
    link.append(node('strong',target.host,'mono'),node('small',names[target.service]));
    name.append(link);
    row.append(name);
    for (const region of reachRegions) {
      const cell = entry?.regions?.[region];
      const state = !entry ? 'waiting' : cell?.total ? cell.state : 'unknown';
      const td = node('td',null,'reach-cell');
      td.dataset.state = state;
      const mark = {reachable:'✓',partial:'◐',blocked:'✕',stale:'…',unknown:'–',waiting:'…'}[state];
      const reading = [node('span',mark,'reach-mark'),node('small',cell?.total ? cell.reachable+'/'+cell.total+(cell.forbidden?' · 403':'') : t('reachState_'+state))];
      const label = regionLabel(region)+': '+t('reachState_'+state)+(cell?.forbidden?' · HTTP 403':'');
      if (cell?.total) {
        const open = openCell?.id===key && openCell.region===region;
        const button = node('button');
        button.type = 'button';
        button.dataset.cell = key+':'+region;
        button.title = cellFacts(entry,region).join('\n');
        button.setAttribute('aria-label',target.host+' · '+label);
        button.setAttribute('aria-expanded',String(open));
        if (open) button.setAttribute('aria-controls','reachDetail');
        button.onclick = ()=>{
          openCell = open ? null : {id:key,region};
          if (openCell && !detailed) void refresh({force:true});
          renderDirectory();
        };
        button.append(...reading);
        td.append(button);
      } else {
        td.setAttribute('aria-label',label);
        td.append(...reading);
      }
      row.append(td);
    }
    body.append(row);
    if (openCell?.id===key && entry?.regions?.[openCell.region]?.total) body.append(reachDetail(entry,openCell.region));
  }
  table.append(thead,body);
  const scroller = node('div',null,'reading reach-scroll');
  scroller.append(table);
  const checked = [...(reach?.values() || [])].map(entry=>entry.checkedAt).sort().at(-1);
  section.append(heading,node('p',t('reachNote')+(checked?' '+t('aiChecked',{time:formatTime(checked,{dateStyle:'medium',timeStyle:'short'})}):''),
    'service-group-note'),scroller);
  return section;
}
// Without an answer yet: still loading, or (offline, or the request failed) nothing to show.
const waitingText = ()=>t(request || navigator.onLine && !lastRequest ? 'loading' : 'unavailable');
function servicesSummary() {
  const ids = allIds();
  const issues = ids.filter(issue).sort((a,b)=>severity(b)-severity(a));
  const summary = node('p',sources ? t(issues.length ? 'servicesIssues' : 'servicesAllClear',{n:ids.length,issues:issues.length}) : waitingText(),'services-summary');
  if (issues.length) {
    const list = node('span',null,'services-issue-links');
    for (const id of issues) {
      const link = node('a',displayName(id));
      link.href = serviceHref(id);
      list.append(link);
    }
    summary.append(' ',list);
  }
  return summary;
}
// Upstream links stay one line until opened, unless one involves a problem from the last day.
function upstreamFold() {
  const panel = upstreamPanel(allIds())[0];
  if (!panel) return [];
  const fold = node('details',null,'upstream-fold');
  const count = upstream.clusters.length;
  const recent = upstream.clusters.some(cluster=>cluster.services.some(item=>Date.now()-Date.parse(item.startedAt)<86400000));
  fold.open = recent || upstreamOpen;
  fold.ontoggle = ()=>{upstreamOpen = fold.open;};
  fold.append(node('summary',t('upstreamSummary',{n:count})),panel);
  return [fold];
}
let upstreamOpen = false;
// Home page: every service that reports a problem, across all categories, and a count of the rest.
function homeLists() {
  const ids = allIds();
  const issues = ids.filter(issue).sort((a,b)=>severity(b)-severity(a));
  const rows = issues.slice(0,8).map(id=>{
    const item = node('a',null,'ai-component');
    item.href = serviceHref(id);
    item.append(node('span',displayName(id)),statusBadge(id));
    return item;
  });
  const clusters = upstream?.clusters || [];
  if (clusters.length) {
    const hint = node('a',null,'ai-component upstream-home');
    hint.href = viewHref('services');
    hint.append(node('span',t('upstreamHome',{provider:clusters.map(cluster=>providerName(cluster.provider))
      .filter((name,index,all)=>all.indexOf(name)===index).join(' / '),
      services:[...new Set(clusters.flatMap(cluster=>cluster.services.map(item=>serviceName(item.id))))].join(', ')})));
    rows.unshift(hint);
  }
  const rest = node('div',null,'ai-component services-rest');
  rest.append(node('span',sources ? t(issues.length ? 'servicesOthersClear' : 'servicesAllClearShort',{n:ids.length-issues.length}) : waitingText()));
  $('cloudServiceList').replaceChildren(...rows,rest);
  // The ongoing card counts cloud incidents; services with problems get their own line beside it.
  const line = $('serviceOutages');
  line.hidden = !sources || !issues.length;
  if (sources || lastRequest && !request) line.parentElement.classList.remove('awaiting-services');
  line.textContent = issues.length ? t('homeServiceIssues',{n:issues.length}) : '';
}
// Before the first /api/ai-status answer the rows are loading, not empty.
const noData = ()=>node('span',t(!sources && request ? 'diagnosisLoading' : 'diagnosisNoData'),'service-status unknown');
const observedAt = time=>time ? node('small',t('diagnosisObserved',{time:formatTime(time,{dateStyle:'medium',timeStyle:'short'})}),'diagnosis-time') : null;
const browserTone = {reached:'operational',partial:'degraded',failed:'degraded',manual:'unknown',running:'unknown'};
function diagnosisReading(row) {
  const reading = node('div',null,'diagnosis-reading');
  const add = (...items)=>reading.append(...items.filter(Boolean));
  if (row.id==='official') {
    if (row.state==='none') add(noData());
    else add(badge(row.status,{time:false}),row.stale ? node('small',t('stale'),'diagnosis-detail') : null,observedAt(row.time));
  } else if (row.id==='edge') {
    if (row.state==='none') add(noData());
    else add(probeBadge(row.probe),node('small',probeSentence(row.probe),'diagnosis-detail'),observedAt(row.time));
  } else if (row.id==='reach') {
    if (row.state==='none') add(noData(),row.tracked ? null : node('small',t('diagnosisReachUntracked'),'diagnosis-detail'));
    for (const target of row.targets) {
      const line = node('div',null,'diagnosis-target');
      line.append(...[row.targets.length>1 ? node('span',target.host,'diagnosis-host') : null,reachBadge(target.overview.state),
        node('small',reachSummaryText(target.overview),'diagnosis-detail'),
        target.cn ? node('small',regionLabel('cn')+' · '+(target.overview.forbidden.includes('cn') ?
          t('diagnosisAll403',{n:target.cn.total}) : t('reachProbes',{n:target.cn.reachable,total:target.cn.total})),'diagnosis-detail') : null,
        observedAt(target.time)].filter(Boolean));
      reading.append(line);
    }
  } else {
    if (row.state==='none') add(node('span',t('diagnosisBrowser_none'),'service-status unknown'),node('small',t('diagnosisBrowserHint'),'diagnosis-detail'));
    else {
      const parts = [t('diagnosisBrowserAnswered',{n:row.answered,total:row.total})];
      if (row.timedOut) parts.push(t('diagnosisBrowserTimedOut',{n:row.timedOut}));
      if (row.unreadable) parts.push(t('diagnosisBrowserUnreadable',{n:row.unreadable}));
      if (row.manual) parts.push(t('diagnosisBrowserManual',{n:row.manual}));
      add(node('span',t('diagnosisBrowser_'+row.state),'service-status '+(browserTone[row.state] || 'unknown')),
        node('small',parts.join(' · '),'diagnosis-detail'),observedAt(row.time));
    }
  }
  return reading;
}
function diagnosisPlace(row) {
  if (row.id==='official') return t('diagnosisOfficialPlace',{host:row.host || '—'});
  if (row.id==='edge') return (row.places.length ? t('diagnosisEdgePlaces',{places:placeList(row.places)}) : t('diagnosisEdgePlace'))+(row.host ? ' · '+row.host : '');
  if (row.id==='reach') return row.targets.length===1 ? t('diagnosisReachPlace',{host:row.targets[0].host}) : t('diagnosisReachPlaceMany');
  return t('diagnosisBrowserPlace');
}
const diagnosisLabels = {official:'aiOfficialLabel',edge:'probeLabel',reach:'diagnosisReach',browser:'diagnosisBrowser'};
// The service page's evidence panel (public/service-diagnosis.js): four rows, each with where and when it was seen.
function renderDiagnosis(service,profile,source,status) {
  const rows = diagnosisRows({profile,source,status,reach,
    browser:browserChecks.service===service ? browserChecks.records : []});
  const list = node('ul',null,'diagnosis-rows');
  for (const row of rows) {
    const item = node('li',null,'diagnosis-row');
    item.dataset.row = row.id;
    const label = node('div',null,'diagnosis-label');
    label.append(node('strong',t(diagnosisLabels[row.id])),node('small',diagnosisPlace(row),'diagnosis-place'));
    item.append(label,diagnosisReading(row));
    list.append(item);
  }
  $('serviceDiagnosis').replaceChildren(node('h2',t('diagnosisTitle',{name:profile.name})),node('p',t('diagnosisNote'),'diagnosis-note'),list);
}
// The provider's source, and its status scoped to the service's component when the profile names one.
function officialStatus(profile) {
  const source = sources?.get(profile.provider);
  const component = profile.component && source?.components?.find(item=>item.name===profile.component);
  return {source,status:profile.component && source ? {...source,state:component?.status} : source};
}
// Only the panel redraws: browser checks update many times a second during a batch.
document.addEventListener('isup-browser-checks',event=>{
  browserChecks = event.detail;
  const [page,service] = route().parts;
  const profile = page==='network' && service===browserChecks.service ? serviceProfiles[service] : null;
  if (!profile?.provider) return;
  const {source,status} = officialStatus(profile);
  renderDiagnosis(service,profile,source,status);
});
// check.js may have loaded first; ask it for the checks it already has.
document.dispatchEvent(new CustomEvent('isup-browser-checks-request'));
function render() {
  if (sources) document.dispatchEvent(new CustomEvent('isup-ai-data',{detail:[...sources.values()]}));
  const active=document.activeElement;
  const focused=active?.closest('#servicesGrid .ai-card');
  const href=active?.getAttribute('href');
  const selector=active?.matches('summary')?'summary':active?.matches('.ai-follow')?'.ai-follow':null;
  const opened = new Set([...document.querySelectorAll('#servicesGrid details[open]')].map(details=>details.closest('article')?.dataset.service));
  $('servicesTitle').textContent = directory.category ? t('serviceGroup_'+directory.category) : t('directoryTitle');
  $('servicesSummary').replaceChildren(servicesSummary(),...upstreamFold());
  renderDirectory();
  for (const id of opened) {
    const details = $('ai-provider-'+id)?.querySelector('details');
    if (details) details.open = true;
  }
  if (focused) {
    const card=$(focused.id);
    const target=selector?card?.querySelector(selector):href?
      [...(card?.querySelectorAll('a') || [])].find(link=>link.getAttribute('href')===href):card;
    target?.focus({preventScroll:true});
  }
  homeLists();
  const [page,service] = route().parts;
  const strip = $('serviceOfficial');
  const assessment=$('assessmentOfficial');
  const profile=page==='network' && Object.hasOwn(serviceProfiles,service)?serviceProfiles[service]:null;
  const provider=profile?.provider;
  strip.hidden = !provider;
  $('serviceDiagnosis').hidden = !provider;
  if (!provider) {
    assessment.replaceChildren(node('span',t('aiOfficialLabel')),node('span',t('scoreUnknown'),'service-status unknown'));
    return;
  }
  const {source,status} = officialStatus(profile);
  const scoped=profile.component;
  const text = providerText('span',scoped?'':source?.headline || source?.description || '', 'service-official-note');
  strip.replaceChildren(node('strong',(scoped?profile.name:names[provider])+' · '+t('aiOfficialLabel')),badge(status),text);
  assessment.replaceChildren(node('span',(scoped?profile.name:names[provider])+' · '+t('aiOfficialLabel')),badge(status));
  if (source?.url) strip.append(official(source));
  renderDiagnosis(service,profile,source,status);
}
function relevant() {
  const [page,service] = route().parts;
  return ['cloud','services','region','watch'].includes(page) || (page==='network' && Object.hasOwn(serviceProfiles,service) && serviceProfiles[service].provider);
}
function needsDetails() {
  const [page,service] = route().parts;
  return expanded.size>0 || Boolean(openCell) || page==='network' && Object.hasOwn(serviceProfiles,service);
}
async function refresh({force=false}={}) {
  if (!navigator.onLine || !relevant() || request || !force && Date.now()-lastRequest<55000) return;
  const controller=new AbortController();
  request=controller;
  lastRequest = Date.now();
  if (!sources) render();
  let received = false;
  try {
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(22000)]);
    const full = needsDetails();
    const response = await fetch(full ? '/api/ai-status' : '/api/ai-status?view=summary',{signal});
    if (!response.ok) throw Error('Unavailable');
    const body = await response.json();
    if (!Array.isArray(body.services) || !body.services.some(service=>Object.hasOwn(names,service?.id))) throw Error('Invalid response');
    if (request!==controller || !navigator.onLine) return;
    sources = new Map(body.services.filter(service=>Object.hasOwn(names,service?.id)).map(source=>[source.id,source]));
    detailed = full;
    probeOnly = new Map((Array.isArray(body.probeOnly) ? body.probeOnly : [])
      .filter(entry=>Object.hasOwn(probeOnlyCatalog,entry?.id)).map(entry=>[entry.id,entry]));
    upstream = body.upstream && Array.isArray(body.upstream.clusters) && Array.isArray(body.upstream.unmatched) ? body.upstream : null;
    reach = new Map((Array.isArray(body.reach) ? body.reach : [])
      .filter(entry=>Object.hasOwn(reachTargets,entry?.id) && entry.regions && typeof entry.regions==='object').map(entry=>[entry.id,entry]));
    received = true;
  } catch {
    if (request===controller) retainSources();
  } finally {
    if (request===controller) {
      request=null;
      // Something opened while the summary was on its way still needs its details.
      if (received && !detailed && needsDetails()) void refresh({force:true});
      render();
      if (awaited && detailed) {showProvider(awaited);awaited=null;}
    }
  }
}
function retainSources() {
  if (sources) sources=new Map([...sources].map(([id,source])=>[id,{...source,availability:source.fetchedAt?'stale':'unavailable'}]));
}
function showProvider(provider) {
  requestAnimationFrame(()=>{
    $('service-row-'+provider)?.scrollIntoView({block:'start'});
    $('ai-provider-'+provider)?.focus({preventScroll:true});
  });
}
// A reader who has started to scroll or type is not moved.
for (const type of ['wheel','touchmove','keydown','pointerdown']) window.addEventListener(type,()=>{awaited=null;},{passive:true});
function renderRoute() {
  awaited = null;
  const {parts:[page],params} = route();
  if (page === 'services') {
    // Older links: ?group=<category> filtered a section, ?group=china meant the reachability section.
    const group = params.get('group')==='china' ? 'reach' : params.get('group');
    const category = params.get('category') || (group && group!=='reach' ? group : '');
    directory.category = [...serviceCategories,'probe'].includes(category) ? category : '';
    directory.problems = params.get('problems')==='1';
    directory.mine = params.get('mine')==='1';
    directory.query = params.get('q') || '';
    const provider = params.get('provider');
    if (Object.hasOwn(names,provider) || Object.hasOwn(probeOnlyCatalog,provider)) {
      expanded.add(provider);
      directory.all = true;
    }
    render();
    if (group==='reach') requestAnimationFrame(()=>$('service-group-reach')?.scrollIntoView({block:'start'}));
    if (expanded.has(provider)) {
      showProvider(provider);
      awaited = detailed ? null : provider;
    }
  } else render();
  // Opening a service from a link needs its details now, not at the next minute.
  void refresh({force:Boolean(sources) && !detailed && needsDetails()});
}
onRoute(renderRoute);
document.addEventListener('isup-watch',()=>render());
window.addEventListener('offline',()=>{
  request?.abort();
  request=null;
  retainSources();
  render();
});
window.addEventListener('online',()=>{lastRequest=0;void refresh();});
document.addEventListener('isup-settings',render);
document.addEventListener('visibilitychange',()=>{if (!document.hidden) void refresh();});
setInterval(()=>{if (!document.hidden) void refresh();},60000);
renderRoute();
