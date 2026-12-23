// The "can't reach it" panel on /check/<service>: four sources the page already has, side by side, each with where and
// when it was observed. It never combines them into a verdict, because they look from different places at different
// times. Pure functions only, so the rows are unit-tested without a DOM (test/unit/service-diagnosis.test.mjs).
import {reachRegions,reachTargets,serviceCatalog} from './service-catalog.js';

// A host across all regions: which regions it is unreachable from, partly reachable from, or refused in (all HTTP 403).
export function reachOverview(entry) {
  const measured = reachRegions.filter(region=>entry?.regions?.[region]?.total);
  const of = state=>measured.filter(region=>entry.regions[region].state===state);
  const blocked = measured.length ? of('blocked') : [];
  const partial = measured.length ? of('partial') : [];
  const forbidden = measured.filter(region=>entry.regions[region].forbidden);
  const state = !entry ? 'waiting' : measured.some(region=>entry.regions[region].state==='stale') ? 'stale' : !measured.length ? 'unknown' :
    blocked.length===measured.length ? 'blocked' : blocked.length || partial.length ? 'mixed' :
      // Every probe got an answer, but somewhere each answer was HTTP 403: that is not "reachable everywhere".
      forbidden.length ? 'refused' : 'reachable';
  return {state,measured,blocked,partial,forbidden};
}

const hostOf = url=>{ try { return new URL(url).hostname; } catch { return ''; } };

// Reach targets for a service page: the provider's own targets, plus any target whose host is one of the service's
// core hosts.
export function diagnosisTargets(profile) {
  return Object.entries(reachTargets).filter(([,target])=>target.service===profile.provider || profile.core?.includes(target.host))
    .map(([key,target])=>({key,host:target.host}));
}

// What this browser saw for the service's hosts (check-state.js `states`, one record per host).
function browserSummary(records) {
  const checked = records.filter(record=>record && !record.busy && (record.ip || record.message));
  const answered = checked.filter(record=>record.ip).length;
  const timedOut = checked.filter(record=>!record.ip && record.message==='checkRequestTimeout').length;
  const manual = checked.filter(record=>!record.ip && record.manual).length;
  const unreadable = checked.length-answered-timedOut-manual;
  const running = records.some(record=>record?.busy);
  const times = checked.map(record=>record.time).filter(Number.isFinite);
  const state = running ? 'running' : !checked.length ? 'none' : answered===checked.length ? 'reached' :
    answered ? 'partial' : manual===checked.length ? 'manual' : 'failed';
  return {state,total:records.length,answered,timedOut,unreadable,manual,unchecked:records.length-checked.length,
    time:times.length ? Math.max(...times) : null};
}

// Four rows, always in this order. `state: 'none'` means the page has no data for that row.
//   official: the provider's own status page (source and its scoped status from ai-status.js)
//   edge:     the site's independent probes from up to three Cloudflare data centres (source.probe)
//   reach:    Globalping probes in up to seven regions (/api/ai-status `reach`)
//   browser:  this browser's own requests to the service's hosts
export function diagnosisRows({profile,source,status,reach,browser=[]}) {
  const statusHost = hostOf(source?.url);
  const official = !source || source.availability==='unavailable' ?
    {id:'official',state:'none',host:statusHost} :
    {id:'official',state:'reported',status,host:statusHost,time:source.fetchedAt || null,stale:source.availability==='stale'};

  const probe = source?.probe;
  const edge = probe ?
    {id:'edge',state:probe.state,probe,host:hostOf(serviceCatalog[profile.provider]?.probe),places:probe.places || [],time:probe.checkedAt || null} :
    {id:'edge',state:'none',places:[],host:hostOf(serviceCatalog[profile.provider]?.probe)};

  const targets = diagnosisTargets(profile).map(({key,host})=>{
    const entry = reach?.get(key);
    const overview = reachOverview(entry);
    const cn = entry?.regions?.cn?.total ? {reachable:entry.regions.cn.reachable,total:entry.regions.cn.total} : null;
    return {host,overview,cn,time:entry?.checkedAt || null,measured:Boolean(entry && overview.measured.length)};
  });
  const reachRow = targets.some(target=>target.measured) ?
    {id:'reach',state:'measured',targets:targets.filter(target=>target.measured)} :
    {id:'reach',state:'none',targets:[],tracked:targets.length>0};

  const summary = browserSummary(browser);
  return [official,edge,reachRow,{id:'browser',...summary}];
}
