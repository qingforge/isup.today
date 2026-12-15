// Bulk IP lookup: reading a pasted list and summarising each IP-database record as one table row. Pure and DOM-free
// (test/unit/bulk-ip.test.mjs). Lookups go to POST /api/ip/bulk, ten addresses a request, which neither logs nor
// stores them.
import {address,publicAddress} from './ip-address.js';

export const bulkLimit=100;
export const bulkBatch=10;

// Addresses separated by spaces, commas, semicolons or lines; duplicates kept once, in the order first seen.
// Anything that is not an address, or is a private or reserved one, is set aside rather than sent.
export function parseAddressList(text) {
  const tokens=String(text || '').split(/[\s,;]+/).map(token=>token.trim().replace(/^\[|\]$/g,'')).filter(Boolean);
  const seen=new Set();
  const addresses=[], invalid=[], reserved=[];
  for (const token of tokens) {
    const ip=address(token);
    const key=ip || token;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!ip) invalid.push(token);
    else if (!publicAddress(ip)) reserved.push(ip);
    else addresses.push(ip);
  }
  return {addresses:addresses.slice(0,bulkLimit),over:Math.max(0,addresses.length-bulkLimit),invalid,reserved};
}

export function batches(list,size=bulkBatch) {
  const out=[];
  for (let index=0;index<list.length;index+=size) out.push(list.slice(index,index+size));
  return out;
}

// One row per address: what the database holds, and nothing where it holds nothing.
export function bulkRow(ip,record) {
  if (!record || record.error) return {ip,state:'missing'};
  if (record.deferred) return {ip,state:'deferred'};
  const origin=record.routing?.origins?.[0];
  const cloud=record.network?.cloud;
  const geo=record.geo;
  return {
    ip,state:'found',
    asn:origin?.asn?'AS'+origin.asn:'',
    operator:origin?.org || origin?.name || '',
    type:origin?.type || '',
    prefix:record.routing?.prefix || '',
    anycast:Boolean(geo?.anycast),
    country:geo?.cc || '',
    city:geo?.city || '',
    registeredCountry:record.registry?.cc || '',
    cloud:cloud?.provider?[cloud.provider,cloud.region].filter(Boolean).join(' · '):'',
  };
}

const csvCell=value=>/[",\n]/.test(value)?'"'+value.replace(/"/g,'""')+'"':value;
export function bulkCsv(rows) {
  const header=['ip','asn','operator','type','prefix','country','city','anycast','cloud','registered_country'];
  const lines=rows.map(row=>[row.ip,row.asn,row.operator,row.type,row.prefix,row.country,row.city,
    row.state==='found'?String(row.anycast):'',row.cloud,row.registeredCountry].map(value=>csvCell(String(value ?? ''))).join(','));
  return [header.join(','),...lines].join('\n')+'\n';
}
