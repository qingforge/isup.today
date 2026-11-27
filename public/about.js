import {assessmentDeductions} from './egress-assessment.js';
import {formatTime,t} from './shell.js';

const sourceRows = new Map();
const byId=id=>document.getElementById(id);
let cloudHealth;
let health;
let lastCheck=0;
let healthRequest;
const supportedChannels={webhook:'Webhook',email:'watchEmail',telegram:'Telegram',push:'aboutHealthPush'};

function element(tag, content, className) {
  const node=document.createElement(tag);
  node.textContent=content;
  if (className) node.className=className;
  return node;
}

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
  descriptionRows('aboutPrivacyRows',['local','worker','thirdParty'].map(key=>[t('aboutPrivacy_'+key),t('aboutAccess_'+key)]));
  descriptionRows('aboutApiRows',[
    ['GET /api/status',t('aboutApi_cloud')],['GET /api/incidents?vendor=&region=',t('aboutApi_incidents')],
    ['GET /api/health',t('aboutApi_health')],['GET /api/ip/{ip}',t('aboutApi_ip')],['GET /api/prefix/{cidr}',t('aboutApi_prefix')],['GET /api/asn/{asn}',t('aboutApi_asn')],['GET /api/ip-lists?ip=',t('aboutApi_ipLists')],['GET /api/ai-status',t('aboutApi_ai')],
    ['GET /api/maintenance',t('aboutApi_maintenance')],['GET /api/observe',t('observeNav')],['GET /api/region-history?region=',t('regionVendorTrends')],['GET /api/tools/rdap?target=',t('whois')],
    ['GET /api/tools/bgp?target=',t('bgp')],['GET /feed.xml?w=',t('aboutApi_rss')],
    ['GET /badge/{type}/{id}.svg',t('watchBadge')],
  ]);
  renderHealth();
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
    name.textContent=['alibaba','tencent'].includes(provider.id)?t('aboutProvider_'+provider.id):provider.name;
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
  );
}

export async function refreshAboutHealth() {
  if (byId('aboutView').hidden || document.hidden || !navigator.onLine || healthRequest || Date.now()-lastCheck<45000) return;
  const request=fetch('/api/health',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(9000)});
  healthRequest=request;
  lastCheck=Date.now();
  renderHealth();
  try {
    const response=await request;
    if (!response.ok) throw Error('HTTP '+response.status);
    const data=await response.json();
    if (!data?.alerts || !['unconfigured','waiting','collecting','stale','unavailable'].includes(data.alerts.state)) {
      throw Error('Invalid health response');
    }
    const {probe}=data;
    health={alerts:data.alerts,probe:probe?.limit>0 && Number.isFinite(probe.remaining) ? probe : null};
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
