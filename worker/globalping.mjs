import {httpTarget} from '../public/http-target.js';

const api='https://api.globalping.io/v1/measurements';
const areas={
  world:[{continent:'NA',limit:4},{continent:'SA',limit:2},{continent:'EU',limit:4},
    {continent:'AF',limit:1},{continent:'AS',limit:4},{continent:'OC',limit:1}],
  'north-america':[{continent:'NA',limit:4}],europe:[{continent:'EU',limit:4}],asia:[{continent:'AS',limit:4}],
};
// A single-probe tool can run from any one country: the menu offers a few, and the reachability check asks for the
// country of a probe that got no answer. Globalping answers with no result when it has no probe there.
const country=/^[A-Z]{2}$/;
const kinds=new Set(['gping','gdns','trace','gtrace','mtr','port','http','ghttp','cdn']);
// Web requests from many regions: ghttp times a full GET; cdn only needs the edge's response headers.
const webKinds=new Set(['http','ghttp','cdn']);
const measurementId=/^[a-zA-Z0-9_-]{10,80}$/;

function ipv4Public(ip) {
  const [a,b,c]=ip.split('.').map(Number);
  return a>0 && a<224 && ![10,127].includes(a) &&
    !(a===100 && b>=64 && b<=127) && !(a===169 && b===254) && !(a===172 && b>=16 && b<=31) &&
    !(a===192 && ([0,168].includes(b) || b===88 && c===99)) &&
    !(a===198 && ([18,19].includes(b) || b===51 && c===100)) && !(a===203 && b===0 && c===113);
}
export function measurementTarget(input,domainOnly=false) {
  if (typeof input!=='string') return null;
  const target=input.trim().toLowerCase().replace(/\.$/,'');
  if (!target || target.length>253) return null;
  if (target.includes(':')) {
    const address=target.replace(/^\[([a-f\d:.]+)\]$/,'$1');
    if (domainOnly || !/^[a-f\d:.]+$/.test(address)) return null;
    try {
      const normalized=new URL('http://['+address+']/').hostname.slice(1,-1);
      if (/^[23][0-9a-f]{3}:/.test(normalized) && !/^(2001:db8|2002|3fff):/.test(normalized)) return normalized;
    } catch {}
    return null;
  }
  if (!target.includes('.') || !/^[a-z0-9.-]+$/.test(target)) return null;
  let host;
  try { host=new URL('http://'+target+'/').hostname; } catch { return null; }
  if (/^(\d+\.){3}\d+$/.test(host)) return !domainOnly && host===target && ipv4Public(host)?host:null;
  const labels=host.split('.');
  if (labels.some(label=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
    /\.(?:localhost|local|internal|invalid|test|onion|lan|home|arpa)$/.test(host)) return null;
  return host;
}

const continents=new Set(['AF','AS','EU','NA','OC','SA']);
// "Automatic" single-probe tools use a probe on the visitor's continent rather than a random one anywhere.
export function measurementBody(input,visitorContinent) {
  if (!input || !kinds.has(input.kind)) return null;
  const {kind}=input;
  const url=webKinds.has(kind)?httpTarget(input.target):null;
  if (webKinds.has(kind) && !url) return null;
  const target=measurementTarget(url?.hostname ?? input.target,kind==='gdns');
  if (!target) return null;
  // The port check is single-probe unless asked for an area; then one probe per region, like the global tools.
  const global=['gping','gdns','gtrace','ghttp','cdn'].includes(kind) || (kind==='port' && Object.hasOwn(areas,input.scope || ''));
  const requested=global?areas[input.scope || 'world']:null;
  if (global && !Array.isArray(requested)) return null;
  if (!global && input.scope && !country.test(input.scope)) return null;
  // Traceroute runs as MTR: Globalping's probes cap traceroute at 20 hops and MTR at 30. Three packets a hop keep
  // the three timings traceroute gave.
  const type=webKinds.has(kind)?'http':kind==='gdns'?'dns':['mtr','gtrace','trace'].includes(kind)?'mtr':'ping';
  let options={protocol:'ICMP'};
  if (kind==='gping') options.packets=3;
  if (kind==='mtr') options.packets=10;
  if (kind==='trace') options.packets=3;
  if (kind==='gtrace') options.packets=1;
  if (kind==='gdns') options={query:{type:'A'},protocol:'UDP'};
  if (url) {
    options={protocol:url.protocol==='https:'?'HTTPS':'HTTP',request:{method:kind==='cdn'?'HEAD':'GET',path:url.pathname}};
    if (url.port) options.port=Number(url.port);
    if (url.search) options.request.query=url.search.slice(1);
  }
  if (kind==='port') {
    if (!Number.isInteger(input.port) || input.port<1 || input.port>65535) return null;
    options={protocol:'TCP',packets:3,port:input.port};
  }
  if (target.includes(':')) options.ipVersion=6;
  const body={type,target,measurementOptions:options};
  if (kind==='http' && input.previous) {
    if (typeof input.previous!=='string' || !measurementId.test(input.previous)) return null;
    body.locations=[{magic:input.previous,limit:1}];
  } else if (global) body.locations=kind==='gping'?requested:requested.map(location=>({...location,limit:1}));
  else if (input.scope) body.locations=[{country:input.scope,limit:1}];
  else if (continents.has(visitorContinent)) body.locations=[{continent:visitorContinent,limit:1}];
  else body.limit=1;
  return body;
}

const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const reply=(body,status=200,extra)=>Response.json(body,{status,headers:{...headers,...extra}});
const hiddenHeaders=new Set(['set-cookie','set-cookie2','authorization','proxy-authorization']);
function scrubHttpResult(data) {
  if (data.type!=='http' || !Array.isArray(data.results)) return data;
  return {...data,results:data.results.map(entry=>{
    const {rawHeaders,rawBody,rawOutput,headers:sourceHeaders,...result}=entry.result || {};
    const headers=Object.fromEntries(Object.entries(sourceHeaders || {}).filter(([name])=>!hiddenHeaders.has(name.toLowerCase())));
    const protocol=typeof rawOutput==='string'?rawOutput.match(/^HTTP\/(?:1\.0|1\.1|2(?:\.0)?|3(?:\.0)?)(?=\s)/i)?.[0]:undefined;
    return {...entry,result:{...result,headers,httpVersion:protocol}};
  })};
}
function retrySeconds(response) {
  const retry=response.headers.get('retry-after') || response.headers.get('x-ratelimit-reset');
  if (/^\d+$/.test(retry || '')) {
    const value=Number(retry);
    const seconds=value>1e9?Math.ceil(value-Date.now()/1000):value;
    return Math.min(3600,Math.max(1,seconds));
  }
  const at=Date.parse(retry);
  return Number.isFinite(at)?Math.min(3600,Math.max(1,Math.ceil((at-Date.now())/1000))):60;
}

export async function runGlobalping(request,env,id) {
  const method=id===undefined?'POST':'GET';
  if (request.method!==method) return new Response(null,{status:405,headers:{Allow:method}});
  const key=request.headers.get('cf-connecting-ip') || 'local';
  let body;
  try {
    if (id!==undefined) {
      if (!measurementId.test(id)) return reply({error:'probeJobMissing'},404);
      if (!(await env.PROBE_POLL.limit({key})).success) return reply({error:'probePollingLimit'},429,{'Retry-After':'10'});
    } else {
      if (!(await env.PROBE_CREATE.limit({key})).success) return reply({error:'probeQuota'},429,{'Retry-After':'60'});
      if (request.headers.get('sec-fetch-site')==='cross-site') return reply({error:'probeInvalid'},403);
      if (request.headers.get('content-type')?.split(';')[0]!=='application/json' ||
        Number(request.headers.get('content-length'))>2048) return reply({error:'probeInvalid'},400);
      const reader=request.body?.getReader();
      if (!reader) return reply({error:'probeInvalid'},400);
      const decoder=new TextDecoder();
      let count=0, raw='';
      for (;;) {
        const {done,value}=await reader.read();
        if (done) break;
        count+=value.byteLength;
        if (count>2048) {
          await reader.cancel();
          return reply({error:'probeInvalid'},400);
        }
        raw+=decoder.decode(value,{stream:true});
      }
      // eslint-disable-next-line no-restricted-syntax -- measurements default to a probe on the visitor's continent; this picks where to measure from, not a language or view.
      try { body=measurementBody(JSON.parse(raw+decoder.decode()),request.cf?.continent); } catch {}
      if (!body) return reply({error:'probeInvalid'},400);
    }
    return await globalpingFetch(body,id,request.signal);
  } catch (error) {
    console.warn('Globalping request failed',error.name,error.message);
    return reply({error:'probeUnavailable'},502);
  }
}

export async function globalpingFetch(body,id,signal) {
  const method=id===undefined?'POST':'GET';
  const url=id===undefined?api:api+'/'+id;
  const response=await fetch(url,{
    method,redirect:'manual',signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),
    headers:{Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},
    ...(body?{body:JSON.stringify(body)}:{}),
  });
  if (response.status===429) {
    return reply({error:id===undefined?'probeQuota':'probePollingLimit'},429,{'Retry-After':String(retrySeconds(response))});
  }
  if (response.status===404) return reply({error:id===undefined?'probeNoLocations':'probeJobMissing'},404);
  if (response.status===400 || response.status===422) return reply({error:'probeInvalid'},400);
  if (!response.ok) {
    console.warn('Globalping request failed',response.status);
    return reply({error:'probeUnavailable'},502);
  }
  const data=await response.json();
  if (!measurementId.test(data?.id || '') || (id!==undefined && (data.id!==id ||
    !['in-progress','finished'].includes(data.status) || !Array.isArray(data.results)))) return reply({error:'probeUnavailable'},502);
  return reply(scrubHttpResult(data),response.status);
}
