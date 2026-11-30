// Server side of page routing. Every HTML navigation goes through here so that:
// - known routes get the SPA shell with route-specific <title>, description, canonical and Open Graph tags;
// - unknown routes get the same shell with HTTP 404 (the client renders its not-found view);
// - legacy incident permalinks ("/incidents/vendor:id") redirect to the colon-free form.
import {serviceProfiles} from '../public/service-profiles.js';
import {regionIds} from '../public/region-history.js';
import {baseLanguage,defaultLanguage,languageIds,languageOf,languages,siteRegions} from '../public/registry.js';
import {incidentIdFromPath,incidentPath} from '../public/incident-path.js';

export const origin = 'https://isup.today';
const site = 'isup.today';

const meta = {
  cloud: {zh: {title: '全球云服务状态', description: 'AWS、Azure、Google Cloud、Cloudflare、阿里云、腾讯云官方状态、事件与区域影响一页看全。'},
    en: {title: 'Global cloud status', description: 'Official status, incidents and regional impact for AWS, Azure, Google Cloud, Cloudflare, Alibaba Cloud and Tencent Cloud.'}},
  incidents: {zh: {title: '云服务事件', description: '按厂商、区域和时间筛选六家云厂商公开通报的事件。'},
    en: {title: 'Cloud incidents', description: 'Filter public incident reports from six cloud providers by vendor, region and time.'}},
  incident: {zh: {title: '事件详情', description: '云厂商公开通报的事件详情与时间线。'},
    en: {title: 'Incident', description: 'Details and timeline of a public cloud incident report.'}},
  maint: {zh: {title: '计划维护', description: '未来 7 天云厂商公布的维护窗口，可订阅日历。'},
    en: {title: 'Scheduled maintenance', description: 'Maintenance windows published by cloud providers for the next 7 days, with calendar feeds.'}},
  ai: {zh: {title: 'AI 服务官方状态', description: 'Anthropic、OpenAI、Google AI、DeepSeek、Amazon Bedrock、Mistral、Hugging Face 等 AI 服务官方状态与组件。'},
    en: {title: 'AI service status', description: 'Official status and components for Anthropic, OpenAI, Google AI, DeepSeek, Amazon Bedrock, Mistral, Hugging Face and more.'}},
  services: {zh: {title: '服务状态', description: 'AI、代码托管、软件包、部署、算力、CDN、监控与通信等 50 多项服务的官方状态、独立探测和各地区可达性。'},
    en: {title: 'Service status', description: 'Official status, independent probes and reachability by region for 50+ AI, developer and infrastructure services.'}},
  observe: {zh: {title: '独立观测', description: '多地公网探针定时检查云厂商端点的异常线索。'},
    en: {title: 'Independent observations', description: 'Scheduled multi-region probes of cloud provider endpoints.'}},
  region: {zh: {title: '区域状态', description: '按地区查看各云厂商近 30 天事件。'},
    en: {title: 'Regional status', description: 'Cloud provider incidents by region over the last 30 days.'}},
  network: {zh: {title: '服务出口 IP 检测', description: '在浏览器内检测 Claude、ChatGPT 等服务看到的出口 IP，比较各地区出口是否一致。'},
    en: {title: 'Service egress IP check', description: 'Check which egress IP services such as Claude and ChatGPT see from your browser.'}},
  split: {zh: {title: '分流检测', description: '检测不同国家和主要服务的站点分别走哪个出口。'},
    en: {title: 'Split routing check', description: 'See which egress each country and major service takes.'}},
  mine: {zh: {title: '我的网络', description: '本机出口、IPv4/IPv6、DNS 与 WebRTC 泄露检测、测速和设备信息。'},
    en: {title: 'My network', description: 'Your egress IP, IPv4/IPv6, DNS and WebRTC leak tests, speed test and device details.'}},
  tools: {zh: {title: '网络工具', description: 'IP 归属、DNS、WHOIS、BGP、全球 Ping、路由追踪、MTR、端口与 HTTP 检测。'},
    en: {title: 'Network tools', description: 'IP ownership, DNS, WHOIS, BGP, global ping, traceroute, MTR, port and HTTP checks.'}},
  watch: {zh: {title: '关注与提醒', description: '关注云厂商、区域和服务，通过邮件、Webhook、Telegram、浏览器推送或 RSS 接收提醒。'},
    en: {title: 'Watch & alerts', description: 'Follow providers, regions and services and get alerts by email, webhook, Telegram, push or RSS.'}},
  about: {zh: {title: '数据与方法', description: '状态源、结论等级、开放 API、隐私说明与本站运行状态。'},
    en: {title: 'Data & methods', description: 'Status sources, evidence levels, public API, privacy and site health.'}},
  shared: {zh: {title: '分享结果', description: 'isup.today 检测结果快照。'},
    en: {title: 'Shared result', description: 'A snapshot of an isup.today measurement.'}},
  notfound: {zh: {title: '页面不存在', description: '找不到这个页面。'},
    en: {title: 'Page not found', description: 'This page does not exist.'}},
};
const toolNames = {ip: 'IP 地址归属', dns: 'DNS 查询', gdns: '全球 DNS', whois: 'WHOIS', bgp: 'BGP 路由', gping: '全球 Ping',
  ping: '全球 Ping', trace: '路由追踪', mtr: 'MTR', gtrace: '全球路由追踪', port: 'TCP 端口', scan: '端口扫描', http: 'HTTP 检测'};
const toolNamesEn = {ip: 'IP ownership', dns: 'DNS lookup', gdns: 'Global DNS', whois: 'WHOIS', bgp: 'BGP routes', gping: 'Global ping',
  ping: 'Global ping', trace: 'Traceroute', mtr: 'MTR', gtrace: 'Global traceroute', port: 'TCP port', scan: 'Port scan', http: 'HTTP check'};
const mineNames = {exit: ['本机出口', 'My egress'], speed: ['测速', 'Speed test'], leak: ['泄露检测', 'Leak test'],
  device: ['设备信息', 'Device details'], dir: ['主机与目录', 'Hosts & directory']};
const regionNames = {...Object.fromEntries(siteRegions.map(region=>[region.id,[region.names.zh,region.names.en]])),
  global: ['全球', 'Global'], unspecified: ['未注明区域', 'Unspecified region']};

const named = (base, zhName, enName) => ({
  zh: {...base.zh, title: zhName},
  en: {...base.en, title: enName},
});

// Returns {key, meta, indexable} for a known page route, or null.
export function pageRoute(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (path === '/') return {key: 'cloud', meta: meta.cloud, indexable: true};
  if (path === '/observe' || path === '/status/observe') return {key: 'observe', meta: meta.observe, indexable: true};
  if (path === '/status/ai') return {key: 'ai', meta: meta.ai, indexable: true};
  if (path === '/status/services') return {key: 'services', meta: meta.services, indexable: true};
  if (path === '/status/maintenance') return {key: 'maint', meta: meta.maint, indexable: true};
  if (path === '/status/incidents') return {key: 'incidents', meta: meta.incidents, indexable: true};
  let match = /^\/status\/region\/([a-z]+)$/.exec(path);
  if (match && regionIds.includes(match[1])) {
    const [zhName, enName] = regionNames[match[1]];
    return {key: 'region', meta: named(meta.region, zhName + ' · 区域状态', enName + ' · Regional status'), indexable: true};
  }
  if (path === '/check') return {key: 'network', meta: meta.network, indexable: true};
  if (path === '/check/split' || path === '/check/split/country' || path === '/check/split/major') {
    return {key: 'split', meta: meta.split, indexable: true};
  }
  match = /^\/check\/([a-z]+)$/.exec(path);
  if (match && (Object.hasOwn(serviceProfiles, match[1]) || ['hosts', 'checks', 'rules'].includes(match[1]))) {
    const service = serviceProfiles[match[1]];
    return {key: 'network', meta: service ? named(meta.network, service.name + ' 出口 IP 检测', service.name + ' egress IP check') : meta.network,
      indexable: true};
  }
  if (path === '/me') return {key: 'mine', meta: named(meta.mine, ...mineNames.exit), indexable: true};
  match = /^\/me\/([a-z]+)$/.exec(path);
  if (match && Object.hasOwn(mineNames, match[1])) return {key: 'mine', meta: named(meta.mine, ...mineNames[match[1]]), indexable: true};
  if (path === '/tools') return {key: 'tools', meta: meta.tools, indexable: true};
  match = /^\/tools\/([a-z]+)$/.exec(path);
  if (match && Object.hasOwn(toolNames, match[1])) {
    return {key: 'tools', meta: named(meta.tools, toolNames[match[1]], toolNamesEn[match[1]]), indexable: true};
  }
  if (path === '/about' || /^\/about\/(api|privacy|health)$/.test(path)) return {key: 'about', meta: meta.about, indexable: true};
  if (path === '/watch') return {key: 'watch', meta: meta.watch, indexable: true};
  if (/^\/r\/[^/]+$/.test(path) || /^\/t\/[^/]+\/[^/]+$/.test(path)) return {key: 'shared', meta: meta.shared, indexable: false};
  const incident = incidentIdFromPath(path);
  if (incident) return {key: 'incident', meta: meta.incident, indexable: true, incident};
  return null;
}

export const sitemapPaths = [
  '/', '/status/incidents', '/status/maintenance', '/status/ai', '/status/services', '/status/observe',
  ...regionIds.filter(id => id !== 'unspecified').map(id => '/status/region/' + id),
  '/check', '/check/split/country', '/check/split/major', ...Object.keys(serviceProfiles).map(id => '/check/' + id), '/check/rules',
  '/me', '/me/leak', '/me/speed', '/me/device',
  ...Object.keys(toolNames).filter(id => id !== 'ping').map(id => '/tools/' + id),
  '/watch', '/about',
];

export function robots() {
  const body = ['User-agent: *', 'Allow: /', 'Disallow: /api/', 'Disallow: /r/', 'Disallow: /t/', '', 'Sitemap: ' + origin + '/sitemap.xml', ''].join('\n');
  return new Response(body, {headers: {'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600'}});
}

export function sitemap() {
  const urls = sitemapPaths.map(path => '  <url><loc>' + origin + path + '</loc></url>').join('\n');
  const body = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls + '\n</urlset>\n';
  return new Response(body, {headers: {'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600'}});
}

const escapeAttr = value => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// English is the default; Chinese is served for ?lang=zh or when the browser prefers Chinese.
// Pages in the default language have no ?lang; every other language is ?lang=<id>.
const languageUrl = (base, lang) => lang === defaultLanguage ? base : base + '?lang=' + lang;

export function pageLanguage(url, acceptLanguage = '') {
  const query = url.searchParams.get('lang');
  if (languageIds.includes(query)) return query;
  const preferences = acceptLanguage.split(',').map((part, index) => {
    const [tag, ...params] = part.trim().toLowerCase().split(';');
    const q = Number(params.find(param => param.trim().startsWith('q='))?.split('=')[1] ?? 1);
    return {tag, q: Number.isFinite(q) ? q : 0, index};
  }).filter(item => item.tag && item.q > 0).sort((a, b) => b.q - a.q || a.index - b.index);
  const first = preferences.find(item => baseLanguage(item.tag) || item.tag === '*');
  return baseLanguage(first?.tag) || defaultLanguage;
}

export function headTags({title, description, canonical, locale, indexable, image}) {
  const tags = [
    `<link rel="canonical" href="${escapeAttr(canonical)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${site}">`,
    `<meta property="og:title" content="${escapeAttr(title)}">`,
    `<meta property="og:description" content="${escapeAttr(description)}">`,
    `<meta property="og:url" content="${escapeAttr(canonical)}">`,
    `<meta property="og:locale" content="${locale}">`,
    `<meta property="og:image" content="${escapeAttr(image)}">`,
    `<meta name="twitter:card" content="summary">`,
    `<meta name="twitter:title" content="${escapeAttr(title)}">`,
    `<meta name="twitter:description" content="${escapeAttr(description)}">`,
  ];
  if (indexable) {
    const base = canonical.split('?')[0];
    tags.push(...languages.map(language => `<link rel="alternate" hreflang="${language.htmlLang}" href="${escapeAttr(languageUrl(base, language.id))}">`),
      `<link rel="alternate" hreflang="x-default" href="${escapeAttr(base)}">`);
  } else {
    tags.push('<meta name="robots" content="noindex, nofollow">');
  }
  return tags.join('');
}

// Looks up an incident title from the already-cached official sources; never blocks the page for long.
async function incidentTitle(id, loadCloud, timeoutMs = 1500) {
  const vendor = id.split(':')[0];
  if (!loadCloud) return null;
  try {
    const source = await Promise.race([loadCloud(vendor), new Promise(resolve => setTimeout(() => resolve(null), timeoutMs))]);
    return source?.incidents?.find(event => event.id === id) || null;
  } catch {
    return null;
  }
}

export async function pageResponse(request, env, {loadCloud} = {}) {
  const url = new URL(request.url);
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, {status: 405, headers: {Allow: 'GET, HEAD'}});
  // Legacy incident permalinks with a colon: redirect once to the colon-free form.
  if (/^\/incidents\/[^/]*(:|%3a)/i.test(url.pathname)) {
    const id = incidentIdFromPath(url.pathname);
    if (id) return Response.redirect(new URL(incidentPath(id) + url.search, url).href, 301);
  }
  const page = pageRoute(url.pathname);
  const lang = pageLanguage(url, request.headers.get('Accept-Language') || '');
  let {title, description} = (page?.meta ?? meta.notfound)[lang] ?? (page?.meta ?? meta.notfound).en;
  if (page?.incident) {
    const event = await incidentTitle(page.incident, loadCloud);
    if (event?.title) {
      title = event.title;
      if (event.summary) description = String(event.summary).slice(0, 200);
    }
  }
  const fullTitle = title + ' · ' + site;
  const canonicalPath = page ? (url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : '/') : url.pathname;
  const canonical = languageUrl(origin + canonicalPath, lang);
  const shell = await env.ASSETS.fetch(new Request(new URL('/', url), {headers: {Accept: 'text/html'}}));
  if (!shell.ok) return shell;
  const head = headTags({title: fullTitle, description, canonical, locale: languageOf(lang).ogLocale,
    indexable: Boolean(page?.indexable), image: origin + '/media/app-512.png'});
  const rewritten = new HTMLRewriter()
    .on('html', {element: element => element.setAttribute('lang', languageOf(lang).htmlLang)})
    .on('title', {element: element => element.setInnerContent(fullTitle)})
    .on('meta[name="description"]', {element: element => element.setAttribute('content', description)})
    .on('head', {element: element => element.append(head, {html: true})})
    .transform(shell);
  const headers = new Headers(rewritten.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Vary', 'Accept-Language');
  headers.set('Content-Language', languageOf(lang).htmlLang);
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  if (!page?.indexable) headers.set('X-Robots-Tag', 'noindex, nofollow');
  headers.delete('Content-Length');
  // Copied from the internal fetch of the shell; it does not describe this response.
  headers.delete('cf-cache-status');
  return new Response(request.method === 'HEAD' ? null : rewritten.body, {status: page ? 200 : 404, headers});
}

export function apiNotFound() {
  return Response.json({error: 'notFound'}, {status: 404, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}});
}
