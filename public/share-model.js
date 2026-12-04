import {httpTarget} from './http-target.js';
import {serviceProfiles} from './service-profiles.js';
import {maxPortsPerScan} from './port-groups.js';

export const serviceNames=Object.fromEntries(Object.entries(serviceProfiles).map(([id,profile])=>[id,profile.name]));
export const sharedTools=new Set(['ip','dns','gdns','whois','bgp','asn','gping','trace','mtr','gtrace','port','scan','http','ghttp','cdn']);
export const shareId=/^[a-f0-9]{32}$/;
const ipv4=/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/;
const v4Mask=/^(\d{1,3})\.(\d{1,3})\.x\.x$/;
const v6Mask=/^[\da-f]{1,4}:[\da-f]{1,4}:…$/i;
const domain=/^(?=.{1,253}$)(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const asn=/^AS[1-9]\d{0,9}$/i;
const dnsTypes=new Set(['A','AAAA','NS','CNAME','MX','TXT','SOA','CAA','SRV','PTR']);
const dnsCodes=new Set(['NOERROR','FORMERR','SERVFAIL','NXDOMAIN','NOTIMP','REFUSED']);

function normalizedIp(input) {
  if (typeof input!=='string') return null;
  if (ipv4.test(input) && input.split('.').every(part=>Number(part)<=255)) return input;
  if (!input.includes(':') || !/^[0-9a-f:.]+$/i.test(input)) return null;
  try { return new URL('http://['+input+']/').hostname.slice(1,-1); } catch { return null; }
}
function reducedIp(value,masked) {
  if (typeof value!=='string') return null;
  const masked4=value.match(v4Mask);
  if (masked && masked4 && masked4.slice(1).every(part=>Number(part)<=255)) return value;
  if (masked && v6Mask.test(value)) return value;
  const ip=normalizedIp(value);
  if (!ip || !masked) return ip;
  if (!ip.includes(':')) return ip.split('.').slice(0,2).join('.')+'.x.x';
  const parts=ip.split(':');
  return (parts[0]||'0')+':'+(parts[1]||'0')+':…';
}
function count(number,max=4096) {return Number.isInteger(number) && number>=0 && number<=max?number:null;}
function compact(object) {return Object.fromEntries(Object.entries(object).filter(([,value])=>value!==null && value!==undefined)); }
function reverseIp(host) {
  if (host.endsWith('.in-addr.arpa')) return host.slice(0,-13).split('.').reverse().join('.');
  if (host.endsWith('.ip6.arpa')) {
    const digits=host.slice(0,-9).split('.');
    if (digits.length===32 && digits.every(value=>/^[0-9a-f]$/i.test(value))) {
      return digits.reverse().join('').match(/.{4}/g).join(':');
    }
  }
  return null;
}
function addressEncodedInHost(host) {
  const name=host.toLowerCase().replace(/\.$/,'');
  if (/\.(?:nip|sslip)\.io$/.test(name)) return true;
  for (const [,candidate] of name.matchAll(/(?:^|[.-])(?=(\d{1,3}(?:[.-]\d{1,3}){3})(?:[.-]|$))/g)) {
    if (normalizedIp(candidate.replaceAll('-','.'))) return true;
  }
  return false;
}
function prepareTarget(input,masked) {
  if (masked && input.targetRedacted===true && input.target==='') return {target:'',targetRedacted:true};
  const target=input.target;
  if (['http','ghttp','cdn'].includes(input.tool)) {
    const maskedAddress=masked && (v4Mask.test(target) || v6Mask.test(target)) && reducedIp(target,true);
    if (maskedAddress) return {target:maskedAddress};
    const url=httpTarget(target);
    if (!url) return null;
    const host=url.hostname.replace(/^\[|\]$/g,'').replace(/\.$/,'');
    const ip=reducedIp(masked?reverseIp(host.toLowerCase()) || host:host,masked);
    if (!ip && !domain.test(host)) return null;
    if (masked && !ip && addressEncodedInHost(host)) return {target:'',targetRedacted:true};
    return {target:ip && masked?ip:url.origin};
  }
  const [host,prefix,...extra]=target.split('/');
  if (extra.length) return null;
  const ip=reducedIp(masked?reverseIp(host.toLowerCase().replace(/\.$/,'')) || host:host,masked);
  if (prefix!==undefined && (!ip || !/^\d{1,3}$/.test(prefix) || Number(prefix)>(host.includes(':')?128:32))) return null;
  if (!ip && !domain.test(host) && !(['bgp','asn'].includes(input.tool) && asn.test(host))) return null;
  if (masked && !ip && addressEncodedInHost(host)) return {target:'',targetRedacted:true};
  return {target:ip?ip+(prefix===undefined?'':'/'+prefix):asn.test(host)?host.toUpperCase():host.toLowerCase()};
}

export function prepareShare(input) {
  if (!input || typeof input !== 'object') return null;
  const masked=input.masked!==false;
  if (input.kind==='egress' && Object.hasOwn(serviceNames,input.service)) {
    const exits=Array.isArray(input.exits)?input.exits.slice(0,48).flatMap(item=>{
      const ip=reducedIp(item?.ip,masked);
      if (!ip) return [];
      return [compact({ip,hosts:count(item.hosts,48),asn:typeof item.asn==='string'&&asn.test(item.asn)?item.asn.toUpperCase():null,
        country:typeof item.country==='string'&&/^[A-Z]{2}$/.test(item.country)?item.country:null})];
    }):[];
    const checked=count(input.checked,48),total=count(input.total,48);
    if (!exits.length || !checked || total===null || checked>total || exits.length>checked) return null;
    return {kind:'egress',service:input.service,masked,checked,total,exits,score:exits.length>1?0:count(input.score,100)};
  }
  if (input.kind!=='tool' || !sharedTools.has(input.tool) || typeof input.target!=='string' || input.target.length>1024) return null;
  const destination=prepareTarget(input,masked);
  if (!destination) return null;
  const originAsn=typeof input.metrics?.originAsn==='string'
    ? input.metrics.originAsn.split(',').map(part=>part.trim().toUpperCase()).filter(part=>asn.test(part)).slice(0,4).join(', ') || null
    : null;
  const metrics=compact({
    samples:count(input.metrics?.samples,64), replies:count(input.metrics?.replies,64),
    elapsed:count(input.metrics?.elapsed,180000), status:count(input.metrics?.status,599),
    hops:count(input.metrics?.hops,64), port:count(input.metrics?.port,65535),
    originAsn, origins:originAsn?null:count(input.metrics?.origins,64), registered:typeof input.metrics?.registered==='boolean'?input.metrics.registered:null,
    ...(input.tool==='scan'?{timeouts:count(input.metrics?.timeouts,maxPortsPerScan),
      refused:count(input.metrics?.refused,maxPortsPerScan),unconfirmed:count(input.metrics?.unconfirmed,maxPortsPerScan)}:{}),
  });
  if (input.tool==='scan' && (!metrics.samples || metrics.samples>maxPortsPerScan ||
      metrics.replies+metrics.timeouts+metrics.refused+metrics.unconfirmed!==metrics.samples)) return null;
  const dns=Array.isArray(input.dns)?input.dns.slice(0,10).flatMap(item=>dnsTypes.has(item?.type)?[{
    type:item.type,count:count(item.count),status:dnsCodes.has(item.status)?item.status:null,
  }]:[]):[];
  return {kind:'tool',tool:input.tool,...destination,masked,metrics,dns};
}
