// IPDB v2 reader. Byte layout: defined by the Rust writer, pipeline/src/format.rs; both readers are checked against
// test/fixtures/ipdb-mini.{bin,expect.json}.
//
// Pure module: the caller supplies `loadBlock(section, blockNo)`, which resolves to the block's decompressed bytes.
// Everything here works on Uint8Array/DataView in place; only the single dictionary entry a lookup hits is decoded.
import {address,ipBits,ipFromBits} from '../public/ip-address.js';

export const MAGIC='ISUPIPDB';
export const FORMAT=2;
export const HEADER_LEN=64;
const DIR_ENTRY_LEN=48;
export const SECTIONS={IV4:1,IV6:2,R4:3,R6:4,DORIG:5,DUPS:6,DREG:7,DGEO:8,DATTR:9,ASN:10,DASN:11};
const NO_PARENT=0xffffffff;
const FLAGS={moas:1,rovInvalid:2,otherOriginSubprefix:4,partial:32};
const NONE_ROUTE=0xffffffff;
const KEY_U32=1, KEY_U64=2;
const indexEntryLen=kind=>kind===KEY_U32?20:kind===KEY_U64?24:16;
const decoder=new TextDecoder();

// Parses the index region (header, directory and block indexes). `u8` must hold at least indexRegionLen bytes.
export function parseIndex(u8) {
  const view=new DataView(u8.buffer,u8.byteOffset,u8.byteLength);
  if (u8.byteLength<HEADER_LEN || decoder.decode(u8.subarray(0,8))!==MAGIC) throw Error('Not an IPDB file');
  if (view.getUint16(8,true)!==FORMAT) throw Error('Unsupported IPDB format');
  const indexRegionLen=Number(view.getBigUint64(16,true));
  if (u8.byteLength<indexRegionLen) throw Error('Truncated IPDB index');
  const sections=new Map();
  const count=view.getUint32(12,true);
  for (let i=0;i<count;i++) {
    const o=HEADER_LEN+i*DIR_ENTRY_LEN;
    const section={
      id:view.getUint16(o,true),codec:u8[o+2],keyKind:u8[o+3],recordSize:view.getUint32(o+4,true),
      recordCount:Number(view.getBigUint64(o+24,true)),blockCount:view.getUint32(o+32,true),recordsPerBlock:view.getUint32(o+36,true),
      blockIndexOffset:Number(view.getBigUint64(o+40,true)),
    };
    section.entryLen=indexEntryLen(section.keyKind);
    sections.set(section.id,section);
  }
  return {view,flags:view.getUint16(10,true),indexRegionLen,fileLen:Number(view.getBigUint64(24,true)),
    buildId:[...u8.subarray(32,48)].map(b=>b.toString(16).padStart(2,'0')).join(''),sections};
}

// Where block n of a section lives in the file.
export function blockLocation(index,section,n) {
  const keyLen=section.entryLen-16;
  const o=section.blockIndexOffset+n*section.entryLen;
  return {offset:Number(index.view.getBigUint64(o+keyLen,true)),length:index.view.getUint32(o+keyLen+8,true)};
}

// Interval key of an address: IPv4 as a number, IPv6 as its upper 64 bits (BigInt).
export function ipKey(ip) {
  const normalized=address(ip);
  if (!normalized) return null;
  if (!normalized.includes(':')) return {v6:false,key:normalized.split('.').reduce((n,part)=>n*256+Number(part),0)};
  const groups=expand(normalized);
  return {v6:true,key:groups.slice(0,4).reduce((n,group)=>(n<<16n)+BigInt(parseInt(group,16)),0n)};
}
function expand(ip) {
  const [head,tail='']=ip.split('::');
  const left=head?head.split(':'):[];
  const right=ip.includes('::')&&tail?tail.split(':'):[];
  return ip.includes('::')?[...left,...Array(8-left.length-right.length).fill('0'),...right]:left;
}

// Last index in [0, n) whose key <= target, or -1.
function lastAtMost(n,keyAt,target) {
  let lo=0, hi=n-1, found=-1;
  while (lo<=hi) {
    const mid=(lo+hi)>>>1;
    if (keyAt(mid)<=target) { found=mid; lo=mid+1; } else hi=mid-1;
  }
  return found;
}

export async function lookupIds(index,ip,loadBlock) {
  const parsed=ipKey(ip);
  if (!parsed) throw Error('Not an IP address');
  const section=index.sections.get(parsed.v6?SECTIONS.IV6:SECTIONS.IV4);
  if (!section || !section.blockCount) return null;
  const {view}=index;
  const firstKey=n=>{
    const o=section.blockIndexOffset+n*section.entryLen;
    return parsed.v6?view.getBigUint64(o,true):view.getUint32(o,true);
  };
  const blockNo=lastAtMost(section.blockCount,firstKey,parsed.key);
  if (blockNo<0) return null;
  const u8=await loadBlock(section,blockNo);
  const block=new DataView(u8.buffer,u8.byteOffset,u8.byteLength);
  const size=section.recordSize;
  const keyAt=i=>parsed.v6?block.getBigUint64(i*size,true):block.getUint32(i*size,true);
  const row=lastAtMost(u8.byteLength/size,keyAt,parsed.key);
  if (row<0) return null;
  const base=row*size+(parsed.v6?8:4);
  return {reg:block.getUint32(base,true),geo:block.getUint32(base+4,true),attr:block.getUint32(base+8,true),
    route:block.getUint32(base+12,true)};
}

export async function dictEntry(index,sectionId,id,loadBlock) {
  if (!id) return null;
  const section=index.sections.get(sectionId);
  const blockNo=(id>>>16)-1;
  if (!section || blockNo<0 || blockNo>=section.blockCount) throw Error('Dictionary id out of range');
  const u8=await loadBlock(section,blockNo);
  const offset=id&0xffff;
  const length=u8[offset] | (u8[offset+1]<<8);
  return JSON.parse(decoder.decode(u8.subarray(offset+2,offset+2+length)));
}

// Record `i` of a fixed-size section, as a DataView over its bytes.
export async function record(index,sectionId,i,loadBlock) {
  const section=index.sections.get(sectionId);
  if (!section || i<0 || i>=section.recordCount) return null;
  const u8=await loadBlock(section,Math.floor(i/section.recordsPerBlock));
  const o=(i%section.recordsPerBlock)*section.recordSize;
  return new DataView(u8.buffer,u8.byteOffset+o,section.recordSize);
}

// Decodes an R4/R6 route record (layout in pipeline/src/format.rs).
function routeFields(view,v6) {
  const start=v6?(view.getBigUint64(0,true)<<64n)|view.getBigUint64(8,true):view.getUint32(0,true);
  const o=v6?16:4;
  const len=view.getUint8(o);
  return {prefix:(v6?ipFromBits(start,true):ipFromBits(BigInt(start),false))+'/'+len,start,len,flags:view.getUint8(o+1),
    visibility:view.getUint16(o+2,true),parent:view.getUint32(o+4,true),subtreeEnd:view.getUint32(o+8,true),
    orig:view.getUint32(o+12,true),ups:view.getUint32(o+16,true)};
}
export async function routeRecord(index,v6,i,loadBlock) {
  const view=await record(index,v6?SECTIONS.R6:SECTIONS.R4,i,loadBlock);
  return view && routeFields(view,v6);
}

// `brief` leaves out upstreams and the parent prefix (two fewer block reads), for bulk lookups.
export async function routingInfo(index,v6,i,loadBlock,{brief=false}={}) {
  const route=await routeRecord(index,v6,i,loadBlock);
  if (!route) return null;
  const [origins,upstreams,parent]=await Promise.all([
    dictEntry(index,SECTIONS.DORIG,route.orig,loadBlock),
    brief?null:dictEntry(index,SECTIONS.DUPS,route.ups,loadBlock),
    brief || route.parent===NO_PARENT?null:routeRecord(index,v6,route.parent,loadBlock),
  ]);
  const info={prefix:route.prefix,origins:origins || [],visibility:route.visibility/1000,
    moas:Boolean(route.flags&FLAGS.moas),rovInvalid:Boolean(route.flags&FLAGS.rovInvalid),
    otherOriginSubprefix:Boolean(route.flags&FLAGS.otherOriginSubprefix),partial:Boolean(route.flags&FLAGS.partial)};
  if (!brief) Object.assign(info,{upstreams:upstreams || [],parent:parent?.prefix ?? null});
  return info;
}

// The lookup result shape shared with pipeline/src/lib.rs (lookup_json).
export async function lookup(index,ip,loadBlock,{brief=false}={}) {
  const ids=await lookupIds(index,ip,loadBlock);
  if (!ids) return {ip,registry:null,geo:null,network:null,routing:null};
  const v6=ip.includes(':');
  const [registry,geo,network,routing]=await Promise.all([
    dictEntry(index,SECTIONS.DREG,ids.reg,loadBlock),
    dictEntry(index,SECTIONS.DGEO,ids.geo,loadBlock),
    dictEntry(index,SECTIONS.DATTR,ids.attr,loadBlock),
    ids.route===NONE_ROUTE?null:routingInfo(index,v6,ids.route,loadBlock,{brief}),
  ]);
  return {ip,registry,geo,network,routing};
}

// Binary search over a fixed-size section sorted by key, returning the index of the last record whose key <= target.
async function lastRecordAtMost(index,sectionId,target,keyOf,loadBlock) {
  const section=index.sections.get(sectionId);
  if (!section?.blockCount) return -1;
  const {view}=index;
  const firstKey=n=>{
    const o=section.blockIndexOffset+n*section.entryLen;
    return section.keyKind===KEY_U64?view.getBigUint64(o,true):view.getUint32(o,true);
  };
  const blockKey=typeof target==='object'?target.blockKey:target;
  const blockNo=lastAtMost(section.blockCount,firstKey,blockKey);
  if (blockNo<0) return -1;
  const u8=await loadBlock(section,blockNo);
  const size=section.recordSize;
  const at=i=>new DataView(u8.buffer,u8.byteOffset+i*size,size);
  const row=lastAtMost(u8.byteLength/size,i=>keyOf(at(i)),typeof target==='object'?target.key:target);
  // Every record of the block is past the target: the answer is in an earlier block (the caller steps back).
  if (row<0) return blockNo>0?blockNo*section.recordsPerBlock-1:-1;
  return blockNo*section.recordsPerBlock+row;
}

// ASN information, or null for an unknown ASN.
export async function asnInfo(index,asn,loadBlock) {
  const i=await lastRecordAtMost(index,SECTIONS.ASN,asn,view=>view.getUint32(0,true),loadBlock);
  if (i<0) return null;
  const view=await record(index,SECTIONS.ASN,i,loadBlock);
  return view.getUint32(0,true)===asn?dictEntry(index,SECTIONS.DASN,view.getUint32(4,true),loadBlock):null;
}

// An announced prefix by exact match: {index, route} or null. Records sort by (start, length), so the match is the
// last record at or before (start, len) when it has exactly that start and length.
export async function findRoute(index,v6,start,len,loadBlock) {
  const sectionId=v6?SECTIONS.R6:SECTIONS.R4;
  const blockKey=v6?start>>64n:Number(start);
  // Compare (start, len) as one sortable number: start * 256 + len (BigInt for IPv6).
  const key=v6?(start<<8n)|BigInt(len):Number(start)*256+len;
  const keyOf=view=>{
    const r=routeFields(view,v6);
    return v6?(r.start<<8n)|BigInt(r.len):r.start*256+r.len;
  };
  let i=await lastRecordAtMost(index,sectionId,{blockKey,key},keyOf,loadBlock);
  if (i<0) return null;
  let route=await routeRecord(index,v6,i,loadBlock);
  // The block chosen by start may begin after the exact record when equal starts span blocks.
  while (route && (v6?(route.start<<8n)|BigInt(route.len):route.start*256+route.len)>key && i>0) {
    i--;
    route=await routeRecord(index,v6,i,loadBlock);
  }
  return route && route.len===len && route.start===(v6?start:Number(start)) ? {index:i,route} : null;
}

export function prefixKey(cidr) {
  const [ip,length]=String(cidr).split('/');
  const normalized=address(ip);
  if (!normalized || !/^\d{1,3}$/.test(length || '')) return null;
  const v6=normalized.includes(':');
  const len=Number(length);
  if (len>(v6?128:32)) return null;
  const width=BigInt(v6?128:32);
  const start=ipBits(normalized)>>(width-BigInt(len))<<(width-BigInt(len));
  return {v6,len,start:v6?start:Number(start),text:ipFromBits(start,v6)+'/'+len};
}

export async function inflateRaw(bytes) {
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
