// The self-checks on /me/leak: DNS resolvers, WebRTC addresses and public relay lists.
import {byId as $,element} from './dom.js';
import {t} from './shell.js';
import {countryLabel} from './labels.js';
import {probeDns,probeWebRtc} from './probes.js';
import {address,publicAddress} from './ip-address.js';
import {ipListSources,listMatch} from './ip-lists.js';
import {loadRelayLists} from './ip-lookup.js';
import {baseline,observed,probeStatuses,states} from './check-state.js';
import {refreshServiceEvidence,renderServiceAssessment} from './service-assessment.js';
import {detectBaseline,renderSiteView} from './mine.js';

function probeOutput(id, headline, lines=[]) {
  const target=$(id);
  target.replaceChildren(element('strong',headline));
  if (!lines.length) return;
  const list=element('ul');
  list.append(...lines.map(line=>element('li',line)));
  target.append(list);
}
function wireProbe(buttonId, resultId, task, assessmentButtonId) {
  const trigger=$(buttonId);
  const buttons=[trigger,assessmentButtonId && $(assessmentButtonId)].filter(Boolean);
  const run=async()=>{
    if (!navigator.onLine || trigger.disabled) return;
    for (const button of buttons) button.disabled=true;
    probeStatuses.set(resultId,'probeChecking');
    probeOutput(resultId,t('probeChecking'));
    refreshServiceEvidence();
    try {
      await task();
      probeStatuses.delete(resultId);
    } catch (error) {
      const status=error.message?.startsWith('probe') ? error.message : 'probeFailed';
      probeStatuses.set(resultId,status);
      probeOutput(resultId,t(status));
    } finally {
      for (const button of buttons) button.disabled=false;
      renderServiceAssessment();
      renderSiteView();
    }
  };
  for (const button of buttons) button.onclick=run;
}
wireProbe('runDns','dnsResult',async()=>{
  const result=await probeDns();
  observed.resolvers=result.records.filter(item=>publicAddress(address(item.ip)));
  observed.dns=result;
  showDns();
},'assessmentRunDns');
function resolverPlace({anycast,country,city,site}) {
  if (anycast) return t('resolverAnycast');
  const place=[countryLabel(country),city].filter(Boolean).join(' · ');
  return site ? t('resolverGoogleSite',{place,code:site}) : place;
}
function showDns() {
  const result=observed.dns;
  const resolvers=observed.resolvers;
  const coverage=t('resolverProbeCoverage',{n:result.lookups,total:result.expected});
  if (!resolvers.length) {
    probeOutput('dnsResult',t('noResolverObserved'),[coverage]);
    return;
  }
  const limited=result.lookups<result.expected?t('resolverPartial'):'';
  probeOutput('dnsResult',t('resolverObserved',{n:resolvers.length,coverage,limited}),resolvers.map(item=>[
    item.ip,item.operator,item.asn ? 'AS'+item.asn : '',resolverPlace(item),item.hostname,
  ].filter(Boolean).join(' · ')).concat(result.truncated?[t('resolverTruncated')]:[]));
}
export function showRtc() {
  if (!observed.rtc.length) {
    probeOutput('rtcResult',t('stunNoResponse'));
    return;
  }
  probeOutput('rtcResult',t('stunAddressCount',{n:observed.rtc.length}),observed.rtc.map(ip=>{
    const version=ip.includes(':') ? 'IPv6' : 'IPv4';
    const reference=baseline.get(version);
    return ip+' · '+version+' · '+(reference ? ip===reference ?
      t('stunSameBaseline') : t('stunDiffersBaseline') : t('stunNoBaseline'));
  }));
}
wireProbe('runRtc','rtcResult',async()=>{
  observed.rtc=await probeWebRtc(address,publicAddress);
  showRtc();
},'assessmentRunRtc');
function matchingRelayLists(ip) {
  return (observed.relay || []).filter(list=>listMatch(ip,list));
}
export function showRelay() {
  const ips=[...new Set([...baseline.values(),...[...states.values()].map(result=>result.ip).filter(Boolean)])];
  if (!ips.length) {
    probeOutput('relayResult',t('relayNoIps'));
    return;
  }
  const missing=observed.relay.filter(list=>!list.entries?.length).map(list=>t(ipListSources[list.kind].label));
  const verdicts=ips.map(ip=>{
    const matched=matchingRelayLists(ip);
    return ip+' · '+(matched.length ? t('relayMatchedList',{lists:matched.map(list=>t(ipListSources[list.kind].label)).join(", ")}) :
      missing.length===observed.relay.length ? t('relayNoSources') : t('relayNoMatch'));
  });
  if(missing.length) verdicts.push(t('relayListUnavailable',{lists:missing.join(", ")}));
  const stale=observed.relay.filter(list=>list.availability==='stale').map(list=>t(ipListSources[list.kind].label));
  if (stale.length) verdicts.push(t('relayStaleLists',{lists:stale.join(', ')}));
  const apple=observed.relay.find(list=>list.kind==='relay' && list.availability==='snapshot');
  if (apple?.date) verdicts.push(t('relayAppleSnapshot',{date:apple.date}));
  probeOutput('relayResult',t('relayCheckedCount',{n:ips.length}),verdicts);
}
wireProbe('runRelay','relayResult',async()=>{
  observed.relay=await loadRelayLists();
  if (!baseline.size && ![...states.values()].some(result=>result.ip)) await detectBaseline();
  showRelay();
});
export function renderProbeResults() {
  for(const [id,render,finding] of [
    ['dnsResult',showDns,observed.dns], ['rtcResult',showRtc,observed.rtc], ['relayResult',showRelay,observed.relay],
  ]) {
    const status=probeStatuses.get(id);
    if (status) probeOutput(id,t(status));
    else if (finding) render();
    else $(id).textContent=t('unchecked');
  }
}
// One action for the three independent self-checks on the leak page.
$('runAllProbes').onclick=()=>{ for (const id of ['runDns','runRtc','runRelay']) if (!$(id).disabled) $(id).click(); };
