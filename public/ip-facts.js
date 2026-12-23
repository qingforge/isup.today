import {element as node} from './dom.js';
import {t,formatTime} from './shell.js';

// Facts about one address, grouped for display: routing, location, registration and host. Built from the site's IP
// database record (POST /api/ip/bulk or GET /api/ip/{ip}) with the registry, reverse DNS and geofeed answers the
// caller already has. Each row is [label, value, detail, source]; the source is shown as a short tag whose title
// names the full provenance, so rows stay one line of fact and one line of context.

const ipdbRouting='isup.today IPDB · RIS / RouteViews · rpki-client';
const geoSourceNames={dbip:'DB-IP',ip2location:'IP2Location LITE',ipinfo:'IPinfo Lite',registry:'RIR',cloud:'Cloudflare',globalping:'Globalping'};
export function geoSourceLabel(geo) {
  const names=(geo?.sources || []).map(source=>source.startsWith('geofeed:')?'Geofeed · '+source.slice(8):geoSourceNames[source] || source);
  return 'isup.today IPDB'+(names.length?' · '+names.join(' / '):'');
}
const rirNames={arin:'ARIN',ripencc:'RIPE NCC',apnic:'APNIC',lacnic:'LACNIC',afrinic:'AFRINIC'};
const rovKeys={valid:'rpkiValid',invalid:'rpkiInvalid','not-found':'rpkiUnknown'};
const typeKeys={isp:'asnClass_isp',hosting:'asnClass_hosting',mixed:'asnClass_mixed'};

function percent(value) {
  return new Intl.NumberFormat(document.documentElement.lang,{style:'percent',maximumFractionDigits:value<0.995?1:0}).format(value);
}
// "Country · region · city", without ISO subdivision codes.
export function placeText(geo,country) {
  if (!geo) return '';
  return [country(geo.cc),geo.region && !/^[A-Z]{2}-/.test(geo.region)?geo.region:'',geo.city].filter(Boolean).join(' · ');
}

/**
 * @param {object} input
 * @param {object|null} input.record  IP database record
 * @param {(code:string)=>string} input.country  country code → display name
 * @param {Map<string,string>} [input.registration]  registry fields (netrange, netname, organization, source, country, status)
 * @param {string} [input.registrationSource]
 * @param {string[]|null} [input.ptr]  reverse DNS names; [] when none, null when unknown
 * @param {object} [input.fallback]  RIPEstat answers when the database has no routing or location
 * @param {Array} [input.extra]  rows appended to the host group, e.g. the operator geofeed
 * @param {boolean} [input.brief]  only the rows that identify the network (egress cards)
 */
export function ipFacts({record,country,registration=new Map(),registrationSource='',ptr,fallback={},extra=[],brief=false}) {
  const routing=record?.routing;
  const origins=routing?.origins || [];
  const geo=record?.geo;
  const registry=record?.registry;
  const cloud=record?.network?.cloud;

  const asnValue=origins.length ? origins.map(origin=>'AS'+origin.asn).join(' · ') : (fallback.asns || []).map(asn=>'AS'+asn).join(' · ');
  const operator=origins.length ? origins.map(origin=>origin.org || origin.name).filter(Boolean).join(' · ') : (fallback.operators || []).join(' · ');
  const kinds=[...new Set(origins.map(origin=>typeKeys[origin.type]).filter(Boolean))].map(key=>t(key));
  const routeSource=origins.length ? ipdbRouting : fallback.routingSource || 'RIPEstat';
  const prefix=routing?.prefix || fallback.prefix || '';
  const prefixDetail=[
    Number.isFinite(routing?.visibility) ? t('ipVisibility',{pct:percent(routing.visibility)}) : '',
    routing?.moas ? t('ipMoas') : '',
  ].filter(Boolean).join(' · ');
  const rpki=origins.map(origin=>t(rovKeys[origin.rov] || 'scoreUnknown')).filter((value,index,all)=>all.indexOf(value)===index).join(' · ');
  const upstreams=(routing?.upstreams || []).slice(0,6).map(asn=>'AS'+asn).join(' · ');

  let place='', placeDetail='', placeSource='';
  if (geo?.level==='anycast' || geo?.anycast) {
    place=t('ipGeoAnycast');
    placeDetail=t('ipGeoRule_'+(geo.rule || 'anycast'));
    placeSource=geoSourceLabel(geo);
  } else if (geo?.cc) {
    place=placeText(geo,country);
    placeDetail=[geo.radiusKm?'±'+geo.radiusKm+' km':'',geo.rule?t('ipGeoRule_'+geo.rule):'',geo.provisional?t('ipGeoProvisional'):''].filter(Boolean).join(' · ');
    placeSource=geoSourceLabel(geo);
  } else if (fallback.location) {
    place=fallback.location;
    placeSource=fallback.locationSource || 'RIPEstat · MaxMind GeoLite';
  }
  const coordinates=Number.isFinite(geo?.lat) && Number.isFinite(geo?.lon) ? geo.lat.toFixed(2)+', '+geo.lon.toFixed(2) : '';

  const range=registration.get('netrange') || registration.get('inetnum') || registration.get('inet6num') || registry?.range || '';
  const rir=registration.get('source') || rirNames[registry?.rir] || '';
  const registryCountry=registration.get('country') || registry?.cc || '';
  const authority=[rir,registryCountry?country(registryCountry) || registryCountry:''].filter(Boolean).join(' · ');
  const allocated=Date.parse(registry?.date || '');
  const allocation=[registration.get('nettype') || registration.get('status') || registry?.status || '',
    Number.isFinite(allocated)?t('ipAllocatedOn',{date:formatTime(allocated,{dateStyle:'medium'})}):''].filter(Boolean).join(' · ');
  const registrySource=registrationSource || (registry ? 'isup.today IPDB · '+(rirNames[registry.rir] || 'RIR')+' delegated' : 'RIPEstat · Whois');

  const ptrValue=ptr?.length ? ptr.map(name=>name.replace(/\.$/,'')).join(' · ') : ptr ? t('ptrHostUnavailable') : '';
  const cloudValue=cloud ? [cloud.provider,cloud.region].filter(Boolean).join(' · ') : '';

  if (brief) {
    return [{key:'brief',rows:[
      ['ipOriginAsn',asnValue,[operator,...kinds].filter(Boolean).join(' · '),routeSource],
      ['ipRoutingPrefix',prefix,[rpki,prefixDetail].filter(Boolean).join(' · '),routeSource],
      ['ipGeoTitleSummary',place,placeDetail,placeSource],
      ['ipRegistryAuthority',authority,range,registrySource],
      ...(ptrValue ? [['ptrHostLabel',ptrValue,'','Cloudflare DNS · PTR']] : []),
      ...(cloudValue ? [['ipCloudRange',cloudValue,(cloud.services || []).join(' · '),'isup.today IPDB · '+cloud.provider]] : []),
    ]}];
  }
  return [
    {key:'ipGroupRouting',rows:[
      ['ipOriginAsn',asnValue,[operator,...kinds].filter(Boolean).join(' · '),routeSource],
      ['ipRoutingPrefix',prefix,prefixDetail,routeSource],
      ...(origins.length ? [['ipRoutingRpki',rpki,'',ipdbRouting]] : []),
      ...(upstreams ? [['ipUpstreams',upstreams,'',ipdbRouting]] : []),
    ]},
    {key:'ipGroupLocation',rows:[
      ['ipGeoTitleSummary',place,placeDetail,placeSource],
      ...(coordinates ? [['ipCoordinates',coordinates,'',placeSource]] : []),
      ...extra.filter(row=>row.group==='location').map(row=>row.row),
    ]},
    {key:'ipGroupRegistry',rows:[
      ['ipRegistryRange',range,'',registrySource],
      ['ipRegistryNetname',registration.get('netname') || '',registration.get('organization') || registration.get('org-name') || '',registrySource],
      ['ipRegistryAuthority',authority,'',registrySource],
      ['ipRegistryAllocation',allocation,'',registrySource],
    ]},
    {key:'ipGroupHost',rows:[
      ['ptrHostLabel',ptrValue,'','Cloudflare DNS · PTR'],
      ...(cloudValue ? [['ipCloudRange',cloudValue,(cloud.services || []).join(' · '),'isup.today IPDB · '+cloud.provider]] : []),
    ]},
  ];
}

// The short tag shown for a source; the full provenance is its title.
function sourceTag(source) {
  if (!source) return null;
  const short=source.startsWith('isup.today IPDB') ? 'IPDB' : source.startsWith('RDAP') ? 'RDAP' : source.startsWith('Geofeed') ? 'Geofeed' :
    source.includes('PTR') ? 'PTR' : source.split(' · ')[0];
  const tag=node('span',short,'fact-source');
  tag.title=source;
  return tag;
}

export function renderFacts(groups,{headings=true}={}) {
  const wrapper=node('div',null,'ip-fact-groups');
  for (const group of groups) {
    const section=node('section',null,'ip-fact-group');
    if (headings && group.key!=='brief') section.append(node('h3',t(group.key)));
    const list=node('dl',null,'ip-ownership-facts');
    for (const [label,value,detail,source] of group.rows) {
      const row=node('div');
      const term=node('dt',typeof label==='object'?label.text:t(label));
      const text=node('dd');
      const main=node('span',value || t('scoreUnknown'),'fact-value');
      if (!value) row.classList.add('fact-missing');
      text.append(main);
      const tag=value ? sourceTag(source) : null;
      if (tag) text.append(tag);
      if (detail) text.append(node('small',detail,'fact-detail'));
      row.append(term,text);
      list.append(row);
    }
    section.append(list);
    wrapper.append(section);
  }
  return wrapper;
}

// Public-list checks as one row of chips: a hit stands out, clean results stay quiet.
export function listChips(lists) {
  const box=node('div',null,'ip-list-chips');
  for (const {label,match,date,range} of lists) {
    const chip=node('span',t(match===true?'ipListChipHit':match===false?'ipListChipClear':'ipListChipUnknown',{list:t(label)}),'ip-list-chip');
    chip.dataset.state=match===true?'hit':match===false?'clear':'unknown';
    chip.prepend(node('i',match===true?'!':match===false?'✓':'?'));
    const checked=Date.parse(date);
    chip.title=[t(match===true?'publicListHit':match===false?'publicListNoHit':'scoreUnknown'),range?.includes('/')?range:'',
      Number.isFinite(checked)?formatTime(checked,{dateStyle:'medium'}):''].filter(Boolean).join(' · ');
    box.append(chip);
  }
  return box;
}

// The unprocessed answers behind the facts, folded.
const factSource={
  routing:'RIPEstat · Network Info',operator:'RIPEstat · AS Overview',
  whois:'RIPEstat · Whois',rdap:'RDAP',geo:'RIPEstat · MaxMind GeoLite',reverse:'Cloudflare DNS · PTR',
  type:'ip-api.dev',ipdb:'isup.today IPDB',
};

export function rawIpResponses(responses) {
  const entries=Object.entries(responses).filter(([,value])=>value!=null);
  if (!entries.length) return null;
  const panel=node('details',null,'registry-details ip-raw');
  panel.append(node('summary',t('ipRawResponses')));
  for (const [id,value] of entries) {
    panel.append(node('h4',factSource[id]),node('pre',JSON.stringify(value,null,2)));
  }
  return panel;
}
