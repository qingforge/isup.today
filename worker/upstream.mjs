// Possible upstream causes: links between a tracked service's problem and a cloud provider's incident, drawn only from
// the data itself, never from assumptions about who hosts what. Two kinds of evidence:
// - "mentioned": the service's own active incident names the provider (or one of its region codes), and the provider
//   has an active incident there;
// - "concurrent": the service's problem (an official incident, or independent probes failing) began between 30 minutes
//   before and two hours after a provider incident that started within the last day. An incident that only mentions
//   an "upstream provider" is "upstream" rather than plain "concurrent".
// Neither proves a cause; the page says so.
const before = 30 * 60 * 1000;
const after = 2 * 60 * 60 * 1000;
const recent = 24 * 60 * 60 * 1000;

// Names, and region codes in each provider's own format (us-east-1, us-central1).
const providerNames = {
  aws:/\bAWS\b|Amazon Web Services/i,
  azure:/\bAzure\b/i,
  gcp:/Google Cloud|\bGCP\b|\bGCE\b/i,
  cloudflare:/Cloudflare/i,
  alibaba:/Alibaba Cloud|\bAliyun\b|阿里云/i,
  tencent:/Tencent Cloud|腾讯云/i,
  oracle:/Oracle Cloud|\bOCI\b/i,
  huawei:/Huawei Cloud|华为云/i,
  digitalocean:/DigitalOcean/i,
  linode:/\bLinode\b|Akamai Cloud|Akamai Connected Cloud/i,
  ovhcloud:/\bOVH(?:cloud)?\b/i,
  vultr:/\bVultr\b/i,
};
const regionCodes = {
  aws:/\b(?:us|eu|ap|me|sa|ca|af|il|mx)-(?:north|south|east|west|central|northeast|southeast|northwest|southwest)-\d{1,2}\b/gi,
  gcp:/\b(?:us|europe|asia|me|africa|australia|northamerica|southamerica)-[a-z]+\d{1,2}\b/gi,
};
const upstreamWords = /upstream (?:cloud |infrastructure |hosting |network |service )?provider|third[- ]party (?:cloud|infrastructure|hosting) provider|上游/i;

const time = value=>{
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};

// What a service's incident text points at: providers by name or region code, and whether it blames an upstream.
export function mentions(text) {
  const providers = new Map();
  for (const [provider,pattern] of Object.entries(providerNames)) if (pattern.test(text)) providers.set(provider,new Set());
  for (const [provider,pattern] of Object.entries(regionCodes)) {
    const codes = [...text.matchAll(pattern)].map(match=>match[0].toLowerCase());
    if (codes.length) providers.set(provider,new Set([...(providers.get(provider) || []),...codes]));
  }
  return {providers,upstream:upstreamWords.test(text)};
}

/**
 * clouds: [{id, incidents}] from the cloud status sources.
 * services: [{id, incidents, probe}] where incidents are the service's official incidents.
 * Returns {clusters: [{provider, incident, services: [{id, evidence, source, title, startedAt}]}], unmatched: [...]}
 */
export function upstreamLinks({clouds,services,now = Date.now()}) {
  const cloudIncidents = clouds.flatMap(source=>(source.availability === 'unavailable' ? [] : source.incidents || [])
    .filter(event=>event.active && event.kind === 'incident').map(event=>({...event,provider:source.id})));
  const clusters = new Map();
  const unmatched = [];
  const link = (incident,entry)=>{
    if (!clusters.has(incident.id)) clusters.set(incident.id,{provider:incident.provider,incident:{
      id:incident.id,title:incident.title,startedAt:incident.startedAt,regions:incident.regions || [],locations:incident.locations || [],
    },services:[]});
    const cluster = clusters.get(incident.id);
    const existing = cluster.services.find(item=>item.id === entry.id);
    // Being named outranks a coincidence in time.
    if (!existing) cluster.services.push(entry);
    else if (entry.evidence === 'mentioned' && existing.evidence !== 'mentioned') Object.assign(existing,entry);
  };
  for (const service of services) {
    const problems = (service.incidents || []).filter(event=>event.active && event.kind !== 'maintenance')
      .map(event=>({source:'official',title:event.title,startedAt:event.startedAt,
        text:[event.title,event.summary,...(event.services || [])].filter(Boolean).join(' ')}));
    if (service.probe?.state === 'down') problems.push({source:'probe',title:'',startedAt:service.probe.since,text:''});
    for (const problem of problems) {
      const {providers,upstream} = mentions(problem.text);
      const entry = {id:service.id,source:problem.source,title:problem.title,startedAt:problem.startedAt};
      for (const [provider,codes] of providers) {
        const candidates = cloudIncidents.filter(incident=>incident.provider === provider && (codes.size ?
          (incident.locations || []).some(location=>codes.has(String(location).toLowerCase())) :
          now - (time(incident.startedAt) ?? 0) < recent));
        for (const incident of candidates) link(incident,{...entry,evidence:'mentioned'});
        if (!candidates.length) unmatched.push({...entry,provider,regions:[...codes]});
      }
      const started = time(problem.startedAt);
      if (started === null || now - started > recent) continue;
      for (const incident of cloudIncidents) {
        const origin = time(incident.startedAt);
        if (origin === null || now - origin > recent || providers.has(incident.provider)) continue;
        if (started >= origin - before && started <= origin + after) link(incident,{...entry,evidence:upstream ? 'upstream' : 'concurrent'});
      }
    }
  }
  return {
    clusters:[...clusters.values()].sort((a,b)=>b.services.length - a.services.length ||
      (time(b.incident.startedAt) ?? 0) - (time(a.incident.startedAt) ?? 0)),
    unmatched,
  };
}
