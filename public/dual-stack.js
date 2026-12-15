// IPv4 and IPv6 egress side by side (/me): whether both leave through the same network, and the split that matters
// most, one through a hosting/VPN-type network and the other through an access network. Pure and DOM-free
// (test/unit/dual-stack.test.mjs). Input: what app.js inlineProfile() returns for each address.

const asnList=info=>String(info?.asns || '').split(/[、,\s]+/).filter(item=>/^AS\d+$/.test(item));

// Returns null without both addresses; otherwise {state:'same'|'split', lines:[{key,values}]}.
export function dualStackFindings(v4,v6) {
  if (!v4?.ip || !v6?.ip) return null;
  const a=asnList(v4), b=asnList(v6);
  const describe=info=>[asnList(info)[0],info.operator?.split('、')[0]].filter(Boolean).join(' ') || info.ip;
  const sharedNetwork=a.length>0 && a.some(asn=>b.includes(asn));
  const countries=[v4.countryCode,v6.countryCode];
  const countryDiffers=countries.every(Boolean) && countries[0]!==countries[1];
  if (!a.length || !b.length) return {state:'unknown',lines:[{key:'dualStackUnknown',values:{}}]};
  if (sharedNetwork && !countryDiffers) return {state:'same',lines:[{key:'dualStackSame',values:{network:describe(v4)}}]};
  const lines=[{key:'dualStackSplit',values:{v4:describe(v4),v6:describe(v6)}}];
  if (countryDiffers) lines.push({key:'dualStackCountries',values:{v4:countries[0],v6:countries[1]}});
  // `hosting` is true for cloud, hosting, CDN, VPN, Tor and crawler networks and false for access networks.
  if (v4.hosting===true && v6.hosting===false) lines.push({key:'dualStackExposed',values:{hidden:'IPv4',open:'IPv6'}});
  if (v6.hosting===true && v4.hosting===false) lines.push({key:'dualStackExposed',values:{hidden:'IPv6',open:'IPv4'}});
  return {state:lines.some(line=>line.key==='dualStackExposed')?'exposed':'split',lines};
}
