import {element} from './dom.js';
import {route,viewHref} from './routes.js';
import {onRoute} from './navigation.js';
import {serviceProfiles} from './service-profiles.js';
import {areas} from './region-classification.js';
import {queryTools} from './query-target.js';
import {askedAbout,relevance} from './search-match.js';
import {probeOnlyCatalog,serviceCatalog,serviceCategories,serviceHref} from './service-catalog.js';
import {translate} from './translate.js';
import {baseLanguage,cloudName,cloudProviders,defaultLanguage,languageIds,languageOf,languages,localName,pickLanguage,providerColor,regionName,siteRegionIds,subRegionParent,subRegions} from './registry.js';

const $ = id => document.getElementById(id);
const settingsKey = 'isup-settings';
const watchKey = 'isup-watch';
function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { /* Session settings remain available. */ }
}
const settings = {...{theme:'system', language:'system', time:'local'}, ...read(settingsKey, {})};
function readFollowed(fallback=[]) {
  const saved=read(watchKey,fallback);
  return new Set(Array.isArray(saved)?saved.filter(key=>typeof key==='string'):fallback);
}
let followed=readFollowed();
// Languages come from public/registry.js. Only the active one is loaded: a visitor downloads one dictionary, however many
// languages the site has. The others load when search first opens (it matches names in every language) or when the
// visitor switches language. check:assets keeps every dictionary complete, so English is only a last-resort fallback.
const dictionaries = new Map();
const loadingDictionaries = new Map();
function loadDictionary(lang) {
  if (dictionaries.has(lang)) return Promise.resolve(dictionaries.get(lang));
  if (!loadingDictionaries.has(lang)) {
    loadingDictionaries.set(lang, fetch('/i18n/' + lang + '.json').then(response => response.json())
      .then(dictionary => {
        dictionaries.set(lang, dictionary);
        return dictionary;
      })
      .finally(() => loadingDictionaries.delete(lang)));
  }
  return loadingDictionaries.get(lang);
}
function preferredLanguage() {
  if (languageQuery()) return languageQuery();
  if (languageIds.includes(settings.language)) return settings.language;
  return pickLanguage(navigator.languages?.length ? navigator.languages : [navigator.language]);
}
await loadDictionary(preferredLanguage());
let allLanguages;
// Search across every language; `then` re-renders whatever is open once the other dictionaries arrive.
function loadAllDictionaries(then) {
  allLanguages ??= Promise.allSettled(languageIds.map(loadDictionary));
  if (languageIds.every(id => dictionaries.has(id))) return;
  void allLanguages.then(then);
}
export function t(key, values = {}) {
  const lang = baseLanguage(document.documentElement.lang);
  const dictionary = dictionaries.get(lang) || dictionaries.values().next().value;
  return translate({dictionary, lang: lang || defaultLanguage, fallback: dictionaries.get(defaultLanguage), fallbackLang: defaultLanguage}, key, values);
}
export function timeZonePreference() {
  return settings.time === 'UTC' ? 'UTC' : undefined;
}
export function formatTime(value, options) {
  return new Intl.DateTimeFormat(document.documentElement.lang, {
    ...options, timeZone:timeZonePreference(),
  }).format(new Date(value));
}
// A state from a feed that is late (public/status-tone.js): the badge, then when it was read. The time is today's unless
// a date says otherwise.
export function asOf(badge,time) {
  if (!time) return badge;
  const day=value=>formatTime(value,{dateStyle:'short'});
  const when=formatTime(time,day(time)===day(Date.now()) ? {timeStyle:'short'} : {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
  const late=element('span',null,'status-late');
  late.title=t('statusAsOfHint');
  late.append(badge,' ',element('small',t('statusAsOf',{time:when})));
  return late;
}

const services = Object.entries(serviceProfiles).map(([id, profile]) =>
  [profile.name, viewHref('network/' + id), 'navService_'+id, profile.category, null, null, profile.core.join(' · ')]);
// Each cloud provider's colour, for every element marked data-vendor (sources, maintenance, cards).
const vendorStyle = document.createElement('style');
vendorStyle.textContent = cloudProviders.map(provider=>'[data-vendor="'+provider.id+'"]{--about-dot:'+providerColor(provider.id)+'}').join('');
document.head.append(vendorStyle);
// A label is an i18n key, or a function for names that come from the registry in the current language.
const providers = cloudProviders.map(provider=>[()=>cloudName(provider.id,document.documentElement.lang,{short:true}),
  viewHref('incidents',{vendor:provider.id}),null,null,providerColor(provider.id),null,[provider.id,provider.name,...Object.values(provider.names || {})].join(' ')]);
// Place names people type in Chinese; English names and cloud region codes are matched by region-classification.js.
const regionAliases = {
  na:'美国 美东 美西 加拿大 墨西哥 弗吉尼亚 俄勒冈 俄亥俄 加州 硅谷 纽约 芝加哥 达拉斯 西雅图 洛杉矶 多伦多 蒙特利尔',
  sa:'巴西 圣保罗 智利 圣地亚哥 阿根廷 哥伦比亚 拉美',
  eu:'英国 伦敦 德国 法兰克福 法国 巴黎 荷兰 阿姆斯特丹 爱尔兰 都柏林 瑞典 斯德哥尔摩 意大利 米兰 西班牙 马德里 瑞士 苏黎世 波兰 华沙',
  mea:'中东 阿联酋 迪拜 阿布扎比 巴林 卡塔尔 多哈 以色列 特拉维夫 沙特 利雅得 南非 开普敦 约翰内斯堡 非洲',
  asia:'中国 北京 上海 广州 深圳 杭州 张家口 成都 香港 台湾 台北 日本 东京 大阪 韩国 首尔 新加坡 印度 孟买 海得拉巴 印尼 雅加达 泰国 曼谷 越南 马来西亚 吉隆坡 菲律宾',
  oc:'澳大利亚 澳洲 悉尼 墨尔本 新西兰 奥克兰',
};
const regions = siteRegionIds.map(id=>['navRegion_'+id,viewHref('region/'+id),null,null,null,null,regionAliases[id]]);
// Sub-regions are found by search (their names in every language, and the same kind of Chinese place names).
const subRegionAliases = {
  cn:'中国 北京 上海 广州 深圳 杭州 张家口 成都 乌兰察布 呼和浩特 青岛 河源 郑州',
  eastasia:'香港 澳门 台湾 台北 日本 东京 大阪 韩国 首尔',
  southasia:'印度 孟买 海得拉巴 新德里 金奈 巴基斯坦 孟加拉',
  seasia:'新加坡 印尼 雅加达 泰国 曼谷 越南 马来西亚 吉隆坡 柔佛 菲律宾 马尼拉',
  me:'阿联酋 迪拜 阿布扎比 巴林 卡塔尔 多哈 以色列 特拉维夫 沙特 利雅得',
  africa:'南非 开普敦 约翰内斯堡 尼日利亚 拉各斯 肯尼亚 内罗毕 埃及 开罗',
};
const subRegionItems = subRegions.map(({id,parent,names})=>[()=>regionName(id,document.documentElement.lang),viewHref('region/'+parent+'/'+id),
  null,null,null,null,[...Object.values(names),subRegionAliases[id]].join(' ')]);
const statusLinks = [['cloudHeading','/'],['incidents','/status/incidents'],['maintNav','/status/maintenance'],
  ['servicesNav','/status/services'],['reachNav','/status/services?group=reach'],['observeNav','/status/observe'],['region','/status/region/asia']];
// Every service page group, and every tracked service by name, so the menu and search cover all of them.
const serviceGroups = [...serviceCategories,'probe'].map(category=>['serviceGroup_'+category,viewHref('services',{category})]);
const statusServices = [
  ...Object.entries(serviceCatalog).map(([id,entry])=>[()=>localName(entry.names,document.documentElement.lang,entry.name),serviceHref(id),
    'serviceGroup_'+entry.category,null,null,null,[id,entry.name,...Object.values(entry.names || {}),new URL(entry.url).hostname,new URL(entry.probe).hostname].join(' ')]),
  ...Object.entries(probeOnlyCatalog).map(([id,entry])=>[()=>localName(entry.names,document.documentElement.lang,entry.name),serviceHref(id),'serviceGroup_'+(entry.category || 'probe'),null,null,null,
    [id,entry.name,...Object.values(entry.names || {}),new URL(entry.probe).hostname].join(' ')]),
];
const overview = ['checkOverview','/check'];
const split = [['splitCountry','/check/split/country','navCountryHint'],['splitMajor','/check/split/major','navMajorHint']];
const hosts = ['hostList','/check/hosts'];
// Words people type for these pages, in every interface language.
const exitWords = '我的ip 我的 ip 本机ip 本机 ip 查ip 查 ip 公网ip my ip myip what is my ip mi ip cuál es mi ip vpn 代理 梯子 proxy';
const leakWords = 'vpn 代理 泄漏 dns leak webrtc leak proxy fuga';
const reachWords = 'is it down is it up is my site up down for everyone or just me site down website down not loading 打不开 挂了 崩了 宕机 网站打不开 网站挂了 访问不了 está caído está caída no funciona no carga';
const mine = [['exit','/me',null,null,null,null,exitWords],['speed','/me/speed'],['cloudLatency','/me/cloud'],['leaks','/me/leak',null,null,null,null,leakWords],['device','/me/device'],['directory','/me/dir']];
const tools = [
  ['navQuery',[['ip','/tools/ip'],['dns','/tools/dns'],['gdns','/tools/gdns'],['whois','/tools/whois'],['bgp','/tools/bgp'],['asnTool','/tools/asn'],
    ['cidrTool','/tools/cidr'],['bulkTool','/tools/bulk']]],
  ['navProbes',[['gping','/tools/gping'],['trace','/tools/trace'],['mtr','/tools/mtr'],['gtrace','/tools/gtrace']]],
  ['navPorts',[['port','/tools/port'],['scan','/tools/scan']]],
  ['navWeb',[['reachTool','/tools/reach',null,null,null,null,reachWords],['http','/tools/http'],['ghttp','/tools/ghttp'],['cdn','/tools/cdn']]],
];
const categories = ['assistant','api','cloud','dev'].map(category=>
  ['serviceCategory'+category[0].toUpperCase()+category.slice(1),services.filter(item=>item[3]===category)]);
const menus = {
  // Providers live in the menu, search and the overview's provider list; the tab row stays one line of pages.
  status: [[null,statusLinks]],
  // One row of pages: the services are picked on the single-check page itself.
  checks: [[null,[overview,...split,['singleCheck','/check/claude'],hosts]]],
  mine: [[null,mine]],
  tools,
};
const megaMenus = {
  ...menus,
  status: [['navPages',statusLinks.slice(0,-1)],['navProviders',providers],['navServiceGroups',serviceGroups],['region',regions]],
  mine: [['mine',mine]],
  checks: [['splitNav',split],...categories],
};
const commands = [
  ['navPages',[...statusLinks.slice(0,-1),overview,...split,hosts,['watch','/watch'],['about','/about']]],
  ['mine',mine],['navProviders',providers],['navStatusServices',statusServices],['region',[...regions,...subRegionItems]],['navServices',services],
  ['tools',tools.flatMap(([,items])=>items)],
  ['navActions',[['requestService',openServiceRequest],['navSwitchTheme',switchTheme],['navSwitchLanguage',switchLanguage]]],
];

const label = key=>typeof key === 'function' ? key() : t(key);
function anchor([key, href, , , color]) {
  const link = document.createElement('a');
  link.href = href;
  link.textContent = href==='/' && key==='cloudHeading' ? t('overview') : label(key);
  if (color) {
    const dot = document.createElement('span');
    dot.className = 'nav-provider-dot';
    dot.style.backgroundColor = color;
    link.prepend(dot);
  }
  return link;
}
// How well a menu entry matches, in every language loaded; 0 when it does not (search-match.js).
function matches(item, query, group) {
  const [name,url,description,,,,words] = item;
  const all = [...dictionaries.values()];
  return relevance(query,{
    names: typeof name === 'function' ? [name()] : all.map(copy=>copy[name] || name),
    words: [typeof url === 'string' ? url.split('/').at(-1) : '', words],
    about: all.flatMap(copy=>[copy[description], copy[group]]),
  });
}
function section() {
  const [page, sub] = route().parts;
  if (page === 'mine' || (page === 'network' && sub === 'checks')) return 'mine';
  if (page === 'network' || page === 'split') return 'checks';
  if (page === 'tools') return 'tools';
  if (['watch','about','shared'].includes(page)) return page;
  return 'status';
}
let shownMenu;
function renderMega() {
  const nav = $('megaMenu').querySelector('nav');
  const search = $('serviceMenuSearch');
  const query = shownMenu==='checks' ? search.value.trim() : '';
  const blocks = [];
  for (const [group,items] of megaMenus[shownMenu]) {
    const matchesQuery = items.filter(item=>!query || matches(item,query,group));
    if (!matchesQuery.length) continue;
    const column = document.createElement('section');
    const title = document.createElement('h2');
    title.textContent = t(group);
    column.append(title);
    for (const item of matchesQuery) {
      const link = anchor(item);
      if (item[2]) {
        const detail = document.createElement('small');
        detail.textContent = t(item[2]);
        link.append(detail);
      }
      column.append(link);
    }
    blocks.push(column);
  }
  if (!blocks.length) {
    const empty = document.createElement('p');
    empty.textContent = t('noMatch');
    blocks.push(empty);
  }
  nav.replaceChildren(...blocks);
}
function toggleMenu(key) {
  shownMenu = shownMenu === key ? null : key;
  const panel = $('megaMenu');
  panel.hidden = !shownMenu;
  panel.dataset.section = shownMenu || '';
  for (const control of document.querySelectorAll('[data-menu]')) {
    control.setAttribute('aria-expanded', String(control.dataset.menu === shownMenu));
  }
  if (!shownMenu) return;
  $('serviceMenuBar').hidden = shownMenu !== 'checks';
  $('serviceMenuSearch').value = '';
  $('serviceMenuCount').textContent = t('navServiceCount',{n:services.length});
  renderMega();
}
function renderNav() {
  const active = section();
  // Each top-level section has its own color (theme.css).
  document.documentElement.dataset.section = active || 'status';
  const {parts, params} = route();
  const [page, sub] = parts;
  const target = page==='tools' && !sub ? '/tools/ip' : page==='mine' && !sub ? '/me' :
    page==='network' && sub==='checks' ? '/me/leak' : page==='split' && !sub ? '/check/split/country' :
    page==='services' && ['reach','china'].includes(params.get('group')) ? '/status/services?group=reach' : page==='shared' || page==='notfound' ? null : viewHref(parts.join('/'));
  const selectedProvider = page==='incidents' && params.getAll('vendor').length===1 ? params.get('vendor') : null;
  const groups = menus[active] || [];
  $('subNav').parentElement.hidden = !groups.length;
  $('subNav').replaceChildren(...groups.map(([heading,items])=>{
    const group = document.createElement('div');
    group.className = 'subnav-group';
    if (heading) {
      const label = document.createElement('span');
      label.className = 'nav-group-label';
      label.textContent = t(heading);
      group.append(label);
    }
    for (const item of items) {
      const link = anchor(item);
      if (item[0]==='singleCheck' && page==='network' && Object.hasOwn(serviceProfiles,sub)) {
        link.href=viewHref('network/'+sub);
        link.setAttribute('aria-current','page');
      }
      if ((item[1]===target && !selectedProvider) || (page==='region' && item[0]==='region') ||
        (selectedProvider && item[1]===viewHref('incidents',{vendor:selectedProvider}))) link.setAttribute('aria-current','page');
      group.append(link);
    }
    return group;
  }));
  // On narrow screens the sub-navigation scrolls sideways; keep the current page's link in view.
  const nav = $('subNav');
  const current = nav.querySelector('[aria-current]');
  if (current && nav.scrollWidth > nav.clientWidth) {
    const offset = current.getBoundingClientRect().left - nav.getBoundingClientRect().left;
    nav.scrollLeft += offset - 16;
  }
  const bottom = [
    ['status','mobileStatus','/'], ['checks','mobileChecks','/check'], ['mine','mine','/me'],
    ['tools','mobileTools','/tools'], ['watch','mobileWatch','/watch'],
  ];
  $('bottomNav').replaceChildren(...bottom.map(([sectionId,label,href]) => {
    const link = anchor([label,href]);
    const namespace = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(namespace,'svg');
    const symbol = document.createElementNS(namespace,'use');
    icon.setAttribute('aria-hidden','true');
    icon.setAttribute('focusable','false');
    symbol.setAttribute('href','#shell-'+sectionId);
    icon.append(symbol);
    link.prepend(icon);
    if (sectionId === active) link.setAttribute('aria-current', 'page');
    return link;
  }));
  for (const link of document.querySelectorAll('[data-nav]')) {
    link.setAttribute('aria-label',t(link.dataset.nav));
    if (link.dataset.nav === active) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
}
export function isFollowed(id) { return followed.has(id); }
export function followedKeys() { return [...followed]; }
export function toggleFollow(id) {
  const add=!isFollowed(id);
  followed=readFollowed([...followed]);
  if (add) followed.add(id);
  else followed.delete(id);
  save(watchKey, [...followed]);
  renderWatch();
  document.dispatchEvent(new Event('isup-watch'));
}
window.addEventListener('storage',event=>{
  if (event.key!==watchKey && event.key!==null) return;
  followed=readFollowed();
  renderWatch();
  document.dispatchEvent(new Event('isup-watch'));
});
function renderWatch() {
  const badge = $('watchCount');
  badge.hidden = !followed.size;
  badge.textContent = followed.size;
  $('watchLink').setAttribute('aria-label',followed.size ? t('watchListCount',{n:followed.size}) : t('watch'));
}

// Tools whose name has another key than their address.
const toolLabels = {asn:'asnTool',cidr:'cidrTool',reach:'reachTool'};
let choice = 0;
let searchItems = [];
function selectCommand(scroll = false) {
  const previous = $('paletteResults').querySelector('[aria-selected="true"]');
  previous?.removeAttribute('data-selected');
  previous?.setAttribute('aria-selected','false');
  const selected = searchItems[choice];
  if (!selected) {
    $('paletteQuery').removeAttribute('aria-activedescendant');
    return;
  }
  selected.dataset.selected = '';
  selected.setAttribute('aria-selected','true');
  $('paletteQuery').setAttribute('aria-activedescendant',selected.id);
  if (scroll) selected.scrollIntoView({block:'nearest'});
}
// The entries that match, the best first, in groups led by the one with the best entry.
function searchGroups(query) {
  return commands.map(([group,items])=>{
    // A typed place or region code ("Tokyo", "ap-south-1") finds its region and sub-region.
    const place = group==='region' && query.length>=3 ? areas([query]) : null;
    const placeLinks = new Set(place ? [...place.regions.map(id=>viewHref('region/'+id)),
      ...place.subregions.map(id=>viewHref('region/'+subRegionParent(id)+'/'+id))] : []);
    const ranked = items.map(item=>[item, !query ? 1 : placeLinks.has(item[1]) ? 4 : matches(item,query,group)])
      .filter(([,rank])=>rank).sort((a,b)=>b[1]-a[1]);
    return {group,options:ranked.map(([item])=>item),best:ranked[0]?.[1]};
  }).filter(({options})=>options.length).sort((a,b)=>b.best-a.best);
}
function renderSearch() {
  const query = $('paletteQuery').value.trim();
  const direct = queryTools(query);
  let groups = searchGroups(query);
  const subject = groups.length || direct.length ? '' : askedAbout(query);
  if (subject) groups = searchGroups(subject);
  if (direct.length) groups.unshift({group:'navQuery',options:direct.map(([id,params])=>[toolLabels[id] || id,viewHref('tools/'+id,params),null,null,null,query])});
  searchItems = [];
  const sections = [];
  for (const {group,options} of groups) {
    const section = document.createElement('div');
    section.setAttribute('role','group');
    section.setAttribute('aria-label',t(group));
    const heading = document.createElement('div');
    heading.className = 'palette-group-label';
    heading.setAttribute('aria-hidden','true');
    heading.textContent = t(group);
    section.append(heading);
    for (const [key,href,description,,,target] of options) {
      const option = document.createElement(typeof href === 'function' ? 'button' : 'a');
      option.className = 'palette-option';
      option.id = 'palette-option-'+searchItems.length;
      option.tabIndex = -1;
      option.setAttribute('role','option');
      option.setAttribute('aria-selected','false');
      const name = document.createElement('strong');
      name.textContent = target ? t('navTarget',{tool:label(key),target}) : label(key);
      option.append(name);
      if (description) {
        const detail = document.createElement('small');
        detail.textContent = t(description);
        option.append(detail);
      }
      if (typeof href === 'function') {
        option.type = 'button';
        option.onclick = ()=>{
          $('palette').close();
          href();
        };
      } else option.href = href;
      section.append(option);
      searchItems.push(option);
    }
    sections.push(section);
  }
  $('paletteResults').replaceChildren(...sections);
  $('paletteResults').scrollTop = 0;
  $('paletteEmpty').hidden = !!searchItems.length;
  selectCommand();
}
function openSearch() {
  if ($('palette').open) return;
  $('settings').close();
  $('serviceRequest').close();
  if (shownMenu) toggleMenu(shownMenu);
  $('paletteQuery').value = '';
  choice = 0;
  renderSearch();
  loadAllDictionaries(() => { if ($('palette').open) renderSearch(); });
  $('palette').showModal();
  $('paletteQuery').focus();
}
function switchTheme() {
  const dark = settings.theme === 'dark' || settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches;
  updatePreference('theme',dark ? 'light' : 'dark');
}
// Steps to the next language in the registry.
function switchLanguage() {
  const current = languageIds.indexOf(baseLanguage(document.documentElement.lang));
  updatePreference('language',languageIds[(current + 1) % languageIds.length]);
}

let serviceRequestStatus = '';
let submissionId;
function showRequestStatus(key) {
  serviceRequestStatus = key;
  $('serviceRequestStatus').textContent = key ? t(key) : '';
  $('serviceRequestStatus').hidden = !key;
}
$('serviceRequestForm').addEventListener('input',()=>{ submissionId = null; });
$('serviceRequestForm').addEventListener('submit',async event=>{
  event.preventDefault();
  const form = event.currentTarget;
  const button = $('serviceRequestSubmit');
  if (button.disabled) return;
  const input = Object.fromEntries([...new FormData(form)].map(([key,value])=>[key,value.trim()]));
  if (!input.name || !/^https:\/\//i.test(input.url)) {
    showRequestStatus('requestServiceInvalid');
    return;
  }
  const id = submissionId ||= crypto.randomUUID();
  for (const field of form.elements) field.disabled = true;
  showRequestStatus('requestServiceSending');
  try {
    const response = await fetch('/api/services/suggest',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...input,id}),
    });
    if (!response.ok) {
      showRequestStatus(response.status===429 ? 'requestServiceLimited' :
        response.status===400 ? 'requestServiceInvalid' : 'requestServiceUnavailable');
      return;
    }
    form.reset();
    submissionId = null;
    form.hidden = true;
    $('serviceRequestDone').hidden = false;
    showRequestStatus('requestServiceSaved');
    if ($('serviceRequest').open) $('serviceRequestDone').querySelector('button').focus();
  } catch {
    showRequestStatus('requestServiceUnavailable');
  } finally {
    for (const field of form.elements) field.disabled = false;
  }
});

function openServiceRequest() {
  const dialog = $('serviceRequest');
  if (dialog.open) return;
  const trigger = document.activeElement;
  if (shownMenu) {
    document.querySelector('[data-menu="' + shownMenu + '"]').focus();
    toggleMenu(shownMenu);
  } else if (trigger.closest('#palette')) $('openSearch').focus();
  if ($('serviceRequestForm').hidden) {
    $('serviceRequestForm').hidden = false;
    $('serviceRequestDone').hidden = true;
    showRequestStatus('');
  }
  dialog.showModal();
}
// The language choices in Settings: "follow the browser", then every language in the registry.
{
  const group = document.querySelector('#settings input[name=language][value=system]')?.closest('.settings-segments');
  for (const input of group?.querySelectorAll('input[name=language]:not([value=system])') || []) input.closest('label').remove();
  for (const language of languages) {
    const choice = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'language';
    input.value = language.id;
    const name = document.createElement('span');
    name.textContent = language.label;
    name.lang = language.htmlLang;
    choice.append(input,name);
    group?.append(choice);
  }
}
function applySettings() {
  const initial = languageQuery();
  const language = preferredLanguage();
  if (!dictionaries.has(language)) {
    // Switching to a language that has not loaded yet: apply once it arrives.
    void loadDictionary(language).then(applySettings, () => {});
    return;
  }
  document.documentElement.lang = languageOf(language).htmlLang;
  document.documentElement.dataset.theme = settings.theme;
  for (const input of $('settings').querySelectorAll('input[type=radio]')) {
    input.checked = input.value === (input.name === 'language' && initial || settings[input.name]);
  }
  for (const element of document.querySelectorAll('[data-copy]')) element.textContent = t(element.dataset.copy);
  for (const element of document.querySelectorAll('[data-copy-placeholder]')) element.placeholder = t(element.dataset.copyPlaceholder);
  for (const element of document.querySelectorAll('[data-copy-aria-label]')) element.setAttribute('aria-label',t(element.dataset.copyAriaLabel));
  renderNav();
  renderWatch();
  showRequestStatus(serviceRequestStatus);
  if (shownMenu) renderMega();
  document.dispatchEvent(new Event('isup-settings'));
}
function languageQuery() {
  const lang = new URLSearchParams(location.search).get('lang');
  return languageIds.includes(lang) ? lang : null;
}
function updatePreference(key,value) {
  settings[key] = value;
  if (key === 'language') {
    const url = new URL(location.href);
    url.searchParams.delete('lang');
    history.replaceState(null,'',url);
  }
  save(settingsKey,settings);
  applySettings();
}
$('settings').addEventListener('change',event=>{
  const input = event.target;
  if (input.matches('input[type=radio]')) updatePreference(input.name,input.value);
});
function closeFromBackdrop(event) {
  const dialog = event.currentTarget;
  if (event.target !== dialog) return;
  const {top,left,right,bottom} = dialog.getBoundingClientRect();
  if (event.clientY < top || event.clientY > bottom || event.clientX < left || event.clientX > right) dialog.close();
}
for (const id of ['settings','palette','serviceRequest']) $(id).addEventListener('click',closeFromBackdrop);
$('openSettings').onclick = ()=>{
  if (shownMenu) toggleMenu(shownMenu);
  $('settings').showModal();
  $('settings').querySelector('input:checked')?.focus();
};
$('info').onclick = $('footerPrivacy').onclick = ()=>$('guide').showModal();
$('openSearch').onclick = $('footerSearch').onclick = openSearch;
function showStatusPopover(open) {
  $('statusPopover').hidden = !open;
  $('statusInfo').setAttribute('aria-expanded',String(open));
}
$('statusInfo').onclick = ()=>showStatusPopover($('statusPopover').hidden);
for (const trigger of document.querySelectorAll('[data-menu]')) trigger.onclick = ()=>toggleMenu(trigger.dataset.menu);
document.addEventListener('click', event => {
  if (shownMenu && !event.target.closest('[data-menu], #megaMenu')) toggleMenu(shownMenu);
  if (!$('statusPopover').hidden && !event.target.closest('.source-info')) showStatusPopover(false);
});
document.addEventListener('keydown', event=>{
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    openSearch();
  } else if (event.key === 'Escape' && $('palette').open) {
    event.preventDefault();
    $('palette').close();
  } else if (event.key === 'Escape' && !$('statusPopover').hidden) {
    showStatusPopover(false);
    $('statusInfo').focus();
  } else if (event.key === 'Escape' && shownMenu) {
    const trigger = document.querySelector('[data-menu="' + shownMenu + '"]');
    toggleMenu(shownMenu);
    trigger.focus();
  }
});
$('serviceMenuSearch').oninput = () => {
  renderMega();
  loadAllDictionaries(() => { if (shownMenu) renderMega(); });
};
for (const trigger of document.querySelectorAll('[data-request-service]')) trigger.onclick = openServiceRequest;
$('paletteQuery').oninput = ()=>{choice=0;renderSearch();};
$('paletteQuery').onkeydown = event=>{
  if (!searchItems.length || event.isComposing) return;
  if (['ArrowUp','ArrowDown'].includes(event.key)) {
    event.preventDefault();
    choice = Math.max(0,Math.min(searchItems.length-1,choice + (event.key==='ArrowUp' ? -1 : 1)));
    selectCommand(true);
  } else if (event.key === 'Enter') {
    event.preventDefault();
    searchItems[choice].click();
  }
};
// A modal left open across a route change would cover the new view and swallow its clicks.
function closeDialogsOnNavigate() {
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  if (shownMenu) toggleMenu(shownMenu);
}
onRoute(()=>{closeDialogsOnNavigate();renderNav();});
const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';
for (const label of document.querySelectorAll('[data-shortcut]')) label.textContent = shortcut;
applySettings();
