// What this browser has measured since the page opened, shared by the check and "My network" views. It stays in the
// page; only the exit history (egress-assessment.js) is kept, in this browser.
import {t} from './shell.js';
import {catalog} from './catalog.js';
import {rememberEgress} from './egress-assessment.js';
import {serviceProfiles as profiles} from './service-profiles.js';

export const core = profiles.claude.core;
export const hosts = [...catalog.hosts].sort((a,b) => {
  const rank = h => core.includes(h.host) ? core.indexOf(h.host) : 3;
  return rank(a)-rank(b);
}).map(host => ({...host, profile:'claude', scope:'global'}));
for (const [key, service] of Object.entries(profiles)) {
  if (key === 'claude') continue;
  const endpoints=service.endpoints || service.core.map(host=>({host,scope:'global'}));
  hosts.push(...endpoints.map(endpoint=>({...endpoint,service:service.name,profile:key})));
}
export const hostProfile = new Map(hosts.map(host=>[host.host,host.profile]));
export const echoFor = host => profiles[hostProfile.get(host)]?.echo;
export const states = new Map();
export const baseline = new Map();
export const baselineKeys = new Set(['IPv4','IPv6']);
export const traceSource = source => t(source === 'manual' ? 'manualEcho' : 'directEcho');

export function hostDependency(host) {
  return host.service==='search'?t('splitSearch'):host.service;
}
const exitColors = ['var(--exit-blue)','var(--exit-orange)','var(--exit-green)','var(--exit-purple)'];
const colorByIp = new Map();
export function exitColor(ip) {
  if (!colorByIp.has(ip)) colorByIp.set(ip,exitColors[colorByIp.size % exitColors.length]);
  return colorByIp.get(ip);
}
export function drawRing(ring,groups,total,label) {
  let position = 0;
  const stops = [...groups].map(([ip,matches])=>{
    const start = position;
    position += matches.length / total * 100;
    return exitColor(ip) + ' ' + start + '% ' + position + '%';
  });
  if (position < 100) stops.push('var(--soft) '+position+'% 100%');
  ring.style.background = stops.length > 1 ? 'conic-gradient('+stops.join(',')+')' : stops[0].split(' ')[0];
  ring.textContent = label;
}
export function observedGroups() {
  const groups = new Map();
  for (const [host,result] of states) {
    if (!result.ip || result.busy) continue;
    if (!groups.has(result.ip)) groups.set(result.ip,[]);
    groups.get(result.ip).push([host,result]);
  }
  return groups;
}

export function save(host, fields, source) {
  rememberEgress(host,fields.ip,source);
  states.set(host,{...fields,source,time:Date.now()});
}
export function formatConnectionMs(value) {
  return Number.isFinite(value) ? new Intl.NumberFormat(document.documentElement.lang).format(value)+' ms' : t('scoreUnknown');
}
export const probeStatuses=new Map();

// The self-checks' findings; undefined until a check has run.
export const observed = {rtc:undefined,resolvers:undefined,dns:undefined,relay:undefined};
// A batch of checks in progress, and what the host and directory list shows.
export const batchRun = {batch:false,stopRequested:false,progress:undefined};
export const hostList = {tab:'hosts',page:1};
export const isBusy = () => batchRun.batch || [...states.values()].some(record=>record.busy);
