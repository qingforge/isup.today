// CIDR arithmetic for the prefix calculator. Pure and DOM-free (test/unit/cidr.test.mjs); BigInt covers IPv6.
import {address,ipBits,ipFromBits} from './ip-address.js';

// "192.0.2.10/24", "2001:db8::/32", a bare address (a /32 or /128), or "192.0.2.0 255.255.255.0".
export function parsePrefix(raw) {
  const text=String(raw || '').trim();
  const [, ip, length, mask]=text.match(/^([^\s/]+)(?:\/(\d{1,3})|\s+(\d{1,3}(?:\.\d{1,3}){3}))?$/) || [];
  const base=address(ip || '');
  if (!base) return null;
  const v6=base.includes(':');
  const width=v6?128:32;
  let bits=length===undefined?width:Number(length);
  if (mask!==undefined) {
    if (v6) return null;
    bits=maskLength(mask);
    if (bits===null) return null;
  }
  if (!Number.isInteger(bits) || bits<0 || bits>width) return null;
  return {ip:base,v6,bits};
}

function maskLength(mask) {
  const value=address(mask);
  if (!value) return null;
  const binary=ipBits(value).toString(2).padStart(32,'0');
  return /^1*0*$/.test(binary)?binary.indexOf('0')===-1?32:binary.indexOf('0'):null;
}

const ones=n=>(1n<<BigInt(n))-1n;

export function describePrefix(prefix) {
  const {ip,v6,bits}=prefix;
  const width=v6?128:32;
  const hostBits=width-bits;
  const value=ipBits(ip);
  const hostMask=ones(hostBits);
  const network=value & ~hostMask & ones(width);
  const last=network | hostMask;
  const size=1n<<BigInt(hostBits);
  const result={
    v6,bits,
    cidr:ipFromBits(network,v6)+'/'+bits,
    network:ipFromBits(network,v6),
    first:ipFromBits(network,v6),
    last:ipFromBits(last,v6),
    size,
    // The input named an address inside the prefix rather than the prefix itself.
    hostSet:value!==network,
    input:ip,
  };
  if (!v6) {
    result.netmask=ipFromBits(ones(32) ^ hostMask,false);
    result.wildcard=ipFromBits(hostMask,false);
    // RFC 3021: a /31 has two usable addresses and no broadcast; a /32 is one host.
    if (bits<=30) {
      result.broadcast=result.last;
      result.firstHost=ipFromBits(network+1n,false);
      result.lastHost=ipFromBits(last-1n,false);
      result.hosts=size-2n;
    } else {
      result.firstHost=result.first;
      result.lastHost=result.last;
      result.hosts=size;
    }
  }
  return result;
}

// The prefix split into equal subnets of `length`, at most `limit` of them listed; `total` counts them all.
export function splitPrefix(prefix,length,limit=16) {
  const {v6,bits}=prefix;
  const width=v6?128:32;
  if (!Number.isInteger(length) || length<=bits || length>width) return null;
  const network=ipBits(describePrefix(prefix).network);
  const step=1n<<BigInt(width-length);
  const total=1n<<BigInt(length-bits);
  const shown=total<BigInt(limit)?Number(total):limit;
  const subnets=Array.from({length:shown},(_,index)=>ipFromBits(network+step*BigInt(index),v6)+'/'+length);
  return {length,total,subnets};
}

// Whether an address falls inside the prefix.
export function prefixContains(prefix,raw) {
  const ip=address(String(raw || '').trim());
  if (!ip || ip.includes(':')!==prefix.v6) return false;
  const shift=BigInt((prefix.v6?128:32)-prefix.bits);
  return ipBits(ip)>>shift===ipBits(prefix.ip)>>shift;
}
