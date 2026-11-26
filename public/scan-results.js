import {portGroups,portScanId} from './port-groups.js';
import {t} from './shell.js';

const scanStates=['open','timeout','refused','unknown'];

export function scanRecordMatches(record,target,group) {
  const ports=portGroups[group];
  return portScanId.test(record?.id || '') && record.target===target && record.group===group &&
    record.probe && typeof record.ip==='string' && Number.isFinite(record.elapsed) &&
    Array.isArray(record.checks) && record.checks.length===ports.length &&
    record.checks.every((row,index)=>row.port===ports[index][0] && scanStates.includes(row.state));
}
export function scanMetrics(record) {
  const count=state=>record.checks.filter(row=>row.state===state).length;
  return {samples:record.checks.length,replies:count('open'),timeouts:count('timeout'),refused:count('refused'),
    unconfirmed:count('unknown'),elapsed:record.elapsed};
}
function node(tag,value,className) {
  const element=document.createElement(tag);
  if (value!==null) element.textContent=value;
  if (className) element.className=className;
  return element;
}
export function scanResults(record) {
  const metrics=scanMetrics(record);
  const probe=node('p',null,'tcp-probe scan-probe');
  const {city,country,network,asn}=record.probe;
  const countryName=country && new Intl.DisplayNames([document.documentElement.lang],{type:'region',fallback:'code'}).of(country);
  probe.append(node('strong',[t('probeLocation'),countryName,city].filter(Boolean).join(' · ')),
    node('span',[network,asn && ('AS'+String(asn).replace(/^AS/i,''))].filter(Boolean).join(' · ')),
    node('small',t('scanIp',{ip:record.ip}),'mono'));
  const stats=node('dl',null,'probe-stats scan-stats');
  for (const [label,count,tone] of [
    ['scanPortCount',metrics.samples],['scan_open',metrics.replies,'good'],['scan_timeout',metrics.timeouts],
    ['scan_refused',metrics.refused],...(metrics.unconfirmed?[['scan_unknown',metrics.unconfirmed,'caution']]:[]),
  ]) {
    const box=node('div',null);
    if (tone) box.dataset.tone=tone;
    box.append(node('dt',t(label)),node('dd',count));
    stats.append(box);
  }
  const cards=node('div',null,'scan-grid');
  for (const [index,{port,state,rtt}] of record.checks.entries()) {
    const card=node('article',null,'scan-card');
    card.dataset.state=state;
    const service=portGroups[record.group][index][1];
    const badge=node('span',t(state==='refused'?'scanClosed':'scan_'+state),
      'service-status '+(state==='open'?'operational':state==='refused'?'degraded':'unknown'));
    if (state==='refused') badge.title=t('scan_refused');
    card.append(node('h3',port,'mono'),node('p',service.startsWith('scan')?t(service):service),badge,
      node('small',Number.isFinite(rtt)?rtt.toFixed(1)+' ms':state==='timeout'?t('scanTimedOut'):'—'));
    cards.append(card);
  }
  const status=node('span',null,'probe-result-label');
  status.append(node('span',t(metrics.unconfirmed?'scanPartial':'scanDone'),'service-status '+(metrics.unconfirmed?'unknown':'operational')),
    node('span',t('probeElapsed',{n:(record.elapsed/1000).toFixed(1)})));
  return [status,probe,stats,cards,node('p',t('scanPerspective'),'tool-result-note')];
}
