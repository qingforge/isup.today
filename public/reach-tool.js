// /tools/reach, "Is it just me?": the browser requests the URL itself, asks 1.1.1.1 for its addresses, and Globalping
// requests it from six continents, all at once; then, only for what failed, a TCP connection and a route from the
// place that got no answer (reach-check.js decides; three measurements at most). Results fill in as they arrive.
import {element as node} from './dom.js';
import {t} from './shell.js';
import {httpTarget} from './http-target.js';
import {address} from './ip-address.js';
import {probeResults} from './probe-results.js';
import {dnsFacts,followUps,placeName,reachFindings} from './reach-check.js';

const browserTimeout=12000;

const countryName=code=>{
  try { return /^[A-Z]{2}$/.test(code || '')?new Intl.DisplayNames([document.documentElement.lang],{type:'region'}).of(code):code; }
  catch { return code; }
};

// The browser's own request. A no-cors request reveals only that an HTTP answer came back, not its status: enough to
// tell "answered" from "no answer". An https page may not request an http:// address at all.
async function browserRequest(url,signal) {
  if (url.protocol==='http:' && location.protocol==='https:') return {state:'skipped'};
  const timeout=AbortSignal.timeout(browserTimeout);
  const start=performance.now();
  try {
    await fetch(url.href,{mode:'no-cors',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',
      signal:AbortSignal.any([signal,timeout])});
    return {state:'answered',ms:Math.round(performance.now()-start)};
  } catch (error) {
    if (signal.aborted) throw error;
    return {state:timeout.aborted?'timeout':'failed',ms:Math.round(performance.now()-start)};
  }
}

async function browserDns(host,signal) {
  if (address(host)) return {state:'address',addresses:[host]};
  const ask=type=>fetch('https://cloudflare-dns.com/dns-query?'+new URLSearchParams({name:host,type}),{
    headers:{Accept:'application/dns-json'},credentials:'omit',referrerPolicy:'no-referrer',
    signal:AbortSignal.any([signal,AbortSignal.timeout(8000)]),
  }).then(response=>response.ok?response.json():null).catch(()=>null);
  const answers=await Promise.all([ask('A'),ask('AAAA')]);
  if (signal.aborted) throw signal.reason;
  return dnsFacts(answers);
}

const probeList=data=>Array.isArray(data?.results)?data.results.filter(item=>item?.result):[];

export async function lookupReach(target,signal,report,runProbe) {
  const url=httpTarget(target);
  if (!url) throw Error(t('httpInvalid'));
  const host=url.hostname.replace(/^\[|\]$/g,'');
  const port=Number(url.port || (url.protocol==='https:'?443:80));
  const start=performance.now();
  const state={url,host,port,browser:null,dns:null,http:null,httpError:null,follow:null};
  const update=()=>report.progress?.(render(state));
  update();
  await Promise.all([
    browserRequest(url,signal).then(value=>{ state.browser=value; update(); }),
    browserDns(host,signal).then(value=>{ state.dns=value; update(); }),
    runProbe({kind:'ghttp',target:url.href,scope:'world'},signal).then(data=>{ state.http=data; update(); },error=>{
      if (signal.aborted) throw error;
      state.httpError=error.message;
      update();
    }),
  ]);
  state.follow=followUps({browser:state.browser,probes:probeList(state.http),port}).map(item=>({...item,running:true}));
  update();
  await Promise.all(state.follow.map(async item=>{
    try {
      item.data=await runProbe({kind:item.kind,target:host,...(item.scope?{scope:item.scope}:{}),...(item.kind==='port'?{port}:{})},signal);
    } catch (error) {
      if (signal.aborted) throw error;
      item.error=error.message;
    }
    item.running=false;
    update();
  }));
  state.elapsed=Math.round(performance.now()-start);
  const findings=reachFindings({host,browser:state.browser,probes:probeList(state.http),countryName,reasonName:t});
  report.metrics={probes:findings.counts.total,answered:findings.counts.answered,elapsed:state.elapsed};
  return render(state,findings);
}

function render(state,final) {
  const findings=final || (state.browser && (state.http || state.httpError) ?
    reachFindings({host:state.host,browser:state.browser,probes:probeList(state.http),countryName,reasonName:t}) : null);
  const status=node('span',null,'probe-result-label');
  if (final) {
    status.append(node('span',t('registryFinished'),'service-status operational'),
      node('span',state.host+' · '+t('probeElapsed',{n:(state.elapsed/1000).toFixed(1)})));
  }
  const out=[status];

  const summary=node('section',null,'reach-summary');
  summary.dataset.tone=findings?.tone || 'unknown';
  summary.setAttribute('aria-live','polite');
  if (findings) summary.append(...findings.lines.map(line=>node('p',t(line.key,line.values))));
  else summary.append(node('p',t('reachWaiting',{host:state.host})));
  out.push(summary);

  const rows=node('dl',null,'registry-rows reach-rows');
  const row=(label,value)=>{
    const item=node('div');
    item.append(node('dt',label),node('dd',value));
    rows.append(item);
  };
  row(t('reachBrowserRow'),browserText(state.browser));
  row(t('reachDnsRow'),dnsText(state.dns,state.host));
  out.push(rows);

  const probes=node('section',null,'reach-section');
  probes.append(node('h3',t('reachProbesHeading')));
  if (state.http) {
    try { probes.append(...probeResults(state.http,'ghttp').slice(1)); }
    catch (error) { probes.append(node('p',error.message,'tool-result-note')); }
  } else probes.append(node('p',state.httpError || t('probeWaiting'),'tool-result-note'));
  out.push(probes);

  for (const item of state.follow || []) {
    const section=node('section',null,'reach-section reach-follow');
    // It is asked for by country, so another probe there may have run it: the heading names the one that did.
    const probe=probeList(item.data)[0]?.probe;
    const place=!item.from?'':probe?placeName(probe,countryName):countryName(item.from.country);
    section.append(node('h3',item.kind==='port'?t('reachFollowPort',{port:state.port,place}):
      place?t('reachFollowTrace',{place}):t('reachFollowTraceNear')));
    section.append(node('p',item.kind==='port'?t('reachFollowPortWhy',{from:placeName(item.from,countryName)}):
      t(place?'reachFollowTraceWhy':'reachFollowTraceNearWhy'),'tool-result-note'));
    if (item.running) section.append(node('p',t('probeWaiting'),'tool-result-note'));
    else if (item.error) section.append(node('p',item.error,'tool-result-note'));
    else {
      try { section.append(...probeResults(item.data,item.kind,state.port).slice(1)); }
      catch (error) { section.append(node('p',error.message,'tool-result-note')); }
    }
    out.push(section);
  }
  if (final && !state.follow.length && final.counts.total && !final.counts.none) out.push(node('p',t('reachNoFollowUp'),'tool-result-note'));
  return out;
}

function browserText(value) {
  if (!value) return t('reachChecking');
  if (value.state==='answered') return t('reachBrowserAnsweredIn',{ms:value.ms});
  if (value.state==='timeout') return t('reachBrowserTimeout',{s:browserTimeout/1000});
  if (value.state==='failed') return t('reachBrowserError',{s:(value.ms/1000).toFixed(1)});
  return t('reachBrowserSkipped');
}
function dnsText(value,host) {
  if (!value) return t('reachChecking');
  if (value.state==='address') return t('reachDnsAddress',{host});
  if (value.state==='resolved') return value.addresses.join(', ');
  if (value.state==='nxdomain') return t('reachDnsNxdomain',{host});
  if (value.state==='error') return t('reachDnsError',{code:value.code});
  if (value.state==='empty') return t('reachDnsEmpty');
  return t('reachDnsFailed');
}
