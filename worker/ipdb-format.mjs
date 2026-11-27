// IPDB v2 reader. Byte layout: docs/ipdb-format.md (the Rust writer is pipeline/src/format.rs).
//
// Pure module: the caller supplies `loadBlock(section, blockNo)`, which resolves to the block's decompressed bytes.
// Everything here works on Uint8Array/DataView in place; only the single dictionary entry a lookup hits is decoded.
import {address} from '../public/ip-address.js';

export const MAGIC='ISUPIPDB';
export const FORMAT=2;
export const HEADER_LEN=64;
const DIR_ENTRY_LEN=48;
export const SECTIONS={IV4:1,IV6:2,DREG:7,DGEO:8,DATTR:9};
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
      recordCount:Number(view.getBigUint64(o+24,true)),blockCount:view.getUint32(o+32,true),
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

// The lookup result shape shared with pipeline/src/lib.rs (lookup_json).
export async function lookup(index,ip,loadBlock) {
  const ids=await lookupIds(index,ip,loadBlock);
  if (!ids) return {ip,registry:null,geo:null,network:null,route:null};
  const [registry,geo,network]=await Promise.all([
    dictEntry(index,SECTIONS.DREG,ids.reg,loadBlock),
    dictEntry(index,SECTIONS.DGEO,ids.geo,loadBlock),
    dictEntry(index,SECTIONS.DATTR,ids.attr,loadBlock),
  ]);
  return {ip,registry,geo,network,route:ids.route===NONE_ROUTE?null:ids.route};
}

export async function inflateRaw(bytes) {
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
