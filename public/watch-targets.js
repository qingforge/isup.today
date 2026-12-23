import {viewHref} from './routes.js';
import {serviceProfiles} from './service-profiles.js';
import {serviceHref,serviceNames} from './service-catalog.js';
import {isAcute,isChronic} from './incident-tiers.js';
import {serviceStateCode} from './status-tone.js';
import {cloudIncidentPattern,cloudProviders,defaultLanguage,localName,siteRegions} from './registry.js';

export const feedTokenLimit=32;
export const feedFilterLimit=3000;
export const watchBadgeStyles=new Set(['flat','rounded','dot']);

export const vendors = Object.fromEntries(cloudProviders.map(provider=>[provider.id,provider.name]));
export const watchRegions = Object.fromEntries(siteRegions.map(region=>[region.id,[region.labelKey,localName(region.names,defaultLanguage)]]));
export const watchAi = serviceNames;
export {serviceHref};
export const watchServices=Object.fromEntries(Object.entries(serviceProfiles).flatMap(([id,{name,provider}])=>provider?[[id,[name,provider]]]:[]));
export const watchTargets = [
  ...Object.entries(vendors).map(([id,name])=>({key:id,id,name,type:'v',href:viewHref('incidents',{vendor:id})})),
  ...Object.entries(watchRegions).map(([id,[label,name]])=>({key:'region:'+id,id,label,name,type:'r',href:viewHref('region/'+id)})),
  ...Object.entries(watchServices).map(([id,[name,ai]])=>({key:'service:'+id,id,name,ai,type:'s',href:viewHref('network/'+id)})),
  ...Object.entries(watchAi).map(([id,name])=>({key:'ai:'+id,id,name,ai:id,type:'a',href:serviceHref(id)})),
];
const incidentPattern=cloudIncidentPattern;

export function targetForKey(key) {
  const target=watchTargets.find(target=>target.key===key);
  if (target || !key.startsWith('event:')) return target;
  const id=key.slice(6);
  const match=id.match(incidentPattern);
  if (match) return {key,id,provider:match[1],type:'i',href:viewHref('incidents',{vendor:match[1],event:id})};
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
    const code=serviceStateCode[state] || 'unavailable';
    // Independent probes failing twice in a row outrank an official page that reports nothing.
    if (target.type==='a' && source.probe?.state==='down' && ['normal','noReports'].includes(code)) return {code:'unreachable'};
    return code==='longRunning' ? {code,count:source.openCount || 1} : {code};
  }
  const sources=target.type==='r'?cloud:cloud.filter(item=>item.id===(target.provider || target.id));
  const fresh=sources.filter(source=>source.availability==='fresh');
  const relevant=fresh.flatMap(source=>source.incidents.filter(event=>eventMatches(target,event)));
  // As on the overview (incident-tiers.js): a long-running incident is reported as one, never as a current outage.
  const active=relevant.filter(event=>isAcute(event)).length;
  if (active) return {code:'active',count:active};
  const longRunning=relevant.filter(event=>isChronic(event)).length;
  if (longRunning) return {code:'longRunning',count:longRunning};
  if (relevant.some(event=>event.active)) return {code:'maintenance'};
  if (target.type==='i' && relevant.length) return {code:'resolved'};
  if (!fresh.length) return {code:sources.some(source=>source.availability==='stale')?'stale':'unavailable'};
  if (target.type==='i') return {code:'unavailable'};
  if (target.type==='r' && (fresh.length!==watchRegionsCoverage || fresh.some(source=>source.incidents.some(event=>event.active && event.unspecified)))) return {code:'incomplete'};
  return {code:'noReports'};
}
const watchRegionsCoverage=Object.keys(vendors).length;
