import {t} from './shell.js';
import maps from './map-paths.js';
import {address} from './ip-address.js';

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
  if (kind==='gdns') return dnsReplied(result);
  if (kind==='gping') return number(result.stats?.avg)!==null;
  if (kind==='port') return result.stats?.rcv>0 && entries(result.timings).some(timing=>number(timing.rtt)!==null);
  return arrived(result);
}

function node(tag,value,className) {
  const el=document.createElement(tag);
  if (value!==null && value!==undefined) el.textContent=value;
  if (className) el.className=className;
  return el;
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
    result.classList.add(layout);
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
function map(results) {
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
    const avg=number(result.stats?.avg);
    const mark=svgNode('g',{'data-delay':level(avg)});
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
  for (const [label,tone] of [['< 30 ms','fast'],['30–79 ms','moderate'],['80–150 ms','slow'],['> 150 ms','high'],[t('probeNoReply'),'none']]) {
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
  return [heading,coverage,table(['probeLocation','probeResolver','probeDnsAddresses','probeDnsTtl','probeLatency','probeResponse'],rows,'probe-dns-table'),
    node('p',t('probeDnsCaveat'),'tool-result-note')];
}

const asnsAt=hop=>entries(hop.asn).filter(asn=>Number.isInteger(asn) && asn>0).map(asn=>'AS'+asn).join('/');
function hopRows(hops,kind) {
  if (kind==='gtrace') return table(['probeHop','probeAddress','probeAsn','probeLatency'],hops.map((hop,index)=>[
    index+1,hop.resolvedAddress || t('probeNoReply'),asnsAt(hop) || '—',ms(hop.stats?.avg),
  ]));
  if (kind==='mtr') return table(['probeHop','probeAddress','probeAsn','probeLoss','probePacketsSent','probeLast','probeAverage','probeBest','probeWorst','probeDeviation'],
    hops.map((hop,index)=>[
      index+1,hop.resolvedAddress || t('probeNoReply'),asnsAt(hop) || '—',
      lossBadge(hop.stats?.loss),number(hop.stats?.total)??'—',ms(entries(hop.timings).at(-1)?.rtt),ms(hop.stats?.avg),
      ms(hop.stats?.min),ms(hop.stats?.max),ms(hop.stats?.stDev),
    ]));
  return table(['probeHop','probeAddress','probeHostname','probeLatency'],hops.map((hop,index)=>[
    index+1,hop.resolvedAddress || t('probeNoReply'),hop.resolvedHostname || '—',
    entries(hop.timings).map(timing=>ms(timing.rtt)).join(' / ') || '—',
  ]));
}
function pathOverview(probe,result) {
  const header=node('header',null,'probe-path-header');
  const labels=node('div');
  labels.append(node('h3',place(probe)),node('p',network(probe)));
  const reached=arrived(result);
  header.append(labels,node('span',t(reached?'probeReached':'probeUnconfirmed'),'service-status '+(reached?'operational':'unknown')));
  return header;
}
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
  }
  return [grid];
}
function paths(results,kind,data) {
  return results.map(({probe,result},index)=>{
    const card=node('article',null,'probe-single-path');
    const hops=entries(result.hops);
    const header=pathOverview(probe,result);
    if (kind==='mtr' && Number.isInteger(data.measurementOptions?.packets)) {
      header.append(node('small',t('probeMtrRounds',{n:data.measurementOptions.packets})));
    }
    card.append(header,hops.length?hopRows(hops,kind):node('p',t('probeNoReply')));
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
    return card;
  });
}
function tcp(results,port) {
  return results.map(({probe,result},index)=>{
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
    kind==='gtrace'?globalPaths(results):paths(results,kind,data);
  const elapsed=(Date.parse(data.updatedAt)-Date.parse(data.createdAt))/1000;
  const duration=Number.isFinite(elapsed) && elapsed>=0?' · '+t('probeElapsed',{n:elapsed.toFixed(1)}):'';
  const status=node('span',null,'probe-result-label');
  status.append(node('span',t('registryFinished'),'service-status operational'),
    node('span',data.target+' · '+t(results.length===1?'probeOneDone':'probeDone',{n:results.length})+duration));
  return [status,...content,source];
}
