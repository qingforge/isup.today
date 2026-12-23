// IP-network RDAP, shared by the geofeed lookup and the IP database's live layer.
//
// The IANA bootstrap files say which registry serves an address. We only follow https links on the five RIR RDAP
// hosts, and walk to covering networks through the registry's own "rdap-up" / "up" links.
import {address,ipBits} from '../public/ip-address.js';

export const registryHosts=new Set(['rdap.arin.net','rdap.db.ripe.net','rdap.apnic.net','rdap.lacnic.net','rdap.afrinic.net']);
const bootstrapUrls={4:'https://data.iana.org/rdap/ipv4.json',6:'https://data.iana.org/rdap/ipv6.json'};

export function cidrRange(cidr) {
  const [raw,length]=String(cidr).trim().split('/');
  const ip=address(raw);
  if (!ip) return null;
  const v6=ip.includes(':');
  const width=v6?128:32;
  const bits=length===undefined?width:Number(length);
  if (!Number.isInteger(bits) || bits<0 || bits>width || (length!==undefined && !/^\d{1,3}$/.test(length))) return null;
  const shift=BigInt(width-bits);
  const start=ipBits(ip)>>shift<<shift;
  return {v6,bits,start,end:start+(1n<<shift)-1n};
}

// Registry objects describe their extent as start/end addresses (and sometimes cidr0 blocks).
export function recordRange(record) {
  const start=address(record?.startAddress), end=address(record?.endAddress);
  if (!start || !end || start.includes(':')!==end.includes(':')) return null;
  return {v6:start.includes(':'),start:ipBits(start),end:ipBits(end)};
}

export function upLink(record) {
  const links=Array.isArray(record?.links)?record.links:[];
  // Prefer the plain parent link over "active"-filtered or top-level variants.
  const exact=links.find(link=>String(link?.rel || '').trim()==='rdap-up') ||
    links.find(link=>String(link?.rel || '').trim()==='up');
  return exact?.href || null;
}

// Registries occasionally fail transiently between Cloudflare and their origin (for example HTTP 525, a failed
// TLS handshake, seen from rdap.arin.net). One quick retry without edge caching recovers those.
//
// `shared` answers may stay in the edge cache for an hour. A URL that names the address someone asked about is never
// shared: the site says looked-up addresses are not cached, and the cache is keyed by URL. Errors carry the host, not
// the URL, for the same reason: what they carry ends up in logs.
export async function fetchRdapJson(url,signal,{shared=true}={}) {
  const accept={Accept:'application/rdap+json, application/json'};
  let response=await fetch(url,{headers:accept,signal,...(shared?{cf:{cacheEverything:true,cacheTtlByStatus:{'200-299':3600,'400-599':0}}}:{})});
  if (response.status>=500) {
    await response.body?.cancel();
    await new Promise(resolve=>setTimeout(resolve,400));
    response=await fetch(url,{headers:accept,signal});
  }
  if (!response.ok) throw Object.assign(Error('HTTP '+response.status),{status:response.status,host:new URL(url).hostname});
  return response.json();
}
// What a log line may say about a failed lookup. Messages of network errors can quote the URL, and with it the address.
export const failureReason=error=>(error?.status?'HTTP '+error.status:error?.name || 'Error')+(error?.host?' from '+error.host:'');

// The registry's RDAP base URL for an address, from the IANA bootstrap (longest matching prefix, https only).
export async function rdapBaseFor(ip,signal) {
  const v6=ip.includes(':');
  const bootstrap=await fetchRdapJson(bootstrapUrls[v6?6:4],signal);
  const value=ipBits(ip);
  let best=null;
  for (const [prefixes,urls] of bootstrap.services || []) {
    for (const prefix of prefixes) {
      const range=cidrRange(prefix);
      if (range && range.v6===v6 && value>=range.start && value<=range.end && (!best || range.bits>best.bits)) {
        const base=(urls || []).find(url=>url.startsWith('https://'));
        if (base) best={bits:range.bits,base:base.endsWith('/')?base:base+'/'};
      }
    }
  }
  return best?.base || null;
}

// Yields {url, record} for the network holding the address, then each covering network, up to maxHops parents.
// The address's own record is required (its failure throws); a covering network that cannot be read ends the walk.
export async function* walkUp(ip,signal,{maxHops=3}={}) {
  const base=await rdapBaseFor(ip,signal);
  if (!base) return;
  let url=new URL('ip/'+encodeURIComponent(ip),base).href;
  for (let hop=0;hop<=maxHops && url;hop++) {
    if (!registryHosts.has(new URL(url).hostname)) return;
    let record;
    try {
      record=await fetchRdapJson(url,signal,{shared:hop>0});
    } catch (error) {
      if (hop===0) throw error;
      return;
    }
    yield {url,record};
    url=upLink(record);
  }
}

// The fields the IP pages show, from one RDAP network object.
export function summarizeNetwork(record,url) {
  const range=recordRange(record);
  const text=(value,max=140)=>typeof value==='string' && value ? value.slice(0,max) : null;
  const registrant=(Array.isArray(record?.entities)?record.entities:[]).find(entity=>entity?.roles?.includes('registrant'));
  const vcard=Array.isArray(registrant?.vcardArray?.[1])?registrant.vcardArray[1]:[];
  const name=vcard.find(item=>item?.[0]==='fn' && typeof item[3]==='string')?.[3];
  return {
    handle:text(record?.handle,80),name:text(record?.name,80),type:text(record?.type,60),
    country:/^[A-Z]{2}$/.test(record?.country || '')?record.country:null,
    registrant:text(name),range:range?`${record.startAddress} - ${record.endAddress}`:null,
    source:url?new URL(url).hostname:null,
  };
}
