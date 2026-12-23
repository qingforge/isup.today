// "My network" (/me): the default exits, what a site can read about this browser, and the device view.
import {button,byId as $,element} from './dom.js';
import {t} from './shell.js';
import {route,viewHref} from './routes.js';
import {countryLabel} from './labels.js';
import {responseDetails} from './fact-list.js';
import {browserEnvironment,displayFingerprints,readConnectionDetails} from './device-info.js';
import {exitCountry,siteViewRows} from './site-view.js';
import {clearEgressHistory,egressHistory,rememberEgress} from './egress-assessment.js';
import {discovery} from './discovery.js';
import {serviceProfiles as profiles} from './service-profiles.js';
import {address,publicAddress} from './ip-address.js';
import {dualStackFindings} from './dual-stack.js';
import {renderCloudLatency} from './cloud-latency.js';
import {inlineProfile,json} from './ip-lookup.js';
import {egressMetadata,openDetails} from './ip-details.js';
import {baseline,baselineKeys,exitColor,hosts,hostList,observed,observedGroups,probeStatuses} from './check-state.js';
import {deviceRows,loadRegionHeuristics,observedCountry,renderHistory} from './service-assessment.js';

// The check overview lists the default exits too; check.js redraws it when they change.
let renderOverview=()=>{};
export function onBaseline(redraw) { renderOverview=redraw; }

const mineSections = {exit:'mineExit',speed:'mineSpeed',cloud:'mineCloud',leak:'mineLeak',device:'mineDevice',dir:'mineDir'};
const mineLabels = {exit:'exit',speed:'speed',cloud:'cloudLatency',leak:'leaks',device:'device',dir:'directory'};
const baselineAttempts = new Map();
let lastMineTab;
let deviceGeneration = 0;
let deviceConnectionRequest;

export function renderMineRoute() {
  const {parts:[view,slug],params} = route();
  const active = view === 'mine' ? (Object.hasOwn(mineSections,slug) ? slug : 'exit') : null;
  for (const [tab,id] of Object.entries(mineSections)) $(id).hidden = active !== tab;
  const checksSlot = $(active==='leak'?'mineLeak':'networkChecksSlot');
  const directorySlot = $(active==='dir'?'mineDir':'networkWorkspace');
  if ($('checksPane').parentElement!==checksSlot) {
    checksSlot.append($('checksPane'));
  }
  $('checksPane').hidden = active!=='leak' && !(view==='network' && slug==='checks');
  renderSiteView();
  if ($('directory').parentElement!==directorySlot) {
    if (active==='dir') directorySlot.prepend($('directory'));
    else directorySlot.append($('directory'));
  }
  if (lastMineTab !== active && (lastMineTab==='dir' || active==='dir')) {
    hostList.tab = active==='dir'?'rules':'hosts';
    hostList.page = 1;
    $('search').value = '';
    $('ruleScope').value = 'all';
  }
  if (active==='dir') {
    const query=(params.get('q') || '').slice(0,254);
    if ($('search').value!==query) $('search').value=query;
    const kind=params.get('kind');
    $('ruleScope').value=['domain','ip','template'].includes(kind)?kind:'all';
    const requested=Number(params.get('page'));
    hostList.page=Number.isSafeInteger(requested) && requested>0?requested:1;
  }
  lastMineTab = active;
  if (active!=='device') {
    deviceConnectionRequest=undefined;
    $('deviceConnection').hidden=true;
  }
  if (!active) { deviceGeneration++; return; }
  const label=t(mineLabels[active]);
  const title=active==='dir'?t('checkDirectory'):label;
  $('mineTitle').textContent=title;
  $('mineEyebrow').textContent=t('mine')+' · '+label;
  $('mineIntro').textContent=t('mineIntro_'+active,{n:discovery.entries.length});
  document.title=title+' · isup.today';
  if (active==='exit') renderMineExit(observedGroups());
  if (active==='device') void renderDevice();
  if (active==='cloud') renderCloudLatency();
  if (active==='dir') $('directoryHistory').replaceChildren(responseDetails(discovery.history.map(entry=>[
    entry.date+' · '+entry.revision,t(entry.description),
  ])));
}

function baselineRow(cell,version,url) {
  const ip=baseline.get(version);
  if (ip) {
    const value=button(ip,'ip-result mono',()=>openDetails(ip,new URL(url).hostname));
    value.style.setProperty('--exit-color',exitColor(ip));
    cell.replaceChildren(value);
  } else cell.textContent=t(baselineAttempts.get(version) || 'unchecked');
}

// IPv4 and IPv6 side by side, once both default exits are known: one network, two, or the split a VPN carrying
// only one family leaves open (dual-stack.js).
let dualStackGeneration=0;
function renderDualStack() {
  const box=$('dualStackFinding');
  const v4=baseline.get('IPv4'), v6=baseline.get('IPv6');
  const generation=++dualStackGeneration;
  if (!v4 || !v6) {
    box.hidden=true;
    box.replaceChildren();
    return;
  }
  void Promise.all([inlineProfile(v4),inlineProfile(v6)]).then(([first,second])=>{
    if (generation!==dualStackGeneration) return;
    const result=dualStackFindings({...first,ip:v4},{...second,ip:v6});
    box.hidden=!result;
    if (!result) return;
    box.dataset.state=result.state;
    box.replaceChildren(element('h3',t('dualStackTitle')),...result.lines.map(({key,values})=>element('p',t(key,
      key==='dualStackCountries'?{v4:countryLabel(values.v4),v6:countryLabel(values.v6)}:values))));
  });
}

// What any site can read, side by side with the HTTP exit (site-view.js). Rows wait for their probe; nothing is scored.
const siteViewSources={exit:'ipify · IPDB',dns:'DNS Leak',rtc:'Cloudflare STUN',zone:'Intl / IANA tzdb',language:'Navigator / Unicode CLDR'};
const siteViewPills={match:['pass','siteViewMatch'],differs:['warn','siteViewDiffers'],unknown:['skip','siteViewUnknown'],
  unchecked:['skip','unchecked'],quiet:['pass','siteViewRtcQuiet']};
let siteViewGeneration=0;
function siteViewValue({key,values,state}) {
  const countries=list=>list.map(countryLabel).join(' / ');
  if (key==='exit') return state==='unchecked' ? t('siteViewExitPending') :
    element('span',[values.ips.join(' · '),countries(values.countries)].filter(Boolean).join(' · '),'mono');
  if (state==='unchecked') return t('siteViewRunProbe');
  if (key==='dns') return [countries(values.countries),values.anycast ? t('siteViewDnsAnycast',{n:values.anycast}) : '',
    !values.total ? t('siteViewDnsNone') : ''].filter(Boolean).join(' · ');
  if (key==='rtc') return values.ips.length ? element('span',values.ips.join(' · '),'mono') : t('siteViewRtcNone');
  return key==='zone' ? values.name : values.tag;
}
export function renderSiteView() {
  if ($('checksPane').hidden) return;
  const generation=++siteViewGeneration;
  const ips=['IPv4','IPv6'].map(version=>baseline.get(version)).filter(Boolean);
  const environment=browserEnvironment();
  void Promise.all([Promise.all(ips.map(ip=>inlineProfile(ip).then(info=>({ip,countryCode:info?.countryCode})))),
    loadRegionHeuristics()]).then(([exits,data])=>{
    if (generation!==siteViewGeneration) return;
    let base;
    try { base=new Intl.Locale(environment.language).language; } catch { /* No valid browser language. */ }
    const {rows}=siteViewRows({exits,
      dns:probeStatuses.has('dnsResult') ? undefined : observed.resolvers,
      rtc:probeStatuses.has('rtcResult') ? undefined : observed.rtc,
      zone:{name:environment.zone,countries:data?.zones?.[environment.zone]},
      language:{tag:environment.language,base,spoken:data?.languages?.[exitCountry(exits)]}});
    $('siteViewRows').replaceChildren(responseDetails(rows.map(row=>{
      const pill=siteViewPills[row.state];
      return [t('siteView_'+row.key)+' · '+siteViewSources[row.key],siteViewValue(row),
        pill && element('span',t(pill[1]),'factor-pill '+pill[0])];
    })));
  });
}

function renderMineBaselineProfiles() {
  renderDualStack();
  const container=$('mineBaselineProfiles');
  const cards=[...baseline.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([version,ip])=>{
    const panel=element('section',undefined,'mine-baseline-profile');
    const title=element('h3',version);
    title.style.setProperty('--exit-color',exitColor(ip));
    panel.append(title,egressMetadata(ip,[],[],{full:true}));
    return panel;
  });
  container.hidden=!cards.length;
  container.replaceChildren(...cards);
}

export function renderMineExit(groups) {
  renderMineBaselineProfiles();
  const rows=egressHistory(baselineKeys);
  renderHistory([...baselineKeys],'baselineHistory','clearBaselineHistory');
  const latestChanges=[...baselineKeys].map(version=>rows.find(row=>row.target===version && row.source==='ipify'))
    .filter(row=>row?.previous && baseline.get(row.target)===row.ip);
  $('baselineChanges').hidden=!latestChanges.length;
  $('baselineChanges').replaceChildren(...latestChanges.map(row=>element('p',t('mineExitChanged',{
    version:row.target,previous:row.previous,current:row.ip,
  }))));
  const sorted=[...groups].sort((a,b)=>b[1].length-a[1].length);
  const cards=sorted.map(([ip,matches])=>{
    const card=element('article',undefined,'reading mine-ip');
    const [host,record]=matches[0];
    const providers=[...new Set(matches.map(([name])=>hosts.find(item=>item.host===name)?.profile).filter(Boolean))];
    const identity=button(ip,'ip-result mono',()=>openDetails(ip,host,record));
    identity.style.setProperty('--exit-color',exitColor(ip));
    const sources=element('div',undefined,'mine-services-links');
    for (const id of providers) {
      const link=element('a',profiles[id].name,'service-pill');
      link.href=viewHref('network/'+id);
      sources.append(link);
    }
    const version=ip.includes(':')?'IPv6':'IPv4';
    const reference=baseline.get(version);
    const tags=[version,t('mineHostCount',{n:matches.length})];
    if (reference) tags.push(t(ip===reference?'sameAsIpify':'differsFromIpify'));
    card.append(identity,element('small',tags.join(' · ')),sources,egressMetadata(ip,matches.map(([,trace])=>trace)));
    return card;
  });
  const empty=element('div',undefined,'reading mine-egress-empty');
  empty.append(element('strong',t('mineNoServiceExit')),element('p',t('mineNoServiceHelp')));
  $('mineEgressGroups').replaceChildren(...(cards.length?cards:[empty]));
}

export async function renderDevice() {
  if (route().parts.join('/')!=='mine/device') return;
  const generation=++deviceGeneration;
  const currentView=()=>generation===deviceGeneration && route().parts.join('/')==='mine/device';
  deviceConnectionRequest??=readConnectionDetails();
  void deviceConnectionRequest.then(data=>{
    if (!currentView()) return;
    const keys=['tlsVersion','tlsCipher','httpProtocol','ja3','ja4','tlsClientCiphersSha1','tlsClientExtensionsSha1'];
    const rows=keys.filter(key=>typeof data?.[key]==='string' && data[key]).map(key=>[t('deviceConnection_'+key),data[key]]);
    $('deviceConnection').hidden=false;
    if (rows.length) {
      $('deviceConnectionDetails').replaceChildren(responseDetails(rows));
    } else {
      const empty=document.createElement('p');
      empty.className='tool-result-note';
      empty.textContent=t('deviceConnectionUnavailable');
      $('deviceConnectionDetails').replaceChildren(empty);
    }
  });
  const environment=browserEnvironment();
  const target=$('mineDeviceDetails');
  const groups=[...observedGroups()].sort((a,b)=>b[1].length-a[1].length);
  const hasPrimary=groups.length===1 || groups.length>1 && groups[0][1].length>groups[1][1].length;
  const [ip,matches]=hasPrimary?groups[0]:[];
  $('deviceComparison').textContent=t(ip?'mineCompareDevice':'mineNoDeviceReference',{ip});
  target.replaceChildren(responseDetails(deviceRows(environment)));
  const fingerprintsPromise=displayFingerprints();
  const profilePromise=ip?Promise.all([inlineProfile(ip),loadRegionHeuristics()]):[];
  const [samples,[info,data]]=await Promise.all([fingerprintsPromise,profilePromise]);
  if (!currentView()) return;
  const country=info && observedCountry(info,matches.map(([,record])=>record));
  if (country) $('deviceComparison').textContent=t('mineCompareDevice',{ip})+' · '+countryLabel(country);
  target.replaceChildren(responseDetails(deviceRows(environment,samples,country,data)));
}

const baselineTargets = [
  ['ipv4','mineIpv4','https://api.ipify.org/?format=json','IPv4'],
  ['ipv6','mineIpv6','https://api6.ipify.org/?format=json','IPv6'],
];
export function renderBaseline() {
  for (const [id,copy,url,version] of baselineTargets) {
    for (const field of [id,copy]) baselineRow($(field),version,url);
  }
  const {parts:[view,tab]}=route();
  if (view==='mine' && (!tab || tab==='exit')) renderMineBaselineProfiles();
  renderSiteView();
}
export async function detectBaseline() {
  if ($('checkBaseline').disabled) return;
  $('checkBaseline').disabled=$('checkMineBaseline').disabled=true;
  for (const [, , ,version] of baselineTargets) {
    baseline.delete(version);
    baselineAttempts.set(version,'checkPending');
  }
  renderBaseline();
  renderOverview();
  await Promise.all(baselineTargets.map(async ([, ,url,version])=>{
    try {
      const ip=address(String((await json(url)).ip || ''));
      if(!publicAddress(ip)||ip.includes(':')!==(version==='IPv6')) throw Error('Invalid address');
      baseline.set(version,ip);
      rememberEgress(version,ip,'ipify');
    } catch {
      baselineAttempts.set(version,'noEcho');
    }
    renderBaseline();
  }));
  $('checkBaseline').disabled=$('checkMineBaseline').disabled=false;
  renderOverview();
}
$('checkBaseline').onclick=$('checkMineBaseline').onclick=detectBaseline;
$('clearBaselineHistory').onclick=()=>{clearEgressHistory(baselineKeys);renderMineExit(observedGroups());};

window.addEventListener('online',()=>{
  deviceConnectionRequest=undefined;
  void renderDevice();
});
