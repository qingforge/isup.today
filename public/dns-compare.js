import {t} from './shell.js';

const domains = ['google.com','youtube.com','x.com','claude.ai','chatgpt.com','github.com','baidu.com'];
const resolvers = [
  {name:'Cloudflare · 1.1.1.1',endpoint:'https://cloudflare-dns.com/dns-query',doc:'https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/make-api-requests/'},
  {name:'Google · 8.8.8.8',endpoint:'https://dns.google/resolve',alternate:'https://8.8.8.8/resolve',doc:'https://developers.google.com/speed/public-dns/docs/doh/json'},
  {name:'AliDNS · 223.5.5.5',endpoint:'https://dns.alidns.com/resolve',doc:'https://www.alidns.com/'},
];
const $ = id=>document.getElementById(id);
const dnsName = name=>typeof name==='string'?name.toLowerCase().replace(/\.$/,''):'';
const rcodes={0:'NOERROR',1:'FORMERR',2:'SERVFAIL',3:'NXDOMAIN',4:'NOTIMP',5:'REFUSED'};
const unavailable=(reason,details={})=>({state:'unavailable',addresses:[],reason,...details});

export function parseResolverResponse(data,domain,normalize) {
  const questions = Array.isArray(data?.Question) ? data.Question : [data?.Question];
  const [question]=questions;
  if (questions.length!==1 || dnsName(question?.name)!==domain || question?.type!==1 ||
      !Number.isInteger(data?.Status) || data.Status<0 || data.Status>4095) return unavailable('invalid');
  const rcode=data.Status;
  if (data.TC) return unavailable('truncated',{rcode});
  if (rcode===3) return {state:'notFound',addresses:[],rcode};
  if (rcode!==0) return unavailable('dns',{rcode});
  if (data.Answer!=null && !Array.isArray(data.Answer)) return unavailable('invalid',{rcode});
  const records = Array.isArray(data.Answer) ? data.Answer : [];
  const visited=new Set();
  let owner=domain;
  for (let hop=0;hop<=16;hop++) {
    const matches=records.filter(record=>dnsName(record?.name)===owner);
    const addresses=matches.filter(record=>record.type===1).map(record=>normalize(record.data));
    const aliases=new Set(matches.filter(record=>record.type===5).map(record=>dnsName(record.data)));
    if (visited.has(owner) || aliases.size>1 || aliases.size && addresses.length ||
        addresses.some(ip=>!ip || ip.includes(':'))) return unavailable('invalid',{rcode});
    if (!aliases.size) return {state:addresses.length?'answered':'noRecords',addresses:[...new Set(addresses)].sort(),rcode};
    visited.add(owner);
    [owner]=aliases;
    if (!/^[a-z0-9_][a-z0-9_.-]*$/.test(owner) || owner.includes('..')) return unavailable('invalid',{rcode});
  }
  return unavailable('invalid',{rcode});
}

function originOutlier(results,origins) {
  if (results.length!==3 || !results.every(result=>result.state==='answered' &&
      result.addresses.every(ip=>origins.get(ip)?.length))) return -1;
  const sets=results.map(result=>new Set(result.addresses.flatMap(ip=>origins.get(ip))));
  return sets.findIndex((suspect,index)=>{
    const [left,right]=sets.filter((_,other)=>other!==index);
    return left.size===right.size && [...left].every(asn=>right.has(asn)) &&
      [...suspect].every(asn=>!left.has(asn));
  });
}
export function verdict(results,origins,isPublic) {
  const answered = results.filter(result=>result.state==='answered');
  if (answered.some(result=>result.addresses.some(ip=>!isPublic(ip)))) return 'nonPublic';
  if (results.filter(result=>result.state!=='unavailable').length<2) return 'inconclusive';
  if (!answered.length) {
    const observed=results.filter(result=>result.state!=='unavailable');
    return observed.every(result=>result.state===observed[0].state)?'emptyAgreement':'different';
  }
  if (results.some(result=>['notFound','noRecords'].includes(result.state))) return 'different';
  if (answered.length===1) return 'inconclusive';
  if (answered.every(result=>result.addresses.join()===answered[0].addresses.join())) return answered.length===results.length?'matches':'partialAgreement';
  const signatures = answered.map(row=>[...new Set(row.addresses.flatMap(ip=>origins.get(ip)||[]))].sort().join());
  const fullAsnCoverage = answered.every(row=>row.addresses.every(ip=>origins.get(ip)?.length));
  if (answered.length===results.length && fullAsnCoverage && signatures.every(value=>value===signatures[0])) return 'sameAsn';
  if (originOutlier(results,origins)!==-1) return 'differentOrigin';
  return 'different';
}
async function jsonQuery(endpoint,domain,normalize) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams({name:domain,type:'A'});
  const response = await fetch(url,{headers:{Accept:'application/dns-json'},credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8500)});
  if (!response.ok) return unavailable('http',{httpStatus:response.status});
  try { return parseResolverResponse(await response.json(),domain,normalize); }
  catch { return unavailable('invalid'); }
}
async function getAnswer(resolver,domain,normalize) {
  try { return await jsonQuery(resolver.endpoint,domain,normalize); }
  catch (error) {
    if (!resolver.alternate || !(error instanceof TypeError || error?.name==='TimeoutError')) {
      return unavailable(error?.name==='TimeoutError'?'timeout':'network');
    }
    const alternate=new URL(resolver.alternate).hostname;
    try { return {...await jsonQuery(resolver.alternate,domain,normalize),alternate}; }
    catch (failure) { return unavailable(failure?.name==='TimeoutError'?'timeout':'network',{alternate}); }
  }
}
async function pooled(tasks,limit) {
  const results = Array(tasks.length);
  let next = 0;
  await Promise.all(Array.from({length:Math.min(limit,tasks.length)},async()=>{
    for (let index;(index=next++)<tasks.length;) results[index]=await tasks[index]();
  }));
  return results;
}
function node(tag,value,cls) {
  const el=document.createElement(tag);
  if (value!=null) el.textContent=value;
  if (cls) el.className=cls;
  return el;
}

export function mountDnsComparison({normalize,isPublic,lookupOrigins}) {
  const table=$('dnsCompareTable');
  const trigger=$('runDnsCompare');
  let running=false;
  let state='idle';
  let results=new Map();
  let origins=new Map();

  function asnText(addresses) {
    return [...new Set(addresses.flatMap(ip=>origins.get(ip)||[]))].map(asn=>'AS'+asn).join(' · ');
  }
  function resolverCell(result,highlighted) {
    const cell=node('td');
    const alternate=result?.alternate && node('small',t('dnsAlternateEndpoint',{host:result.alternate}),'dns-muted');
    if (!result?.addresses.length) {
      const status=result?.state || 'idle';
      const key=status==='unavailable' && result.reason?'dnsFailure_'+result.reason:'dnsResult_'+status;
      cell.append(node('span',t(key),'dns-muted'));
      if (result?.httpStatus) cell.append(node('small','HTTP '+result.httpStatus,'dns-muted'));
      if (status==='unavailable' && result.rcode!=null && result.reason!=='invalid') {
        cell.append(node('small',rcodes[result.rcode] || 'RCODE '+result.rcode,'dns-muted'));
      }
      if (alternate) cell.append(alternate);
      return cell;
    }
    const visible = result.addresses.slice(0,2);
    for (const ip of visible) cell.append(node('code',ip));
    if (result.addresses.length>visible.length) {
      const more=node('details');
      more.append(node('summary',t('dnsMore',{n:result.addresses.length-visible.length})),
        ...result.addresses.slice(visible.length).map(ip=>node('code',ip)));
      cell.append(more);
    }
    const asns=asnText(result.addresses);
    const covered=result.addresses.filter(ip=>origins.get(ip)?.length).length;
    const value=asns ? asns+(covered<result.addresses.length?' · '+covered+'/'+result.addresses.length:'') :
      state==='complete'?t('dnsAsnUnknown'):'';
    if (value) cell.append(node('small',value,'dns-muted'));
    if (alternate) cell.append(alternate);
    if (result.addresses.some(ip=>!isPublic(ip)) || highlighted) cell.dataset.anomaly='';
    return cell;
  }
  function render() {
    trigger.disabled=running;
    const header=node('tr');
    for (const label of [t('dnsCompareDomain'),...resolvers.map(resolver=>resolver.name+' · DoH'),t('dnsVerdict')]) {
      const column=node('th',label);column.scope='col';header.append(column);
    }
    table.tHead.replaceChildren(header);
    let anomalies=0;
    const rows=domains.map(domain=>{
      const row=node('tr');
      const first=node('th',domain);first.scope='row';
      const answers = results.get(domain);
      const summary=answers && verdict(answers,origins,isPublic);
      const cell=node('td');
      const result=node('span',t(summary?'dnsVerdict_'+summary:'dnsResult_idle'),'dns-result-badge');
      if (summary) result.dataset.verdict=summary;
      cell.append(result);
      if (summary==='differentOrigin' || summary==='nonPublic') {
        anomalies++;
        cell.append(node('small',t('dnsEvidence_'+summary),'dns-muted'));
      }
      const outlier=summary==='differentOrigin'?originOutlier(answers,origins):-1;
      row.append(first,...resolvers.map((_,i)=>resolverCell(answers?.[i],i===outlier)),cell);
      return row;
    });
    const position=item=>item.closest('tr').rowIndex+':'+item.closest('td').cellIndex;
    const opened=new Set([...table.querySelectorAll('details[open]')].map(position));
    const active=document.activeElement;
    const focused=table.contains(active) && active.matches('summary')?position(active):null;
    table.tBodies[0].replaceChildren(...rows);
    for (const details of table.querySelectorAll('details')) {
      const key=position(details);
      details.open=opened.has(key);
      if (key===focused) details.querySelector('summary').focus({preventScroll:true});
    }
    const notice=$('dnsCompareAnomalies');
    notice.hidden=state!=='complete' || !anomalies;
    notice.classList.toggle('degraded',anomalies>0);
    notice.textContent=anomalies ? t('dnsAnomalyCount',{n:anomalies}) : '';
    const confirmed=[...results.values()].flat();
    const answered=confirmed.filter(answer=>answer.state==='answered').length;
    const negative=confirmed.filter(answer=>['notFound','noRecords'].includes(answer.state)).length;
    const failed=confirmed.length-answered-negative;
    $('dnsCompareStatus').textContent=t('dnsCompare_'+state,{n:answered,total:domains.length*resolvers.length,negative,failed});
  }
  trigger.onclick=async()=>{
    if (running) return;
    running=true;
    state='querying';
    results=new Map();
    origins=new Map();
    render();
    try {
      const queries=domains.flatMap(domain=>resolvers.map(resolver=>()=>getAnswer(resolver,domain,normalize)));
      const answers=await pooled(queries,6);
      results=new Map(domains.map((domain,index)=>[domain,answers.slice(index*resolvers.length,(index+1)*resolvers.length)]));
      state='routing';
      render();
      const addresses=[...new Set(answers.flatMap(answer=>answer.addresses).filter(isPublic))].slice(0,72);
      const lookupDeadline=Date.now()+22000;
      const lookups=await pooled(addresses.map(ip=>async()=>{
        if (Date.now()>=lookupDeadline) return [];
        try { return await lookupOrigins(ip); }
        catch { return []; }
      }),5);
      origins=new Map(addresses.map((ip,index)=>[ip,lookups[index]]));
      state='complete';
    } finally {
      running=false;
      render();
    }
  };
  for (const resolver of resolvers) {
    const link=node('a',resolver.name);link.href=resolver.doc;link.target='_blank';link.rel='noopener noreferrer';
    $('dnsCompareSources').append(link);
  }
  document.addEventListener('isup-settings',render);
  render();
}
