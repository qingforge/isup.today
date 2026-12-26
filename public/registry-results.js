import {element as node} from './dom.js';
import {address,ipBits} from './ip-address.js';
import {ipdbRecords} from './ipdb-client.js';
import {viewHref} from './routes.js';
import {t,formatTime} from './shell.js';
import maps from './map-paths.js';

function rows(items,missing=t('scoreUnknown')) {
  const list=node('dl',null,'registry-rows');
  for (const [key,text] of items) {
    const item=node('div');
    const value=node('dd');
    value.append(text || missing);
    item.append(node('dt',t(key)),value);
    list.append(item);
  }
  return list;
}
function title(name,badges) {
  const wrap=node('div',null,'registry-heading');
  wrap.append(node('h3',name,'mono'),...badges);
  return wrap;
}
function badge(text,tone) { return node('span',text,'service-status '+tone); }
function dataLink(label,url) {
  const link=node('a',label);
  link.href=url;
  link.rel='noopener noreferrer';
  link.target='_blank';
  return link;
}
function toolLink(label,tool,target) {
  const link=node('a',label);
  link.href=viewHref('tools/'+tool,{target});
  return link;
}
function links(items) {
  const line=node('p',null,'registry-links');
  line.append(...items);
  return line;
}
function details(titleLabel,text) {
  const value=node('details',null,'registry-details');
  value.dataset.probeDetail='rdap-raw';
  value.append(node('summary',titleLabel),node('pre',text));
  return value;
}
const time = value => Number.isFinite(Date.parse(value))?formatTime(value,{dateStyle:'medium'}):'';
const array=value=>Array.isArray(value)?value:[];
function expiry(value) {
  const base=time(value);
  if (!base) return '';
  const days=(Date.parse(value)-Date.now())/86400000;
  const relative=new Intl.RelativeTimeFormat(document.documentElement.lang,{numeric:'auto'})
    .format(days<0?Math.floor(days):Math.ceil(days),'day');
  return base+' · '+relative;
}
// Registration lifecycle: created → today → expiry on one track, with the last change marked.
function lifecycle(created,updated,expires) {
  const start=Date.parse(created), end=Date.parse(expires), now=Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end<=start) return null;
  const at=value=>Math.max(0,Math.min(100,(value-start)/(end-start)*100));
  const figure=node('figure',null,'registry-lifecycle');
  const track=node('div',null,'lifecycle-track');
  track.setAttribute('aria-hidden','true');
  const elapsed=node('span',null,'lifecycle-elapsed');
  elapsed.style.width=at(now)+'%';
  track.append(elapsed);
  const marks=[[now,'now']];
  if (Number.isFinite(Date.parse(updated))) marks.unshift([Date.parse(updated),'updated']);
  for (const [value,kind] of marks) {
    const mark=node('i',null,'lifecycle-mark');
    mark.dataset.mark=kind;
    mark.style.left=at(value)+'%';
    track.append(mark);
  }
  const years=Math.floor((now-start)/(365.25*86400000));
  const days=Math.ceil((end-now)/86400000);
  const labels=node('figcaption',null,'lifecycle-labels');
  labels.append(node('span',t('registryCreated')+' · '+time(created)),
    node('strong',[t('registryAge',{n:years}),days<0?t('registryLapsed'):t('registryRemaining',{n:days})].join(' · ')),
    node('span',t('registryExpiry')+' · '+time(expires)));
  figure.dataset.state=days<0?'expired':days<=30?'soon':'ok';
  figure.append(track,labels);
  return figure;
}
function registration(payload) {
  const {record,source,target:official,asked}=payload;
  const entities=array(record.entities);
  const registrar=entities.find(entity=>array(entity?.roles).includes('registrar'));
  const values=array(registrar?.vcardArray?.[1]);
  const registrarName=values.find(entry=>Array.isArray(entry) && entry[0]==='fn')?.[3];
  const registrarID=array(registrar?.publicIds).find(item=>/iana/i.test(item?.type))?.identifier;
  const eventDate=key=>array(record.events).find(item=>item?.eventAction===key)?.eventDate;
  const nameservers=array(record.nameservers).map(item=>item?.ldhName?.toLowerCase().replace(/\.$/,'')).filter(Boolean);
  const delegation=record.secureDNS?.delegationSigned;
  const status=array(record.status).filter(value=>typeof value==='string').join(' · ');
  const redacted=array(record.redacted).some(item=>
    [item?.name?.type,item?.prePath,item?.postPath].some(value=>typeof value==='string' && /registrant/i.test(value)));
  const hasRegistrant=entities.some(entity=>array(entity?.roles).includes('registrant'));
  const panel=node('section',null,'registry-panel');
  const name=record.ldhName.toLowerCase();
  panel.append(title(name,[badge(t('registryRegistered'),'operational')]));
  if (asked) panel.append(node('p',t('registryAsked',{asked,name}),'tool-result-note'));
  const timeline=lifecycle(eventDate('registration'),eventDate('last changed'),eventDate('expiration'));
  if (timeline) panel.append(timeline);
  panel.append(rows([
    ['registryRegistrar',[registrarName,registrarID ? 'IANA '+registrarID:''].filter(Boolean).join(' · ')],
    ['registryCreated',time(eventDate('registration'))],['registryExpiry',expiry(eventDate('expiration'))],
    ['registryUpdated',time(eventDate('last changed'))],['serviceState',status],
    ['registryNameservers',nameservers.join(' · ')],
    ['registryDnssec',typeof delegation==='boolean' ? t(delegation?'registrySigned':'registryUnsigned') : ''],
    ['registryPrivacy',t(redacted?'registryRedacted':hasRegistrant?'registryRegistrantListed':'registryRegistrantMissing')],
  ],t('registryNotGiven')),details(t('registryRaw'),JSON.stringify(record,null,2)),dataLink(new URL(source).hostname+' ↗',official));
  return panel;
}
const rpkiLabels={valid:'rpkiValid',invalid_asn:'rpkiAsn',invalid_length:'rpkiLength',invalid:'rpkiInvalid',unknown:'rpkiUnknown',not_found:'rpkiUnknown'};
function asnLink(asn) {
  const link=node('a','AS'+asn,'registry-asn');
  link.href=viewHref('tools/bgp',{target:'AS'+asn});
  return link;
}
function lines(entries,makeLine) {
  if (!entries.length) return '';
  const result=node('ul',null,'registry-asn-lines');
  for (const entry of entries) {
    const item=node('li');
    makeLine(item,entry);
    result.append(item);
  }
  return result;
}
// Sampled AS paths drawn as one graph: collectors' neighbours on the left, the origin on the right.
const svgNS='http://www.w3.org/2000/svg';
function svg(tag,attributes) {
  const element=document.createElementNS(svgNS,tag);
  for (const [key,value] of Object.entries(attributes)) element.setAttribute(key,value);
  return element;
}
function pathGraph(samples) {
  const paths=samples.map(sample=>array(sample.path).filter(asn=>Number.isInteger(Number(asn))).map(String))
    .map(path=>path.filter((asn,index)=>asn!==path[index-1])).filter(path=>path.length>1);
  if (!paths.length) return null;
  const distance=new Map();
  for (const path of paths) path.forEach((asn,index)=>{
    const fromOrigin=path.length-1-index;
    if (!distance.has(asn) || fromOrigin<distance.get(asn)) distance.set(asn,fromOrigin);
  });
  const depth=Math.max(...distance.values());
  const columns=Array.from({length:depth+1},()=>[]);
  for (const [asn,d] of distance) columns[d].push(asn);
  // Each column follows the order of the column nearer the origin, so edges cross as little as possible.
  const next=new Map();
  for (const path of paths) path.slice(0,-1).forEach((asn,index)=>{
    if (!next.has(asn)) next.set(asn,new Set());
    next.get(asn).add(path[index+1]);
  });
  for (let d=1;d<=depth;d++) {
    const order=new Map(columns[d-1].map((asn,index)=>[asn,index]));
    const weight=asn=>{
      const ranks=[...(next.get(asn) || [])].map(hop=>order.get(hop)).filter(Number.isFinite);
      return ranks.length?ranks.reduce((sum,rank)=>sum+rank,0)/ranks.length:Infinity;
    };
    columns[d].sort((a,b)=>weight(a)-weight(b));
  }
  const rows=Math.max(...columns.map(column=>column.length));
  const [w,h,gapX,gapY]=[92,26,48,12];
  const width=(depth+1)*w+depth*gapX, height=rows*h+(rows-1)*gapY;
  const place=new Map();
  for (const [d,column] of columns.entries()) column.forEach((asn,index)=>{
    const x=(depth-d)*(w+gapX);
    const y=(height-(column.length*h+(column.length-1)*gapY))/2+index*(h+gapY);
    place.set(asn,[x,y]);
  });
  const graph=svg('svg',{viewBox:`-2 -2 ${width+4} ${height+4}`,role:'img','aria-label':t('bgpPathGraph')});
  graph.style.maxWidth=width+'px';
  const edges=new Set();
  for (const path of paths) for (let i=1;i<path.length;i++) edges.add(path[i-1]+'>'+path[i]);
  for (const edge of edges) {
    const [[x1,y1],[x2,y2]]=edge.split('>').map(asn=>place.get(asn));
    const [ax,ay,bx,by]=x1<x2?[x1+w,y1+h/2,x2,y2+h/2]:[x1,y1+h/2,x2+w,y2+h/2];
    const mid=(ax+bx)/2;
    graph.append(svg('path',{d:`M${ax},${ay}C${mid},${ay} ${mid},${by} ${bx},${by}`,class:'bgp-edge'}));
  }
  for (const [asn,[x,y]] of place) {
    const link=svg('a',{href:viewHref('tools/bgp',{target:'AS'+asn}),class:'bgp-node','data-origin':String(distance.get(asn)===0)});
    const label=svg('text',{x:x+w/2,y:y+h/2+4,'text-anchor':'middle'});
    label.textContent='AS'+asn;
    link.append(svg('rect',{x,y,width:w,height:h,rx:7}),label);
    graph.append(link);
  }
  const figure=node('figure',null,'bgp-graph');
  figure.append(graph,node('figcaption',t('bgpPathGraphNote',{n:paths.length})));
  return figure;
}
function routing(data) {
  const panel=node('section',null,'registry-panel');
  const flags=[];
  const originInfo=array(data.originInfo);
  for (const origin of originInfo) {
    if (!data.prefix) continue;
    const key=Object.hasOwn(rpkiLabels,origin.rpki)?rpkiLabels[origin.rpki]:'scoreUnknown';
    flags.push(badge('AS'+origin.asn+' · '+t(key),key==='rpkiValid'?'operational':key.startsWith('rpki') && key!=='rpkiUnknown'?'degraded':'unknown'));
  }
  const percent=new Intl.NumberFormat(document.documentElement.lang,{style:'percent',maximumFractionDigits:1});
  const counts=new Intl.NumberFormat(document.documentElement.lang);
  const visibility=Object.entries(data.visibility || {}).map(([family,entry])=>
    family.replace('v','IPv')+' · '+percent.format(entry.seen/entry.total)+' ('+entry.seen+'/'+entry.total+')');
  const origins=lines(originInfo,(item,entry)=>{
    item.append(asnLink(entry.asn));
    if (entry.holder) item.append(node('span',entry.holder));
  });
  const paths=lines(array(data.paths),(item,sample)=>{
    sample.path.forEach((asn,index)=>{
      if (index) item.append(node('span','→','registry-arrow'));
      item.append(asnLink(asn));
    });
    item.append(node('small',t('bgpPathSamples',{n:sample.count})));
  });
  const upstreams=lines(originInfo.filter(entry=>array(entry.upstreams).length),(item,entry)=>{
    if (originInfo.length>1) item.append(asnLink(entry.asn),node('span','→','registry-arrow'));
    item.append(...entry.upstreams.map(asnLink));
  });
  const announcements=lines(originInfo.filter(entry=>Object.keys(entry.announcements || {}).length),(item,entry)=>{
    if (originInfo.length>1) item.append(asnLink(entry.asn));
    for (const [family,label] of [['ipv4','IPv4'],['ipv6','IPv6']]) {
      const snapshot=entry.announcements[family];
      if (snapshot) item.append(node('span',t('bgpAnnouncedCount',{family:label,n:counts.format(snapshot.count)})));
    }
  });
  // Visibility and typical paths describe a prefix; for an ASN query they do not apply, so they are omitted.
  const asnQuery=/^AS\d+$/.test(data.resource);
  panel.append(title(data.prefix || data.resource,flags),rows([
    ['bgpTarget',data.resource],[asnQuery?'bgpAsn':'bgpOrigin',origins],
    ...(asnQuery?[]:[['bgpVisibility',visibility.join(' · ')]]),
    ['bgpNeighbors',upstreams],...(asnQuery?[]:[['bgpPaths',paths]]),['bgpAnnounced',announcements],
    ...(Number.isFinite(Date.parse(data.observedAt))?[['bgpObservedAt',formatTime(data.observedAt,{dateStyle:'medium',timeStyle:'short'})]]:[]),
  ]));
  const graph=asnQuery?null:pathGraph(array(data.paths));
  if (graph) panel.querySelector('.registry-rows').before(graph);
  panel.append(node('p',t('bgpEvidence'),'tool-result-note'),dataLink('RIPEstat ↗','https://stat.ripe.net/'+encodeURIComponent(data.prefix || data.resource)));
  if (data.errors?.length) panel.append(node('p',t('bgpPartial'),'tool-result-note'));
  if (data.origins?.length>data.originInfo?.length) panel.append(node('p',t('bgpLimited',{n:data.originInfo.length,total:data.origins.length}),'tool-result-note'));
  return panel;
}

export function registryResult({kind,target,payload,parent,elapsed}) {
  if (!payload) return [target+' · '+t('registryNotFound'),parent && links([toolLink(t('registryLookUp',{name:parent}),'whois',parent)])];
  const complete=payload.observed!==false;
  const summary=node('span',null,'probe-result-label');
  summary.append(badge(t(complete?'registryFinished':'bgpNoRoutes'),complete?'operational':'unknown'),
    node('span',t('probeElapsed',{n:(elapsed/1000).toFixed(1)})));
  return [summary,kind==='whois'?registration(payload):routing(payload)];
}
export async function lookupRegistry(target,signal,report) {
  const {tool:kind}=report;
  const routeName=kind==='whois'?'rdap':'bgp';
  const start=performance.now();
  const response=await fetch('/api/tools/'+routeName+'?'+new URLSearchParams({target}),{signal,credentials:'omit'});
  const data=await response.json().catch(()=>null);
  if (data?.error==='registryUnsupported') {
    const suffix=target.split('.').at(-1);
    throw Object.assign(Error(t('registryUnsupported',{suffix})),{elsewhere:links([
      dataLink(t('registryIana',{suffix})+' ↗','https://www.iana.org/domains/root/db/'+suffix+'.html'),
      toolLink(t('registryDnsRecords',{name:target}),'dns',target),
    ])});
  }
  if (!data || !response.ok && data.error!=='registryNotFound') throw Error(t(data?.error || 'registryUnavailable'));
  const payload=response.ok?data:null;
  const elapsed=Math.round(performance.now()-start);
  // A shared result is about the domain that is registered, not about the name below it that was typed.
  if (payload?.asked) report.target=payload.record.ldhName.toLowerCase();
  const originAsns=array(payload?.origins).map(id=>'AS'+id);
  report.metrics=kind==='whois'?{registered:Boolean(payload),elapsed}:{
    ...(originAsns.length?{originAsn:originAsns.slice(0,4).join(', ')}:{origins:0}),elapsed,
  };
  report.registry={kind,target,payload,parent:payload?null:data.parent,elapsed};
  return registryResult(report.registry);
}

// ASN distribution: where an AS's announced prefixes are, by city, from RIPEstat's GeoLite view of its announcements.
// Unless asked for cities, that view names countries only.
const ripestat=(endpoint,resource,signal,options)=>fetch('https://stat.ripe.net/data/'+endpoint+'/data.json?'+
  new URLSearchParams({resource,...options,sourceapp:'isup-today'}),{signal,credentials:'omit',referrerPolicy:'no-referrer'})
  .then(response=>response.ok?response.json():null).then(body=>body?.status==='ok'?body.data:null);
export function asnTarget(raw) {
  const match=String(raw || '').trim().match(/^(?:AS)?([1-9]\d{0,9})$/i);
  return match && Number(match[1])<=4294967295?'AS'+match[1]:null;
}
function addressCount(prefix) {
  const [ip,length]=prefix.split('/');
  const bits=(ip.includes(':')?128:32)-Number(length);
  return ip.includes(':')?0:2**Math.max(0,bits);
}
// IPv4 space the AS announces: the union of its prefixes, so a more-specific inside a covering prefix counts once.
function announcedV4(prefixes) {
  const ranges=prefixes.map(prefix=>{
    const [ip,length]=prefix.split('/');
    const octets=ip.split('.').map(Number);
    const bits=Number(length);
    if (octets.length!==4 || octets.some(octet=>!Number.isInteger(octet) || octet<0 || octet>255) || !(bits>=0 && bits<=32)) return null;
    const start=octets.reduce((total,octet)=>total*256+octet,0);
    const size=2**(32-bits);
    return [start-start%size,start-start%size+size];
  }).filter(Boolean).sort((a,b)=>a[0]-b[0]);
  let total=0,end=-1;
  for (const [from,to] of ranges) {
    if (to<=end) continue;
    total+=to-Math.max(from,end);
    end=to;
  }
  return total;
}
export function summarizeAsn(data) {
  const cities=new Map();
  let v4=0,v6=0;
  const v4Prefixes=[];
  for (const item of array(data?.located_resources)) {
    if (typeof item?.resource!=='string') continue;
    if (item.resource.includes(':')) v6++; else { v4++; v4Prefixes.push(item.resource); }
    for (const location of array(item.locations)) {
      if (!Number.isFinite(location?.latitude) || !Number.isFinite(location?.longitude)) continue;
      // Unplaced prefixes come back as country "?" at 0,0.
      if (location.country==='?' || (location.latitude===0 && location.longitude===0)) continue;
      const key=[location.country || '',location.city || ''].join('|');
      if (!cities.has(key)) cities.set(key,[]);
      // GeoLite has many coordinates for one city (a dozen for Warsaw); the same name well away from them is another city.
      let city=cities.get(key).find(place=>!location.city ||
        Math.abs(place.lat-location.latitude)+Math.abs(place.lon-location.longitude)<1);
      if (!city) {
        city={country:location.country || '',city:location.city || '',lat:location.latitude,lon:location.longitude,prefixes:[],addresses:0};
        cities.get(key).push(city);
      }
      if (city.prefixes.at(-1)!==item.resource) city.prefixes.push(item.resource);
      const share=Number.isFinite(location.covered_percentage)?location.covered_percentage/100:1;
      const counted=addressCount(item.resource)*share;
      city.addresses+=counted;
    }
  }
  return {v4,v6,addresses:announcedV4(v4Prefixes),cities:[...cities.values()].flat().sort((a,b)=>b.prefixes.length-a.prefixes.length || b.addresses-a.addresses)};
}
// RIPEstat's city view fails for some large networks however often it is asked (Cloudflare, Hetzner, Akamai), while its
// plain prefix list answers within a second. An even selection of that list is then placed by this site's IP database.
const selectionSize=50;
export async function placeSelection(target,signal) {
  const listed=(await ripestat('ris-prefixes',target,signal,{list_prefixes:'true',types:'o'}))?.prefixes;
  const inOrder=family=>array(listed?.[family]?.originating).flatMap(prefix=>{
    const ip=address(String(prefix).split('/')[0]);
    return ip?[{prefix,ip,bits:ipBits(ip)}]:[];
  }).sort((a,b)=>a.bits<b.bits?-1:a.bits>b.bits?1:0);
  const v4=inOrder('v4'), v6=inOrder('v6');
  const all=[...v4,...v6];
  const size=Math.min(selectionSize,all.length);
  const chosen=Array.from({length:size},(_,index)=>all[Math.floor(index*all.length/size)]);
  // Three lists at a time; neighbours stay together because they are read from the same part of the database.
  const third=Math.ceil(size/3);
  const parts=await Promise.all([0,1,2].map(part=>chosen.slice(part*third,(part+1)*third).map(item=>item.ip))
    .filter(ips=>ips.length).map(ips=>ipdbRecords(ips,{signal})));
  const records=new Map(parts.flatMap(part=>[...part.records]));
  const placed=chosen.map(({prefix,ip})=>({prefix,geo:records.get(ip)?.geo})).filter(item=>item.geo);
  if (!placed.length) return null;
  const cities=placed.filter(({geo})=>Number.isFinite(geo.lat) && Number.isFinite(geo.lon));
  const anycast=placed.filter(({geo})=>geo.level==='anycast').map(item=>item.prefix);
  return {...summarizeAsn({located_resources:cities.map(({prefix,geo})=>({resource:prefix,
    locations:[{country:geo.cc,city:geo.city,latitude:geo.lat,longitude:geo.lon}]}))}),
  v4:v4.length,v6:v6.length,addresses:announcedV4(v4.map(item=>item.prefix)),
  selection:{n:placed.length,total:all.length,anycast,country:placed.length-cities.length-anycast.length}};
}
export function asnDistributionResult({target,payload,elapsed}) {
  const summary=node('span',null,'probe-result-label');
  const {selection}=payload;
  const announced=payload.v4+payload.v6>0;
  summary.append(badge(t(announced?'registryFinished':'asnNoPrefixes'),announced?'operational':'unknown'),
    node('span',t('probeElapsed',{n:(elapsed/1000).toFixed(1)})));
  const panel=node('section',null,'registry-panel asn-distribution');
  const regions=new Intl.DisplayNames([document.documentElement.lang],{type:'region',fallback:'code'});
  // GeoLite leaves some prefixes unplaced ("?"); DisplayNames throws on anything but a region code.
  const countryName=code=>/^[A-Z]{2}$/i.test(code || '')?regions.of(code.toUpperCase()):'';
  const placeName=city=>[...new Set([city.city,countryName(city.country)])].filter(Boolean).join(' · ') || t('probeUnknownPlace');
  // Prefixes announced from many places at once have a row in the list, but no circle on the map.
  const places=[...(selection?.anycast.length?[{name:t('bulkAnycast'),prefixes:selection.anycast}]:[]),
    ...payload.cities.map(city=>({...city,name:placeName(city)}))].sort((a,b)=>b.prefixes.length-a.prefixes.length);
  const most=places[0]?.prefixes.length;
  const number=new Intl.NumberFormat(document.documentElement.lang);
  panel.append(title(target,payload.holder?[badge(payload.holder,'unknown')]:[]));
  if (selection) panel.append(node('p',[t('asnSelection',{n:selection.n,total:number.format(selection.total)}),
    selection.anycast.length && t('asnSelectionAnycast',{n:selection.anycast.length}),
    selection.country && t('asnSelectionCountry',{n:selection.country})].filter(Boolean).join(' '),'tool-result-note'));
  const counts=new Intl.NumberFormat(document.documentElement.lang,{notation:'compact',maximumFractionDigits:1});
  const stats=node('dl',null,'probe-stats');
  for (const [label,value] of [[t('asnV4Prefixes'),number.format(payload.v4)],[t('asnV6Prefixes'),number.format(payload.v6)],
    [t('asnV4Addresses'),counts.format(payload.addresses)],[t('asnTopPlace'),places[0]?.name || '—']]) {
    const box=node('div');
    box.append(node('dt',label),node('dd',value));
    stats.append(box);
  }
  panel.append(stats);
  if (payload.cities.length) {
    // Circles grow with the square root of the prefix count, so area tracks the count.
    const figure=node('figure',null,'probe-map asn-map');
    const map=svg('svg',{viewBox:'0 0 1000 378',role:'img','aria-label':t('asnMap',{asn:target})});
    for (const dots of Object.values(maps)) map.append(svg('path',{d:dots}));
    for (const city of places.filter(place=>Number.isFinite(place.lat)).slice(0,60).reverse()) {
      const x=(city.lon+180)*1000/360, y=(80-city.lat)*378/136;
      if (x<0 || x>1000 || y<0 || y>378) continue;
      const mark=svg('g',{});
      const label=svg('title',{});
      label.textContent=city.name+' · '+t('asnPrefixCount',{n:city.prefixes.length});
      mark.append(label,svg('circle',{cx:x,cy:y,r:3+Math.sqrt(city.prefixes.length/most)*16,class:'asn-bubble'}));
      map.append(mark);
    }
    figure.append(map,node('figcaption',t(selection?'asnSelectionMapNote':'asnMapNote'),'probe-map-legend'));
    panel.append(figure);
  }
  if (places.length) {
    const list=node('ul',null,'probe-node-list asn-city-list');
    for (const {name,prefixes} of places.slice(0,15)) {
      const item=node('li');
      const bar=node('span',null,'probe-node-bar');
      bar.style.setProperty('--share',prefixes.length/most*100+'%');
      bar.setAttribute('aria-hidden','true');
      item.append(node('span',name),node('code',prefixes.slice(0,2).join(' · ')),bar,
        node('small',t('asnPrefixCount',{n:prefixes.length})));
      list.append(item);
    }
    panel.append(list);
    if (places.length>15) panel.append(node('p',t('asnMorePlaces',{n:places.length-15}),'tool-result-note'));
  }
  panel.append(node('p',t('asnNote'),'tool-result-note'),
    dataLink('RIPEstat ↗','https://stat.ripe.net/'+encodeURIComponent(target)));
  return [summary,panel];
}
// While RIPEstat assembles the city view (one answer of several megabytes for a large AS, often half a minute),
// show what the site's own IP database holds for the AS: its name, prefix counts and upstreams.
export function asnPreview(target,info) {
  const status=node('span',null,'probe-result-label');
  status.append(badge(t('asnLocating'),'unknown'));
  const panel=node('section',null,'registry-panel asn-distribution asn-preview');
  const holder=[info.name,info.org].filter(Boolean).join(' · ');
  panel.append(title(target,holder?[badge(holder,'unknown')]:[]));
  const counts=[['IPv4',info.prefixes?.v4],['IPv6',info.prefixes?.v6]].filter(([,n])=>Number.isInteger(n))
    .map(([family,n])=>t('bgpAnnouncedCount',{family,n:n.toLocaleString(document.documentElement.lang)})).join(' / ');
  const upstreams=array(info.upstreams).slice(0,8).map(item=>'AS'+item.asn+(item.name?' '+item.name:'')).join(' · ');
  panel.append(rows([['bgpAnnounced',counts],['ipUpstreams',upstreams]].filter(([,value])=>value)));
  const pending=node('p',t('asnLocatingNote'),'tool-result-note');
  pending.dataset.pending='asnLocatingFailed';
  panel.append(pending);
  if (info.build?.version) panel.append(node('p',t('asnPreviewSource',{version:info.build.version}),'tool-result-note'));
  return [status,panel];
}

export async function lookupAsnDistribution(raw,signal,report) {
  const target=asnTarget(raw);
  if (!target) throw Error(t('asnInvalid'));
  const start=performance.now();
  let settled=false;
  void fetch('/api/asn/'+target.slice(2),{signal,credentials:'omit'}).then(response=>response.ok?response.json():null)
    .then(info=>{ if (info?.asn && !settled && !signal.aborted) report.progress?.(asnPreview(target,info)); }).catch(()=>{});
  const [placed,overview]=await Promise.all([
    ripestat('maxmind-geo-lite-announced-by-as',target,signal,{resolution:'city'}).then(located=>located?summarizeAsn(located):placeSelection(target,signal)),
    ripestat('as-overview',target,signal).catch(()=>null)]).finally(()=>{ settled=true; });
  if (!placed) throw Error(t('registryUnavailable'));
  const payload={...placed,holder:typeof overview?.holder==='string'?overview.holder:''};
  const elapsed=Math.round(performance.now()-start);
  report.metrics={samples:Math.min(64,payload.cities.length),originAsn:target,elapsed};
  report.asn={target,payload,elapsed};
  return asnDistributionResult(report.asn);
}
