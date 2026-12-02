// The site's dimensions in one place: cloud providers with region-level incident feeds, the regions incidents and
// reachability are grouped by, and the interface languages. Everything that lists one of them reads it from here, so
// adding a provider (plus its adapter in worker/sources.mjs), a region or a language is one change, not twenty.

// navColor dots the navigation and filters; chartColor draws trend charts, where the palette needs more contrast.
export const cloudProviders = [
  {id:'aws',short:'AWS',name:'AWS',navColor:'#f59e0b',chartColor:'#f6a51a',url:'https://health.aws.amazon.com/health/status'},
  {id:'azure',short:'Azure',name:'Microsoft Azure',navColor:'#3b82f6',chartColor:'#4384f9',url:'https://azure.status.microsoft/en-us/status/'},
  {id:'gcp',short:'GCP',name:'Google Cloud',navColor:'#22c55e',chartColor:'#20be63',url:'https://status.cloud.google.com/'},
  {id:'cloudflare',short:'Cloudflare',name:'Cloudflare',navColor:'#f97316',chartColor:'#f87922',url:'https://www.cloudflarestatus.com/'},
  {id:'alibaba',short:'Alibaba Cloud',name:'Alibaba Cloud',names:{zh:'阿里云'},navColor:'#a855f7',chartColor:'#a45af2',url:'https://status.alibabacloud.com/'},
  {id:'tencent',short:'Tencent Cloud',name:'Tencent Cloud',names:{zh:'腾讯云'},navColor:'#06b6d4',chartColor:'#0db6d5',url:'https://status.tencentcloud.com/'},
];
export const cloudIds = cloudProviders.map(provider=>provider.id);
const cloudById = new Map(cloudProviders.map(provider=>[provider.id,provider]));
// A provider's name in a language, falling back to its own name.
export function cloudName(id,lang='en',{short=false}={}) {
  const provider = cloudById.get(id);
  if (!provider) return id;
  return localName(provider.names,lang,short ? provider.short : provider.name);
}
// "aws:<event id>": the provider prefix every cloud incident id starts with.
export const cloudIncidentPattern = new RegExp('^(' + cloudIds.join('|') + '):[^\\u0000-\\u001f\\u007f\\ud800-\\udfff]{1,450}$','u');

// The site's regions. labelKey names the region in i18n; lon/lat place it on the world map.
export const siteRegions = [
  {id:'na',labelKey:'northAmerica',names:{en:'North America',zh:'北美',es:'Norteamérica'},lon:-105,lat:43},
  {id:'sa',labelKey:'southAmerica',names:{en:'South America',zh:'南美',es:'Sudamérica'},lon:-59,lat:-16},
  {id:'eu',labelKey:'europe',names:{en:'Europe',zh:'欧洲',es:'Europa'},lon:13,lat:49},
  {id:'mea',labelKey:'mea',names:{en:'Middle East & Africa',zh:'中东与非洲',es:'Oriente Medio y África'},lon:28,lat:13},
  {id:'asia',labelKey:'asia',names:{en:'Asia',zh:'亚洲',es:'Asia'},lon:101,lat:31},
  {id:'oc',labelKey:'oceania',names:{en:'Oceania',zh:'大洋洲',es:'Oceanía'},lon:137,lat:-24},
];
export const siteRegionIds = siteRegions.map(region=>region.id);
// Sub-regions where network conditions differ enough inside one site region to be worth telling apart
// (docs/global-design.zh-CN.md §3.3). Each belongs to one parent; a parent without sub-regions is not split. The site
// regions stay what maps, totals and alerts use; sub-regions narrow a region page. "cn" is the same mainland China as
// the reachability matrix (public/service-catalog.js reachRegions); Hong Kong, Macao and Taiwan are East Asia.
export const subRegions = [
  {id:'cn',parent:'asia',names:{en:'Mainland China',zh:'中国大陆',es:'China continental'}},
  {id:'eastasia',parent:'asia',names:{en:'East Asia',zh:'东亚',es:'Asia oriental'}},
  {id:'southasia',parent:'asia',names:{en:'South Asia',zh:'南亚',es:'Asia meridional'}},
  {id:'seasia',parent:'asia',names:{en:'Southeast Asia',zh:'东南亚',es:'Sudeste asiático'}},
  {id:'me',parent:'mea',names:{en:'Middle East',zh:'中东',es:'Oriente Medio'}},
  {id:'africa',parent:'mea',names:{en:'Africa',zh:'非洲',es:'África'}},
];
export const subRegionIds = subRegions.map(entry=>entry.id);
export const subRegionsOf = parent=>subRegions.filter(entry=>entry.parent===parent);
export const subRegionParent = id=>subRegions.find(entry=>entry.id===id)?.parent ?? null;
export function regionName(id,lang='en') {
  const region = siteRegions.find(entry=>entry.id===id);
  const entry = region || subRegions.find(sub=>sub.id===id);
  return entry ? localName(entry.names,lang,id) : id;
}

// Interface languages. Each has public/i18n/<id>.json with the same keys as English, the default and fallback.
// listSeparator and brackets are how the language joins names in running text and puts a note after one; they default
// to ", " and " (…)".
export const languages = [
  {id:'en',htmlLang:'en',ogLocale:'en_US',label:'English'},
  {id:'zh',htmlLang:'zh-CN',ogLocale:'zh_CN',label:'简体中文',listSeparator:'、',brackets:['（','）']},
  {id:'es',htmlLang:'es',ogLocale:'es_ES',label:'Español'},
];
export const defaultLanguage = 'en';
export const languageIds = languages.map(language=>language.id);
// The supported language for a tag like "zh-CN", "zh-Hans" or "en-GB", or null.
export function baseLanguage(tag) {
  const base = String(tag || '').toLowerCase().split(/[-_]/)[0];
  return languageIds.includes(base) ? base : null;
}
// How a list of names is joined in running text ("A, B" or "A、B").
export const listSeparator = lang=>languageOf(baseLanguage(lang)).listSeparator ?? ', ';
// A name with a note after it: "Japan (JP)", "日本（JP）".
export function withNote(name,note,lang) {
  const [open,close] = languageOf(baseLanguage(lang)).brackets ?? [' (',')'];
  return name + open + note + close;
}
// A name from a {language: name} map in the given language, falling back to English, then to `fallback`. Language is
// data: code asks for "the name in this language", never "is this Chinese?".
export const localName = (names,lang,fallback)=>names?.[baseLanguage(lang)] || names?.[defaultLanguage] || fallback;
// A country or territory name for an ISO code in the given language, or '' for anything else.
export function countryName(code,lang) {
  if (!/^[A-Z]{2}$/.test(code || '')) return '';
  try { return new Intl.DisplayNames([lang,defaultLanguage],{type:'region'}).of(code); } catch { return code; }
}
export const languageOf = id=>languages.find(language=>language.id===id) || languages.find(language=>language.id===defaultLanguage);
// The best supported language for an ordered list of browser preferences.
export function pickLanguage(preferences) {
  for (const tag of preferences) {
    const match = baseLanguage(tag);
    if (match) return match;
  }
  return defaultLanguage;
}
