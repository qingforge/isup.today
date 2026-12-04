import {t,formatTime} from './shell.js';

function node(tag,text,className) {
  const value=document.createElement(tag);
  if (text!=null) value.textContent=text;
  if (className) value.className=className;
  return value;
}
const unknown=()=>t('scoreUnknown');

function rows(items) {
  const list=node('dl',null,'registry-rows');
  for (const [key,text] of items) {
    const item=node('div');
    const value=node('dd');
    value.append(text || unknown());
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
  const {record,source,target:official}=payload;
  const entities=array(record.entities);
  const registrar=entities.find(entity=>array(entity?.roles).includes('registrar'));
  const values=array(registrar?.vcardArray?.[1]);
  const registrarName=values.find(entry=>Array.isArray(entry) && entry[0]==='fn')?.[3];
  const registrarID=array(registrar?.publicIds).find(item=>/iana/i.test(item?.type))?.identifier;
  const eventDate=key=>array(record.events).find(item=>item?.eventAction===key)?.eventDate;
  const nameservers=array(record.nameservers).map(item=>item?.ldhName?.toLowerCase()).filter(Boolean);
  const delegation=record.secureDNS?.delegationSigned;
  const status=array(record.status).filter(value=>typeof value==='string').join(' · ');
  const redacted=array(record.redacted).some(item=>
    [item?.name?.type,item?.prePath,item?.postPath].some(value=>typeof value==='string' && /registrant/i.test(value)));
  const hasRegistrant=entities.some(entity=>array(entity?.roles).includes('registrant'));
  const panel=node('section',null,'registry-panel');
  panel.append(title(record.ldhName.toLowerCase(),[badge(t('registryRegistered'),'operational')]));
  const timeline=lifecycle(eventDate('registration'),eventDate('last changed'),eventDate('expiration'));
  if (timeline) panel.append(timeline);
  panel.append(rows([
    ['registryRegistrar',[registrarName,registrarID ? 'IANA '+registrarID:''].filter(Boolean).join(' · ')],
    ['registryCreated',time(eventDate('registration'))],['registryExpiry',expiry(eventDate('expiration'))],
    ['registryUpdated',time(eventDate('last changed'))],['serviceState',status],
    ['registryNameservers',nameservers.join(' · ')],
    ['registryDnssec',typeof delegation==='boolean' ? t(delegation?'registrySigned':'registryUnsigned') : ''],
    ['registryPrivacy',t(redacted?'registryRedacted':hasRegistrant?'registryRegistrantListed':'registryRegistrantMissing')],
  ]),details(t('registryRaw'),JSON.stringify(record,null,2)),dataLink(new URL(source).hostname+' ↗',official));
  return panel;
}
const rpkiLabels={valid:'rpkiValid',invalid_asn:'rpkiAsn',invalid_length:'rpkiLength',invalid:'rpkiInvalid',unknown:'rpkiUnknown',not_found:'rpkiUnknown'};
function asnLink(asn) {
  const link=node('a','AS'+asn,'registry-asn');
  link.href='#tools/bgp?target=AS'+encodeURIComponent(asn);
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
    const link=svg('a',{href:'#tools/bgp?target=AS'+asn,class:'bgp-node','data-origin':String(distance.get(asn)===0)});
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

export function registryResult({kind,target,payload,elapsed}) {
  if (!payload) return [target+' · '+t('registryNotFound')];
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
  if (!data || !response.ok && data.error!=='registryNotFound') throw Error(t(data?.error || 'registryUnavailable'));
  const payload=response.ok?data:null;
  const elapsed=Math.round(performance.now()-start);
  const originAsns=array(payload?.origins).map(id=>'AS'+id);
  report.metrics=kind==='whois'?{registered:Boolean(payload),elapsed}:{
    ...(originAsns.length?{originAsn:originAsns.slice(0,4).join(', ')}:{origins:0}),elapsed,
  };
  report.registry={kind,target,payload,elapsed};
  return registryResult(report.registry);
}
