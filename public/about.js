import {byId,element} from './dom.js';
import {assessmentDeductions} from './egress-assessment.js';
import {formatTime,t} from './shell.js';
import {cloudName,listSeparator} from './registry.js';
import {probeOnlyCatalog,serviceCatalog} from './service-catalog.js';

const sourceRows = new Map();
let cloudHealth;
let health;
let lastCheck=0;
let healthRequest;
const supportedChannels={webhook:'Webhook',email:'watchEmail',telegram:'Telegram',push:'aboutHealthPush'};


function descriptionRows(id,entries) {
  const rows=entries.map(([label,detail,tone])=>{
    const row=document.createElement('div');
    if (tone) row.dataset.confidence=tone;
    row.append(element('dt',label),element('dd',detail));
    return row;
  });
  byId(id).replaceChildren(...rows);
}

export function renderAboutCopy() {
  descriptionRows('aboutConfidence',['confirmed','estimate','clue','missing'].map(key=>[t('aboutConfidence_'+key),t('aboutEvidence_'+key),key]));
  descriptionRows('aboutScoring',[[t('aboutMismatch'),t('aboutZero')],...Object.entries(assessmentDeductions)
    .map(([factor,points])=>[t('factor_'+factor),'−'+points])]);
  descriptionRows('aboutMethods',['egress','dns','rtc','relay','dnsCompare','probe','speed','registry','observe'].map(key=>[t(key==='observe'?'observeNav':'aboutMethod_'+key),t('aboutHow_'+key)]));
  // Cloudflare adds its analytics script to the pages it serves (a setting of the zone, not part of this repository), so
  // the page says so exactly when the script is there.
  const analytics=document.querySelector('script[data-cf-beacon],script[src*="cloudflareinsights.com"]');
  descriptionRows('aboutPrivacyRows',['local','worker','thirdParty',...(analytics?['analytics']:[])].map(key=>[t('aboutPrivacy_'+key),t('aboutAccess_'+key)]));
  descriptionRows('aboutApiRows',[
    ['GET /api/status',t('aboutApi_cloud')],['GET /api/incidents?vendor=&region=',t('aboutApi_incidents')],
    ['GET /api/health',t('aboutApi_health')],['GET /api/reliability',t('aboutApi_reliability')],['GET /api/ip/{ip}',t('aboutApi_ip')],['GET /api/prefix/{cidr}',t('aboutApi_prefix')],['GET /api/asn/{asn}',t('aboutApi_asn')],['GET /api/ipdb/manifest',t('aboutApi_manifest')],['POST /api/ip/{ip}/verify',t('aboutApi_verify')],['POST /api/ip/{ip}/feedback',t('aboutApi_feedback')],['GET /api/ip-lists?ip=',t('aboutApi_ipLists')],['GET /api/ai-status',t('aboutApi_ai')],
    ['GET /api/maintenance',t('aboutApi_maintenance')],['GET /api/observe',t('observeNav')],['GET /api/region-history?region=',t('regionVendorTrends')],['GET /api/tools/rdap?target=',t('whois')],
    ['GET /api/tools/bgp?target=',t('bgp')],['GET /feed.xml?w=',t('aboutApi_rss')],
    ['GET /badge/{type}/{id}.svg',t('watchBadge')],
  ]);
  renderHealth();
  renderReliability();
}

export function renderAboutSources(providers,sources,loading) {
  const relativeTime=new Intl.RelativeTimeFormat(document.documentElement.lang,{numeric:'auto'});
  let fresh=0;
  for (const provider of providers) {
    if (!sourceRows.has(provider.id)) {
      const row=element('li','');
      row.dataset.vendor=provider.id;
      const identity=element('div','','about-source-identity');
      const name=element('strong','');
      const link=element('a',provider.url);
      link.href=provider.url;
      link.target='_blank';
      link.rel='noopener noreferrer';
      identity.append(name,link);
      const time=element('time','—');
      const state=element('span','','service-status');
      row.append(identity,time,state);
      byId('aboutSourceList').append(row);
      sourceRows.set(provider.id,{name,time,state});
    }
    const {name,time,state}=sourceRows.get(provider.id);
    name.textContent=cloudName(provider.id,document.documentElement.lang);
    const source=sources.get(provider.id);
    const status=source?.availability;
    const fetched=Date.parse(source?.fetchedAt);
    if (status==='fresh') fresh++;
    state.textContent=t(loading?'getting':status==='fresh'?'updated':status==='stale'?'dataStale':'sourceUnavailable');
    state.className='service-status '+(status==='fresh'?'operational':'unknown');
    if (Number.isFinite(fetched)) {
      const seconds=Math.max(0,Math.floor((Date.now()-fetched)/1000));
      time.dateTime=source.fetchedAt;
      time.title=formatTime(fetched,{dateStyle:'medium',timeStyle:'short'});
      time.textContent=seconds<60?relativeTime.format(-seconds,'second'):relativeTime.format(-Math.floor(seconds/60),'minute');
    } else {
      time.removeAttribute('datetime');
      time.removeAttribute('title');
      time.textContent='—';
    }
  }
  cloudHealth={loading,fresh,total:providers.length};
  renderHealth();
  void refreshAboutHealth();
}

const listed=names=>names.join(listSeparator(document.documentElement.lang));
const serviceLabel=id=>(serviceCatalog[id] || probeOnlyCatalog[id])?.name || id;
function healthCard(id,label,status,detail,tone='unknown') {
  const card=element('div','');
  card.dataset.health=id;
  const description=element('dd','');
  description.append(element('span',status,'service-status '+tone));
  if (detail) description.append(element('small',detail));
  card.append(element('dt',label),description);
  return card;
}
function renderHealth() {
  const offline=!navigator.onLine;
  const {loading=true,fresh=0,total=0}=cloudHealth || {};
  const onlineState=offline?'aboutHealthOffline':healthRequest?'getting':'aboutHealthNoData';
  const cloudStatus=offline?t(onlineState):loading?t('getting'):t('sourcesUpdated',{n:fresh,total});
  const cloudTone=offline || !loading && !fresh?'degraded':!loading && fresh===total?'operational':'unknown';
  const quota=offline?null:health?.probe;
  const alerts=offline?null:health?.alerts;
  const ipdb=offline?null:health?.ipdb;
  const checks=offline?null:health?.checks;
  const services=offline?null:health?.services;
  const clock=at=>formatTime(at,{timeStyle:'short'});
  const quotaStatus=quota ? t('aboutHealthQuota',{n:quota.remaining,total:quota.limit}) :
    t(offline || healthRequest ? onlineState : 'aboutHealth_unknown');
  const quotaInfo=quota && Number.isFinite(quota.resetAt) ? t('aboutHealthReset',{time:clock(quota.resetAt)}) :
    t('aboutHealthQuotaScope');
  const alertStatus=alerts ? t('aboutHealthAlert_'+alerts.state) : t(onlineState);
  const channels=alerts?.channels?.filter(kind=>Object.hasOwn(supportedChannels,kind))
    .map(kind=>t(supportedChannels[kind])).join(' · ');
  const alertInfo=alerts?.recentDelivery ? t('aboutHealthDelivered') : Number.isFinite(alerts?.sampledAt) ?
    t('aboutHealthAlertSample',{time:clock(alerts.sampledAt)}) : '';
  byId('aboutHealth').replaceChildren(
    healthCard('cloud',t('aboutHealth_cloud'),cloudStatus,t('aboutRefresh'),cloudTone),
    healthCard('egress',t('aboutHealth_egress'),t(offline?'aboutHealthOffline':'aboutHealth_loaded'),
      t('aboutHealthEgressScope'),offline?'unknown':'operational'),
    healthCard('probe',t('aboutHealth_probe'),quotaStatus,quotaInfo,quota ? quota.remaining ? 'operational' : 'degraded' : 'unknown'),
    healthCard('alerts',t('aboutHealth_alerts'),alertStatus,[channels,alertInfo].filter(Boolean).join(' · '),
      alerts?.state==='collecting' && alerts.recentDelivery ? 'operational' : alerts?.state==='stale'?'degraded':'unknown'),
    healthCard('checks',t('aboutHealth_checks'),checks?.probed ? t('aboutHealthChecksValue',{n:checks.probed,total:checks.total}) :
      t(offline || healthRequest ? onlineState : 'aboutHealthNoData'),
      [checks?.places?.length ? t('aboutHealthChecksPlaces',{places:listed(checks.places.map(place=>[place.region && t('navRegion_'+place.region),place.colo].filter(Boolean).join(' ')))}) : '',
        checks?.unverified?.length ? t('aboutHealthUnverified',{list:listed(checks.unverified.map(serviceLabel))}) : ''].filter(Boolean).join(' · '),
      checks?.state==='fresh'?'operational':checks?.state==='stale'?'degraded':'unknown'),
    healthCard('services',t('aboutHealth_services'),services?.fresh ? t('sourcesUpdated',{n:services.fresh,total:services.total}) :
      t(offline || healthRequest ? onlineState : 'aboutHealthNoData'),
      services?.missing?.length && services.fresh ? t('aboutHealthServicesMissing',{list:listed(services.missing.map(serviceLabel))}) : '',
      services?.state==='stale'?'degraded':services?.state==='fresh' && !services.missing?.length?'operational':'unknown'),
    healthCard('ipdb',t('aboutHealth_ipdb'),ipdb?.version ? t('aboutHealthIpdb_'+ipdb.state,{hours:ipdb.ageHours,version:ipdb.version}) :
      t(offline || healthRequest ? onlineState : 'aboutHealthIpdb_unavailable'),t('aboutHealthIpdbScope'),
      ipdb?.state==='fresh'?'operational':ipdb?.state==='stale'?'degraded':'unknown'),
  );
}

// How well the site does its job (GET /api/reliability). A figure with nothing behind it says so; none is ever estimated.
let figures=null;
let figuresRequest=false;
function renderReliability() {
  const since=byId('aboutReliabilitySince');
  if (!figures) {
    since.textContent=t(!navigator.onLine?'aboutHealthOffline':figuresRequest?'getting':'aboutHealthNoData');
    byId('aboutReliabilityRows').replaceChildren();
    return;
  }
  const {official,probes,major,freshness}=figures;
  since.textContent=figures.since ? t('aboutReliabilityWindow',{n:figures.windowDays})+' · '+
    t('aboutReliabilitySince',{time:formatTime(figures.since,{dateStyle:'medium'})}) : '';
  const none=t('reliabilityNone');
  const rows=[
    ['Official',official.count ? t('reliabilityOfficialValue',{minutes:official.medianMinutes,within:official.withinFive,n:official.count}) : none],
    ['Fresh',freshness.share===null || freshness.hours<1 ? none : t('reliabilityFreshValue',{pct:Math.floor(freshness.share*1000)/10,hours:freshness.hours})],
    ['Probes',probes.outages ? t('reliabilityProbesValue',{n:probes.outages,...probes}) : none],
    ['Major',major.count ? t('reliabilityMajorValue',{n:major.count,noticed:major.noticed}) : none],
  ].map(([key,value])=>{
    const row=element('div','');
    row.dataset.figure=key.toLowerCase();
    const detail=element('dd','');
    detail.append(element('span',value),element('small',t('reliability'+key+'Note')));
    row.append(element('dt',t('reliability'+key)),detail);
    return row;
  });
  byId('aboutReliabilityRows').replaceChildren(...rows);
}
async function refreshReliability() {
  if (figuresRequest || !navigator.onLine) return renderReliability();
  figuresRequest=true;
  renderReliability();
  try {
    const response=await fetch('/api/reliability',{credentials:'omit',signal:AbortSignal.timeout(9000)});
    const data=response.ok ? await response.json() : null;
    if (data?.official && data.probes && data.major && data.freshness) figures=data;
  } catch {}
  figuresRequest=false;
  renderReliability();
}

// The IP database card: version, size, accuracy against RIPE Atlas, and every source with its licence.
let ipdbManifest=null;
function renderIpdb() {
  const card=byId('aboutIpdbRows');
  if (!card) return;
  const m=ipdbManifest;
  if (!m) { card.replaceChildren(); byId('aboutIpdbVersion').textContent=navigator.onLine?t('getting'):t('aboutHealthOffline'); return; }
  byId('aboutIpdbVersion').textContent=t('aboutIpdbVersion',{version:m.current,time:formatTime(m.createdAt,{dateStyle:'medium',timeStyle:'short'})});
  const q=m.quality;
  const pct=v=>Number.isFinite(v)?(v*100).toFixed(1):'—';
  const number=n=>Number.isFinite(n)?n.toLocaleString(document.documentElement.lang):'—';
  descriptionRows('aboutIpdbRows',[
    [t('aboutIpdbCounts'),t('aboutIpdbCountsValue',{routes:number((m.counts?.v4Routes || 0)+(m.counts?.v6Routes || 0)),asns:number(m.counts?.asns),
      intervals:number((m.counts?.v4Intervals || 0)+(m.counts?.v6Intervals || 0))})],
    ...(q ? [[t('aboutIpdbQuality'),t('aboutIpdbQualityValue',{country:pct(q.countryAccuracy),median:q.cityMedianKm ?? '—',within:pct(q.cityWithin100Km),n:number(q.countryChecked)})]] : []),
    [t('aboutIpdbSources'),m.sources.map(source=>source.name+' — '+source.license).join('\n')],
    ['CC BY-SA 4.0',t('aboutIpdbLicense',{names:(m.license?.attribution || []).join(' · ')})],
  ]);
}
async function refreshIpdb() {
  if (ipdbManifest || !navigator.onLine) return renderIpdb();
  try {
    const response=await fetch('/api/ipdb/manifest',{credentials:'omit',signal:AbortSignal.timeout(9000)});
    if (response.ok) ipdbManifest=await response.json();
  } catch {}
  renderIpdb();
}

export async function refreshAboutHealth() {
  if (byId('aboutView').hidden || document.hidden || !navigator.onLine || healthRequest || Date.now()-lastCheck<45000) return;
  const request=fetch('/api/health',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(9000)});
  healthRequest=request;
  lastCheck=Date.now();
  renderHealth();
  refreshIpdb();
  void refreshReliability();
  try {
    const response=await request;
    if (!response.ok) throw Error('HTTP '+response.status);
    const data=await response.json();
    if (!data?.alerts || !['unconfigured','waiting','collecting','stale','unavailable'].includes(data.alerts.state)) {
      throw Error('Invalid health response');
    }
    const {probe}=data;
    health={checks:data.checks,services:data.services,alerts:data.alerts,probe:probe?.limit>0 && Number.isFinite(probe.remaining) ? probe : null,
      ipdb:['fresh','stale'].includes(data.ipdb?.state) && /^\d{8}T\d{4}Z$/.test(data.ipdb.version || '') ? data.ipdb : null};
  } catch {
    health=null;
  } finally {
    healthRequest=null;
    renderHealth();
  }
}
window.addEventListener('offline',renderHealth);
window.addEventListener('online',()=>{
  lastCheck=0;
  void refreshAboutHealth();
});
