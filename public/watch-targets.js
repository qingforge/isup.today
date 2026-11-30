import {serviceProfiles} from './service-profiles.js';
import {serviceHref,serviceNames} from './service-catalog.js';

export const feedTokenLimit=32;
export const feedFilterLimit=3000;
export const watchBadgeStyles=new Set(['flat','rounded','dot']);

export const vendors = {
  aws:'AWS',azure:'Microsoft Azure',gcp:'Google Cloud',cloudflare:'Cloudflare',alibaba:'Alibaba Cloud',tencent:'Tencent Cloud',
};
export const watchRegions = {
  na:['northAmerica','North America','北美'],sa:['southAmerica','South America','南美'],
  eu:['europe','Europe','欧洲'],mea:['mea','Middle East & Africa','中东及非洲'],
  asia:['asia','Asia','亚洲'],oc:['oceania','Oceania','大洋洲'],
};
export const watchAi = serviceNames;
export {serviceHref};
export const watchServices=Object.fromEntries(Object.entries(serviceProfiles).flatMap(([id,{name,provider}])=>provider?[[id,[name,provider]]]:[]));
export const watchTargets = [
  ...Object.entries(vendors).map(([id,name])=>({key:id,id,name,type:'v',href:'#incidents?vendor='+id})),
  ...Object.entries(watchRegions).map(([id,[label,name]])=>({key:'region:'+id,id,label,name,type:'r',href:'#region/'+id})),
  ...Object.entries(watchServices).map(([id,[name,ai]])=>({key:'service:'+id,id,name,ai,type:'s',href:'#network/'+id})),
  ...Object.entries(watchAi).map(([id,name])=>({key:'ai:'+id,id,name,ai:id,type:'a',href:serviceHref(id)})),
];
const incidentPattern=/^(aws|azure|gcp|cloudflare|alibaba|tencent):[^\u0000-\u001f\u007f\ud800-\udfff]{1,450}$/u;

export function targetForKey(key) {
  const target=watchTargets.find(target=>target.key===key);
  if (target || !key.startsWith('event:')) return target;
  const id=key.slice(6);
  const match=id.match(incidentPattern);
  if (match) return {key,id,provider:match[1],type:'i',href:'#incidents?vendor='+match[1]+'&event='+encodeURIComponent(id)};
}

export function targetForToken(token) {
  const type=token.slice(0,2);
  const prefixes={'v-':'','r-':'region:','s-':'service:','a-':'ai:','i-':'event:'};
  if (Object.hasOwn(prefixes,type)) {
    const target=targetForKey(prefixes[type]+token.slice(2));
    if (target?.type===type[0]) return target;
  }
}

export function eventMatches(target,event) {
  if (target.type==='v') return target.id===event.provider;
  if (target.type==='r') return event.global || event.regions?.includes(target.id);
  return target.type==='i' && target.id===event.id;
}

export function watchState(target,cloud=[],ai=[]) {
  if (target.ai) {
    const source=ai.find(item=>item.id===target.ai);
    if (source?.availability!=='fresh') return {code:source?.availability==='stale'?'stale':'unavailable'};
    const component=target.type==='s' && serviceProfiles[target.id]?.component;
    const state=component ? source.components?.find(item=>item.name===component)?.status : source.state;
    const code=({none:'normal',operational:'normal',noReports:'noReports',minor:'minor',degraded_performance:'minor',
      major:'major',partial_outage:'major',critical:'critical',major_outage:'critical',reported:'reported',
      maintenance:'maintenance',under_maintenance:'maintenance'})[state] || 'unavailable';
    // Independent probes failing twice in a row outrank an official page that reports nothing.
    if (target.type==='a' && source.probe?.state==='down' && ['normal','noReports'].includes(code)) return {code:'unreachable'};
    return {code};
  }
  const sources=target.type==='r'?cloud:cloud.filter(item=>item.id===(target.provider || target.id));
  const fresh=sources.filter(source=>source.availability==='fresh');
  const relevant=fresh.flatMap(source=>source.incidents.filter(event=>eventMatches(target,event)));
  const active=relevant.filter(event=>event.active && event.kind==='incident').length;
  if (active) return {code:'active',count:active};
  if (relevant.some(event=>event.active)) return {code:'maintenance'};
  if (target.type==='i' && relevant.length) return {code:'resolved'};
  if (!fresh.length) return {code:sources.some(source=>source.availability==='stale')?'stale':'unavailable'};
  if (target.type==='i') return {code:'unavailable'};
  if (target.type==='r' && (fresh.length!==watchRegionsCoverage || fresh.some(source=>source.incidents.some(event=>event.active && event.unspecified)))) return {code:'incomplete'};
  return {code:'noReports'};
}
const watchRegionsCoverage=Object.keys(vendors).length;
