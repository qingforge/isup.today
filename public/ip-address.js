export function address(raw) {
  if (typeof raw!=='string') return null;
  const s = raw.trim();
  if (/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(s)) {
    return s.split('.').every(x=>Number(x)<=255) ? s : null;
  }
  if (!s.includes(':') || !/^[\da-f:.]+$/i.test(s)) return null;
  try { return new URL('http://['+s+']/').hostname.slice(1,-1); }
  catch { return null; }
}
export function publicAddress(s) {
  if (!s) return false;
  if (s.includes(':')) return /^[23]/.test(s) && !/^2001:(db8|2|10|20):/.test(s) && !s.startsWith('3fff:');
  const [a,b,c] = s.split('.').map(Number);
  return !(a===0 || a===10 || a===127 || a>=224 || (a===100 && b>=64 && b<128) ||
    (a===169 && b===254) || (a===172 && b>=16 && b<=31) || (a===192 && (b===168 || (b===0 && (c===0 || c===2)))) ||
    (a===198 && (b===18 || b===19 || (b===51 && c===100))) || (a===203 && b===0 && c===113));
}

function expandIPv6(ip) {
  const [left, right] = ip.split('::');
  const before = left ? left.split(':') : [];
  const after = right ? right.split(':') : [];
  return right === undefined ? before : [...before,...Array(8-before.length-after.length).fill('0'),...after];
}
export function ptrName(ip) {
  if (!ip.includes(':')) return ip.split('.').reverse().join('.')+'.in-addr.arpa';
  return expandIPv6(ip).map(group=>group.padStart(4,'0')).join('').split('').reverse().join('.')+'.ip6.arpa';
}
export function ipBits(ip) {
  if (ip.includes(':')) return BigInt('0x'+expandIPv6(ip).map(group=>group.padStart(4,'0')).join(''));
  return ip.split('.').reduce((value,part)=>(value<<8n)+BigInt(part),0n);
}
export function ipFromBits(bits,v6) {
  if (v6) return address(bits.toString(16).padStart(32,'0').match(/.{4}/g).join(':'));
  return [24n,16n,8n,0n].map(shift=>Number((bits>>shift)&255n)).join('.');
}
export function matchingRanges(ip, list) {
  const v6=ip.includes(':');
  const value=ipBits(ip);
  return list.filter(provider=>provider.prefixes.some(entry=>{
    const [network,length]=entry.split('/');
    if(network.includes(':')!==v6) return false;
    const shift=BigInt((v6?128:32)-Number(length));
    return value>>shift===ipBits(network)>>shift;
  }));
}
