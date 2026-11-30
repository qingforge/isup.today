// Alert events from independent measurements, for the existing alert pipeline (alert-events.mjs): each becomes an
// incident on the service it concerns ("ai:<id>" watch key), so whoever follows that service is told.
//
// - Edge probes: a run of at least two consecutive failed checks is an outage; it resolves at the next success.
// - Regional reachability: a run of at least two consecutive measurements in which none of a region's probes reached
//   the host is an outage in that region; partial reachability is too common to alert on.
// Episodes come from each target's history, so an event keeps the same id, title and times from start to end, and a
// repeated check does not look like an update. Only the latest episode of each target is reported.
import {reachRegions,reachTargets,serviceCatalog,serviceHref} from '../public/service-catalog.js';
import {siteRegions} from '../public/registry.js';

const parse = value=>{
  try { return JSON.parse(value) || []; } catch { return []; }
};
const iso = seconds=>new Date(seconds * 1000).toISOString();
const page = href=>{
  const [hash,query] = href.slice(1).split('?');
  return 'https://isup.today/status/' + hash + (query ? '?' + query : '');
};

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

const probeFailed = ([,,status])=>!(status > 0 && status < 500);

export function probeAlertSource(rows) {
  const incidents = [];
  for (const row of rows) {
    const service = serviceCatalog[row.id];
    if (!service) continue;
    const history = parse(row.history);
    const episode = lastEpisode(history,probeFailed);
    if (!episode) continue;
    const started = iso(history[episode.start][0]);
    incidents.push({
      id:'probe:' + row.id + ':' + history[episode.start][0],ai:row.id,kind:'incident',active:episode.active,
      title:service.name + ': independent probes cannot reach it',titleZh:service.name + '：独立探测连续无法访问',
      startedAt:started,updatedAt:started,...(episode.active ? {} : {endedAt:iso(history[episode.end + 1][0])}),
      summary:'',services:[],regions:[],locations:[],url:page(serviceHref(row.id)),
    });
  }
  return {availability:'fresh',incidents};
}

const regionBlocked = ([,reachable,total])=>total > 0 && reachable === 0;
// Region names as they read inside a sentence ("cannot be reached from the Middle East & Africa").
const regionNames = {...Object.fromEntries(siteRegions.map(region=>[region.id,[region.id==='mea' ? 'the ' + region.names.en : region.names.en,region.names.zh]])),
  cn:['mainland China','中国大陆']};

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
      const [english,chinese] = regionNames[region];
      incidents.push({
        id:'reach:' + row.id + ':' + region + ':' + runs[episode.start][0],ai:target.service,kind:'incident',active:episode.active,
        title:target.host + ' (' + name + ') cannot be reached from ' + english,
        titleZh:target.host + '（' + name + '）在' + chinese + '无法访问',
        startedAt:started,updatedAt:started,...(episode.active ? {} : {endedAt:iso(runs[episode.end + 1][0])}),
        summary:'',services:[],regions:[],locations:[],url:'https://isup.today/status/services?group=reach',
      });
    }
  }
  return {availability:'fresh',incidents};
}
