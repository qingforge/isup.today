import {areas} from './regions.mjs';
import {countryName} from '../public/registry.js';

const sources = {
  aws: 'https://health.aws.amazon.com/public/currentevents',
  azure: 'https://rssfeed.azure.status.microsoft/en-us/status/feed/',
  gcp: 'https://status.cloud.google.com/incidents.json',
  cloudflare: 'https://www.cloudflarestatus.com/api/v2/incidents.json',
  alibaba: 'https://status.alibabacloud.com/api/status/',
  tencent: 'https://status.tencentcloud.com/v1/api/',
  oracle: 'https://ocistatus.oraclecloud.com/api/v2/incident-summary.rss',
  huawei: 'https://status.service.huaweicloud.com/intl/v1/shd/',
  digitalocean: 'https://status.digitalocean.com/api/v2/',
  linode: 'https://status.linode.com/api/v2/',
  ovhcloud: 'https://public-cloud.status-ovhcloud.com/api/v2/',
  vultr: 'https://status.vultr.com/status.json',
};

const dashboards = {
  aws: 'https://health.aws.amazon.com/health/status',
  azure: 'https://azure.status.microsoft/en-us/status/',
  gcp: 'https://status.cloud.google.com/',
  cloudflare: 'https://www.cloudflarestatus.com/',
  alibaba: 'https://status.alibabacloud.com/',
  tencent: 'https://status.tencentcloud.com/history',
  oracle: 'https://ocistatus.oraclecloud.com/',
  huawei: 'https://status.service.huaweicloud.com/intl/',
  digitalocean: 'https://status.digitalocean.com/',
  linode: 'https://status.linode.com/',
  ovhcloud: 'https://public-cloud.status-ovhcloud.com/',
  vultr: 'https://status.vultr.com/',
};

function text(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/<br\s*\/?\s*>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/gi, (_, key) =>
      ({amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:' ', '#39':"'"})[key.toLowerCase()])
    .trim().slice(0, 1400);
}
function date(value) {
  if (value == null || value === '') return null;
  const number = typeof value === 'number' || /^\d{10,13}$/.test(value) ? Number(value) : NaN;
  const timestamp = Number.isFinite(number) ? (number < 1e12 ? number * 1000 : number) : Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}
function tencentDate(value, zone) {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value || '')) return date(value);
  if (!zone || zone === 'Asia/Shanghai' || zone === 'Asia/Hong_Kong') return date(value.replace(' ', 'T') + '+08:00');
  const match = /^(?:UTC|GMT)?\s*([+-]\d{2}:?\d{2})$/i.exec(zone);
  if (match) return date(value.replace(' ', 'T') + match[1]);
  if (/^(?:UTC|Etc\/UTC|GMT)$/i.test(zone)) return date(value.replace(' ', 'T') + 'Z');
  return null;
}
function link(provider, value) {
  try {
    const url = new URL(value || dashboards[provider], dashboards[provider]);
    if (url.protocol === 'https:' && url.hostname === new URL(dashboards[provider]).hostname) return url.href;
  } catch {}
  return dashboards[provider];
}
function items(value, field) {
  if (!Array.isArray(value)) throw new Error('Unexpected ' + field);
  return value;
}
function optionalItems(value) {
  return Array.isArray(value) ? value : [];
}
function event(provider, {id, title, started, updated, ended, active, location = [], locationSource, services = [], summary, url, kind = 'incident', dateOnly = false}) {
  if (!id || !text(title)) throw new Error('Incident missing identifier or title');
  return {
    id: provider + ':' + id,
    provider,
    title: text(title),
    startedAt: date(started),
    updatedAt: date(updated) || date(started),
    ...(ended ? {endedAt:date(ended)} : {}),
    active,
    kind,
    dateOnly,
    ...areas(location),
    ...(locationSource ? {locationSource} : {}),
    services: [...new Set(services.filter(Boolean).map(text))].filter(Boolean).slice(0, 20),
    summary: text(summary),
    url: link(provider, url),
  };
}
// Status requests say who they are: some status sites (Vultr's) refuse requests without a User-Agent, which a Worker's
// fetch does not send by default.
const userAgent = 'isup.today/1.0 status reader (+https://isup.today/about)';
async function request(fetcher, url, timeout = 10000) {
  const response = await fetcher(url, {signal: AbortSignal.timeout(timeout), redirect: 'manual', headers: {'User-Agent': userAgent}});
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response;
}
async function json(fetcher, url, timeout) {
  return (await request(fetcher, url, timeout)).json();
}

async function aws(fetcher) {
  const payload = new Uint8Array(await (await request(fetcher, sources.aws)).arrayBuffer());
  const encoding = payload[0] === 255 && payload[1] === 254 ? 'utf-16le'
    : payload[0] === 254 && payload[1] === 255 ? 'utf-16be' : 'utf-8';
  return items(JSON.parse(new TextDecoder(encoding).decode(payload)), 'AWS events').map(entry => {
    const arnRegion = String(entry.arn || '').split(':')[3];
    const latest = optionalItems(entry.event_log).at(-1) || {};
    return event('aws', {
      id: entry.arn, title: entry.summary, started: entry.date, updated: latest.timestamp,
      active: true, location: arnRegion ? [arnRegion] : [entry.region_name],
      services: [entry.service_name], summary: latest.message || entry.description,
    });
  });
}

function xmlValue(item, field) {
  const raw = new RegExp('<' + field + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + field + '\\s*>', 'i').exec(item)?.[1] || '';
  return raw.trim().replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1');
}
function regionsInAzureTitle(title) {
  return title.split(/\s+[-–—|]\s+|[()]/).filter(part => {
    const scope = areas([part]);
    return scope.global || scope.regions.length > 0;
  });
}
async function azureHistory(fetcher) {
  const url = dashboards.azure + 'history/';
  const html = await (await request(fetcher, url)).text();
  const articles = html.matchAll(/<button[^>]+class="row incident-history-header"[^>]*>([\s\S]*?)<\/button>/gi);
  return [...articles].slice(0, 30).flatMap(([, article]) => {
    const title = text(/incident-history-title"[^>]*>([\s\S]*?)<\/div>/.exec(article)?.[1]);
    const code = /Tracking ID:\s*([A-Z\d]+-[A-Z\d]+)/i.exec(article)?.[1];
    const day = /class="hide-text">\s*(\d{2})\/(\d{2})\/(\d{4})/.exec(article);
    if (!code || !title || !day) return [];
    const [, month, dayOfMonth, year] = day;
    return [event('azure', {
      id: code, title, updated: year + '-' + month + '-' + dayOfMonth, dateOnly: true,
      active: false, location: regionsInAzureTitle(title), url,
    })];
  });
}
async function azure(fetcher) {
  const [source, archive] = await Promise.all([
    request(fetcher, sources.azure),
    azureHistory(fetcher).catch(() => []),
  ]);
  const xml = await source.text();
  if (!/<rss\b/i.test(xml) || !/<\/rss>/i.test(xml) || !/<channel\b/i.test(xml)) throw new Error('Invalid Azure RSS');
  const current = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map(([, item]) => {
    const title = xmlValue(item, 'title');
    const body = xmlValue(item, 'description');
    const when = xmlValue(item, 'pubDate');
    const url = xmlValue(item, 'link');
    const tracking = /Tracking ID:\s*([A-Z\d]+-[A-Z\d]+)/i.exec(body)?.[1];
    const resolved = /^(?:resolved|mitigated|post.incident review|pir)\b/i.test(title) ||
      /\b(?:final update|post.incident review)\b/i.test(title);
    return event('azure', {
      id: tracking || xmlValue(item, 'guid') || [url, title, when].join('|'), title, updated: when,
      active: !resolved, location: regionsInAzureTitle(title), summary: body, url,
      kind: /\b(?:planned maintenance|service maintenance)\b/i.test(title) ? 'maintenance' : 'incident',
    });
  });
  const unique = new Map(archive.map(item => [item.id, item]));
  for (const item of current.sort((a, b) => (a.updatedAt || '').localeCompare(b.updatedAt || ''))) unique.set(item.id, item);
  return [...unique.values()];
}

async function gcp(fetcher) {
  const data = await json(fetcher, sources.gcp);
  return items(data, 'Google Cloud incidents').map(entry => {
    const closing = Boolean(entry.end);
    const locations = closing ? entry.previously_affected_locations : entry.currently_affected_locations;
    const newest = entry.most_recent_update || {};
    return event('gcp', {
      id: entry.id, title: entry.external_desc, started: entry.begin, updated: entry.modified || newest.when, ended: entry.end,
      active: !closing, location: optionalItems(locations).map(region => region.id || region.title),
      services: [entry.service_name, ...optionalItems(entry.affected_products).map(product => product.title)],
      summary: newest.text, url: entry.uri,
      kind: /maintenance/i.test(entry.status_impact || '') ? 'maintenance' : 'incident',
    });
  });
}

async function cloudflare(fetcher) {
  const base = 'https://www.cloudflarestatus.com/api/v2/';
  const [history, current, catalogue] = await Promise.all([
    json(fetcher, sources.cloudflare),
    json(fetcher, base + 'incidents/unresolved.json'),
    json(fetcher, base + 'components.json').catch(() => null),
  ]);
  const groups = new Map(optionalItems(catalogue?.components).filter(item => item.group).map(item => [item.id, item.name]));
  const all = new Map(items(history.incidents, 'Cloudflare history').map(item => [item.id, item]));
  for (const item of items(current.incidents, 'Cloudflare current events')) all.set(item.id, item);
  return [...all.values()].map(entry => {
    const newest = optionalItems(entry.incident_updates)[0] || {};
    const components = optionalItems(entry.components);
    const regional = components.filter(component => /\([A-Z]{3}\)$/.test(component.name) ||
      (component.group && areas([component.name]).regions.length));
    const locations = regional.map(component => [groups.get(component.group_id), component.name].filter(Boolean).join(' · '));
    const componentScope=areas(locations);
    const suffix=/\b(?:in|across)\s+([^!?.]+)$/i.exec(text(entry.name))?.[1];
    const named=suffix?.split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).map(place=>place.trim()) || [];
    const titleScope=named.length && named.every(place=>{
      const scope=areas([place],{exact:true});
      return scope.global || scope.regions.length;
    });
    const useTitle=!componentScope.global && !componentScope.regions.length && titleScope;
    return event('cloudflare', {
      id: entry.id, title: entry.name, started: entry.started_at || entry.created_at, updated: entry.updated_at, ended: entry.resolved_at,
      active: !['resolved', 'postmortem', 'completed'].includes(entry.status),
      location: useTitle?named:locations, locationSource:useTitle?'title':undefined,
      services: components.filter(component => !regional.includes(component)).map(component => component.name),
      summary: newest.body, url: entry.shortlink,
      kind: entry.impact === 'maintenance' ? 'maintenance' : 'incident',
    });
  });
}

function aliItems(payload) {
  if (payload.success !== true) throw new Error('Alibaba Cloud response unsuccessful');
  return items(payload.data, 'Alibaba Cloud events');
}
async function alibaba(fetcher) {
  async function read(path) {
    try {
      return aliItems(await json(fetcher, sources.alibaba + path, 6500));
    } catch {
      return aliItems(await json(fetcher, 'https://status.aliyun.com/api/status/' + path, 6500));
    }
  }
  const [current, history] = await Promise.all([
    read('listEventInProgressInternational'),
    read('listHistoryEventInternational?pageNumber=1&pageSize=30'),
  ]);
  const all = new Map(history.map(entry => [entry.id, [entry, false]]));
  for (const entry of current) all.set(entry.id, [entry, true]);
  return [...all.values()].map(([entry, active]) => {
    const location = optionalItems(entry.regions).map(region =>
      typeof region === 'string' ? region : region.regionId || region.name || region.regionName);
    return event('alibaba', {
      id: entry.id, title: entry.title, started: entry.startTime, updated: entry.lastUpdateTime || entry.endTime, ended: active ? null : entry.endTime,
      active, location: location.length ? location : [entry.title],
      services: optionalItems(entry.products).map(product => typeof product === 'string' ? product : product.name || product.productName),
      summary: optionalItems(entry.eventUpdates)[0]?.content,
      kind: /maintenance/i.test(entry.eventType || '') ? 'maintenance' : 'incident',
    });
  });
}

function tencentData(payload) {
  if (!payload.Response?.Data || payload.Response.Error) throw new Error('Tencent response unsuccessful');
  return payload.Response.Data;
}
async function tencent(fetcher) {
  const get = async path => tencentData(await json(fetcher, sources.tencent + path));
  const [history, locations] = await Promise.all([
    get('ops/DescribeHistoryEventList?PageSize=30&PageNumber=1&BelongSite=1&IsAll=false&GapMonth=12'),
    get('status/DescribeRegions?BelongSite=1'),
  ]);
  const entries = items(history.List ?? (history.Total === 0 ? [] : undefined), 'Tencent incident history');
  const normalized = new Map(entries.filter(entry => !entry.IsExercise && entry.IsEnable !== false).map(entry => {
    const item = event('tencent', {
      id: entry.RelatedId || entry.EventCode, title: entry.Title, started: tencentDate(entry.StartTime, entry.TimeRegion),
      updated: tencentDate(entry.UpdateTime, entry.TimeRegion), ended: tencentDate(entry.EndTime, entry.TimeRegion), active: !entry.EndTime,
      location: optionalItems(entry.RegionList).map(region => region.RegionId || region.RegionName),
      services: optionalItems(entry.ProductList).map(product => product.ProductName),
    });
    return [item.id, item];
  }));
  const impacted = items(locations.AreaDetailList, 'Tencent regions')
    .flatMap(area => items(area.RegionList, 'Tencent region list')).filter(region => region.EventsIn);
  if (impacted.length > 12) throw new Error('Tencent active regions exceed fetch limit');
  const today = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai'}).format(new Date());
  const regional = await Promise.all(impacted.map(async region => {
    if (!/^[a-z0-9-]+$/i.test(region.RegionId)) throw new Error('Unexpected Tencent region');
    const data = await get('status/DescribeProductEventForRegionInPeriod?BelongSite=1&NumOfDay=7&EndDate=' +
      today + '&RegionId=' + region.RegionId);
    const products = items(data.CategoryList, 'Tencent categories').flatMap(category => items(category.ProductList, 'Tencent products'));
    return products.filter(product => product.CurrentStatus === 'ABNORMAL' || product.CurrentEvent)
      .map(product => {
        const current = product.CurrentEvent || {};
        if (product.CurrentStatus === 'NORMAL') return null;
        return event('tencent', {
          id: current.RelatedId || current.Id || region.RegionId + ':' + product.ProductId,
          title: current.Title || product.ProductEventTitle || product.ProductName,
          started: tencentDate(current.StartTime, current.TimeRegion || product.TimeRegion),
          updated: tencentDate(current.UpdateTime, current.TimeRegion || product.TimeRegion),
          active: true, location: [region.RegionId], services: [product.ProductName],
          summary: current.Desc || current.Description,
          kind: product.CurrentStatus === 'NOTIFY' ? 'maintenance' : 'incident',
        });
      }).filter(Boolean);
  }));
  for (const item of regional.flat()) {
    const prior = normalized.get(item.id);
    if (prior) {
      item.locations = [...new Set([...prior.locations, ...item.locations])];
      item.regions = [...new Set([...prior.regions, ...item.regions])];
      item.services = [...new Set([...prior.services, ...item.services])];
    }
    normalized.set(item.id, item);
  }
  return [...normalized.values()];
}

// A provider's own place name or code with the country written out ("SFO3, United States"), so the region
// classifier (public/region-classification.js), which knows countries, can place codes it has never seen.
function placeIn(place, code) {
  const country = countryName(code, 'en');
  return country ? place + ', ' + country : place;
}
const finished = new Set(['resolved', 'postmortem', 'completed']);

// Atlassian Statuspage providers whose components are data centres. place() turns a component name into a location
// label, or null for a component that is a product; candidates() finds data-centre names in an incident title, used
// when no component names one. serviceOf() gives the product inside a data-centre component name, if any.
async function statuspage(provider, fetcher, {place, candidates, serviceOf = () => ''}) {
  const [history, current] = await Promise.all([
    json(fetcher, sources[provider] + 'incidents.json'),
    json(fetcher, sources[provider] + 'incidents/unresolved.json'),
  ]);
  const all = new Map(items(history.incidents, provider + ' history').map(item => [item.id, item]));
  for (const item of items(current.incidents, provider + ' current events')) all.set(item.id, item);
  return [...all.values()].map(entry => {
    const names = optionalItems(entry.components).map(component => String(component.name || '').trim()).filter(Boolean);
    let locations = [...new Set(names.map(place).filter(Boolean))];
    if (!locations.length) locations = [...new Set(candidates(text(entry.name)).map(place).filter(Boolean))];
    return event(provider, {
      id: entry.id, title: entry.name, started: entry.started_at || entry.created_at, updated: entry.updated_at,
      ended: entry.resolved_at, active: !finished.has(entry.status), location: locations,
      services: names.map(name => place(name) ? serviceOf(name) : name).filter(Boolean),
      summary: optionalItems(entry.incident_updates)[0]?.body, url: entry.shortlink,
      kind: entry.impact === 'maintenance' ? 'maintenance' : 'incident',
    });
  });
}

// DigitalOcean data centres: three letters and a number ("NYC3", "BLR1").
const digitalOceanCountries = {NYC:'US', SFO:'US', ATL:'US', RIC:'US', AMS:'NL', SGP:'SG', LON:'GB', FRA:'DE', TOR:'CA', BLR:'IN', SYD:'AU'};
function digitalOceanPlace(name) {
  const code = /^([A-Z]{3})\d$/.exec(name)?.[1];
  if (code) return digitalOceanCountries[code] ? placeIn(name, digitalOceanCountries[code]) : null;
  const scope = areas([name]);
  return scope.global || scope.regions.length ? name : null;
}
const digitalocean = fetcher => statuspage('digitalocean', fetcher, {
  place: digitalOceanPlace, candidates: title => title.match(/\b[A-Z]{3}\d\b/g) || [],
});

// Akamai Cloud (Linode) regions: "US-East (Newark)", "ES-MAD (Madrid)", optionally followed by a product. Newer
// regions start with a country code; the original ones with a direction that names one.
const linodeLegacy = [['eu-west', 'GB'], ['eu-central', 'DE'], ['ap-south', 'SG'], ['ap-northeast', 'JP'], ['ap-west', 'IN'], ['ap-southeast', 'AU']];
const linodeRegion = /^[A-Z]{2}(?:-[A-Za-z0-9]+)+\s*\([^)]+\)/;
function linodePlace(name) {
  const region = linodeRegion.exec(name)?.[0];
  if (!region) return null;
  const key = region.toLowerCase();
  const country = linodeLegacy.find(([prefix]) => key.startsWith(prefix))?.[1] || region.slice(0, 2).toUpperCase();
  return placeIn(region.replace(/\s+/g, ' '), country);
}
const linode = fetcher => statuspage('linode', fetcher, {
  place: linodePlace, serviceOf: name => name.replace(linodeRegion, '').trim(),
  candidates: title => title.match(/[A-Z]{2}(?:-[A-Za-z0-9]+)+\s*\([^)]+\)/g) || [],
});

// OVHcloud locations: site codes ("GRA", "BHS5", "SBG3") and region codes ("EU-WEST-PAR-A", "US-EAST-VA-1").
const ovhCountries = [[/^(?:GRA|RBX|SBG|EU-WEST-PAR)/, 'FR'], [/^EU-SOUTH-MIL/, 'IT'], [/^WAW/, 'PL'], [/^(?:DE|LIM|EU-CENTRAL)/, 'DE'],
  [/^(?:UK|ERI|EU-WEST-LON)/, 'GB'], [/^(?:BHS|CA-)/, 'CA'], [/^US-/, 'US'], [/^(?:SGP|AP-SOUTHEAST-SGP)/, 'SG'],
  [/^(?:SYD|AP-SOUTHEAST-SYD)/, 'AU'], [/^(?:AP-SOUTH-MUM|YNM)/, 'IN']];
function ovhPlace(name) {
  if (/^[A-Z][A-Z0-9-]*$/.test(name)) {
    const country = ovhCountries.find(([pattern]) => pattern.test(name))?.[1];
    return country ? placeIn(name, country) : null;
  }
  return areas([name]).regions.length ? name : null;
}
const ovhcloud = fetcher => statuspage('ovhcloud', fetcher, {
  // Titles start with the affected sites: "[US-EAST-VA/US-WEST-OR/BHS5][Containers & Orchestration] - …".
  place: ovhPlace, candidates: title => /^\[([^\]]+)\]/.exec(title)?.[1].split(/\s*\/\s*/) || [],
});

// Oracle Cloud Infrastructure: the incident history feed. Titles read "Service | Region (City) | reference"; each item
// holds its posts newest first, each starting with its status, and the start and end times. Oracle writes midnight as
// "24:04", which is 00:04 of the same day.
function oracleTime(value) {
  const match = /^([A-Za-z]+ \d{1,2}, \d{4}) (\d{1,2}):(\d{2}) UTC$/.exec((value || '').trim());
  if (!match) return null;
  const hour = Number(match[2]) % 24;
  return date(match[1] + ' ' + String(hour).padStart(2, '0') + ':' + match[3] + ' UTC');
}
const unescapeXml = value => value.replace(/&(lt|gt|quot|apos|amp);/g, (_, key) => ({lt:'<', gt:'>', quot:'"', apos:"'", amp:'&'})[key]);
async function oracle(fetcher) {
  const xml = await (await request(fetcher, sources.oracle)).text();
  if (!/<rss\b/i.test(xml) || !/<\/rss>/i.test(xml)) throw new Error('Invalid Oracle Cloud RSS');
  return [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map(([, item]) => {
    const [service = '', region = ''] = text(xmlValue(item, 'title')).split(/\s*\|\s*/);
    const body = unescapeXml(xmlValue(item, 'description'));
    const status = /<strong>([^<]+)<\/strong>/i.exec(body)?.[1].trim() || '';
    const field = name => new RegExp('<b>' + name + '\\s*</b>\\s*:\\s*([^<]+)', 'i').exec(body)?.[1];
    const latest = /<p>([\s\S]*?)<\/p>/i.exec(body)?.[1] || body;
    const ended = field('End Time');
    return event('oracle', {
      id: xmlValue(item, 'guid'), title: xmlValue(item, 'title'),
      started: oracleTime(field('Start Time')) || xmlValue(item, 'pubDate'), updated: xmlValue(item, 'pubDate'),
      ended: oracleTime(ended), active: !/^(?:resolved|completed)$/i.test(status),
      location: /^multiple regions$/i.test(region) ? [] : [region], services: /^multiple services$/i.test(service) ? [] : [service],
      summary: latest.replace(/<small>[\s\S]*?<\/small>|<strong>[\s\S]*?<\/strong>\s*-?/gi, ''), url: xmlValue(item, 'link'),
    });
  });
}

// Huawei Cloud (international site) service health: unresolved events, and recently resolved ones. Resolved events
// have no end time of their own; their last update is when they were closed. Text comes in English and Chinese.
async function huawei(fetcher) {
  const [current, past] = await Promise.all([
    json(fetcher, sources.huawei + 'current-events'),
    json(fetcher, sources.huawei + 'past-events'),
  ]);
  const read = (entry, active) => {
    const progress = optionalItems(entry.event_progress).toSorted((a, b) => String(b.progress_occur_time).localeCompare(String(a.progress_occur_time)));
    const regions = optionalItems(entry.event_ext_infos);
    const title = entry.desc_en || entry.desc_zh;
    return event('huawei', {
      id: String(entry.event_id), title, started: entry.event_occur_time, updated: entry.last_update_time,
      ended: active ? null : entry.last_update_time, active,
      // Numbered regions ("LA-Sao Paulo1", "CN North-Beijing4") are places without their number.
      location: regions.map(region => (region.region_en_name || region.region_code || '').replace(/(?<=[a-z])\d+$/i, '')),
      services: regions.flatMap(region => optionalItems(region.impacted_services).map(service => service.service_en_name)),
      summary: progress[0]?.progress_en || progress[0]?.progress_zh,
      kind: /\b(?:maintenance|upgrade)\b/i.test(title) ? 'maintenance' : 'incident',
    });
  };
  const all = new Map(items(past, 'Huawei Cloud past events').map(entry => [String(entry.event_id), read(entry, false)]));
  for (const entry of items(current, 'Huawei Cloud current events')) all.set(String(entry.event_id), read(entry, true));
  return [...all.values()];
}

// Vultr: alerts per data centre, each with its city and country. One alert can be listed under several data centres
// (or under "global"), and more than once under one.
async function vultr(fetcher) {
  const data = await json(fetcher, sources.vultr);
  if (!data?.regions || typeof data.regions !== 'object') throw new Error('Unexpected Vultr status');
  const alerts = new Map();
  for (const [code, region] of Object.entries(data.regions)) {
    const place = code === 'global' ? 'global' : placeIn(text(region.location) || code, region.country);
    for (const alert of [...optionalItems(region.alerts), ...(code === 'global' ? optionalItems(data.service_alerts) : [])]) {
      if (!alert?.id) continue;
      const known = alerts.get(alert.id) || {alert, places: new Set()};
      known.places.add(place);
      alerts.set(alert.id, known);
    }
  }
  return [...alerts.values()].map(({alert, places}) => {
    const entries = optionalItems(alert.entries).toSorted((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    return event('vultr', {
      id: alert.id, title: alert.subject, started: alert.start_date, updated: alert.updated_at || entries[0]?.updated_at,
      active: !finished.has(String(alert.status).toLowerCase()), location: [...places], summary: entries[0]?.message,
      kind: /\bmaintenance\b/i.test(alert.subject || '') ? 'maintenance' : 'incident',
    });
  });
}

export const adapters = {aws, azure, gcp, cloudflare, alibaba, tencent, oracle, huawei, digitalocean, linode, ovhcloud, vultr};
// The most subrequests each adapter can make in one refresh (worker/cloud-store.mjs budgets its cron run by these):
// Alibaba may retry both reads on its mainland domain, and Tencent reads up to 12 regions with active events.
export const adapterCosts = {aws:1, azure:2, gcp:1, cloudflare:3, alibaba:4, tencent:14, oracle:1, huawei:2, digitalocean:2, linode:2,
  ovhcloud:2, vultr:1};
