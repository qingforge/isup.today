// Reading the exit IP a host reports: Cloudflare's /cdn-cgi/trace, or a service's own echo endpoint.
import {t} from './shell.js';
import {address,publicAddress} from './ip-address.js';

let echoSequence=0;

export function parseTrace(text, host) {
  const keys = new Map();
  if (text.length>8192) throw Error(t('traceTooLong'));
  for (const line of text.trim().split(/\r?\n/)) {
    const pos=line.indexOf('='), key=line.slice(0,pos);
    if (pos<1 || !['h','ip','colo','loc','tls','kex','http','warp','sni'].includes(key)) continue;
    if (keys.has(key)) throw Error(t('traceDuplicate'));
    keys.set(key,line.slice(pos+1).trim());
  }
  const ip=address(keys.get('ip') || '');
  if (keys.get('h')?.toLowerCase()!==host || !publicAddress(ip) || !/^[A-Z]{3}$/.test(keys.get('colo') || '')) {
    throw Error(t('traceInvalid'));
  }
  return {
    ip, colo:keys.get('colo'),
    country:/^[A-Z]{2}$/.test(keys.get('loc') || '') ? keys.get('loc') : '',
    tls:keys.get('tls'), kex:keys.get('kex'), http:keys.get('http'), warp:keys.get('warp'), sni:keys.get('sni'),
  };
}
export function parseBusinessIp(text,format) {
  if (text.length>8192) throw Error(t('traceTooLong'));
  let value;
  if (format==='plainIp') value=text.trim();
  else if (format==='googleVideo') value=text.trim().match(/^([0-9a-f:.]+)[ \t]+=>[ \t]+\S/i)?.[1];
  else if (format==='bilibiliLive') {
    const data=JSON.parse(text);
    if (data?.code===0) value=data.data?.addr;
  } else if (format==='ipipJson') {
    const data=JSON.parse(text);
    if (data?.ret==='ok') value=data.data?.ip;
  } else if (format==='mir6Json') {
    const data=JSON.parse(text);
    if (data?.code===200) value=data.data?.ip;
  }
  const ip=typeof value==='string'?address(value):'';
  if (!publicAddress(ip)) throw Error(t('splitBusinessInvalid'));
  return {ip};
}
function resourceTiming(url) {
  const entry = performance.getEntriesByName(url,'resource').at(-1);
  if (!entry) return {};
  const reused = entry.connectStart>0 && entry.connectStart===entry.connectEnd;
  const tls = !reused && entry.secureConnectionStart > 0 && entry.connectEnd > entry.secureConnectionStart
    ? Math.round(entry.connectEnd-entry.secureConnectionStart) : undefined;
  const firstByte=entry.finalResponseHeadersStart || entry.responseStart;
  const ttfb = entry.requestStart>0 && firstByte>=entry.requestStart ? Math.round(firstByte-entry.requestStart) : undefined;
  return {tls,ttfb,reused,protocol:entry.nextHopProtocol || undefined};
}
export async function readEcho(host,endpoint) {
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),8000);
  const started=performance.now();
  try {
    const target=new URL(endpoint?.path || '/cdn-cgi/trace','https://'+host);
    target.searchParams.set('ipcheck',Date.now()+'-'+(++echoSequence));
    const url=target.href;
    const response=await fetch(url,
      {cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'manual',signal:controller.signal});
    if (response.type==='opaqueredirect') {
      throw Error(t('splitFailureRedirect'),{cause:{traceReason:'splitFailureRedirect'}});
    }
    if (response.status!==200) {
      throw Error('HTTP '+response.status,{cause:{traceReason:'splitFailureHttp',status:response.status}});
    }
    const body=await response.text();
    let trace;
    try { trace=endpoint?parseBusinessIp(body,endpoint.format):parseTrace(body,host); }
    catch(error) { throw Error(error.message,{cause:{traceReason:'splitFailureFormat'}}); }
    return {...trace,timing:resourceTiming(url),elapsed:Math.round(performance.now()-started)};
  } finally {clearTimeout(timer);}
}
