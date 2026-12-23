// Page addresses: which view an address shows (`route`), and the address of a view (`viewHref`). Pure, and shared with
// the Worker; navigation.js moves between addresses.
import {incidentIdFromPath} from './incident-path.js';
import {siteRegionIds, subRegionParent} from './registry.js';
import {serviceProfiles} from './service-profiles.js';

const paths = [
  [/^\/(?:status\/)?observe$/, 'observe'],
  [/^\/status\/services$/, 'services'],
  [/^\/status\/maintenance$/, 'maint'],
  [/^\/status\/incidents$/, 'incidents'],
  [/^\/status\/region\/([a-z]+(?:\/[a-z]+)?)$/, 'region/'],
  [/^\/check\/split(?:\/(country|major))?$/, 'split/'],
  [/^\/check(?:\/(.*))?$/, 'network/'],
  [/^\/me(?:\/([a-z]+))?$/, 'mine/'],
  [/^\/tools\/ping$/, 'tools/gping'],
  [/^\/tools(?:\/([a-z]+))?$/, 'tools/'],
  [/^\/about(?:\/(api|privacy|health|reliability))?$/, 'about/'],
  [/^\/(watch)$/, ''],
];

// The pages under each section. An address naming any other shows "not found", with HTTP 404 from the server.
export const toolIds = ['ip', 'dns', 'gdns', 'whois', 'bgp', 'gping', 'trace', 'mtr', 'gtrace', 'port', 'scan', 'http', 'ghttp', 'cdn',
  'asn', 'cidr', 'bulk', 'reach'];
export const mineTabs = ['exit', 'speed', 'cloud', 'leak', 'device', 'dir'];
function exists([page, slug, sub, ...rest]) {
  if (rest.length || sub && page !== 'region') return false;
  switch (page) {
    case 'tools': return !slug || toolIds.includes(slug);
    case 'mine': return !slug || mineTabs.includes(slug);
    case 'network': return !slug || ['hosts', 'checks', 'rules'].includes(slug) || Object.hasOwn(serviceProfiles, slug);
    case 'region': return [...siteRegionIds, 'global', 'unspecified'].includes(slug) && (!sub || subRegionParent(sub) === slug);
    default: return true;
  }
}

// Rule export was retired; old links land on the service overview.
const retired = parts => parts[0] === 'network' && parts[1] === 'rules' ? ['network'] : parts;

// What a visitor types into a tool or searches for on "My network" may be an address they check. It goes in the fragment
// ("/tools/ip#target=…"), which browsers never send, so reloading or opening such a link does not tell the server.
const localParameters = new Set(['tools', 'mine']);
const viewPaths = {cloud: '/', incidents: '/status/incidents', maint: '/status/maintenance', services: '/status/services',
  observe: '/status/observe', region: '/status/region', network: '/check', split: '/check/split', mine: '/me', tools: '/tools',
  watch: '/watch', about: '/about'};

// viewHref('tools/ip', {target: '1.1.1.1'}) -> "/tools/ip#target=1.1.1.1"
export function viewHref(view, parameters = '') {
  const [page, ...rest] = view.split('/');
  const path = [viewPaths[page], ...(view === 'mine/exit' ? [] : rest)].join('/');
  const query = new URLSearchParams(parameters).toString();
  return path + (query ? (localParameters.has(page) ? '#' : '?') + query : '');
}

// Before pages had real paths, the fragment named the view: "#tools/dns?target=…". Those links keep working.
function olderRoute(hash) {
  const [view, query] = hash.split('?');
  const parts = view.split('/');
  if (parts[0] !== 'ai' && !Object.hasOwn(viewPaths, parts[0])) return null;
  if (parts[0] === 'tools' && parts[1] === 'ping') parts[1] = 'gping';
  const params = new URLSearchParams(query);
  // AI services are one category of the services directory.
  if (parts[0] === 'ai') {
    parts[0] = 'services';
    if (!params.has('category') && !params.has('provider')) params.set('category', 'ai');
  }
  return {parts: retired(parts), params};
}

// The current form of an address written in an older one, or null when it already is.
export function canonicalHref(at = location) {
  const query = new URLSearchParams(at.search);
  query.delete('lang');
  const {parts, params} = route(at);
  if (!olderRoute(at.hash.slice(1)) && !(localParameters.has(parts[0]) && query.size)) return null;
  return viewHref(parts.join('/'), params);
}

// The modules beyond the shared ones that a page needs (sections.js loads them, worker/pages.mjs preloads them).
export function sectionsOf([page, pane]) {
  switch (page) {
    case 'cloud': return ['provider-votes.js'];
    case 'region': return ['region-detail.js'];
    case 'network': case 'split': return ['check.js'];
    case 'mine': return pane === 'speed' ? ['check.js', 'speed.js'] : ['check.js'];
    case 'tools': return ['toolbox.js'];
    default: return [];
  }
}

export function route(at = location) {
  const hash = at.hash.slice(1);
  const older = olderRoute(hash);
  if (older) return older;
  const pathname = at.pathname.replace(/\/$/, '');
  const params = new URLSearchParams(at.search);
  params.delete('lang');
  if (/^[a-z]+=/i.test(hash)) {
    const local = new URLSearchParams(hash);
    for (const key of new Set(local.keys())) params.delete(key);
    for (const [key, value] of local) params.append(key, value);
  }
  if (pathname === '/status/ai') {
    if (!params.has('category') && !params.has('provider')) params.set('category', 'ai');
    return {parts: ['services'], params};
  }
  const report=pathname.match(/^\/r\/([^/]+)$/);
  if (report) return {parts:['shared','egress',report[1]],params};
  const measurement=pathname.match(/^\/t\/([^/]+)\/([^/]+)$/);
  if (measurement) return {parts:['shared',measurement[1],measurement[2]],params};
  const incident=incidentIdFromPath(pathname);
  if (incident) {
    params.set('event',incident);
    params.set('vendor',incident.split(':')[0]);
    return {parts:['incidents'],params};
  }
  for (const [pattern, prefix] of paths) {
    const match = pathname.match(pattern);
    if (!match) continue;
    const parts = (prefix + (match[1] || '')).replace(/\/$/, '').split('/');
    return {parts: exists(parts) ? retired(parts) : ['notfound'], params};
  }
  // An older link to a view that never existed says so instead of showing the home page.
  return {parts: pathname || hash && !hash.includes('=') ? ['notfound'] : ['cloud'], params};
}
