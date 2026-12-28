import {element as node} from './dom.js';
import {formatTime,t} from './shell.js';
import {httpTarget} from './http-target.js';
import {certificateError,certificateReason} from './certificate.js';

const phases=[['dns','DNS'],['tcp','TCP'],['tls','TLS'],['firstByte','httpFirstByte'],['download','httpDownload']];
export const httpStepLimit=4;
const redirects=new Set([301,302,303,307,308]);
const mainHeaders=['server','content-type','cache-control','cf-ray','alt-svc','strict-transport-security','content-encoding','location'];

const isTime=value=>Number.isFinite(value) && value>=0;
const ms=value=>isTime(value)?value+' ms':'—';
const date=value=>Number.isFinite(Date.parse(value))?formatTime(value,{dateStyle:'medium'}):'—';
function expiry(value) {
  const expires=Date.parse(value);
  if (!Number.isFinite(expires)) return '—';
  const days=(expires-Date.now())/86400000;
  const rounded=days<0?Math.floor(days):Math.ceil(days);
  const relative=new Intl.RelativeTimeFormat(document.documentElement.lang,{numeric:'auto'}).format(rounded,'day');
  return date(value)+' · '+relative;
}
const status=result=>Number.isInteger(result?.statusCode)?[result.statusCode,result.statusCodeName].filter(Boolean).join(' '):t('httpNoResponse');
const header=(result,name)=>Object.entries(result?.headers || {}).find(([key])=>key.toLowerCase()===name)?.[1];

export function httpMeasurement(data,target) {
  const url=httpTarget(target);
  const options=data?.measurementOptions;
  const host=url?.hostname.replace(/^\[|\]$/g,'').replace(/\.$/,'');
  if (!url || data?.type!=='http' || data.status!=='finished' ||
      data.target!==host || (options?.protocol || 'HTTPS')!==(url.protocol==='https:'?'HTTPS':'HTTP') ||
      (options?.request?.method || 'GET')!=='GET' || (options?.request?.path || '/')!==url.pathname ||
      (options?.request?.query || '')!==url.search.slice(1) ||
      Number(options?.port || (url.protocol==='https:'?443:80))!==Number(url.port || (url.protocol==='https:'?443:80))) {
    throw Error(t('probeJobMissing'));
  }
  const entry=data.results?.[0];
  if (!entry?.result || data.results.length!==1) throw Error(t('probeNoLocations'));
  const elapsed=Date.parse(data.updatedAt)-Date.parse(data.createdAt);
  return {...entry,url:target,id:data.id,elapsed:isTime(elapsed)?elapsed:undefined};
}
export function httpRedirect(url,result) {
  const value=header(result,'location');
  if (!redirects.has(result.statusCode) || typeof value!=='string' || !value) return {};
  try {
    const target=new URL(value,url);
    if (!httpTarget(target.href)) return {stop:'httpRedirectUnsafe'};
    if (target.search) return {stop:'httpRedirectQuery'};
    target.hash='';
    return {next:target.href};
  } catch {
    return {stop:'httpRedirectUnsafe'};
  }
}

export function httpStepDestination(steps) {
  const last=steps.at(-1);
  const {next,stop}=httpRedirect(last.url,last.result);
  if (stop) return {stop};
  if (!next) return {};
  if (steps.some(step=>step.url===next)) return {stop:'httpRedirectLoop'};
  if (steps.length===httpStepLimit) return {stop:'httpRedirectLimit'};
  return {next};
}
export function describeHttp(steps) {
  const lastResponse=[...steps].reverse().find(step=>Number.isInteger(step.result.statusCode));
  return {samples:steps.length,status:lastResponse?.result.statusCode,
    elapsed:steps.reduce((sum,step)=>sum+(step.elapsed || 0),0)};
}

function list(entries,style) {
  const list=node('dl',null,style);
  for (const [label,detail] of entries) {
    const row=node('div');
    row.append(node('dt',label),node('dd',detail || '—'));
    list.append(row);
  }
  return list;
}
function waterfall(result) {
  const section=node('section',null,'http-waterfall');
  const values=phases.map(([key,label])=>[key,t(label),result?.timings?.[key]]);
  const total=result?.timings?.total;
  const sum=values.reduce((sum,[, ,value])=>sum+(isTime(value)?value:0),0);
  const timeline=Math.max(1,sum,isTime(total)?total:0);
  section.append(node('h3',t('httpWaterfall')+(isTime(total)?' · '+ms(total):'')));
  let offset=0;
  const bars=node('ul');
  for (const [key,label,value] of values) {
    const item=node('li');
    const track=node('span',null,'http-bar');
    track.setAttribute('aria-hidden','true');
    if (isTime(value) && value>0) {
      const fill=node('span',null,'http-fill');
      fill.dataset.phase=key;
      fill.style.setProperty('--phase-start',offset/timeline*100+'%');
      fill.style.setProperty('--phase-length',value/timeline*100+'%');
      track.append(fill);
      offset+=value;
    }
    item.append(node('span',label),track,node('span',ms(value)));
    bars.append(item);
  }
  section.append(bars);
  return section;
}
function certificate(tls) {
  const section=node('section',null,'http-certificate');
  section.append(node('h3',t('httpCert')));
  if (!tls) {
    section.append(node('p',t('httpNoCert'),'tool-result-note'));
    return section;
  }
  section.append(list([
    [t('httpIssuer'),[tls.issuer?.O,tls.issuer?.CN].filter(Boolean).join(' · ')],
    [t('httpSubject'),tls.subject?.CN],
    [t('httpSan'),tls.subject?.alt],
    [t('httpValidFrom'),date(tls.createdAt)],
    [t('httpValidUntil'),expiry(tls.expiresAt)],
    [t('httpTrust'),typeof tls.authorized==='boolean'?t(tls.authorized?'httpTrusted':'httpUntrusted'):'—'],
    ...(tls.error?[[t('httpTrustError'),tls.error]]:[]),
    [t('httpCipher'),tls.cipherName],
    [t('httpPublicKey'),[tls.keyType,tls.keyBits].filter(Boolean).join(' · ')],
    ['SHA-256',tls.fingerprint256],
  ],'http-rows'));
  return section;
}
export function httpResults(steps,reason) {
  const final=steps.at(-1);
  const observed=[...steps].reverse().find(step=>Number.isInteger(step.result.statusCode)) || final;
  const result=observed.result;
  const content=node('section',null,'http-results');
  const title=node('div',null,'http-result-title');
  const code=result.statusCode;
  const protocol=result.httpVersion;
  const alt=header(result,'alt-svc');
  const advertised=typeof alt==='string' && /(?:^|[, ]+)h3(?:-\w+)?=/.test(alt)?t('httpAdvertises3'):'';
  // The probe goes on past a certificate that fails verification; a browser does not, so the status alone would mislead.
  const refused=certificateError(result.tls);
  title.append(node('h3',observed.url),node('span',status(result),'service-status '+
    (refused?'unknown':code>=200 && code<300?'operational':code>=400?'degraded':'unknown')));
  if (refused) title.append(node('span',t('certLabel',{reason:t(certificateReason(refused))}),'service-status degraded'));
  if (protocol || advertised) title.append(node('span',[protocol,advertised].filter(Boolean).join(' · '),'service-status unknown'));
  if (result.tls?.protocol) title.append(node('span',result.tls.protocol,'service-status unknown'));
  content.append(title);
  const location=[observed.probe?.city,observed.probe?.country,observed.probe?.network,result.resolvedAddress].filter(Boolean).join(' · ');
  if (location) content.append(node('p',location,'tool-result-note'));
  const grid=node('div',null,'http-result-grid');
  const main=node('div');
  main.append(waterfall(result));
  const chain=node('section',null,'http-chain');
  chain.append(node('h3',t('httpRedirects')));
  chain.append(list(steps.map(({url,result})=>{
    const location=header(result,'location');
    return [url,[status(result),result.httpVersion].filter(Boolean).join(' · ')+
      (redirects.has(result.statusCode) && typeof location==='string'?' → '+location:'')];
  }),'http-rows'));
  if (reason) chain.append(node('p',reason,'tool-result-note'));
  main.append(chain,certificate(result.tls));
  const headers=node('section',null,'http-headers');
  headers.append(node('h3',t('httpHeaders')));
  const fields=Object.entries(result.headers || {}).map(([key,value])=>[
    key.toLowerCase(),Array.isArray(value)?value.join('\n'):value,
  ]);
  const order=new Map(mainHeaders.map((name,index)=>[name,index]));
  const prioritized=fields.filter(([name])=>order.has(name)).sort(([a],[b])=>order.get(a)-order.get(b));
  const additional=fields.filter(([name])=>!order.has(name));
  const displayed=prioritized.length?prioritized:additional;
  headers.append(list([['status',status(result)],...displayed],'http-rows'));
  if (prioritized.length && additional.length) {
    const details=node('details',null,'http-additional-headers');
    details.dataset.probeDetail='http-headers';
    details.append(node('summary',t('httpMoreHeaders',{n:additional.length})),list(additional,'http-rows'));
    headers.append(details);
  }
  if (!Number.isInteger(code)) headers.append(node('p',t('httpNoResponseHelp'),'tool-result-note'));
  grid.append(main,headers);
  content.append(grid);
  const {elapsed}=describeHttp(steps);
  const completed=Number.isInteger(final.result.statusCode);
  const summary=node('span',null,'probe-result-label');
  summary.append(node('span',t(completed?'registryFinished':'httpNoResponse'),
    'service-status '+(completed?'operational':'unknown')));
  if (elapsed) summary.append(node('span',t('probeElapsed',{n:(elapsed/1000).toFixed(1)})));
  return [summary,content];
}
