// Server side of page routing. Every HTML navigation goes through here so that:
// - known routes get the SPA shell with route-specific <title>, description, canonical and Open Graph tags;
// - unknown routes get the same shell with HTTP 404 (the client renders its not-found view);
// - legacy incident permalinks ("/incidents/vendor:id") redirect to the colon-free form.
import {serviceProfiles} from '../public/service-profiles.js';
import {regionIds} from '../public/region-history.js';
import {baseLanguage,defaultLanguage,languageIds,languageOf,languages,localName,siteRegions,subRegionParent,subRegions} from '../public/registry.js';
import {incidentIdFromPath,incidentPath} from '../public/incident-path.js';
import {route,sectionsOf} from '../public/routes.js';
import {sectionModules} from '../public/section-modules.js';
import {message} from './messages.mjs';
import {observationsEnabled} from './observations.mjs';
import {defaultOrigin,siteOrigin} from './site.mjs';

const site = 'isup.today';

const meta = {
  cloud: {zh: {title: '全球云服务状态', description: 'AWS、Azure、Google Cloud、Cloudflare、阿里云、腾讯云、Oracle、华为云、DigitalOcean、Akamai、OVHcloud 十一家云厂商的官方状态、事件与区域影响一页看全。'},
    en: {title: 'Global cloud status', description: 'Official status, incidents and regional impact for eleven cloud providers: AWS, Azure, Google Cloud, Cloudflare, Alibaba Cloud, Tencent Cloud, Oracle, Huawei Cloud, DigitalOcean, Akamai and OVHcloud.'},
    es: {title: 'Estado global de la nube', description: 'Estado oficial, incidentes e impacto regional de once proveedores de nube: AWS, Azure, Google Cloud, Cloudflare, Alibaba Cloud, Tencent Cloud, Oracle, Huawei Cloud, DigitalOcean, Akamai y OVHcloud.'}},
  incidents: {zh: {title: '云服务事件', description: '按厂商、区域和时间筛选十一家云厂商公开通报的事件。'},
    en: {title: 'Cloud incidents', description: 'Filter public incident reports from eleven cloud providers by vendor, region and time.'},
    es: {title: 'Incidentes en la nube', description: 'Filtra por proveedor, región y fecha los incidentes publicados por once proveedores de nube.'}},
  incident: {zh: {title: '事件详情', description: '云厂商公开通报的事件详情与时间线。'},
    en: {title: 'Incident', description: 'Details and timeline of a public cloud incident report.'},
    es: {title: 'Incidente', description: 'Detalles y cronología de un incidente publicado por un proveedor de nube.'}},
  maint: {zh: {title: '计划维护', description: '云厂商公布的维护窗口：未来 7 天的日历与完整列表，可订阅。'},
    en: {title: 'Scheduled maintenance', description: 'Maintenance windows published by cloud providers: the next 7 days, everything announced after them, and calendar feeds.'},
    es: {title: 'Mantenimiento programado', description: 'Ventanas de mantenimiento publicadas por los proveedores de nube: los próximos 7 días, todo lo anunciado después y calendarios suscribibles.'}},
  ai: {zh: {title: 'AI 服务官方状态', description: 'Anthropic、OpenAI、Google AI、DeepSeek、Amazon Bedrock、Mistral、Hugging Face 等 AI 服务官方状态与组件。'},
    en: {title: 'AI service status', description: 'Official status and components for Anthropic, OpenAI, Google AI, DeepSeek, Amazon Bedrock, Mistral, Hugging Face and more.'},
    es: {title: 'Estado de servicios de IA', description: 'Estado oficial y componentes de Anthropic, OpenAI, Google AI, DeepSeek, Amazon Bedrock, Mistral, Hugging Face y más.'}},
  services: {zh: {title: '服务状态', description: 'AI、代码托管、软件包、部署、算力、CDN、监控与通信等 50 多项服务的官方状态、独立探测和各地区可达性。'},
    en: {title: 'Service status', description: 'Official status, independent probes and reachability by region for 50+ AI, developer and infrastructure services.'},
    es: {title: 'Estado de servicios', description: 'Estado oficial, sondeos independientes y accesibilidad por región de más de 50 servicios de IA, desarrollo e infraestructura.'}},
  observe: {zh: {title: '独立观测', description: '多地公网探针定时检查云厂商端点的异常线索。'},
    en: {title: 'Independent observations', description: 'Scheduled multi-region probes of cloud provider endpoints.'},
    es: {title: 'Observaciones independientes', description: 'Sondeos programados desde varias regiones a los endpoints de los proveedores de nube.'}},
  region: {zh: {title: '区域状态', description: '按地区查看各云厂商近 30 天事件。'},
    en: {title: 'Regional status', description: 'Cloud provider incidents by region over the last 30 days.'},
    es: {title: 'Estado regional', description: 'Incidentes de los proveedores de nube por región en los últimos 30 días.'}},
  network: {zh: {title: '服务出口 IP 检测', description: '在浏览器内检测 Claude、ChatGPT 等服务看到的出口 IP，比较各地区出口是否一致。'},
    en: {title: 'Service egress IP check', description: 'Check which egress IP services such as Claude and ChatGPT see from your browser.'},
    es: {title: 'Comprobación de IP de salida', description: 'Comprueba qué IP de salida ven servicios como Claude y ChatGPT desde tu navegador.'}},
  split: {zh: {title: '分流检测', description: '检测不同国家和主要服务的站点分别走哪个出口。'},
    en: {title: 'Split routing check', description: 'See which egress each country and major service takes.'},
    es: {title: 'Comprobación de enrutamiento dividido', description: 'Mira qué salida usa cada país y cada servicio principal.'}},
  mine: {zh: {title: '我的网络', description: '本机出口、IPv4/IPv6、DNS 与 WebRTC 泄露检测、测速和设备信息。'},
    en: {title: 'My network', description: 'Your egress IP, IPv4/IPv6, DNS and WebRTC leak tests, speed test and device details.'},
    es: {title: 'Mi red', description: 'Tu IP de salida, IPv4/IPv6, pruebas de fugas DNS y WebRTC, test de velocidad y datos del dispositivo.'}},
  tools: {zh: {title: '网络工具', description: 'IP 归属、DNS、WHOIS、BGP、全球 Ping、路由追踪、MTR、端口与 HTTP 检测。'},
    en: {title: 'Network tools', description: 'IP ownership, DNS, WHOIS, BGP, global ping, traceroute, MTR, port and HTTP checks.'},
    es: {title: 'Herramientas de red', description: 'Titularidad de IP, DNS, WHOIS, BGP, ping global, traceroute, MTR y comprobaciones de puertos y HTTP.'}},
  watch: {zh: {title: '关注与提醒', description: '关注云厂商、区域和服务，通过邮件、Webhook、Telegram、浏览器推送或 RSS 接收提醒。'},
    en: {title: 'Watch & alerts', description: 'Follow providers, regions and services and get alerts by email, webhook, Telegram, push or RSS.'},
    es: {title: 'Seguimiento y alertas', description: 'Sigue proveedores, regiones y servicios y recibe alertas por correo, webhook, Telegram, push o RSS.'}},
  about: {zh: {title: '数据与方法', description: '状态源、结论等级、开放 API、隐私说明与本站运行状态。'},
    en: {title: 'Data & methods', description: 'Status sources, evidence levels, public API, privacy and site health.'},
    es: {title: 'Datos y métodos', description: 'Fuentes de estado, niveles de evidencia, API pública, privacidad y salud del sitio.'}},
  shared: {zh: {title: '分享结果', description: 'isup.today 检测结果快照。'},
    en: {title: 'Shared result', description: 'A snapshot of an isup.today measurement.'},
    es: {title: 'Resultado compartido', description: 'Una instantánea de una medición de isup.today.'}},
  notfound: {zh: {title: '页面不存在', description: '找不到这个页面。'},
    en: {title: 'Page not found', description: 'This page does not exist.'},
    es: {title: 'Página no encontrada', description: 'Esta página no existe.'}},
};
const toolNames = {ip: 'IP 地址归属', dns: 'DNS 查询', gdns: '全球 DNS', whois: 'WHOIS', bgp: 'BGP 路由', gping: '全球 Ping',
  ping: '全球 Ping', trace: '路由追踪', mtr: 'MTR', gtrace: '全球路由追踪', port: 'TCP 端口', scan: '端口扫描', http: 'HTTP 检测',
  ghttp: '全球 HTTP', cdn: 'CDN 节点', asn: 'ASN 分布', cidr: '子网计算', bulk: '批量 IP 查询', reach: '是不是只有我'};
const toolNamesEs = {ip: 'Titularidad de IP', dns: 'Consulta DNS', gdns: 'DNS global', whois: 'WHOIS', bgp: 'Rutas BGP', gping: 'Ping global',
  ping: 'Ping global', trace: 'Traceroute', mtr: 'MTR', gtrace: 'Traceroute global', port: 'Puerto TCP', scan: 'Escaneo de puertos', http: 'Comprobación HTTP',
  ghttp: 'HTTP global', cdn: 'Nodos CDN', asn: 'Distribución de ASN', cidr: 'Calculadora de subredes',
  bulk: 'Consulta de IP en lote', reach: '¿Solo me pasa a mí?'};
const toolNamesEn = {ip: 'IP ownership', dns: 'DNS lookup', gdns: 'Global DNS', whois: 'WHOIS', bgp: 'BGP routes', gping: 'Global ping',
  ping: 'Global ping', trace: 'Traceroute', mtr: 'MTR', gtrace: 'Global traceroute', port: 'TCP port', scan: 'Port scan', http: 'HTTP check',
  ghttp: 'Global HTTP', cdn: 'CDN nodes', asn: 'ASN distribution', cidr: 'Subnet calculator', bulk: 'Bulk IP lookup',
  reach: 'Is it just me?'};
const mineNames = {exit: {zh: '本机出口', en: 'My egress', es: 'Mi salida'}, speed: {zh: '测速', en: 'Speed test', es: 'Test de velocidad'},
  cloud: {zh: '云区域延迟', en: 'Cloud region latency', es: 'Latencia a regiones de nube'},
  leak: {zh: '泄露检测', en: 'Leak test', es: 'Prueba de fugas'}, device: {zh: '设备信息', en: 'Device details', es: 'Datos del dispositivo'},
  dir: {zh: '主机与目录', en: 'Hosts & directory', es: 'Hosts y directorio'}};
const regionNames = {...Object.fromEntries([...siteRegions, ...subRegions].map(region=>[region.id,region.names])),
  global: {zh: '全球', en: 'Global', es: 'Global'}, unspecified: {zh: '未注明区域', en: 'Unspecified region', es: 'Región no especificada'}};

// The base page's metadata with a title per language ({zh, en, es}); a language without one keeps the English title.
const named = (base, names) => Object.fromEntries(Object.entries(base).map(([lang, entry]) => [lang, {...entry, title: localName(names, lang)}]));
const suffixed = (names, suffixes) => Object.fromEntries(Object.keys(suffixes).map(lang => [lang, localName(names, lang) + suffixes[lang]]));

// Returns {key, meta, indexable} for a known page route, or null.
// `observe` is false while scheduled observation is not configured: the page still opens, but is not offered to crawlers.
export function pageRoute(pathname, {observe = true} = {}) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (path === '/') return {key: 'cloud', meta: meta.cloud, indexable: true};
  if (path === '/observe' || path === '/status/observe') return {key: 'observe', meta: meta.observe, indexable: observe};
  if (path === '/status/ai') return {key: 'ai', meta: meta.ai, indexable: true};
  if (path === '/status/services') return {key: 'services', meta: meta.services, indexable: true};
  if (path === '/status/maintenance') return {key: 'maint', meta: meta.maint, indexable: true};
  if (path === '/status/incidents') return {key: 'incidents', meta: meta.incidents, indexable: true};
  let match = /^\/status\/region\/([a-z]+)(?:\/([a-z]+))?$/.exec(path);
  if (match && regionIds.includes(match[1]) && (!match[2] || subRegionParent(match[2]) === match[1])) {
    const names = suffixed(regionNames[match[2] || match[1]], {zh: ' · 区域状态', en: ' · Regional status', es: ' · Estado regional'});
    return {key: 'region', meta: named(meta.region, names), indexable: true};
  }
  if (path === '/check') return {key: 'network', meta: meta.network, indexable: true};
  if (path === '/check/split' || path === '/check/split/country' || path === '/check/split/major') {
    return {key: 'split', meta: meta.split, indexable: true};
  }
  match = /^\/check\/([a-z]+)$/.exec(path);
  if (match && (Object.hasOwn(serviceProfiles, match[1]) || ['hosts', 'checks'].includes(match[1]))) {
    const service = serviceProfiles[match[1]];
    return {key: 'network', meta: service ? named(meta.network, {zh: service.name + ' 出口 IP 检测', en: service.name + ' egress IP check',
      es: 'IP de salida de ' + service.name}) : meta.network,
      indexable: true};
  }
  if (path === '/me') return {key: 'mine', meta: named(meta.mine, mineNames.exit), indexable: true};
  match = /^\/me\/([a-z]+)$/.exec(path);
  if (match && Object.hasOwn(mineNames, match[1])) return {key: 'mine', meta: named(meta.mine, mineNames[match[1]]), indexable: true};
  if (path === '/tools') return {key: 'tools', meta: meta.tools, indexable: true};
  match = /^\/tools\/([a-z]+)$/.exec(path);
  if (match && Object.hasOwn(toolNames, match[1])) {
    return {key: 'tools', meta: named(meta.tools, {zh: toolNames[match[1]], en: toolNamesEn[match[1]], es: toolNamesEs[match[1]]}), indexable: true};
  }
  if (path === '/about' || /^\/about\/(api|privacy|health|reliability)$/.test(path)) return {key: 'about', meta: meta.about, indexable: true};
  if (path === '/watch') return {key: 'watch', meta: meta.watch, indexable: true};
  if (/^\/r\/[^/]+$/.test(path) || /^\/t\/[^/]+\/[^/]+$/.test(path)) return {key: 'shared', meta: meta.shared, indexable: false};
  const incident = incidentIdFromPath(path);
  if (incident) return {key: 'incident', meta: meta.incident, indexable: true, incident};
  return null;
}

export const sitemapPaths = [
  '/', '/status/incidents', '/status/maintenance', '/status/ai', '/status/services', '/status/observe',
  ...regionIds.filter(id => id !== 'unspecified').map(id => '/status/region/' + id),
  ...subRegions.map(({id, parent}) => '/status/region/' + parent + '/' + id),
  '/check', '/check/split/country', '/check/split/major', ...Object.keys(serviceProfiles).map(id => '/check/' + id),
  '/me', '/me/leak', '/me/speed', '/me/cloud', '/me/device',
  ...Object.keys(toolNames).filter(id => id !== 'ping').map(id => '/tools/' + id),
  '/watch', '/about',
];

export function robots(origin = defaultOrigin) {
  const body = ['User-agent: *', 'Allow: /', 'Disallow: /api/', 'Disallow: /r/', 'Disallow: /t/', '', 'Sitemap: ' + origin + '/sitemap.xml', ''].join('\n');
  return new Response(body, {headers: {'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600'}});
}

export function sitemap(origin = defaultOrigin, {observe = true} = {}) {
  const urls = sitemapPaths.filter(path => observe || path !== '/status/observe').map(path => '  <url><loc>' + origin + path + '</loc></url>').join('\n');
  const body = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls + '\n</urlset>\n';
  return new Response(body, {headers: {'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600'}});
}

const escapeAttr = value => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// English is the default; another language is served for ?lang=<id> or when the browser prefers it.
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

// The modules only this page needs (public/sections.js), announced so they load together with the shared ones.
export function sectionPreloads(url) {
  const files = sectionsOf(route(url).parts).flatMap(section => sectionModules[section]);
  return [...new Set(files)].map(file => `<link rel="modulepreload" href="/${file}">`).join('');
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
  // Rule export was retired (public/routes.js); its address moves to the service overview.
  if (/^\/check\/rules\/?$/.test(url.pathname)) return Response.redirect(new URL('/check' + url.search, url).href, 301);
  const observe = observationsEnabled(env);
  const page = pageRoute(url.pathname, {observe});
  const lang = pageLanguage(url, request.headers.get('Accept-Language') || '');
  let {title, description} = (page?.meta ?? meta.notfound)[lang] ?? (page?.meta ?? meta.notfound)[defaultLanguage];
  if (page?.incident) {
    const event = await incidentTitle(page.incident, loadCloud);
    if (event?.title) {
      title = event.title;
      if (event.summary) description = String(event.summary).slice(0, 200);
    }
  }
  const fullTitle = title + ' · ' + site;
  const canonicalPath = page ? (url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : '/') : url.pathname;
  const origin = siteOrigin(env);
  const canonical = languageUrl(origin + canonicalPath, lang);
  const shell = await env.ASSETS.fetch(new Request(new URL('/', url), {headers: {Accept: 'text/html'}}));
  if (!shell.ok) return shell;
  const head = headTags({title: fullTitle, description, canonical, locale: languageOf(lang).ogLocale,
    indexable: Boolean(page?.indexable), image: origin + '/media/app-512.png'});
  const rewritten = new HTMLRewriter()
    .on('html', {element: element => {
      element.setAttribute('lang', languageOf(lang).htmlLang);
      // Hides every link to the observation page (console.css) from the first paint, on every page.
      if (!observe) element.setAttribute('data-observe-off', '');
    }})
    .on('title', {element: element => element.setInnerContent(fullTitle)})
    .on('meta[name="description"]', {element: element => element.setAttribute('content', description)})
    .on('head', {element: element => element.append(head + sectionPreloads(url), {html: true})})
    // The shell's interface text, in the page's language (public/shell.js applies the same strings in the browser), so
    // the first paint, crawlers and readers without JavaScript get the language the page is served in.
    // data-copy-initial* marks text that scripts replace later but that the first paint should still show translated.
    .on('[data-copy], [data-copy-initial]', {element: element => element.setInnerContent(message(lang,
      element.getAttribute('data-copy') ?? element.getAttribute('data-copy-initial')))})
    .on('[data-copy-placeholder], [data-copy-initial-placeholder]', {element: element => element.setAttribute('placeholder', message(lang,
      element.getAttribute('data-copy-placeholder') ?? element.getAttribute('data-copy-initial-placeholder')))})
    .on('[data-copy-aria-label], [data-copy-initial-aria-label]', {element: element => element.setAttribute('aria-label', message(lang,
      element.getAttribute('data-copy-aria-label') ?? element.getAttribute('data-copy-initial-aria-label')))})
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
