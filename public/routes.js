import {incidentIdFromPath} from './incident-path.js';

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
  [/^\/about(?:\/(api|privacy|health))?$/, 'about/'],
  [/^\/(watch)$/, ''],
];

// Rule export was retired; old links land on the service overview.
const retired = parts => parts[0] === 'network' && parts[1] === 'rules' ? ['network'] : parts;

export function route() {
  const [hash, query] = location.hash.slice(1).split('?');
  if (hash) {
    const parts = hash.split('/');
    if (parts[0] === 'tools' && parts[1] === 'ping') parts[1] = 'gping';
    const params = new URLSearchParams(query);
    // AI services are one category of the services directory.
    if (parts[0] === 'ai') {
      parts[0] = 'services';
      if (!params.has('category') && !params.has('provider')) params.set('category', 'ai');
    }
    return {parts: retired(parts), params};
  }
  const pathname = location.pathname.replace(/\/$/, '');
  const params=new URLSearchParams(location.search);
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
    if (match) return {parts: retired((prefix + (match[1] || '')).replace(/\/$/, '').split('/')), params};
  }
  return {parts: pathname ? ['notfound'] : ['cloud'], params};
}
