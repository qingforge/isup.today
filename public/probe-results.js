import {element as node} from './dom.js';
import {t} from './shell.js';
import maps from './map-paths.js';
import {address,publicAddress} from './ip-address.js';
import {ipdbRecord} from './ipdb-client.js';
import {rttRulesOut} from './rtt-distance.js';
import {certificateError,certificateReason} from './certificate.js';

const svgNS='http://www.w3.org/2000/svg';
const entries=value=>Array.isArray(value)?value:[];
const number=value=>Number.isFinite(value)?value:null;
const ms=value=>number(value)===null?'—':value.toFixed(1)+' ms';
const percent=value=>number(value)===null?'—':Number(value.toFixed(1))+'%';
const place=probe=>[probe?.city,probe?.country].filter(Boolean).join(' · ') || t('probeUnknownPlace');
const network=probe=>[probe?.network,probe?.asn?'AS'+probe.asn:''].filter(Boolean).join(' · ') || '—';
const arrived=result=>Boolean(result.resolvedAddress) &&
  entries(result.hops).some(hop=>hop.resolvedAddress===result.resolvedAddress);
const dnsReplied=result=>result.status==='finished' && Number.isInteger(result.statusCode);
const dnsCode={0:'NOERROR',1:'FORMERR',2:'SERVFAIL',3:'NXDOMAIN',4:'NOTIMP',5:'REFUSED'};

export function probeReplied(kind,result) {
  if (!result) return false;
  if (kind==='ghttp' || kind==='cdn') return Number.isInteger(result.statusCode);
  if (kind==='gdns') return dnsReplied(result);
  if (kind==='gping') return number(result.stats?.avg)!==null;
  if (kind==='port') return result.stats?.rcv>0 && entries(result.timings).some(timing=>number(timing.rtt)!==null);
  return arrived(result);
}

function svgNode(tag,attributes) {
  const el=document.createElementNS(svgNS,tag);
  for (const [key,value] of Object.entries(attributes)) el.setAttribute(key,value);
  return el;
}
function table(labels,rows,layout) {
  const wrap=node('div',null,'probe-table-scroll');
  const result=node('table',null,'probe-table');
  const head=result.createTHead();
  const header=head.insertRow();
  if (layout) {
    result.className+=' '+layout;
    result.setAttribute('role','table');
    head.setAttribute('role','rowgroup');
    header.setAttribute('role','row');
  }
  for (const label of labels) {
    const cell=node('th',t(label));
    cell.scope='col';
    if (layout) cell.setAttribute('role','columnheader');
    header.append(cell);
  }
  const body=result.createTBody();
  if (layout) body.setAttribute('role','rowgroup');
  for (const values of rows) {
    const row=body.insertRow();
    if (layout) row.setAttribute('role','row');
    for (const [index,value] of values.entries()) {
      const cell=node('td');
      if (layout) {
        cell.setAttribute('role','cell');
        const label=node('span',t(labels[index]),'probe-cell-label');
        label.setAttribute('aria-hidden','true');
        cell.append(label);
      }
      if (value instanceof Node) cell.append(value);
      else if (value!=null) cell.append(String(value));
      row.append(cell);
    }
  }
  wrap.append(result);
  return wrap;
}
function metrics(values) {
  const list=node('dl',null,'probe-stats');
  for (const [label,value,tone] of values) {
    const card=node('div');
    if (tone) card.dataset.tone=tone;
    card.append(node('dt',label),node('dd',value));
    list.append(card);
  }
  return list;
}
function raw(result,id) {
  const details=node('details',null,'probe-raw');
  if (id) details.dataset.probeDetail=id;
  details.append(node('summary',t('probeRaw')),node('pre',result.rawOutput || '—'));
  return details;
}
function level(delay) {return delay===null?'none':delay<30?'fast':delay<80?'moderate':delay<=150?'slow':'high';}
// scale stretches the latency bands (ping-sized by default) for slower measurements such as a full HTTP request.
function map(results,valueOf=result=>result.stats?.avg,scale=1) {
  const wrap=node('figure',null,'probe-map');
  const svg=svgNode('svg',{viewBox:'0 0 1000 378',role:'img','aria-label':t('probeMap')});
  for (const dots of Object.values(maps)) svg.append(svgNode('path',{d:dots}));
  const labels=[];
  const marks=[];
  for (const {probe,result} of results) {
    if (!Number.isFinite(probe?.longitude) || !Number.isFinite(probe?.latitude)) continue;
    const x=(probe.longitude+180)*1000/360;
    const y=(80-probe.latitude)*378/136;
    if (x<0 || x>1000 || y<0 || y>378) continue;
    const avg=number(valueOf(result));
    const mark=svgNode('g',{'data-delay':level(avg===null?null:avg/scale)});
    const title=svgNode('title',{});
    title.textContent=place(probe)+' · '+ms(avg);
    mark.append(title,svgNode('circle',{cx:x,cy:y,r:4.7}));
    const name=(probe.city || probe.country || '')+' '+ms(avg);
    const width=name.length*5;
    const left=x+8+width>995;
    const box=[left?x-8-width:x+8,y-15,width,11];
    if (box[0]>=0 && box[1]>=0 && !labels.some(([bx,by,bw,bh])=>
      box[0]<bx+bw && box[0]+width>bx && box[1]<by+bh && box[1]+11>by)) {
      const latitudeLabel=svgNode('text',{x:x+(left?-8:8),y:y-6,'text-anchor':left?'end':'start','aria-hidden':true});
      latitudeLabel.textContent=name;
      mark.append(latitudeLabel);
      labels.push(box);
    }
    marks.push(mark);
  }
  svg.append(...marks);
  const legend=node('figcaption',null,'probe-map-legend');
  const [a,b,c]=[30,80,150].map(value=>value*scale);
  for (const [label,tone] of [['< '+a+' ms','fast'],[a+'–'+(b-1)+' ms','moderate'],[b+'–'+c+' ms','slow'],['> '+c+' ms','high'],[t('probeNoReply'),'none']]) {
    const item=node('span',label);
    item.dataset.delay=tone;
    legend.append(item);
  }
  wrap.append(svg,legend);
  return wrap;
}
function ping(results) {
  const sorted=[...results].sort((a,b)=>(number(a.result.stats?.avg)??Infinity)-(number(b.result.stats?.avg)??Infinity));
  const responsive=sorted.filter(item=>number(item.result.stats?.avg)!==null);
  const fastest=responsive[0], slowest=responsive.at(-1);
  const avg=responsive.length?responsive.reduce((sum,item)=>sum+item.result.stats.avg,0)/responsive.length:null;
  const counts=results.filter(entry=>number(entry.result.stats?.loss)>0).length;
  const maxDelay=slowest?.result.stats.avg || 1;
  return [metrics([
    [t('probeCount'),results.length],[t('probeFastest'),fastest?place(fastest.probe)+' · '+ms(fastest.result.stats.avg):'—','good'],
    [t('probeSlowest'),slowest?place(slowest.probe)+' · '+ms(slowest.result.stats.avg):'—','caution'],
    [t('probeAverage')+' · '+t('probeLossCount',{n:counts}),ms(avg)],
  ]),map(results),table(['probeLocation','probeNetwork','probePingStats','probeLoss','probeRelativeLatency'],sorted.map(({probe,result})=>{
    const stats=result.stats || {};
    const delay=number(stats.avg);
    const bar=node('span',null,'probe-latency-track');
    bar.dataset.delay=level(delay);
    bar.setAttribute('aria-hidden','true');
    if (delay!==null) bar.style.setProperty('--capacity',Math.max(0,Math.min(delay/maxDelay*100,100))+'%');
    return [place(probe),network(probe),[stats.min,stats.avg,stats.max].map(ms).join(' / '),lossBadge(stats.loss),bar];
  }))];
}

// Why a browser would refuse the certificate this probe was given; '' when it passed.
const certificateNote=result=>{
  const code=certificateError(result.tls);
  return code?t('certLabel',{reason:t(certificateReason(code))}):'';
};
// Global HTTP: one bar per region, split into the request phases, on one shared time axis.
const webPhases=[['dns','DNS'],['tcp','TCP'],['tls','TLS'],['firstByte','httpFirstByte'],['download','httpDownload']];
const webTotal=result=>number(result.timings?.total);
function webTimes(results) {
  const sorted=[...results].sort((a,b)=>(webTotal(a.result)??Infinity)-(webTotal(b.result)??Infinity));
  const answered=sorted.filter(({result})=>Number.isInteger(result.statusCode));
  const ok=answered.filter(({result})=>result.statusCode<400 && !certificateError(result.tls));
  const fastest=answered[0], slowest=answered.at(-1);
  const longest=Math.max(1,...sorted.map(({result})=>webTotal(result) ?? 0));
  const legend=node('p',null,'probe-web-legend');
  for (const [key,label] of webPhases) {
    const item=node('span',t(label));
    item.dataset.phase=key;
    legend.append(item);
  }
  const rows=node('ul',null,'probe-web-rows');
  for (const {probe,result} of sorted) {
    const item=node('li');
    const where=node('span',place(probe),'probe-web-place');
    where.append(node('small',network(probe)));
    const code=Number.isInteger(result.statusCode)?String(result.statusCode):t('probeWebFailed');
    const state=node('span',code,'probe-web-code');
    if (!Number.isInteger(result.statusCode)) state.title=t('httpNoResponse');
    const refused=certificateNote(result);
    if (refused) where.append(node('small',refused,'probe-web-certificate'));
    state.dataset.state=!Number.isInteger(result.statusCode)?'none':refused?'error':result.statusCode<300?'ok':result.statusCode<400?'redirect':'error';
    const bar=node('span',null,'probe-web-bar');
    bar.setAttribute('aria-hidden','true');
    let offset=0;
    for (const [key] of webPhases) {
      const value=number(result.timings?.[key]);
      if (!value || value<0) continue;
      const fill=node('span',null,'http-fill');
      fill.dataset.phase=key;
      fill.style.setProperty('--phase-start',offset/longest*100+'%');
      fill.style.setProperty('--phase-length',value/longest*100+'%');
      bar.append(fill);
      offset+=value;
    }
    const total=webTotal(result);
    item.title=webPhases.map(([key,label])=>t(label)+' '+ms(number(result.timings?.[key]))).join(' · ');
    item.append(where,state,bar,node('span',total===null?'—':Math.round(total)+' ms','probe-web-total'));
    rows.append(item);
  }
  return [metrics([
    [t('probeWebOk'),ok.length+' / '+results.length,ok.length===results.length?'good':'caution'],
    [t('probeFastest'),fastest?place(fastest.probe)+' · '+Math.round(webTotal(fastest.result))+' ms':'—','good'],
    [t('probeSlowest'),slowest?place(slowest.probe)+' · '+Math.round(webTotal(slowest.result))+' ms':'—','caution'],
    [t('probeWebFailed'),results.length-answered.length],
  ]),map(results,result=>Number.isInteger(result.statusCode)?webTotal(result):null,4),legend,rows,
  node('p',t('probeWebNote'),'tool-result-note')];
}

// CDN edges: the node each region was served from, read from the edge's own response headers.
const iata=/^[A-Z]{3}$/;
function edgeOf(headers) {
  const get=name=>{
    const value=Object.entries(headers || {}).find(([key])=>key.toLowerCase()===name)?.[1];
    return Array.isArray(value)?value.join(', '):typeof value==='string'?value:'';
  };
  const ray=get('cf-ray').match(/-([A-Z]{3})\b/);
  if (ray) return {cdn:'Cloudflare',code:ray[1],header:'cf-ray'};
  const pop=get('x-amz-cf-pop').match(/^([A-Z]{3})/);
  if (pop) return {cdn:'Amazon CloudFront',code:pop[1],header:'x-amz-cf-pop'};
  const fastly=get('x-served-by').match(/cache-[a-z0-9-]*?-([A-Z]{3})(?:,|$)/);
  if (fastly) return {cdn:'Fastly',code:fastly[1],header:'x-served-by'};
  const vercel=get('x-vercel-id').match(/^([a-z]{3})\d/);
  if (vercel) return {cdn:'Vercel',code:vercel[1].toUpperCase(),header:'x-vercel-id'};
  const bunny=get('server').match(/^BunnyCDN-([A-Z]{2,3})\d*/);
  if (bunny) return {cdn:'Bunny CDN',code:bunny[1],header:'server'};
  const akamai=get('x-akamai-request-id') || /akamai/i.test(get('server'))?{cdn:'Akamai',code:'',header:'server'}:null;
  if (akamai) return akamai;
  const server=get('server');
  return server?{cdn:'',code:'',header:'server',server}:null;
}
// The TCP handshake is one round trip, reported in whole milliseconds.
const connectRtt=result=>result.timings?.tcp>0?result.timings.tcp+1:null;
// A place only IP databases name. They are right for most networks, but give an address that answers from many places at
// once a single city, often its owner's.
const databaseRules=new Set(['db-agree','db-region','db-single','country-vote']);
const estimated=record=>databaseRules.has(record?.geo?.rule);
// A line from each probe to where the address it reached sits. The database places anycast addresses as anycast,
// so only unicast addresses get lines. `shared` holds the addresses that probes on several continents were given, when
// nothing measured the distance to them: one server or many, a database's city cannot tell, so it gets no line.
function linkProbes(figure,pairs,shared=new Set()) {
  const addresses=[...new Set(pairs.map(({ip})=>ip).filter(ip=>ip && publicAddress(ip)))];
  if (!addresses.length) return;
  void lookupHops(addresses).then(records=>{
    const located=new Map(addresses.map((ip,index)=>[ip,records[index]]));
    const svg=figure.querySelector('svg');
    let drawn=0;
    // One probe too close for the database's place is enough: the address is not there, or not only there.
    const wrong=new Set(pairs.filter(({probe,ip,rtt})=>rttRulesOut(probe,located.get(ip)?.geo,rtt)).map(({ip})=>ip));
    for (const {probe,ip} of pairs) {
      if (wrong.has(ip) || (shared.has(ip) && estimated(located.get(ip)))) continue;
      const geo=located.get(ip)?.geo;
      if (!geo || geo.level==='anycast' || !Number.isFinite(geo.lat) || !Number.isFinite(geo.lon) || !Number.isFinite(probe?.latitude)) continue;
      const [x1,y1]=project(probe.longitude,probe.latitude), [x2,y2]=project(geo.lon,geo.lat);
      svg.insertBefore(svgNode('path',{d:`M${x1},${y1}L${x2},${y2}`,class:'probe-route-line'}),svg.querySelector('g'));
      if (!svg.querySelector(`circle.probe-target[data-ip="${CSS.escape(ip)}"]`)) {
        const dot=svgNode('circle',{cx:x2,cy:y2,r:3.2,class:'probe-target','data-ip':ip});
        const title=svgNode('title',{});
        title.textContent=[ip,hopPlace(located.get(ip)),estimated(located.get(ip))?t('probePlaceEstimate'):''].filter(Boolean).join(' · ');
        dot.append(title);
        svg.insertBefore(dot,svg.querySelector('g'));
      }
      drawn++;
    }
    if (drawn) figure.dataset.linked=String(drawn);
  });
}
function edges(results) {
  const rows=results.map(({probe,result})=>({probe,result,edge:edgeOf(result.headers)}));
  const providers=[...new Set(rows.map(row=>row.edge?.cdn).filter(Boolean))];
  const codes=new Set(rows.map(row=>row.edge?.code).filter(code=>code && iata.test(code)));
  const heading=node('div',null,'probe-dns-heading');
  heading.append(node('h3',providers.length?t('cdnDetected',{cdn:providers.join(' · '),n:codes.size}):t('cdnNone')),
    node('span',providers.length?t('cdnFromHeaders'):t('cdnUnknown'),'service-status '+(providers.length?'operational':'unknown')));
  const figure=map(results,result=>Number.isInteger(result.statusCode)?webTotal(result):null,4);
  linkProbes(figure,rows.map(({probe,result})=>({probe,ip:result.resolvedAddress,rtt:connectRtt(result)})));
  const body=rows.map(({probe,result,edge})=>{
    const node_=node('span',edge?.code || (edge?.server ? edge.server : '—'),'mono');
    const source=edge?.header?node('small',edge.cdn?edge.cdn+' · '+edge.header:edge.header):null;
    const cellBox=node('span',null,'probe-hop-stack');
    cellBox.append(node_);
    if (source) cellBox.append(source);
    return [place(probe),cellBox,result.resolvedAddress || '—',
      Number.isInteger(result.statusCode)?[result.statusCode,certificateNote(result)].filter(Boolean).join(' · '):t('httpNoResponse'),
      ms(webTotal(result))];
  });
  return [heading,figure,table(['probeLocation','cdnEdge','probeAddress','cdnStatus','probeLatency'],body),
    node('p',t('cdnNote'),'tool-result-note')];
}

function lossBadge(loss) {
  const badge=node('span',percent(loss),'probe-loss');
  badge.dataset.loss=number(loss)===null?'missing':loss===0?'zero':loss>=100?'full':'partial';
  return badge;
}
function resolverCell(probe,result) {
  const reported=typeof result.resolver==='string'?result.resolver.trim():'';
  if (reported==='private') return t('probePrivateResolver');
  if (reported) return reported;
  const configured=entries(probe?.resolvers).filter(value=>typeof value==='string' && value);
  if (!configured.length) return '—';
  const cell=node('span',configured.join(' · '),'probe-configured-resolver');
  cell.append(node('small',t('probeResolverConfigured')));
  return cell;
}
function dns(results) {
  const answers=results.map(({probe,result})=>{
    const records=entries(result.answers).filter(answer=>{
      const ip=answer?.type==='A' && address(answer.value);
      return ip && !ip.includes(':');
    });
    return {probe,result,records};
  });
  const received=answers.filter(({result})=>dnsReplied(result));
  const comparable=received.filter(({result})=>result.statusCode===0 || result.statusCode===3);
  const signatures=new Set(comparable.map(({result,records})=>
    result.statusCode+':'+[...new Set(records.map(answer=>answer.value.trim()))].sort().join(',')));
  const anyAddress=comparable.some(({result,records})=>result.statusCode===0 && records.length);
  const comparison=comparable.length<2?'probeDnsTooFew':signatures.size>1?'probeDnsDifferent':
    anyAddress?'probeDnsSame':'probeDnsNoAddress';
  const heading=node('div',null,'probe-dns-heading');
  heading.append(node('h3',t('probeDnsOverview',{probes:results.length,outcomes:signatures.size})),
    node('span',t(comparison),'service-status '+(comparison==='probeDnsSame'?'operational':comparison==='probeDnsDifferent'?'degraded':'unknown')));
  const coverage=node('p',t('probeDnsCoverage',{received:received.length,total:results.length,compared:comparable.length}),'tool-result-note');
  const rows=answers.map(({probe,result,records})=>{
    const identity=node('span',place(probe),'probe-dns-identity');
    if (probe?.network || probe?.asn) identity.append(node('small',network(probe)));
    const code=dnsReplied(result)?(result.statusCodeName || dnsCode[result.statusCode] || 'RCODE '+result.statusCode):t('probeNoReply');
    const state=node('span',code,'probe-dns-code');
    state.dataset.code=!dnsReplied(result)?'none':result.statusCode===0 && records.length?'answer':
      result.statusCode===0 || result.statusCode===3?'negative':'error';
    return [identity,resolverCell(probe,result),records.map(answer=>answer.value.trim()).join('\n') || '—',
      records.map(answer=>Number.isInteger(answer.ttl) && answer.ttl>=0?answer.ttl+' s':'—').join('\n') || '—',
      ms(result.timings?.total),state];
  });
  const figure=map(results,result=>dnsReplied(result)?result.timings?.total:null);
  const nodes=addressProbes(answers);
  linkProbes(figure,answers.map(({probe,records})=>({probe,ip:records[0]?.value?.trim()})),
    new Set([...nodes].filter(([,probes])=>new Set(probes.map(probe=>probe?.continent).filter(Boolean)).size>1).map(([ip])=>ip)));
  return [heading,coverage,figure,resolvedNodes(nodes),
    table(['probeLocation','probeResolver','probeDnsAddresses','probeDnsTtl','probeLatency','probeResponse'],rows,'probe-dns-table'),
    node('p',t('probeDnsCaveat'),'tool-result-note')];
}

// Hop owners and places come from the site's IP database; null where it could not be read.
const lookupHops=ips=>Promise.all(ips.map(ipdbRecord));
const hopOwner=(record,hop)=>{
  const origin=entries(record?.routing?.origins)[0];
  const asn=origin?.asn?'AS'+origin.asn:asnsAt(hop);
  const name=origin?.org || origin?.name || record?.network?.org || '';
  return [asn,name].filter(Boolean).join(' · ');
};
const hopPlace=record=>{
  const geo=record?.geo;
  if (!geo) return '';
  if (geo.level==='anycast' || geo.anycast) return 'Anycast';
  // Only the registry's country is known: where the network's owner is registered, not where the router stands.
  if (geo.rule==='registry') return '';
  return [geo.city,geo.cc].filter(Boolean).join(' · ');
};
// The database can place a router far from where it stands. The probe's round trip bounds the distance, so a place
// beyond that bound is not shown.
const hopRtt=hop=>{
  const samples=[hop.stats?.min,...entries(hop.timings).map(timing=>timing?.rtt)].filter(value=>Number.isFinite(value) && value>0);
  return samples.length?Math.min(...samples):null;
};
const hopRuledOut=(probe,hop,record)=>rttRulesOut(probe,record?.geo,hopRtt(hop));
const project=(lon,lat)=>[(lon+180)*1000/360,(80-lat)*378/136];
function hopCells(hop) {
  const ip=hop.resolvedAddress;
  const owner=node('span',ip && publicAddress(ip)?'…':ip?t('probePrivateHop'):'—','probe-hop-owner');
  const where=node('span',ip && publicAddress(ip)?'…':'—','probe-hop-place'+(ip && publicAddress(ip)?'':' is-empty'));
  if (ip && publicAddress(ip)) owner.dataset.hopIp=where.dataset.hopIp=ip;
  else if (asnsAt(hop)) owner.textContent=asnsAt(hop);
  owner.hop=where.hop=hop;
  return [owner,where];
}
// Fills owner and place cells once the lookups answer, then draws the located hops on the path map.
function annotateHops(root,probe,hops) {
  const ips=[...new Set(hops.map(hop=>hop.resolvedAddress).filter(ip=>ip && publicAddress(ip)))];
  if (!ips.length) { finishRouteMap(root,probe,hops,new Map()); return; }
  const cells=(kind,ip)=>[...root.querySelectorAll('.probe-hop-'+kind+'[data-hop-ip]')].filter(cell=>cell.dataset.hopIp===ip);
  void Promise.all(ips.map(async ip=>{
    const record=await ipdbRecord(ip);
    for (const cell of cells('owner',ip)) cell.textContent=hopOwner(record,cell.hop) || '—';
    for (const cell of cells('place',ip)) {
      const ruledOut=hopRuledOut(probe,cell.hop,record);
      const where=ruledOut?t('probeHopRuledOut'):hopPlace(record);
      if (ruledOut) cell.title=t('probeHopRuledOutDetail',{place:hopPlace(record),rtt:ms(hopRtt(cell.hop)),city:place(probe)});
      cell.textContent=where || '—';
      cell.classList.toggle('is-empty',!where);
    }
    return [ip,record];
  })).then(found=>finishRouteMap(root,probe,hops,new Map(found)));
}
function routeMap() {
  const wrap=node('figure',null,'probe-map probe-route-map');
  const svg=svgNode('svg',{viewBox:'0 0 1000 378',role:'img','aria-label':t('probeRouteMap')});
  for (const dots of Object.values(maps)) svg.append(svgNode('path',{d:dots}));
  svg.append(svgNode('g',{class:'probe-route'}));
  wrap.append(svg,node('figcaption',t('probeRouteLocating'),'probe-map-legend'));
  return wrap;
}
function finishRouteMap(root,probe,hops,found) {
  const figure=root.querySelector('.probe-route-map');
  if (!figure) return;
  const layer=figure.querySelector('.probe-route');
  const stops=[];
  if (Number.isFinite(probe?.longitude) && Number.isFinite(probe?.latitude)) {
    stops.push({point:project(probe.longitude,probe.latitude),label:probe.city || probe.country || '',kind:'start'});
  }
  let located=0, ruledOut=0;
  for (const [index,hop] of hops.entries()) {
    const record=found.get(hop.resolvedAddress);
    const geo=record?.geo;
    if (!geo || geo.level==='anycast' || geo.anycast || !Number.isFinite(geo.lat) || !Number.isFinite(geo.lon)) continue;
    if (hopRuledOut(probe,hop,record)) { ruledOut++; continue; }
    located++;
    const point=project(geo.lon,geo.lat);
    const last=stops.at(-1);
    // Consecutive hops in one city collapse into one stop that names the hop range.
    if (last && Math.hypot(last.point[0]-point[0],last.point[1]-point[1])<6) { last.to=index+1; continue; }
    stops.push({point,label:geo.city || geo.cc || '',from:index+1,to:index+1,delay:number(hop.stats?.avg ?? entries(hop.timings)[0]?.rtt)});
  }
  if (stops.length) stops.at(-1).kind=stops.length>1?'end':stops.at(-1).kind;
  // Legs longer than half the map cross the date line: they leave one edge and come back in at the other.
  const legs=stops.slice(1).map((stop,index)=>{
    const [[x1,y1],[x2,y2]]=[stops[index].point,stop.point];
    if (Math.abs(x2-x1)<=500) return `M${x1},${y1}L${x2},${y2}`;
    const exit=x1<x2?0:1000;
    const span=(x1<x2?x1:1000-x1)+(x1<x2?1000-x2:x2);
    const y=y1+(y2-y1)*(Math.abs(exit-x1)/span);
    return `M${x1},${y1}L${exit},${y}M${1000-exit},${y}L${x2},${y2}`;
  });
  const line=svgNode('path',{d:legs.join(''),class:'probe-route-line'});
  const marks=stops.map(stop=>{
    const mark=svgNode('g',{'data-stop':stop.kind || 'hop','data-delay':level(stop.delay ?? null)});
    const title=svgNode('title',{});
    const hopsLabel=stop.from?(stop.from===stop.to?'#'+stop.from:'#'+stop.from+'–'+stop.to):t('probeRouteStart');
    title.textContent=hopsLabel+' · '+stop.label+(stop.delay!=null?' · '+ms(stop.delay):'');
    const label=svgNode('text',{x:stop.point[0]+7,y:stop.point[1]-6,'aria-hidden':true});
    label.textContent=(stop.from?hopsLabel:t('probeRouteStart'))+' '+stop.label;
    mark.append(title,svgNode('circle',{cx:stop.point[0],cy:stop.point[1],r:stop.kind?5.5:4}),label);
    return mark;
  });
  layer.replaceChildren(line,...marks);
  figure.querySelector('figcaption').textContent=(located?t('probeRouteNote',{n:located}):t('probeRouteUnlocated'))+
    (ruledOut?' '+t('probeRouteRuledOut',{n:ruledOut}):'');
}

// The probes that were given each address.
function addressProbes(answers) {
  const byAddress=new Map();
  for (const {probe,result,records} of answers) {
    if (!dnsReplied(result)) continue;
    for (const ip of new Set(records.map(answer=>answer.value.trim()))) {
      if (!byAddress.has(ip)) byAddress.set(ip,[]);
      byAddress.get(ip).push(probe);
    }
  }
  return byAddress;
}
// Which nodes the name resolves to around the world: each answered address with its operator and place, and the
// probes that got it. For a CDN this is the edge each region is sent to.
function resolvedNodes(byAddress) {
  if (!byAddress.size) return null;
  const section=node('section',null,'probe-nodes');
  section.append(node('h3',t('probeResolvedNodes',{n:byAddress.size})));
  const list=node('ul',null,'probe-node-list');
  const note=node('p',t('probeNodesNote'),'tool-result-note');
  note.hidden=true;
  const most=Math.max(...[...byAddress.values()].map(probes=>probes.length));
  for (const [ip,probes] of [...byAddress].sort((a,b)=>b[1].length-a[1].length)) {
    const item=node('li');
    const where=node('span','…','probe-hop-place');
    const owner=node('span','…','probe-hop-owner');
    const bar=node('span',null,'probe-node-bar');
    bar.style.setProperty('--share',probes.length/most*100+'%');
    bar.setAttribute('aria-hidden','true');
    const from=node('small',t('probeNodeProbes',{n:probes.length})+' · '+[...new Set(probes.map(probe=>probe?.country).filter(Boolean))].join(' '));
    item.append(node('code',ip),owner,where,bar,from);
    list.append(item);
    if (!publicAddress(ip)) { owner.textContent=t('probePrivateHop'); where.textContent=''; continue; }
    void lookupHops([ip]).then(([record])=>{
      owner.textContent=hopOwner(record,{}) || '—';
      where.textContent=hopPlace(record);
      if (!where.textContent || !estimated(record)) return;
      where.append(node('small',t('probePlaceEstimate')));
      note.hidden=false;
    });
  }
  section.append(list,note);
  return section;
}

// Networks the global paths cross: one bar per AS, by how many probes' paths pass through it.
function asnDistribution(results) {
  const seen=new Map();
  for (const {result} of results) {
    for (const asn of new Set(entries(result.hops).flatMap(hop=>entries(hop.asn)).filter(asn=>Number.isInteger(asn) && asn>0))) {
      seen.set(asn,(seen.get(asn) || 0)+1);
    }
  }
  if (!seen.size) return null;
  const section=node('section',null,'probe-nodes probe-asn-distribution');
  section.append(node('h3',t('probeAsnDistribution',{n:seen.size})));
  const list=node('ul',null,'probe-node-list');
  for (const [asn,count] of [...seen].sort((a,b)=>b[1]-a[1]).slice(0,12)) {
    const item=node('li');
    const bar=node('span',null,'probe-node-bar');
    bar.style.setProperty('--share',count/results.length*100+'%');
    bar.setAttribute('aria-hidden','true');
    item.dataset.asn=asn;
    item.append(node('code','AS'+asn),node('span','','probe-hop-owner'),bar,node('small',t('probeAsnPaths',{n:count,total:results.length})));
    list.append(item);
  }
  section.append(list);
  // Names come from any hop of that AS that the IP database knows.
  const sample=new Map();
  for (const {result} of results) for (const hop of entries(result.hops)) {
    const asn=entries(hop.asn)[0];
    if (seen.has(asn) && !sample.has(asn) && hop.resolvedAddress && publicAddress(hop.resolvedAddress)) sample.set(asn,hop.resolvedAddress);
  }
  if (sample.size) void lookupHops([...sample.values()]).then(records=>{
    [...sample.keys()].forEach((asn,index)=>{
      const origin=entries(records[index]?.routing?.origins).find(item=>item.asn===asn);
      const label=section.querySelector(`li[data-asn="${asn}"] .probe-hop-owner`);
      if (label && origin) label.textContent=origin.org || origin.name || '';
    });
  });
  return section;
}

const asnsAt=hop=>entries(hop.asn).filter(asn=>Number.isInteger(asn) && asn>0).map(asn=>'AS'+asn).join('/');
function hopRows(hops,kind) {
  // Global paths sit in narrow cards: operator and place share one cell.
  if (kind==='gtrace') return table(['probeHop','probeAddress','probeOperator','probeLatency'],hops.map((hop,index)=>{
    const cell=node('span',null,'probe-hop-stack');
    cell.append(...hopCells(hop));
    return [index+1,hop.resolvedAddress || t('probeNoReply'),cell,ms(hop.stats?.avg)];
  }));
  if (kind==='mtr') return table(['probeHop','probeAddress','probeOperator','probeHopPlace','probeLoss','probePacketsSent','probeLast','probeAverage','probeBest','probeWorst','probeDeviation'],
    hops.map((hop,index)=>[
      index+1,hop.resolvedAddress || t('probeNoReply'),...hopCells(hop),
      lossBadge(hop.stats?.loss),number(hop.stats?.total)??'—',ms(entries(hop.timings).at(-1)?.rtt),ms(hop.stats?.avg),
      ms(hop.stats?.min),ms(hop.stats?.max),ms(hop.stats?.stDev),
    ]),'probe-hop-table probe-mtr-table');
  return table(['probeHop','probeAddress','probeHostname','probeOperator','probeHopPlace','probeLatency'],hops.map((hop,index)=>[
    index+1,hop.resolvedAddress || t('probeNoReply'),hop.resolvedHostname || '—',...hopCells(hop),
    entries(hop.timings).map(timing=>ms(timing.rtt)).join(' / ') || '—',
  ]),'probe-hop-table probe-trace-table');
}
function pathOverview(probe,result) {
  const header=node('header',null,'probe-path-header');
  const labels=node('div');
  labels.append(node('h3',place(probe)),node('p',network(probe)));
  const reached=arrived(result);
  header.append(labels,node('span',t(reached?'probeReached':'probeUnconfirmed'),'service-status '+(reached?'operational':'unknown')));
  return header;
}
const destinationDelay=result=>arrived(result)?
  entries(result.hops).findLast(hop=>hop.resolvedAddress===result.resolvedAddress)?.stats?.avg:null;
function globalPaths(results) {
  const grid=node('div',null,'probe-path-grid');
  for (const [index,{probe,result}] of results.entries()) {
    const card=node('article',null,'probe-path');
    const hops=entries(result.hops);
    const destination=arrived(result)?hops.findLast(hop=>hop.resolvedAddress===result.resolvedAddress):null;
    card.append(pathOverview(probe,result),metrics([
      [t('probeHopCount'),hops.length],[t('probeDestinationLatency'),ms(destination?.stats?.avg),'good'],
    ]));
    const route=hops.map(asnsAt).filter(Boolean).filter((asn,i,path)=>i===0 || path[i-1]!==asn);
    const chips=node('p',null,'probe-as-path');
    if (route.length) {
      for (const [position,asn] of route.entries()) {
        if (position) chips.append(node('span',' → ','probe-as-arrow'));
        chips.append(node('code',asn));
      }
    } else chips.textContent=t('probeNoAsn');
    card.append(chips);
    const detail=node('details',null,'probe-path-details');
    detail.dataset.probeDetail='path-'+index;
    detail.open=index===0;
    detail.append(node('summary',t('probeShowHops')),hops.length?hopRows(hops,'gtrace'):node('p',t('probeNoReply')),
      raw(result,'raw-'+index));
    card.append(detail);
    grid.append(card);
    if (hops.length) annotateHops(card,probe,hops);
  }
  return [map(results,destinationDelay),asnDistribution(results),grid];
}
function paths(results,kind,data) {
  return results.map(({probe,result},index)=>{
    const card=node('article',null,'probe-single-path');
    const hops=entries(result.hops);
    const header=pathOverview(probe,result);
    if (kind==='mtr' && Number.isInteger(data.measurementOptions?.packets)) {
      header.append(node('small',t('probeMtrRounds',{n:data.measurementOptions.packets})));
    }
    card.append(header,...(hops.length?[routeMap(),hopRows(hops,kind)]:[node('p',t('probeNoReply'))]));
    if (kind==='mtr' && hops.length) {
      const obscured=hops.some(hop=>hop.duplicate)?[]:hops.flatMap(({stats},index)=>{
        const loss=number(stats?.loss);
        if (!loss) return [];
        const later=hops.slice(index+1).some(hop=>number(hop.stats?.loss)===0 && hop.stats?.rcv>0);
        return later?[index+1]:[];
      });
      const note=obscured.length?t('probeIcmpSpecific',{hops:obscured.join(', ')}):t('probeIcmpCaveat');
      card.append(node('p',note,'tool-result-note probe-icmp-note'));
    }
    card.append(raw(result,'raw-'+index));
    if (hops.length) annotateHops(card,probe,hops);
    return card;
  });
}
function tcp(results,port) {
  const sections=results.map(({probe,result},index)=>{
    const state=probeReplied('port',result)?'probeTcpOpen':
      /connection refused/i.test(result.rawOutput || '')?'probeTcpRefused':'probeTcpUnknown';
    const section=node('section',null,'tcp-result');
    const location=node('p',null,'tcp-probe');
    location.append(node('strong',t('probeLocation')+' · '+place(probe)),node('span',network(probe)));
    const title=node('div',null,'http-result-title');
    const address=result.resolvedAddress || result.resolvedHostname;
    const target=address?.includes(':')?'['+address+']':address;
    title.append(node('h3',target?target+':'+port:'TCP '+port),
      node('span',t(state),'service-status '+(state==='probeTcpOpen'?'operational':state==='probeTcpRefused'?'degraded':'unknown')));
    const stats=result.stats;
    const latency=state==='probeTcpOpen'?stats:null;
    const sampleCount=Number.isInteger(stats?.total) && stats.total>0 && Number.isInteger(stats.rcv)?
      stats.rcv+'/'+stats.total:'—';
    section.append(location,title,metrics([
      [t('probeTcpHandshakes'),sampleCount,state==='probeTcpOpen'?'good':undefined],
      [t('probeTcpMin'),ms(latency?.min)], [t('probeTcpAverage'),ms(latency?.avg)], [t('probeTcpMax'),ms(latency?.max)],
    ]),node('p',t('probeTcpPerspective'),'tool-result-note'),raw(result,'tcp-'+index));
    return section;
  });
  if (results.length<2) return sections;
  // Several regions: how many connected and where, before each probe's detail.
  const open=results.filter(({result})=>probeReplied('port',result));
  const latency=({result})=>number(result.stats?.avg);
  const timed=open.filter(entry=>latency(entry)!==null).sort((a,b)=>latency(a)-latency(b));
  const summary=metrics([
    [t('probeTcpOpenCount'),open.length+' / '+results.length,open.length===results.length?'good':'caution'],
    [t('probeFastest'),timed[0]?place(timed[0].probe)+' · '+ms(latency(timed[0])):'—','good'],
    [t('probeSlowest'),timed.length>1?place(timed.at(-1).probe)+' · '+ms(latency(timed.at(-1))):'—','caution'],
  ]);
  const figure=map(results,result=>probeReplied('port',result)?result.stats?.avg:null);
  const grid=node('div',null,'tcp-result-grid');
  grid.append(...sections);
  return [summary,figure,grid,node('p',t('probeTcpPerspective'),'tool-result-note')];
}

export function probeResults(data,kind,port) {
  const results=entries(data.results).filter(item=>item?.result);
  if (!results.length) throw Error(t('probeNoLocations'));
  const source=node('p',null,'tool-result-note');
  const upstream=node('a','Globalping ↗');
  upstream.href='https://www.jsdelivr.com/globalping?measurement='+encodeURIComponent(data.id);
  upstream.target='_blank';
  upstream.rel='noopener noreferrer';
  source.append(t('probeSource')+' · ',upstream);
  const content=kind==='gping'?ping(results):kind==='gdns'?dns(results):kind==='port'?tcp(results,port):
    kind==='ghttp'?webTimes(results):kind==='cdn'?edges(results):
    kind==='gtrace'?globalPaths(results):paths(results,kind,data);
  const elapsed=(Date.parse(data.updatedAt)-Date.parse(data.createdAt))/1000;
  const duration=Number.isFinite(elapsed) && elapsed>=0?' · '+t('probeElapsed',{n:elapsed.toFixed(1)}):'';
  const status=node('span',null,'probe-result-label');
  status.append(node('span',t('registryFinished'),'service-status operational'),
    node('span',data.target+' · '+t(results.length===1?'probeOneDone':'probeDone',{n:results.length})+duration));
  return [status,...content,source];
}
