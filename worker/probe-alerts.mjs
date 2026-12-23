// Alert events from independent measurements, for the existing alert pipeline (alert-events.mjs): each becomes an
// incident on the service it concerns ("ai:<id>" watch key), so whoever follows that service is told.
//
// - Service probes: two bad runs in a row are an outage (service-probes.mjs); it resolves at the next good run.
// - Regional reachability: a run of at least two consecutive measurements in which none of a region's probes reached
//   the host is an outage in that region; partial reachability is too common to alert on.
// An event keeps the same id, title and times from start to end, however long it lasts, so a repeated check does not
// look like an update. Only the latest episode of each target is reported.
import {reachRegions,reachTargets,serviceCatalog,serviceHref} from '../public/service-catalog.js';
import {fromRegion,message} from './messages.mjs';

const parse = value=>{
  try { return JSON.parse(value) || []; } catch { return []; }
};
const iso = seconds=>new Date(seconds * 1000).toISOString();

// The last run of at least `minimum` consecutive bad entries: its first and last index, and whether it is still on.
export function lastEpisode(entries,bad,minimum=2) {
  let end = entries.length - 1;
  while (end >= 0) {
    while (end >= 0 && !bad(entries[end])) end--;
    let start = end;
    while (start > 0 && bad(entries[start - 1])) start--;
    if (end >= 0 && end - start + 1 >= minimum) return {start,end,active:end === entries.length - 1};
    end = start - 1;
  }
  return null;
}

// `targets` is the stored probe state (service-probes.mjs): an outage under way, or else the last one that ended.
export function probeAlertSource(targets) {
  const incidents = [];
  for (const [id,entry] of Object.entries(targets)) {
    const service = serviceCatalog[id];
    const active = Boolean(entry.ok && entry.fails >= 2);
    const episode = active ? {since:entry.since} : entry.ended;
    if (!service || !episode) continue;
    const started = new Date(episode.since).toISOString();
    incidents.push({
      id:'probe:' + id + ':' + Math.round(episode.since / 1000),ai:id,kind:'incident',active,
      ...localized('alertProbeUnreachable',{service:service.name}),
      startedAt:started,updatedAt:started,...(active ? {} : {endedAt:new Date(episode.until).toISOString()}),
      summary:'',services:[],regions:[],locations:[],
      // Site-relative: alert-delivery.mjs and public-status.mjs resolve it against the deployment's origin.
      url:serviceHref(id),
    });
  }
  return {availability:'fresh',incidents};
}

const regionBlocked = ([,reachable,total])=>total > 0 && reachable === 0;
// An alert's title: English for the event itself (feeds, revision hashes), and the key and values that
// worker/alert-delivery.mjs renders in each subscriber's language.
function localized(key,values) {
  const english = {...values};
  if (values.region) english.where = fromRegion('en',values.region);
  return {title:message('en',key,english),message:{key,values}};
}

export function regionAlertSource(rows) {
  const incidents = [];
  for (const row of rows) {
    const target = reachTargets[row.id];
    if (!target) continue;
    const stored = parse(row.history);
    const history = stored && !Array.isArray(stored) ? stored : {};
    const name = serviceCatalog[target.service].name;
    for (const region of reachRegions) {
      const runs = Array.isArray(history[region]) ? history[region] : [];
      const episode = lastEpisode(runs,regionBlocked);
      if (!episode) continue;
      const started = iso(runs[episode.start][0]);
      incidents.push({
        id:'reach:' + row.id + ':' + region + ':' + runs[episode.start][0],ai:target.service,kind:'incident',active:episode.active,
        ...localized('alertRegionUnreachable',{host:target.host,service:name,region}),
        startedAt:started,updatedAt:started,...(episode.active ? {} : {endedAt:iso(runs[episode.end + 1][0])}),
        summary:'',services:[],regions:[],locations:[],url:'/status/services?group=reach',
      });
    }
  }
  return {availability:'fresh',incidents};
}
