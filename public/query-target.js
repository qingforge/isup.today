// What a visitor types or pastes as something to check: a domain, an address, a prefix, an ASN or a whole URL.
import {address} from './ip-address.js';
import {httpTarget} from './http-target.js';

// The host and port of a pasted URL or "host:port" ("https://github.com/a", "8.8.8.8:53", "[2606:4700::1111]:443");
// anything else comes back unchanged as the host. The text is taken apart, not parsed as a URL, because URL parsing
// rewrites addresses ("010.1.1.1" becomes 8.1.1.1).
export function pastedHost(raw) {
  const text = String(raw ?? '').trim();
  const prefix = /^[\d.:a-f]+\/\d{1,3}$/i.test(text);
  const match = !prefix && /^(https?:\/\/)?([^\s/?#:[\]@\\]+|\[[\da-f:.]+\])(?::(\d{1,5}))?([/?#]\S*)?$/i.exec(text);
  if (!match || !match[1] && !match[3] && !match[4]) return {host: text};
  const port = Number(match[3]);
  return {host: match[2].replace(/^\[|\]$/g, ''), ...(port >= 1 && port <= 65535 ? {port} : {})};
}

function hostname(host) {
  if (!/^[\p{L}\p{N}.-]+$/u.test(host) || !host.includes('.')) return null;
  try {
    const name = new URL('https://' + host).hostname.replace(/\.$/, '');
    return name.length <= 253 && /[a-z]/i.test(name.split('.').at(-1)) &&
      name.split('.').every(label => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(label)) ? name : null;
  } catch {
    return null;
  }
}
// The tools that can take a search query, each with the parameters its page opens with; empty for ordinary text.
export function queryTools(query) {
  const text = query.trim();
  const open = (target, tools) => tools.map(tool => [tool, {target}]);
  if (/^AS[1-9]\d{0,9}$/i.test(text)) return open(text.toUpperCase(), ['asn', 'bgp']);
  const [network, length, ...rest] = text.split('/');
  if (length && !rest.length && /^\d{1,3}$/.test(length) && address(network)) {
    return Number(length) <= (network.includes(':') ? 128 : 32) ? open(text, ['bgp', 'cidr']) : [];
  }
  const {host, port} = pastedHost(text);
  const ip = address(host);
  const target = ip || hostname(host);
  if (!target) return [];
  const portTool = port ? [['port', {target, port: String(port)}]] : [];
  if (ip) return [...portTool, ...open(ip, ['ip', 'gping', 'bgp'])];
  const url = /^https?:\/\//i.test(text) && httpTarget(text)?.href;
  return [...portTool, ...open(url || target, ['reach']), ...open(target, ['dns']), ...open(url || target, ['http']), ...open(target, ['gping', 'whois'])];
}
