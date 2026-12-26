import {route,viewHref} from './routes.js';
import {navigate,onRoute,setAddress} from './navigation.js';
import {address,ptrName,publicAddress} from './ip-address.js';
import {formatTime,t} from './shell.js';
import {asnDistributionResult,asnTarget,lookupAsnDistribution,lookupRegistry,registryResult} from './registry-results.js';
import {probeReplied,probeResults} from './probe-results.js';
import {describeHttp,httpMeasurement,httpResults,httpStepDestination,httpStepLimit} from './http-results.js';
import {httpTarget} from './http-target.js';
import {pastedHost} from './query-target.js';
import {setToolShare} from './sharing.js';
import {portGroups,portScanId} from './port-groups.js';
import {scanMetrics,scanRecordMatches,scanResults} from './scan-results.js';
import {renderAddressTool} from './address-tools.js';
import {lookupReach} from './reach-tool.js';
import {mountIpOwnership} from './ip-ownership.js';
const $ = id => document.getElementById(id);
const modes = {
  ip: ['ipOwnership','ipOwnershipHelp'],
  dns:['dns','dnsLookupHelp'],
  gping:['gping','gpingHelp'], gdns:['gdns','gdnsHelp'],
  trace:['trace','traceHelp'], mtr:['mtr','mtrHelp'], gtrace:['gtrace','gtraceHelp'],
  whois: ['whois','whoisHelp'],
  bgp: ['bgp','bgpHelp'],
  port:['port','portHelp'],
  scan:['scan','scanHelp'],
  http:['http','httpHelp'],
  ghttp:['ghttp','ghttpHelp'],
  cdn:['cdn','cdnHelp'],
  asn:['asnTool','asnToolHelp'],
  cidr:['cidrTool','cidrToolHelp'],
  bulk:['bulkTool','bulkToolHelp'],
  reach:['reachTool','reachToolHelp'],
};
// Tools with their own panel (address-tools.js) instead of the shared target form.
const panelModes=new Set(['cidr','bulk']);
// URL targets measured by Globalping's HTTP probes (one probe, or one per area).
const webModes=new Set(['http','ghttp','cdn','reach']);
const globalModes=new Set(['gping','gdns','gtrace','ghttp','cdn']);
const records = {1:'A', 2:'NS', 5:'CNAME', 6:'SOA', 12:'PTR', 15:'MX', 16:'TXT', 28:'AAAA', 33:'SRV', 257:'CAA'};
const commonRecords=['A','AAAA','NS','CNAME','MX','TXT'];
const dnsStatus={0:'NOERROR',1:'FORMERR',2:'SERVFAIL',3:'NXDOMAIN',4:'NOTIMP',5:'REFUSED'};
const remoteEndpoint = '/api/tools/probes';
const scanEndpoint = '/api/tools/port-scan';
let mode, active;
let selectedParams;
let lastProbe;
let lastRegistry;
let lastAsn;
const registryModes = new Set(['whois','bgp']);

const remoteModes=new Set(['gping','gdns','trace','mtr','gtrace','port','scan','http','ghttp','cdn','reach']);
const resultId=/^[a-zA-Z0-9_-]{10,80}$/;
const resumableProbes={gping:'ping',gdns:'dns',trace:'mtr',mtr:'mtr',gtrace:'mtr',port:'ping',ghttp:'http',cdn:'http'};
const scopes={
  global:[['world','probeWorld'],['north-america','northAmerica'],['europe','europe'],['asia','asia']],
  single:[['','probeAuto'],['US','probeUS'],['DE','probeDE'],['SG','probeSG'],['JP','probeJP']],
};
const quotaKey='isup-probe-quota-until';
const scanQuotaKey='isup-scan-quota-until';
let cooldown=0;
let scanCooldown=0;
let cooldownTimer;
try {
  cooldown=Number(sessionStorage.getItem(quotaKey)) || 0;
  scanCooldown=Number(sessionStorage.getItem(scanQuotaKey)) || 0;
} catch {}

const cooldownTime=()=>mode==='scan'?Math.max(cooldown,scanCooldown):cooldown;
function updateCooldown() {
  clearTimeout(cooldownTimer);
  const until=cooldownTime();
  const remaining=until-Date.now();
  const warning=remaining>0;
  const locked=remoteModes.has(mode) && warning;
  const button=$('measureSubmit');
  button.disabled=Boolean(active) || locked;
  if (mode) button.textContent=t(locked?'probeQuotaRun':mode==='scan'?'scanRun':remoteModes.has(mode)?'probeRun':
    registryModes.has(mode) || mode==='asn'?'registrySearch':'probeDnsLookup');
  $('probeQuotaStatus').hidden=!warning;
  if (warning) {
    $('probeQuotaMessage').textContent=t(mode==='scan' && scanCooldown>cooldown?'scanQuotaUntil':'probeQuotaUntil',
      {time:formatTime(until,{hour:'2-digit',minute:'2-digit',second:'2-digit'})});
    cooldownTimer=setTimeout(updateCooldown,remaining+50);
  }
  const html=document.documentElement;
  if (html.hasAttribute('data-probe-quota')!==warning) {
    html.toggleAttribute('data-probe-quota',warning);
    document.dispatchEvent(new Event('isup-probe-quota'));
  }
}
function setCooldown(seconds,scanOnly=false) {
  const until=Date.now()+Math.min(3600,Math.max(1,seconds || 60))*1000;
  if (scanOnly) scanCooldown=until;
  else cooldown=until;
  try { sessionStorage.setItem(scanOnly?scanQuotaKey:quotaKey,String(until)); } catch {}
  updateCooldown();
}
function renderLabels(scope,group=$('scanGroup').value) {
  const remote=remoteModes.has(mode);
  $('toolsEyebrow').hidden=false;
  $('toolsTitle').textContent=t(modes[mode][0]);
  $('toolsIntro').textContent=t(mode==='ip'?'ipOwnershipIntro':modes[mode][1]);
  $('toolHeading').textContent=t(modes[mode][0]);
  $('toolHelp').textContent=t(modes[mode][1]);
  document.title=$('toolHeading').textContent+' · isup.today';
  $('targetLabel').textContent=t(webModes.has(mode)?'httpTarget':mode==='asn'?'asnTargetLabel':mode==='bgp'?'bgpTarget':['dns','whois','gdns'].includes(mode)?'dnsCompareDomain':'probeTarget');
  if (mode==='scan') {
    const select=$('scanGroup');
    select.replaceChildren(...Object.entries(portGroups).map(([value,ports])=>{
      const option=cell('option',t('scanGroup_'+value,{n:ports.length}));
      option.value=value;
      return option;
    }));
    select.value=Object.hasOwn(portGroups,group)?group:'common';
    return;
  }
  if (!remote) return;
  const select=$('probeRegion');
  const options=mode==='port'?[...scopes.single,...scopes.global]:scopes[globalModes.has(mode)?'global':'single'];
  select.replaceChildren(...options.map(([value,key])=>{
    const option=cell('option',t(key));
    option.value=value;
    return option;
  }));
  select.value=options.some(([value])=>value===scope)?scope:options[0][0];
}

function selectTool() {
  const {parts: [page,slug],params} = route();
  const next = page === 'tools' ? (Object.hasOwn(modes, slug) ? slug : 'ip') : null;
  const target = params.get('target');
  const scope = params.get('scope');
  const loadedNow = mode === undefined;
  if (next === mode && params.toString() === selectedParams) return;
  selectedParams=params.toString();
  active?.abort();
  active = null;
  lastProbe=null;
  lastRegistry=null;
  lastAsn=null;
  mode = next;
  $('toolsView').classList.toggle('scan-view',mode==='scan');
  if (!mode) {renderAddressTool(null,params);updateCooldown();return;}
  // Keep what was typed while this module was still loading.
  if (target || !loadedNow) $(mode==='ip'?'lookupAddress':'toolTarget').value=target || '';
  const registry=registryModes.has(mode);
  const remote=remoteModes.has(mode);
  $('toolsView').classList.toggle('registry-view',registry || remote || ['dns','ip','asn'].includes(mode) || panelModes.has(mode));
  renderLabels(scope,params.get('group'));
  $('measureResult').replaceChildren();
  setToolShare(null);
  $('measureStatus').textContent = '';
  updateCooldown();
  $('toolTarget').setCustomValidity('');
  $('ipLookup').hidden = mode !== 'ip';
  $('measureForm').hidden = mode === 'ip' || panelModes.has(mode);
  renderAddressTool(mode,params);
  $('recordOption').hidden = mode !== 'dns';
  if (mode==='dns') {
    const type=params.get('type');
    $('recordType').value=Object.values(records).includes(type)?type:'common';
  }
  $('probeOption').hidden = !remote || mode==='scan' || mode==='reach';
  $('scanOption').hidden = mode!=='scan';
  $('probeSourceHelp').hidden = !remote && !['dns','ip','asn'].includes(mode);
  $('probeSourceHelp').dataset.copy=mode==='reach'?'reachSource':mode==='asn'?'asnSource':mode==='http'?'httpSource':mode==='scan'?'scanSource':mode==='port'?'probeTcpSource':mode==='dns'?'dnsLookupSource':mode==='ip'?'ipLookupSources':'probeWorkerSource';
  $('probeSourceHelp').textContent=t($('probeSourceHelp').dataset.copy);
  $('toolPort').disabled = $('portOption').hidden = mode !== 'port';
  $('toolTarget').maxLength=webModes.has(mode)?1024:254;
  $('toolTarget').placeholder=webModes.has(mode)?'https://isup.today/':mode==='bgp'?'1.1.1.1 / 1.1.1.0/24 / AS13335':mode==='asn'?'AS14061':mode==='dns'?'isup.today / 1.1.1.1':'isup.today';
  if (mode==='port') $('toolPort').value=params.get('port') || '443';
  for (const link of document.querySelectorAll('.tool-menu a')) {
    if (link.getAttribute('href') === viewHref('tools/'+mode)) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  // Lookups that cost no probe credits run straight from a link; probes wait for the visitor to start them.
  if ((mode==='http' || mode==='scan' || Object.hasOwn(resumableProbes,mode)) && target && params.has('measurement')) {
    const option=mode==='port'?Number($('toolPort').value):mode==='scan'?params.get('group'):undefined;
    void restoreProbe(mode,target,params.getAll('measurement'),option);
  } else if ((registry || mode==='asn' || mode==='dns') && target && navigator.onLine) void submitMeasure(undefined,true);
}

function cell(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function normalizedTarget(text, dns) {
  const name = text.trim().replace(/\.$/, '');
  if (!dns && name.includes(':')) {
    const literal = name.replace(/^\[([\da-f:.]+)\]$/i, '$1');
    if (!/^[\da-f:.]+$/i.test(literal)) return '';
    try { return new URL('http://[' + literal + ']').hostname.slice(1, -1); } catch { return ''; }
  }
  if (!name.includes('.') || /[^\p{L}\p{N}\p{M}._-]/u.test(name)) return '';
  try {
    const ascii = new URL('http://' + name).hostname;
    const validLabel = dns ? /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/i : /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
    return ascii.length <= 253 && ascii.split('.').every(label => validLabel.test(label)) ? ascii : '';
  } catch { return ''; }
}

// The CNAME hops the A (or chosen type's) answer went through, ending at the addresses: shown only when there is a hop.
function dnsChain(name,queries,selection) {
  const type=selection==='common'?'A':selection;
  const answers=queries.find(query=>query.type===type)?.data?.Answer;
  if (!Array.isArray(answers)) return null;
  const bare=value=>String(value || '').toLowerCase().replace(/\.$/,'');
  const aliases=new Map(answers.filter(answer=>answer.type===5).map(answer=>[bare(answer.name),answer]));
  const steps=[];
  let current=bare(name);
  while (aliases.has(current) && steps.length<10) {
    const alias=aliases.get(current);
    aliases.delete(current);
    steps.push(alias);
    current=bare(alias.data);
  }
  if (!steps.length) return null;
  const ends=answers.filter(answer=>answer.type!==5 && bare(answer.name)===current);
  const section=document.createElement('section');
  section.className='dns-chain';
  section.append(cell('h3',t('dnsChain',{n:steps.length})));
  const list=document.createElement('ol');
  const step=(value,detail,kind)=>{
    const item=document.createElement('li');
    item.dataset.step=kind;
    item.append(cell('code',value),cell('small',detail));
    list.append(item);
  };
  const ttl=answer=>'TTL '+(Number.isInteger(answer.TTL)?answer.TTL+' s':'—');
  step(bare(name),t('dnsChainQuery',{type}),'query');
  for (const alias of steps) step(bare(alias.data),'CNAME · '+ttl(alias),'alias');
  if (ends.length) step(ends.map(answer=>answer.data).join('\n'),(records[ends[0].type] || type)+' · '+ttl(ends[0]),'answer');
  section.append(list);
  return section;
}
async function lookupDns(name,signal,report) {
  // An address has its records under its reverse name; the one asked for without choosing a type is its PTR record.
  const ip=address(name);
  const asked=ip?ptrName(ip):name;
  const selection=ip && $('recordType').value==='common'?'PTR':$('recordType').value;
  const types=selection==='common'?commonRecords:[selection];
  const start=performance.now();
  const queries=await Promise.all(types.map(async type=>{
    const started=performance.now();
    try {
      const query=new URLSearchParams({name:asked,type,do:'true'});
      const response=await fetch('https://cloudflare-dns.com/dns-query?'+query,{
        signal,credentials:'omit',referrerPolicy:'no-referrer',headers:{Accept:'application/dns-json'},
      });
      if (!response.ok) return {type,failure:'HTTP '+response.status};
      const data=await response.json();
      if (!Number.isInteger(data?.Status)) return {type,failure:t('dnsLookupUnavailable')};
      return {type,data,elapsed:Math.round(performance.now()-started)};
    } catch {
      return {type,failure:t('dnsLookupUnavailable')};
    }
  }));
  if (signal.aborted) throw Error(t('registryTimeout'));
  const grid=document.createElement('div');
  grid.className='dns-lookup-grid';
  report.dns=[];
  for (const {type,data,elapsed,failure} of queries) {
    const box=document.createElement('section');
    box.className='dns-lookup-record';
    const heading=cell('h3',type);
    heading.dataset.record=type;
    const header=document.createElement('div');
    header.className='dns-lookup-header';
    // Signatures (RRSIG, type 46) come along because DNSSEC data is requested; they are not records of the asked type.
    const answers=(Array.isArray(data?.Answer)?data.Answer:[]).filter(answer=>answer.type!==46 && (selection!=='common' || records[answer.type]===type));
    const code=data && (dnsStatus[data.Status] || 'RCODE '+data.Status);
    if (data) report.dns.push({type,count:answers.length,status:code});
    header.append(heading,cell('span',failure || code+' · '+t('dnsLookupCount',{n:answers.length})+' · '+elapsed+' ms'));
    if (data?.AD===true) header.append(cell('small',t('dnsLookupValidated')));
    box.append(header);
    if (answers.length) {
      const list=document.createElement('ul');
      for (const answer of answers) {
        const row=document.createElement('li');
        const other=records[answer.type] || 'TYPE'+answer.type;
        const info=cell('small','TTL '+(Number.isInteger(answer.TTL)?answer.TTL+' s':'—'));
        info.title=answer.name || '';
        row.append(cell('code',(other!==type?other+' · ':'')+answer.data),info);
        list.append(row);
      }
      box.append(list);
    } else if (ip && type==='PTR' && [0,3].includes(data?.Status)) box.append(cell('p',t('dnsNoPtr')));
    else if (data?.Status===0) box.append(cell('p',t('dnsLookupEmpty')));
    grid.append(box);
  }
  const raw=document.createElement('details');
  raw.className='probe-raw dns-lookup-raw';
  raw.append(cell('summary',t('dnsLookupRaw')),cell('pre',JSON.stringify(Object.fromEntries(queries.map(({type,data,failure})=>
    [type,data ?? {error:failure}])),null,2)));
  report.metrics.elapsed=Math.round(performance.now()-start);
  const reverse=ip && cell('p',t('dnsReverseName',{name:asked}));
  if (reverse) reverse.className='tool-result-note';
  return [name+' · '+t('probeElapsed',{n:(report.metrics.elapsed/1000).toFixed(1)}),reverse,dnsChain(asked,queries,selection),grid,raw].filter(Boolean);
}
async function probeRequest(url,signal,options) {
  const response=await fetch(url,{signal,...options});
  const body=await response.json().catch(()=>null);
  if (!response.ok) {
    const code=body?.error;
    if (response.status===429 && ['probeQuota','scanQuota'].includes(code)) setCooldown(Number(response.headers.get('Retry-After')),code==='scanQuota');
    throw Error(t(code || 'probeUnavailable'));
  }
  return body;
}

async function runProbe(input,signal) {
  const job=await probeRequest(remoteEndpoint,signal,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),
  });
  if (!job?.id) throw Error(t('probeUnavailable'));
  const endpoint=remoteEndpoint+'/'+encodeURIComponent(job.id);
  let data;
  do {
    await new Promise(resolve=>setTimeout(resolve,1450));
    data=await probeRequest(endpoint,signal);
  } while (data?.status==='in-progress');
  if (!data) throw Error(t('probeUnavailable'));
  return data;
}
function displayProbe(record) {
  if (record.kind==='http') return httpResults(record.steps,record.stop?t(record.stop):record.error);
  if (record.kind==='scan') return scanResults(record.data);
  return probeResults(record.data,record.kind,record.port);
}
async function measureHttp(target,scope,signal,report) {
  const steps=[];
  let current=target;
  let stop,error;
  while (current) {
    try {
      const previous=steps.at(-1)?.id;
      const data=await runProbe({kind:'http',target:current,scope,previous},signal);
      steps.push(httpMeasurement(data,current));
    } catch (failure) {
      if (!steps.length || signal.aborted) throw failure;
      error=failure.message;
      break;
    }
    ({next:current,stop}=httpStepDestination(steps));
  }
  report.metrics=describeHttp(steps);
  report.probe={kind:'http',steps,stop,error};
  return displayProbe(report.probe);
}
async function measure(target,signal,report) {
  const kind=mode;
  const port=kind==='port'?Number($('toolPort').value):undefined;
  const scope=$('probeRegion').value;
  if (kind==='http') return measureHttp(target,scope,signal,report);
  if (kind==='scan') {
    const group=$('scanGroup').value;
    const data=await probeRequest(scanEndpoint,signal,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({target,group}),
    });
    if (!scanRecordMatches(data,target,group)) throw Error(t('probeUnavailable'));
    if (data.limited) setCooldown(60);
    report.probe={kind,data};
    report.metrics=scanMetrics(data);
    return scanResults(data);
  }
  const data=await runProbe({kind,target,scope,port},signal);
  if (Object.hasOwn(resumableProbes,kind)) {
    if (!matchesMeasurement(kind,target,data,port)) throw Error(t('probeUnavailable'));
    report.probe={data,kind,port};
  }
  describeProbe(report,data,kind,port);
  return probeResults(data,kind,port);
}
function describeProbe(report,data,kind,port) {
  report.metrics={
    samples:data.results.length,replies:data.results.filter(entry=>probeReplied(kind,entry.result)).length,
    port,elapsed:Date.parse(data.updatedAt)-Date.parse(data.createdAt),
    hops:data.results[0]?.result?.hops?.length,
  };
}
function showResult([summary,...nodes]) {
  $('measureStatus').replaceChildren(summary);
  $('measureResult').replaceChildren(...nodes.filter(Boolean));
}
function matchesMeasurement(kind,target,data,port) {
  const options=data?.measurementOptions;
  if (kind==='ghttp' || kind==='cdn') {
    const url=httpTarget(target);
    return data?.status==='finished' && data.type==='http' && Boolean(url) &&
      data.target===url.hostname.replace(/^\[|\]$/g,'') &&
      // Globalping's result does not always echo the request options; check the method only when it does.
      [undefined,kind==='cdn'?'HEAD':'GET'].includes(options?.request?.method);
  }
  // Traceroute links made before it ran as MTR point at traceroute measurements.
  const types=kind==='trace'?['mtr','traceroute']:[resumableProbes[kind]];
  if (data?.status!=='finished' || !types.includes(data.type) || typeof data.target!=='string' ||
    normalizedTarget(data.target,kind==='gdns')!==normalizedTarget(target,kind==='gdns')) return false;
  if (kind==='port') return options?.protocol==='TCP' && (options.port ?? 80)===port && [1,3].includes(options.packets ?? 3);
  if (kind==='gdns') return (options?.query?.type || 'A')==='A' && options?.trace!==true;
  if (kind==='gping') return (options?.protocol || 'ICMP')==='ICMP' && (options?.packets ?? 3)===3;
  if (kind==='mtr' || kind==='gtrace') return options?.packets===(kind==='mtr'?10:1);
  // Three packets is MTR's default, which Globalping may leave out of the echoed options.
  if (kind==='trace' && data.type==='mtr') return (options?.packets ?? 3)===3;
  return true;
}
function restoreHttp(target,measurements) {
  const steps=[];
  let current=httpTarget(target)?.href;
  let stop;
  for (const data of measurements) {
    if (!current) throw Error(t('probeJobMissing'));
    steps.push(httpMeasurement(data,current));
    ({next:current,stop}=httpStepDestination(steps));
  }
  return {kind:'http',steps,stop:stop || (current?'httpRedirectIncomplete':undefined)};
}
async function restoreProbe(kind,target,ids,option) {
  const http=kind==='http';
  const scan=kind==='scan';
  const normalized=webModes.has(kind)?httpTarget(target):normalizedTarget(target,kind==='gdns');
  if (!normalized || (kind==='port' && (!Number.isInteger(option) || option<1 || option>65535)) ||
      (scan && !Object.hasOwn(portGroups,option)) || ids.length<1 || ids.length>(http?httpStepLimit:1) ||
      ids.some(id=>!(scan?portScanId:resultId).test(id)) || new Set(ids).size!==ids.length) {
    $('measureStatus').textContent=t('probeJobMissing');
    return;
  }
  if (!navigator.onLine) {
    $('measureStatus').textContent=t('probeUnavailable');
    return;
  }
  const controller=new AbortController();
  active=controller;
  updateCooldown();
  $('measureStatus').textContent=t('probeRestoring');
  const timer=setTimeout(()=>controller.abort(),15000);
  try {
    const endpoint=scan?scanEndpoint:remoteEndpoint;
    const measurements=await Promise.all(ids.map(id=>probeRequest(endpoint+'/'+encodeURIComponent(id),controller.signal)));
    if (active!==controller) return;
    if (measurements.some((data,index)=>data?.id!==ids[index])) throw Error(t('probeJobMissing'));
    const report={kind:'tool',tool:kind,target,metrics:{}};
    if (http) {
      lastProbe=restoreHttp(target,measurements);
      report.metrics=describeHttp(lastProbe.steps);
    } else {
      const [data]=measurements;
      if (scan) {
        if (!scanRecordMatches(data,normalized,option)) throw Error(t('probeJobMissing'));
        lastProbe={data,kind};
        report.metrics=scanMetrics(data);
      } else {
        if (!matchesMeasurement(kind,target,data,option)) throw Error(t('probeJobMissing'));
        lastProbe={data,kind,port:option};
        describeProbe(report,data,kind,option);
      }
    }
    showResult(displayProbe(lastProbe));
    setToolShare(report);
  } catch (error) {
    if (active===controller) $('measureStatus').textContent=controller.signal.aborted?t('registryTimeout'):error.message;
  } finally {
    clearTimeout(timer);
    if (active===controller) {active=null;updateCooldown();}
  }
}

function networkTool(raw) {
  if (/^AS\d{1,10}$/i.test(raw) || /^[\d.:a-f]+\/\d{1,3}$/i.test(raw)) return 'bgp';
  return address(raw) ? 'ip' : null;
}
// Probes run on the public internet; loopback, private and reserved targets can never answer them.
function privateTargetMessage(raw) {
  let host=raw;
  try { if (/^https?:\/\//i.test(raw)) host=new URL(raw).hostname.replace(/^\[|\]$/g,''); } catch { return null; }
  if (/^localhost\.?$/i.test(host) || /\.(localhost|local|internal|lan|home\.arpa)\.?$/i.test(host)) return t('probeLocalName',{host});
  const ip=address(host.split('/')[0]);
  if (!ip || publicAddress(ip)) return null;
  return t(/^127\.|^::1$/.test(ip)?'probeLoopback':'probePrivateAddress',{host:ip});
}
$('toolTarget').addEventListener('input', () => $('toolTarget').setCustomValidity(''));
async function submitMeasure(event,fromLink=false) {
  event?.preventDefault();
  if (active || (remoteModes.has(mode) && cooldownTime()>Date.now())) return;
  const field = $('toolTarget');
  const registry=registryModes.has(mode);
  const remote=remoteModes.has(mode);
  // The other tools take a host: from a pasted URL or "host:port", use that part and show it.
  const pasted=webModes.has(mode) || mode==='asn' ? {host:field.value.trim()} : pastedHost(field.value);
  const raw=pasted.host;
  if (raw!==field.value.trim()) field.value=raw;
  if (mode==='port' && pasted.port) $('toolPort').value=pasted.port;
  // WHOIS covers domains. An IP, prefix or ASN belongs to the IP or BGP tool, so send it there instead of failing.
  // A shared link is redirected too, replacing its history entry so Back does not return to the bounce.
  if (mode==='whois') {
    const network=networkTool(raw);
    if (network) {
      navigate(viewHref('tools/'+network,{target:raw}),{replace:fromLink});
      return;
    }
  }
  const ip=mode==='dns' && address(raw.replace(/^\[|\]$/g,''));
  const privateTarget=ip?!publicAddress(ip) && t('dnsPrivateAddress',{host:ip}):(remote || mode==='bgp') && privateTargetMessage(raw);
  if (privateTarget) {
    field.setCustomValidity(privateTarget);
    field.reportValidity();
    $('measureStatus').textContent=raw+' · '+privateTarget;
    return;
  }
  const target = webModes.has(mode) ? httpTarget(raw)?.href : mode==='bgp' ? raw : mode==='asn' ? asnTarget(raw) :
    ip || normalizedTarget(raw,['dns','gdns'].includes(mode));
  const params=new URLSearchParams({target:target || ''});
  if ((registry || remote || mode==='dns' || mode==='asn') && target && !fromLink) {
    if (remote && mode!=='scan' && mode!=='reach' && $('probeRegion').value) params.set('scope',$('probeRegion').value);
    if (mode==='port') params.set('port',$('toolPort').value);
    if (mode==='scan') params.set('group',$('scanGroup').value);
    if (mode==='dns') params.set('type',$('recordType').value);
    setAddress(viewHref('tools/'+mode,params),{replace:true});
    selectedParams=params.toString();
  }
  if (!target) {
    const reason=t(webModes.has(mode)?'httpInvalid':mode==='asn'?'asnInvalid':'probeInvalid');
    field.setCustomValidity(reason);
    field.reportValidity();
    // Shown inline too: the browser's bubble is easy to miss, and may not appear for an address opened from a link.
    $('measureResult').replaceChildren();
    $('measureStatus').textContent=(raw?raw+' · ':'')+reason;
    return;
  }
  const controller = new AbortController();
  active = controller;
  let userCancelled = false;
  lastProbe=null;
  lastRegistry=null;
  lastAsn=null;
  // ASN distribution waits on one large RIPEstat answer; its database preview is on screen meanwhile.
  // The reachability check waits for its HTTP probes and then up to two follow-ups.
  const timeoutMs = mode === 'dns' ? 12000 : registry ? 31000 : mode === 'scan' ? 45000 : mode === 'reach' ? 120000 : 60000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  const baseStatus = target + ' · ' + t(remote?'probeWaiting':'registryQuerying');
  $('measureSubmit').disabled = true;
  $('measureResult').replaceChildren();
  setToolShare(null);
  $('measureStatus').textContent = baseStatus;
  const cancelBtn = $('toolCancel');
  if (cancelBtn) {
    cancelBtn.hidden = false;
    cancelBtn.onclick = () => { userCancelled = true; controller.abort(); };
  }
  const ticker = setInterval(() => {
    if (active !== controller) return;
    const secs = Math.floor((Date.now() - startedAt) / 1000);
    if (secs > 0) $('measureStatus').textContent = `${baseStatus} (${secs}s)`;
  }, 1000);
  try {
    const lookup=registry?lookupRegistry:mode==='dns'?lookupDns:mode==='asn'?lookupAsnDistribution:
      mode==='reach'?(value,signal,state)=>lookupReach(value,signal,state,runProbe):measure;
    const report={kind:'tool',tool:mode,target,metrics:{}};
    // Partial results: shown with the running status kept, until the lookup returns its result.
    report.progress=nodes=>{ if (active===controller) $('measureResult').replaceChildren(...nodes.slice(1).filter(Boolean)); };
    const result=await lookup(target,controller.signal,report);
    delete report.progress;
    if (active !== controller) return;
    showResult(result);
    if (report.registry) {
      lastRegistry=report.registry;
      delete report.registry;
    }
    if (report.asn) {
      lastAsn=report.asn;
      delete report.asn;
    }
    if (report.probe) {
      lastProbe=report.probe;
      delete report.probe;
      const ids=lastProbe.kind==='http'?lastProbe.steps.map(step=>step.id):[lastProbe.data.id];
      for (const id of ids) params.append('measurement',id);
      setAddress(viewHref('tools/'+mode,params),{replace:true});
      selectedParams=params.toString();
    }
    setToolShare(report);
  } catch (error) {
    if (active === controller) {
      // A partial result stays; its note that the rest is on the way becomes one that the rest is missing.
      for (const note of $('measureResult').querySelectorAll('[data-pending]')) note.textContent=t(note.dataset.pending);
      $('measureStatus').textContent = target + ' · ' + (userCancelled ? t('probeCancelled') : controller.signal.aborted ? t('registryTimeout') : error.message);
      if (error.elsewhere) $('measureResult').replaceChildren(error.elsewhere);
    }
  } finally {
    clearTimeout(timer);
    clearInterval(ticker);
    if (cancelBtn) { cancelBtn.hidden = true; cancelBtn.onclick = null; }
    if (active === controller) { active = null; updateCooldown(); }
  }
}
$('measureForm').addEventListener('submit',submitMeasure);
onRoute(selectTool);
document.addEventListener('isup-settings',()=>{
  if (!mode) return;
  renderLabels($('probeRegion').value);
  updateCooldown();
  if (lastProbe || lastRegistry || lastAsn) {
    const open=new Map([...$('measureResult').querySelectorAll('[data-probe-detail]')]
      .map(detail=>[detail.dataset.probeDetail,detail.open]));
    showResult(lastProbe?displayProbe(lastProbe):lastAsn?asnDistributionResult(lastAsn):registryResult(lastRegistry));
    for (const detail of $('measureResult').querySelectorAll('[data-probe-detail]')) {
      if (open.has(detail.dataset.probeDetail)) detail.open=open.get(detail.dataset.probeDetail);
    }
  }
});
selectTool();
mountIpOwnership();
