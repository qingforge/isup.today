import {address} from './ip-address.js';
import {route} from './routes.js';
import {formatTime,t} from './shell.js';
import {setToolShare} from './sharing.js';
import {networkVerdict} from './network-verdict.js';

const $=id=>document.getElementById(id);
function node(tag,text,className) {
  const element=document.createElement(tag);
  if (text!=null) element.textContent=text;
  if (className) element.className=className;
  return element;
}
const factSource={
  routing:'RIPEstat · Network Info',operator:'RIPEstat · AS Overview',
  whois:'RIPEstat · Whois',rdap:'RDAP',geo:'RIPEstat · MaxMind GeoLite',reverse:'Cloudflare DNS · PTR',
  type:'ip-api.dev',ipdb:'isup.today IPDB',
};

export function rawIpResponses(responses) {
  const entries=Object.entries(responses).filter(([,value])=>value!=null);
  if (!entries.length) return null;
  const panel=node('details',null,'registry-details ip-raw');
  panel.append(node('summary',t('ipRawResponses')));
  for (const [id,value] of entries) {
    panel.append(node('h4',factSource[id]),node('pre',JSON.stringify(value,null,2)));
  }
  return panel;
}

function factRows(entries) {
  const table=node('dl',null,'ip-ownership-facts');
  for (const [label,value,source,confidence] of entries) {
    const row=node('div');
    const text=node('dd',value || t('scoreUnknown'));
    const evidence=node('small',source+' · '+t('aboutConfidence_'+(value?confidence:'missing')));
    text.append(evidence);
    row.append(node('dt',t(label)),text);
    table.append(row);
  }
  return table;
}

// Operator-declared location (RFC 8805 geofeed) and why it may be missing.
function geofeedValue(feed) {
  if (!feed) return null;
  if (feed.status==='found') return [feed.place,feed.entry?.prefix].filter(Boolean).join(' · ');
  return t('geofeedStatus_'+(feed.status || 'unavailable'));
}
// Measured check and location report. State is kept per address so a repaint of the result keeps it.
const verifyState=new Map();
function verifyText(result) {
  if (result.error) return t(result.error==='probeQuota'?'ipVerifyQuota':'ipVerifyFailed');
  const place=p=>p?.city || p?.country || '?';
  switch (result.verdict) {
    case 'located': return t('ipVerify_located',{city:place(result.located),country:result.located.country || '',radius:result.located.radiusKm});
    case 'consistent': return t('ipVerify_consistent',{city:place(result.nearest),rtt:result.nearest.rtt.toFixed(1),bound:result.nearest.boundKm});
    case 'falsified': return t('ipVerify_falsified',{n:result.violations.length});
    case 'anycast': return t('ipVerify_anycast');
    default: return t('ipVerify_unmeasurable');
  }
}
async function postJson(url,body) {
  const response=await fetch(url,{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body || {}),signal:AbortSignal.timeout(30000)});
  const data=await response.json().catch(()=>({}));
  return response.ok ? data : {error:data.error || 'failed'};
}
function verifyControls(ip) {
  const box=node('div',null,'ip-verify');
  const state=verifyState.get(ip) || {};
  const output=node('p',state.pending?t('ipVerifyRunning'):state.result?verifyText(state.result):null);
  output.setAttribute('role','status');
  const measure=node('button',t('ipVerifyLocation'),'secondary');
  measure.type='button';
  measure.disabled=Boolean(state.pending);
  measure.onclick=async()=>{
    verifyState.set(ip,{pending:true});
    measure.disabled=true;
    output.textContent=t('ipVerifyRunning');
    const result=await postJson('/api/ip/'+encodeURIComponent(ip)+'/verify').catch(()=>({error:'failed'}));
    verifyState.set(ip,{result});
    output.textContent=verifyText(result);
    measure.disabled=false;
  };
  const report=node('details');
  report.append(node('summary',t('ipFeedbackTitle')));
  const form=node('form');
  const cc=node('input');
  Object.assign(cc,{name:'cc',required:true,maxLength:2,pattern:'[A-Za-z]{2}',placeholder:t('ipFeedbackCountry'),autocomplete:'off'});
  cc.setAttribute('aria-label',t('ipFeedbackCountry'));
  const city=node('input');
  Object.assign(city,{name:'city',maxLength:80,placeholder:t('ipFeedbackCity'),autocomplete:'off'});
  city.setAttribute('aria-label',t('ipFeedbackCity'));
  const send=node('button',t('ipFeedbackSend'),'secondary');
  const done=node('small');
  done.setAttribute('role','status');
  form.append(cc,city,send);
  form.onsubmit=async event=>{
    event.preventDefault();
    send.disabled=true;
    const result=await postJson('/api/ip/'+encodeURIComponent(ip)+'/feedback',{cc:cc.value.trim(),city:city.value.trim()}).catch(()=>({error:'failed'}));
    done.textContent=t(result.accepted?'ipFeedbackThanks':'ipFeedbackFailed');
    send.disabled=false;
  };
  report.append(form,done);
  box.append(measure,output,report);
  return box;
}

function renderResult(ip,data,formatLocation) {
  const {network,prefix,asns,operators,registration,location,ptr,responses}=data;
  const registry=data.registrationSource || factSource.whois;
  const article=node('article',null,'ip-ownership-result');
  const heading=node('div',null,'ip-ownership-heading');
  heading.append(node('h2',ip,'mono'),node('span',ip.includes(':')?'IPv6':'IPv4','service-status'));
  if (network?.cloud) heading.append(node('span',t('ipPublishedRange',{name:network.cloud}),'service-status ip-range-badge'));
  article.append(heading);
  if (data.profile) article.append(networkVerdict(data.profile));
  article.append(factRows([
    ['ptrHostLabel',ptr?.length?ptr.join(' · '):ptr?t('ptrHostUnavailable'):null,factSource.reverse,'confirmed'],
    ['ipOriginAsn',asns.map(asn=>'AS'+asn).join(' · '),data.routingSource || factSource.routing,'confirmed'],
    ['ipAsnOperator',operators.join(' · '),data.routingSource ? 'isup.today IPDB · RIR whois / PeeringDB' : factSource.operator,'confirmed'],
    ['ipRoutingPrefix',prefix,data.routingSource || factSource.routing,'confirmed'],
    ...(data.rpki ? [['ipRoutingRpki',data.rpki,data.routingSource,'confirmed']] : []),
    ['ipRegistryRange',registration.get('netrange') || registration.get('inetnum') || registration.get('inet6num'),registry,'confirmed'],
    ['ipRegistryNetname',registration.get('netname'),registry,'confirmed'],
    ['ipRegistryOrg',registration.get('organization') || registration.get('org-name'),registry,'confirmed'],
    ['ipRegistryAuthority',registration.get('source'),registry,'confirmed'],
    ['ipRegistryCountry',registration.get('country'),registry,'confirmed'],
    ['ipRegistryAllocation',registration.get('nettype') || registration.get('status'),registry,'confirmed'],
    ['ipOperatorGeofeed',geofeedValue(data.geofeed),data.geofeed?.feed?.url ? 'Geofeed · '+new URL(data.geofeed.feed.url).hostname : 'Geofeed',
      data.geofeed?.status==='found'?'confirmed':'missing'],
    ['ipGeoTitleSummary',location?formatLocation(location):null,data.geoSource || factSource.geo,'estimate'],
  ]));
  if (data.lists?.length) {
    article.append(node('h3',t('exitSecurity'),'ip-ownership-list-heading'),factRows(data.lists.map(({label,match,date,availability,range})=>{
      const checked=Date.parse(date);
      const dateLabel=availability==='snapshot' ? date : Number.isFinite(checked) ? formatTime(checked,{dateStyle:'medium'}) : '';
      const source=[t('publicListSource'),availability==='stale' || availability==='snapshot'?t('ipList_'+availability):'',dateLabel]
        .filter(Boolean).join(' · ');
      const value=match===null ? null : [t(match?'publicListHit':'publicListNoHit'),range?.includes('/')?range:''].filter(Boolean).join(' · ');
      return [label,value,source,'clue'];
    })));
  }
  const raw=rawIpResponses(responses);
  if (data.location?.source?.startsWith('isup.today IPDB')) article.append(verifyControls(ip));
  if (raw) article.append(raw);
  return article;
}

export function mountIpOwnership({normalize,lookup,formatLocation}) {
  const field=$('lookupAddress');
  const button=$('ipLookup').querySelector('button');
  const view=$('measureResult');
  const status=$('measureStatus');
  let controller, target, result, elapsed, pending=false, error='';

  function activeView() {
    const {parts:[page,tool]}=route();
    return page==='tools' && (!tool || tool==='ip');
  }

  function paint() {
    if (!activeView()) return;
    button.disabled=pending || !navigator.onLine;
    if (result) {
      const badge=node('span',t(result.partial?'ipLookupPartial':'registryFinished'),
        'service-status '+(result.partial?'unknown':'operational'));
      status.replaceChildren(badge,' '+t('probeElapsed',{n:(elapsed/1000).toFixed(1)}));
    } else status.textContent=pending?t('ipLookupRunning'):error?t(error):'';
    if (!result) {
      view.replaceChildren();
      return;
    }
    const open=view.querySelector('.ip-raw')?.open;
    const article=renderResult(target,result,formatLocation);
    if (open) article.querySelector('.ip-raw')?.setAttribute('open','');
    view.replaceChildren(article);
  }

  function clear() {
    controller?.abort();
    controller=null;target='';result=null;pending=false;error='';
  }

  async function run(ip) {
    clear();
    target=ip;
    if (!navigator.onLine) {error='ipLookupUnavailable';paint();return;}
    const request=new AbortController();
    controller=request;
    const start=performance.now();
    pending=true;
    setToolShare(null);
    paint();
    try {
      const data=await lookup(ip,request.signal);
      if (controller!==request || !activeView()) return;
      if (!data.available) {error='ipLookupUnavailable';return;}
      result=data;
      elapsed=Math.round(performance.now()-start);
      setToolShare({kind:'tool',tool:'ip',target:ip,metrics:{origins:data.asns.length,elapsed}});
    } catch {
      if (controller===request) error='ipLookupUnavailable';
    } finally {
      if (controller===request) {
        pending=false;
        paint();
      }
    }
  }

  field.oninput=()=>{field.setCustomValidity('');field.removeAttribute('aria-invalid');};
  $('ipLookup').onsubmit=event=>{
    event.preventDefault();
    if (!activeView() || pending) return;
    const ip=normalize(field.value);
    if (!ip) {
      // Show the reason inline like the other tools; the native bubble alone is easy to miss.
      clear();
      error=address(field.value.trim())?'ipLookupPrivate':'publicIpInvalid';
      field.setAttribute('aria-invalid','true');
      field.setCustomValidity(t(error));
      field.reportValidity();
      paint();
      field.focus();
      return;
    }
    field.value=ip;
    const params=new URLSearchParams({target:ip});
    const url='#tools/ip?'+params;
    if (location.hash!==url) history.pushState(null,'',url);
    void run(ip);
  };
  function navigate() {
    if (!activeView()) { clear();return; }
    const raw=route().params.get('target') || '';
    const ip=normalize(raw);
    field.setCustomValidity('');
    field.value=ip || raw;
    if (ip && ip!==target) void run(ip);
    else if (!ip) {
      clear();
      if (raw) error='publicIpInvalid';
      setToolShare(null);
      paint();
    } else paint();
  }
  window.addEventListener('hashchange',navigate);
  window.addEventListener('online',()=>{
    if (activeView() && target && !pending && !result) void run(target);
    else if (activeView()) paint();
  });
  window.addEventListener('offline',paint);
  document.addEventListener('isup-settings',paint);
  navigate();
}
