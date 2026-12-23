// What the site knows about one exit address: the fact block on egress cards and the details dialog.
import {button,byId as $,element} from './dom.js';
import {t,formatTime} from './shell.js';
import {viewHref} from './routes.js';
import {countryLabel,countryList,joinNames} from './labels.js';
import {responseDetails} from './fact-list.js';
import {networkVerdict} from './network-verdict.js';
import {ipFacts,rawIpResponses,renderFacts} from './ip-facts.js';
import {ipdbRecord} from './ipdb-client.js';
import {geoInfo,inlineProfile,networkEvidence,networkRows,operatorNames,originAsns,registrationData,reverseDns,routingInfo,rpkiSummary,valueOf} from './ip-lookup.js';
import {states,traceSource} from './check-state.js';

function lookupSection(label, action) {
  const result = element('div');
  result.setAttribute('role','status');
  const trigger = button(label,'secondary',async()=>{
    trigger.disabled=true;
    result.textContent=t('ipLookupRunning');
    try {
      const details = await action();
      if (Array.isArray(details)) result.replaceChildren(responseDetails(details));
      else result.replaceChildren(responseDetails(details.rows),...details.extra);
    } catch {
      result.textContent=t('ipLookupUnavailable');
      trigger.disabled=false;
    }
  });
  trigger.dataset.onlineAction='';
  return {trigger,result};
}
// What the site knows about one egress address: the network verdict, then routing, location, registration and
// host facts from the IP database. Egress cards show the identifying rows; the local egress page shows them all.
export function egressMetadata(ip,traces=[],leading=[],{full=false,compact=false}={}) {
  const wrapper=element('div',undefined,'egress-profile');
  let verdict=networkVerdict(null);
  let facts=element('p',t('ipLookupRunning'),'egress-pending');
  wrapper.append(verdict,facts);
  void Promise.all([inlineProfile(ip),ipdbRecord(ip),reverseDns(ip).catch(()=>null),
    full ? registrationData(ip).catch(()=>null) : null]).then(([info,record,ptr,registration])=>{
    const traceCountries=countryList([...new Set(traces.map(trace=>trace.country).filter(Boolean))]);
    const recorded=[countryList(info.countries),info.city].filter(Boolean).join(' · ');
    const groups=ipFacts({record,country:countryLabel,ptr,brief:!full,
      registration:registration?.fields,registrationSource:registration?.source,
      fallback:{asns:(info.asns || []).map(asn=>asn.replace(/^AS/,'')),
        operators:info.operators || [],prefix:info.prefix,
        location:recorded || (traceCountries ? traceCountries+t('traceLocationSource') : ''),locationSource:'RIPEstat · MaxMind GeoLite'}});
    if (leading.length) groups[0].rows.unshift(...leading.filter(([,value])=>value).map(([label,value])=>[{text:label},value,'','']));
    let next=renderFacts(groups,{headings:full});
    const more=element('a',t('ipFullDetails')+' →','egress-more');
    more.href=viewHref('tools/ip',{target:ip});
    next.append(more);
    // Overview: one line (origin AS, operator, place) with the fact table one click away.
    if (compact) {
      const origin=record?.routing?.origins?.[0];
      const asn=origin?.asn?'AS'+origin.asn:info.asns?.[0];
      const operator=origin?.org || origin?.name || joinNames(info.operators || []);
      const place=record?.geo?.cc?[countryLabel(record.geo.cc),record.geo.city].filter(Boolean).join(' · '):recorded;
      const details=element('details',undefined,'egress-facts');
      details.append(element('summary',[asn,operator,place].filter(Boolean).join(' · ') || t('ipFullDetails')),next);
      next=details;
    }
    facts.replaceWith(next);
    facts=next;
    const nextVerdict=networkVerdict(info.profile);
    verdict.replaceWith(nextVerdict);
    verdict=nextVerdict;
  });
  return wrapper;
}

export function openDetails(ip, host, trace={}) {
  const body=$('ipDetailsBody');
  const source=element('p',t('ipDetailTraceSource',{host}));
  const route=lookupSection(t('ipRouteRegistry'),async()=>{
    const [routing,registration]=await Promise.allSettled([routingInfo(ip),registrationData(ip)]);
    if (routing.status==='rejected' && registration.status==='rejected') throw Error('Sources unavailable');
    const data=valueOf(routing);
    const asns=originAsns(data);
    const names=await operatorNames(asns,routing.value);
    const fromIpdb=routing.value?.source==='ipdb';
    const keys=registration.value?.fields || new Map();
    const rows=[
      [t('ipRoutingPrefix'),data?.prefix], [t('ipOriginAsn'),joinNames(asns.map(asn=>'AS'+asn))],
      [t('ipAsnOperator'),joinNames(names)], ...(fromIpdb?[[t('ipRoutingRpki'),rpkiSummary(routing.value)]]:[]), [t('ipRegistryRange'),keys.get('netrange') || keys.get('inetnum') || keys.get('inet6num')],
      [t('ipRegistryNetname'),keys.get('netname')], [t('ipRegistryOrg'),keys.get('organization') || keys.get('org-name')],
      [t('ipRegistryAuthority'),keys.get('source')], [t('ipRegistryCountry'),keys.get('country')], [t('ipRegistryAllocation'),keys.get('nettype') || keys.get('status')],
      ...(registration.value?.source?[[t('ipFactSource'),registration.value.source]]:[]),
    ];
    const raw=rawIpResponses({whois:registration.value?.whois,rdap:registration.value?.rdap,
      routing:fromIpdb?undefined:routing.value,ipdb:fromIpdb?routing.value.routing:undefined});
    return {rows,extra:raw?[raw]:[]};
  });
  const network=lookupSection(t('ipNetworkClues'),async()=>networkRows(await networkEvidence(ip)));
  const geo=lookupSection(t('ipGeoTitle'),async()=>{
    const location=await geoInfo(ip);
    return [
      [t('ipGeoCountry'),countryList(location.countries)],
      [t('ipGeoCity'),location.city],
      // A location the network's operator publishes (a geofeed) is not an estimate.
      [t('ipFactSource'),/Geofeed/.test(location.source) ? location.source : t('ipGeoSource',{source:location.source})],
    ];
  });
  const dns=lookupSection(t('ipReverseDns'),async()=>{
    const names=await reverseDns(ip);
    return [[t('ptrHostLabel'),joinNames(names) || t('ptrHostUnavailable')]];
  });
  const details=[network,route,geo,dns];
  const actions=element('div',undefined,'detail-actions');
  const all=button(t('lookupAllIpFacts'),'primary',()=>{
    for(const section of details) if (!section.trigger.disabled) section.trigger.click();
  });
  all.dataset.onlineAction='';
  const full=element('a',t('completeIpLookup'),'quiet-action');
  full.href=viewHref('tools/ip',{target:ip});
  full.onclick=()=>$('ipDetails').close();
  actions.append(all,...details.map(section=>section.trigger),full);
  const matches=[...states.entries()].filter(([, result])=>result.ip===ip).map(([name])=>name);
  body.replaceChildren(source,responseDetails([
    [t('publicIpLabel'),ip],[t('ipTypeLabel'),ip.includes(':')?'IPv6':'IPv4'],...(host ? [[t('traceRegion'),countryLabel(trace.country)],
    [t('traceTargets'),joinNames(matches)], [t('traceMethod'),trace.source?traceSource(trace.source):''],
    [t('traceTime'),trace.time==null?'':formatTime(trace.time,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})],
    [t('traceColo'),trace.colo],[t('traceHttpsDuration'),trace.elapsed===undefined?'':trace.elapsed+' ms'],
    [t('traceHttpVersion'),trace.http],[t('traceTlsVersion'),trace.tls],['Cloudflare WARP',trace.warp],[t('traceSniMode'),trace.sni]] : []),
  ]),actions,network.result,route.result,geo.result,dns.result);
  $('ipDetails').showModal();
}
