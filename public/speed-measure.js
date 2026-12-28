import {address} from './ip-address.js';

const origin = 'https://speed.cloudflare.com';
const mib = 1024*1024;
const sizes = {
  download:[mib/4,mib,4*mib,8*mib,32*mib],
  upload:[mib/4,mib,4*mib,12*mib,24*mib],
};
export const phases = ['latency','download','upload'];
const latencyAttempts = 7;
const requestLimit = 12000;
const sampleWindow = 200;
const minBandwidthDuration = 10;
const round = value=>Math.round(value*10)/10;

function requestUrl(path,bytes) {
  const url = new URL(path,origin);
  if (bytes != null) url.searchParams.set('bytes',bytes);
  url.searchParams.set('_',crypto.randomUUID());
  return url.href;
}
function resource(url) {
  return performance.getEntriesByName(url,'resource').at(-1);
}
async function measure(url,signal,options={}) {
  const response = await fetch(url,{
    cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
    signal:AbortSignal.any([signal,AbortSignal.timeout(requestLimit)]),...options,
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw Error('HTTP '+response.status);
  }
  return response;
}
function edge(response) {
  const colo=response.headers.get('cf-meta-colo');
  if (!/^[A-Z]{3}$/.test(colo || '')) return null;
  const city=response.headers.get('cf-meta-city')?.trim();
  return {colo,city:city && city.length<=80 ? city : null};
}
// The address the test's own traffic left from, as the test server saw it (headers it exposes to any origin).
// Kept only in this browser's history, to compare tests through different exits.
export function speedExit(headers) {
  const ip=address(headers.get('cf-meta-ip') || '');
  if (!ip) return null;
  const asn=headers.get('cf-meta-asn');
  const country=headers.get('cf-meta-country');
  return {ip,asn:/^\d{1,10}$/.test(asn || '')?Number(asn):null,country:/^[A-Z]{2}$/.test(country || '')?country:null};
}
function firstByteTime(entry,fallback,response) {
  const firstByte=entry?.finalResponseHeadersStart || entry?.responseStart;
  const elapsed=entry?.requestStart>0 && firstByte>entry.requestStart ? firstByte-entry.requestStart : fallback;
  const server=entry?.serverTiming?.find(timing=>timing.name==='cfSpeedWorker')?.duration ??
    Number(response.headers.get('server-timing')?.match(/(?:^|,)\s*cfSpeedWorker\s*;\s*dur=(\d+(?:\.\d+)?)/)?.[1]);
  return Number.isFinite(server) && server>=0 ? elapsed-server : elapsed;
}
function median(values) {
  const sorted = [...values].sort((a,b)=>a-b);
  const mid = Math.floor(sorted.length/2);
  return sorted.length%2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
}
function bandwidth(bytes,ms) {
  return ms>0 ? round(bytes*8/(ms*1000)) : null;
}
async function latency(signal) {
  const url = requestUrl('/__down',0);
  const start = performance.now();
  const response = await measure(url,signal);
  const fallback = performance.now()-start;
  await response.arrayBuffer();
  const ms=firstByteTime(resource(url),fallback,response);
  return {ms,edge:edge(response),exit:speedExit(response.headers)};
}
async function download(bytes,signal) {
  const url = requestUrl('/__down',bytes);
  const response = await measure(url,signal);
  const start = performance.now();
  const reader = response.body?.getReader();
  if (!reader) throw Error('No response stream');
  let total = 0;
  let chunkBytes = 0;
  let previous = start;
  const samples=[];
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      chunkBytes += value.byteLength;
      if (total>bytes) throw Error('Unexpected response size');
      const now = performance.now();
      if (now-previous>=sampleWindow) {
        samples.push(bandwidth(chunkBytes,now-previous));
        previous=now;
        chunkBytes=0;
      }
    }
    if (total!==bytes) throw Error('Incomplete response');
  } finally {
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
  const entry = resource(url);
  const firstByte=entry?.finalResponseHeadersStart || entry?.responseStart;
  const elapsed = firstByte>0 && entry.responseEnd>firstByte ? entry.responseEnd-firstByte : performance.now()-start;
  const value = elapsed>=minBandwidthDuration ? bandwidth(total,elapsed) : null;
  return {value,elapsed,edge:edge(response),samples:samples.length?samples.map(value=>({value,interval:true})):
    value===null?[]:[{value,interval:false}]};
}
// Upload time is request start -> response headers, like Cloudflare's own speed test library.
// The server-timing value must NOT be subtracted here: on /__up it covers receiving the body, so
// subtracting it removed most of the transfer and reported multi-Gbps uploads.
export function uploadDuration(entry,fallback) {
  const firstByte=entry?.finalResponseHeadersStart || entry?.responseStart;
  return entry?.requestStart>0 && firstByte>entry.requestStart ? firstByte-entry.requestStart : fallback;
}
// Asymmetric links almost always upload slower than they download. A far higher upload usually means
// a proxy or extension acknowledged the body before it reached the test server.
export function implausibleUpload({download,upload}) {
  return download>0 && upload>0 && upload>download*4 && upload>200;
}
async function upload(bytes,signal) {
  const url = requestUrl('/__up');
  const payload = new Uint8Array(bytes);
  const started = performance.now();
  const response = await measure(url,signal,{method:'POST',body:payload});
  const ended = performance.now();
  await response.arrayBuffer();
  const accepted = Number(response.headers.get('cf-meta-upload-bytes'));
  if (accepted!==bytes) throw Error('Upload byte count was not confirmed');
  const elapsed=uploadDuration(resource(url),ended-started);
  return {value:elapsed>=minBandwidthDuration ? bandwidth(accepted,elapsed) : null,elapsed,edge:edge(response)};
}

// Latency under load: while a transfer runs, an empty request every 400 ms. Its rise over idle latency is the time
// spent queued behind the transfer (bufferbloat). A request still in flight when the transfer ends is not counted.
const loadedInterval=400;
const loadedMinimum=3;
function loadedLatency(signal) {
  const values=[];
  let running=true;
  void (async()=>{
    while (running && !signal.aborted) {
      const started=performance.now();
      try {
        const sample=await latency(signal);
        if (running && sample.ms>=0) values.push(sample.ms);
      } catch { /* A probe that fails under load is simply not counted. */ }
      await new Promise(resolve=>setTimeout(resolve,Math.max(0,loadedInterval-(performance.now()-started))));
    }
  })();
  return ()=>{
    running=false;
    return values.length>=loadedMinimum ? round(median(values)) : null;
  };
}

// Each phase sends larger and larger transfers until one lasts a second. The test server refuses some sizes outright
// (downloads of about 12 to 16 MB, while larger ones pass), and a page cannot tell a refusal from a broken connection, so
// a failed size is skipped for the next one; two failures in a row, or a transfer that stalled, end the phase. A phase
// that ends on a failure is listed in `cutShort`: its reading comes from a transfer too short to show a fast link's speed.
export async function runSpeedMeasurement(signal,{onUpdate,onSample}) {
  const result = {download:null,upload:null,latency:null,jitter:null,loadedDownload:null,loadedUpload:null,edge:null,exit:null,cutShort:[]};
  for (const [index,phase] of phases.entries()) {
    signal.throwIfAborted();
    onUpdate({...result,phase,progress:index/3});
    if (phase==='latency') {
      const observations=[];
      let warmedUp=false;
      let consecutiveErrors=0;
      for (let attempt=0;attempt<latencyAttempts;attempt++) {
        try {
          const sample=await latency(signal);
          if (warmedUp && sample.ms>=0) observations.push(sample.ms);
          warmedUp=true;
          consecutiveErrors=0;
          result.edge=sample.edge || result.edge;
          result.exit=sample.exit || result.exit;
        } catch {
          signal.throwIfAborted();
          if (++consecutiveErrors>=2) break;
        }
        if (observations.length) result.latency=round(median(observations));
        if (observations.length>1) {
          const differences=observations.slice(1).map((value,i)=>Math.abs(value-observations[i]));
          result.jitter=round(differences.reduce((sum,value)=>sum+value,0)/differences.length);
        }
        onUpdate({...result,phase,progress:(attempt+1)/latencyAttempts/3});
      }
      continue;
    }
    const stopLoaded=loadedLatency(signal);
    let failures=0;
    for (const [attempt,bytes] of sizes[phase].entries()) {
      try {
        const sample=phase==='download' ? await download(bytes,signal) : await upload(bytes,signal);
        signal.throwIfAborted();
        failures=0;
        if (sample.value!=null) result[phase]=sample.value;
        if (sample.samples?.length) onSample(sample.samples);
        result.edge=sample.edge || result.edge;
        onUpdate({...result,phase,progress:(index+(attempt+1)/sizes[phase].length)/3});
        if (sample.elapsed>=1000) break;
      } catch (error) {
        signal.throwIfAborted();
        failures++;
        if (failures>1 || error?.name==='TimeoutError') break;
      }
    }
    if (failures && result[phase]!=null) result.cutShort=[...result.cutShort,phase];
    result[phase==='download'?'loadedDownload':'loadedUpload']=stopLoaded();
  }
  signal.throwIfAborted();
  result.uploadSuspect=implausibleUpload(result);
  return result;
}

// History grouped by the exit each test left from, in the order the exits were last used: per exit, the number of
// tests and the median download, upload, latency and latency under download. Tests recorded without an exit form
// no group.
export function historyByExit(history) {
  const groups=new Map();
  for (const entry of history) {
    if (!entry?.exit?.ip) continue;
    if (!groups.has(entry.exit.ip)) groups.set(entry.exit.ip,{exit:entry.exit,entries:[]});
    groups.get(entry.exit.ip).entries.push(entry);
  }
  const middle=(entries,field)=>{
    const values=entries.map(entry=>entry[field]).filter(value=>Number.isFinite(value));
    return values.length ? round(median(values)) : null;
  };
  return [...groups.values()].map(({exit,entries})=>({exit,count:entries.length,
    download:middle(entries,'download'),upload:middle(entries,'upload'),latency:middle(entries,'latency'),
    loadedDownload:middle(entries,'loadedDownload')}));
}
