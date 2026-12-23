import {address} from './ip-address.js';
import {route} from './routes.js';
import {t} from './shell.js';
import {setToolShare} from './sharing.js';
import {networkVerdict} from './network-verdict.js';
import {ipFacts,listChips,renderFacts} from './ip-facts.js';
import maps from './map-paths.js';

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

// Operator-declared location (RFC 8805 geofeed) and why it may be missing.
function geofeedValue(feed) {
  if (!feed) return null;
  if (feed.status==='found') return feed.place || feed.entry?.prefix || '';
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
  report.append(form,node('small',t('ipFeedbackStored'),'ip-verify-note'),done);
  box.append(measure,node('small',t('ipVerifyStored'),'ip-verify-note'),output,report);
  return box;
}

// The database's coordinates on the site's dot map; anycast and unlocated addresses get no map.
function locationMap(geo) {
  if (!geo || geo.level==='anycast' || geo.anycast || !Number.isFinite(geo.lat) || !Number.isFinite(geo.lon)) return null;
  const ns='http://www.w3.org/2000/svg';
  const svg=(tag,attributes)=>{
    const element=document.createElementNS(ns,tag);
    for (const [key,value] of Object.entries(attributes)) element.setAttribute(key,value);
    return element;
  };
  const x=(geo.lon+180)*1000/360, y=(80-geo.lat)*378/136;
  if (x<0 || x>1000 || y<0 || y>378) return null;
  const figure=node('figure',null,'probe-map ip-location-map');
  const place=[geo.city,geo.region && !/^[A-Z]{2}-/.test(geo.region)?geo.region:'',geo.cc].filter(Boolean).join(' · ');
  // A regional window around the point (a sixth of the world's width), kept inside the map.
  const [w,h]=[300,113];
  const left=Math.max(0,Math.min(1000-w,x-w/2)), top=Math.max(0,Math.min(378-h,y-h/2));
  const map=svg('svg',{viewBox:`${left} ${top} ${w} ${h}`,role:'img','aria-label':t('ipLocationMap',{place})});
  for (const dots of Object.values(maps)) map.append(svg('path',{d:dots}));
  // Uncertainty ring: 1° of longitude is ~111 km at the equator, about 2.78 map units.
  const ring=Number.isFinite(geo.radiusKm)?Math.max(4,Math.min(40,geo.radiusKm/111*1000/360)):5;
  map.append(svg('circle',{cx:x,cy:y,r:ring,class:'ip-location-ring'}),svg('circle',{cx:x,cy:y,r:2.6,class:'ip-location-dot'}));
  const flip=x-left>w*0.7;
  const label=svg('text',{x:x+(flip?-6:6),y:y-5,'text-anchor':flip?'end':'start','aria-hidden':true});
  label.textContent=place;
  map.append(label);
  figure.append(map,node('figcaption',[t('ipLocationMapNote'),Number.isFinite(geo.radiusKm)?'±'+geo.radiusKm+' km':''].filter(Boolean).join(' · '),'probe-map-legend'));
  return figure;
}
function renderResult(ip,data,formatLocation,country) {
  const {network,registration,location,ptr,responses}=data;
  const record=responses?.ipdb || null;
  const article=node('article',null,'ip-ownership-result');
  const heading=node('div',null,'ip-ownership-heading');
  heading.append(node('h2',ip,'mono'),node('span',ip.includes(':')?'IPv6':'IPv4','service-status'));
  if (record?.geo?.level==='anycast') heading.append(node('span',t('ipGeoRule_anycast'),'service-status ip-range-badge'));
  if (network?.cloud) heading.append(node('span',t('ipPublishedRange',{name:network.cloud}),'service-status ip-range-badge'));
  article.append(heading);
  if (data.profile) article.append(networkVerdict(data.profile));
  const geofeed=data.geofeed;
  const feedSource=geofeed?.feed?.url ? 'Geofeed · '+new URL(geofeed.feed.url).hostname : 'Geofeed';
  const ipdbLocation=data.geoSource?.startsWith('isup.today IPDB');
  article.append(renderFacts(ipFacts({record,country,registration,registrationSource:data.registrationSource,ptr,
    fallback:{asns:data.asns,operators:data.operators,prefix:data.prefix,routingSource:data.routingSource,
      location:!ipdbLocation && location ? formatLocation(location) : '',locationSource:data.geoSource},
    extra:[{group:'location',row:['ipOperatorGeofeed',geofeedValue(geofeed),geofeed?.status==='found'?geofeed.entry?.prefix || '':'',feedSource]}]})));
  const located=locationMap(record?.geo);
  if (located) article.append(located);
  if (data.lists?.length) {
    const lists=node('section',null,'ip-fact-group ip-lists');
    lists.append(node('h3',t('ipListsTitle')),listChips(data.lists));
    article.append(lists);
  }
  article.append(node('p',t('ipSourcesNote'),'ip-sources-note'));
  const raw=rawIpResponses(responses);
  if (ipdbLocation) article.append(verifyControls(ip));
  if (raw) article.append(raw);
  return article;
}

export function mountIpOwnership({normalize,lookup,formatLocation,country}) {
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
    const article=renderResult(target,result,formatLocation,country);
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
