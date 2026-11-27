// Incremental crawler for the geofeeds referenced in whois (pipeline `ipdb discover` writes geofeeds.json).
//
//   node pipeline/geofeed-crawl.mjs SRC_DIR CACHE_DIR
//
// CACHE_DIR keeps feed copies and state between runs (actions/cache). Each run fetches feeds that are due,
// with conditional requests, and writes SRC_DIR/geofeed-index.json: {url: absolute file path} for every feed
// with a usable copy (fetched within 30 days). Downloads are data only and never executed.
//
// Safety: https on port 443 only, no credentials in URLs, every resolved address must be public (checked at
// connect time, so DNS rebinding cannot reach internal hosts), at most 3 redirects each re-checked, 24 MB per
// feed, 30 s per feed, 2 requests per host and 32 overall, and a total time budget.
import {createHash} from 'node:crypto';
import {lookup} from 'node:dns';
import {existsSync,mkdirSync,readFileSync,renameSync,rmSync,writeFileSync,createWriteStream} from 'node:fs';
import https from 'node:https';
import {join} from 'node:path';
import {publicAddress,address} from '../public/ip-address.js';

const [src,cacheDir]=process.argv.slice(2);
if (!src || !cacheDir) throw Error('usage: geofeed-crawl.mjs SRC_DIR CACHE_DIR');
const MAX_BYTES=24*1024*1024, PER_FEED_MS=30000, GLOBAL=32, PER_HOST=2, KEEP_DAYS=30, DAY=86400000;
const budgetMs=Number(process.env.CRAWL_MINUTES || 20)*60000;
const started=Date.now();
const feedsDir=join(cacheDir,'feeds');
mkdirSync(feedsDir,{recursive:true});
const statePath=join(cacheDir,'state.json');
const state=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{};
const feeds=JSON.parse(readFileSync(join(src,'geofeeds.json'),'utf8')).map(f=>f.url);

export function safeUrl(text) {
  let url;
  try { url=new URL(text); } catch { return null; }
  if (url.protocol!=='https:' || url.username || url.password || (url.port && url.port!=='443') || text.length>512) return null;
  const host=url.hostname.replace(/^\[|\]$/g,'');
  const literal=address(host);
  if (literal ? !publicAddress(literal) : !host.includes('.') || /(^|\.)(localhost|local|internal|lan|home\.arpa)$/i.test(host)) return null;
  return url;
}
// DNS lookup that refuses non-public answers; used for the actual connection.
function publicLookup(hostname,options,callback) {
  lookup(hostname,{...options,all:true},(error,addresses)=>{
    if (error) return callback(error);
    const list=addresses.filter(a=>publicAddress(address(a.address) || ''));
    if (!list.length || list.length!==addresses.length) return callback(Object.assign(Error('non-public address for '+hostname),{code:'EPRIVATE'}));
    if (options.all) return callback(null,list);
    callback(null,list[0].address,list[0].family);
  });
}

function get(url,headers,file,redirects=0) {
  return new Promise((resolve,reject)=>{
    const request=https.get(url,{headers,lookup:publicLookup,timeout:PER_FEED_MS,maxHeaderSize:16384},response=>{
      const {statusCode:status}=response;
      if ([301,302,303,307,308].includes(status) && response.headers.location) {
        response.resume();
        const next=safeUrl(new URL(response.headers.location,url).href);
        if (!next || redirects>=3) return reject(Error('unsafe or too many redirects'));
        return resolve(get(next,headers,file,redirects+1));
      }
      if (status===304) { response.resume(); return resolve({status}); }
      if (status!==200) { response.resume(); return reject(Error('HTTP '+status)); }
      if (Number(response.headers['content-length'])>MAX_BYTES) { response.resume(); return reject(Error('too large')); }
      const tmp=file+'.part';
      const out=createWriteStream(tmp);
      const hash=createHash('sha256');
      let bytes=0;
      response.on('data',chunk=>{
        bytes+=chunk.length;
        if (bytes>MAX_BYTES) { request.destroy(Error('too large')); return; }
        hash.update(chunk);
      });
      response.pipe(out);
      out.on('finish',()=>{
        if (bytes>MAX_BYTES) { rmSync(tmp,{force:true}); return reject(Error('too large')); }
        renameSync(tmp,file);
        resolve({status,bytes,sha256:hash.digest('hex'),etag:response.headers.etag,lastModified:response.headers['last-modified']});
      });
      response.on('error',error=>{ out.destroy(); rmSync(tmp,{force:true}); reject(error); });
    });
    request.on('timeout',()=>request.destroy(Error('timeout')));
    request.on('error',reject);
    setTimeout(()=>request.destroy(Error('timeout')),PER_FEED_MS).unref();
  });
}

const fileFor=url=>join(feedsDir,createHash('sha1').update(url).digest('hex')+'.csv');
const due=feeds.filter(url=>{
  const s=state[url];
  return !s || !existsSync(fileFor(url)) || (s.nextAttempt || 0)<=Date.now() && Date.now()-(s.lastOk || 0)>20*3600000;
});
const perHost=new Map();
const counts={fetched:0,notModified:0,failed:0,skippedBudget:0,unsafe:0};
let index=0;
async function worker() {
  while (index<due.length) {
    const url=due[index++];
    if (Date.now()-started>budgetMs) { counts.skippedBudget++; continue; }
    const parsed=safeUrl(url);
    if (!parsed) { counts.unsafe++; continue; }
    const host=parsed.hostname;
    while ((perHost.get(host) || 0)>=PER_HOST) await new Promise(r=>setTimeout(r,50));
    perHost.set(host,(perHost.get(host) || 0)+1);
    const s=state[url] || {};
    const file=fileFor(url);
    const headers={'User-Agent':'isup.today geofeed reader (+https://isup.today/about)',Accept:'text/csv, text/plain'};
    if (existsSync(file) && s.etag) headers['If-None-Match']=s.etag;
    if (existsSync(file) && s.lastModified) headers['If-Modified-Since']=s.lastModified;
    try {
      const result=await get(parsed,headers,file);
      if (result.status===304) counts.notModified++; else counts.fetched++;
      state[url]={...s,...(result.status===200?{etag:result.etag,lastModified:result.lastModified,sha256:result.sha256,bytes:result.bytes}:{}),
        lastOk:Date.now(),failures:0,nextAttempt:0};
    } catch (error) {
      counts.failed++;
      const failures=(s.failures || 0)+1;
      state[url]={...s,failures,lastError:String(error.message).slice(0,120),nextAttempt:Date.now()+Math.min(2**(failures-1),30)*DAY};
    } finally {
      perHost.set(host,perHost.get(host)-1);
    }
  }
}
await Promise.all(Array.from({length:GLOBAL},worker));

const result={};
for (const url of feeds) {
  const s=state[url];
  const file=fileFor(url);
  if (s?.lastOk && Date.now()-s.lastOk<KEEP_DAYS*DAY && existsSync(file)) result[url]=file;
  else if (existsSync(file) && (!s?.lastOk || Date.now()-s.lastOk>=KEEP_DAYS*DAY)) rmSync(file,{force:true});
}
// Forget feeds no longer referenced in whois.
for (const url of Object.keys(state)) if (!feeds.includes(url)) { rmSync(fileFor(url),{force:true}); delete state[url]; }
writeFileSync(statePath,JSON.stringify(state));
writeFileSync(join(src,'geofeed-index.json'),JSON.stringify(result));
console.log(`geofeeds: ${feeds.length} known, ${due.length} due, ${JSON.stringify(counts)}, ${Object.keys(result).length} usable, ${Math.round((Date.now()-started)/1000)}s`);
