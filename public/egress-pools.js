import {ipBits, ipFromBits} from './ip-address.js';

// Egress "pools": addresses in the same IPv4 /24 or IPv6 /48 almost always belong to one NAT or proxy pool
// that rotates per connection. Counting each rotated address as a different exit raised false alarms, so
// consistency is judged per address family by pool, not by individual address.
const prefixLength = {4: 24, 6: 48};

export function egressPool(ip) {
  const v6 = ip.includes(':');
  const bits = v6 ? 128n : 32n;
  const length = BigInt(prefixLength[v6 ? 6 : 4]);
  const network = (ipBits(ip) >> (bits - length)) << (bits - length);
  return ipFromBits(network, v6) + '/' + length;
}

/**
 * @param {string[]} addresses egress IPs observed by individual hosts (duplicates allowed)
 * @returns {{state:'none'|'same'|'pool'|'dualStack'|'different', pools:Map<string,Set<string>>, addresses:number}}
 *   same: one address; pool: several addresses in one pool per family; dualStack: one pool per family across
 *   IPv4 and IPv6; different: more than one pool within a family.
 */
export function egressConsistency(addresses) {
  const unique = new Set(addresses.filter(Boolean));
  const pools = new Map();
  for (const ip of unique) {
    const pool = egressPool(ip);
    if (!pools.has(pool)) pools.set(pool, new Set());
    pools.get(pool).add(ip);
  }
  const perFamily = {v4: 0, v6: 0};
  for (const pool of pools.keys()) perFamily[pool.includes(':') ? 'v6' : 'v4']++;
  let state;
  if (!unique.size) state = 'none';
  else if (perFamily.v4 > 1 || perFamily.v6 > 1) state = 'different';
  else if (unique.size === 1) state = 'same';
  else if (perFamily.v4 && perFamily.v6) state = 'dualStack';
  else state = 'pool';
  return {state, pools, addresses: unique.size};
}
