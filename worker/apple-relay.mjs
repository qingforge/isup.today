// Apple's private relay ranges: a 12 MB CSV of about 285,000 slices ("2a02:26f7:e528:5876::/64,BR,BR-PA,Castanhal,").
// Only the address union matters here, so the first column is read straight from the bytes and neighbouring slices are
// joined as they come. Turning each row into strings and BigInts took about a second of CPU time; this takes a few
// hundredths, which is what lets a cron invocation finish it.
import {publicAddress} from '../public/ip-address.js';
import {normalizeList} from '../public/ip-lists.js';

const COMMA=44, DOT=46, SLASH=47, COLON=58, NEWLINE=10, CR=13;
const maxBytes=24*1024*1024;

// A set of address ranges. IPv4 addresses are plain numbers; IPv6 ranges up to /64 are kept as the first 32 bits
// (`top`) and a range in the next 32. Other shapes go through the general parser as text.
class RangeSet {
  constructor() {
    this.ranges=[new Map(),new Map()];
    this.other=[];
    this.parts=new Uint32Array(8);
    this.lastBlock=-1;
    this.lastPublic=false;
  }
  add(v6,top,start,size) {
    let list=this.ranges[Number(v6)].get(top);
    if (!list) this.ranges[Number(v6)].set(top,list=[]);
    const end=list.length;
    // Rows are nearly sorted: most continue the previous range.
    if (end && list[end-1]===start) list[end-1]=start+size;
    else list.push(start,start+size);
  }
  // One line's bytes, [from, to).
  line(bytes,from,to) {
    const {parts}=this;
    let count=0, digits=0, hex=0, decimal=0, v6=false, compressed=false, end=from, length=-1;
    for (;end<to;end++) {
      const c=bytes[end];
      if (c===COMMA || c===CR) break;
      if (length>=0) {
        if (c<48 || c>57) return this.text(bytes,from,to);
        length=length*10+c-48;
        digits++;
        continue;
      }
      const digit=c>=48 && c<=57 ? c-48 : c>=97 && c<=102 ? c-87 : c>=65 && c<=70 ? c-55 : -1;
      if (digit>=0) { hex=hex*16+digit; decimal=decimal*10+digit; digits++; continue; }
      if (c===COLON) {
        v6=true;
        if (digits) {
          if (compressed || digits>4 || count>=4) return this.text(bytes,from,to);
          parts[count++]=hex;
        } else compressed=true;
      } else if (c===DOT || c===SLASH) {
        if (!v6) {
          if (!digits || digits>3 || decimal>255 || count>=4) return this.text(bytes,from,to);
          parts[count++]=decimal;
        } else if (digits || c===DOT) return this.text(bytes,from,to);
        if (c===SLASH) length=0;
      } else return this.text(bytes,from,to);
      hex=decimal=digits=0;
    }
    if (length<0 || !digits) return this.text(bytes,from,to);
    if (!v6) {
      if (count!==4 || length<1 || length>32) return this.text(bytes,from,to);
      const block=parts[0]*65536+parts[1]*256+parts[2];
      if (block!==this.lastBlock) {
        this.lastBlock=block;
        this.lastPublic=publicAddress(parts[0]+'.'+parts[1]+'.'+parts[2]+'.0');
      }
      if (!this.lastPublic) return;
      const size=2**(32-length), start=block*256+parts[3];
      this.add(false,0,start-start%size,size);
      return;
    }
    // 2001::/16 and 3fff::/16 hold special-purpose ranges: the general parser knows them.
    if (!compressed || length<32 || length>64 || parts[0]===0x2001 || parts[0]===0x3fff) return this.text(bytes,from,to);
    if (parts[0]>>12!==2 && parts[0]>>12!==3) return;
    for (let i=count;i<4;i++) parts[i]=0;
    const size=2**(64-length), start=parts[2]*65536+parts[3];
    this.add(true,parts[0]*65536+parts[1],start-start%size,size);
  }
  text(bytes,from,to) {
    this.other.push(new TextDecoder().decode(bytes.subarray(from,to)).split(',',1)[0].trim());
  }
  // The fewest prefixes covering exactly the same addresses.
  prefixes() {
    const out=normalizeList('relay',this.other);
    for (const [family,tops] of this.ranges.entries()) for (const [top,flat] of tops) {
      const ranges=[];
      for (let i=0;i<flat.length;i+=2) ranges.push([flat[i],flat[i+1]]);
      ranges.sort((a,b)=>a[0]-b[0]);
      let [start,end]=ranges[0];
      for (const [from,to] of ranges.slice(1)) {
        if (from>end) { emit(out,family,top,start,end); start=from; end=to; }
        else if (to>end) end=to;
      }
      emit(out,family,top,start,end);
    }
    return out;
  }
}
function emit(out,family,top,start,end) {
  while (start<end) {
    let bits=32;
    while (start%2**bits || 2**bits>end-start) bits--;
    out.push(family ? prefix6(top,start)+'/'+(64-bits) : [start/16777216&255,start>>>16&255,start>>>8&255,start&255].join('.')+'/'+(32-bits));
    start+=2**bits;
  }
}
// The canonical text of an address whose last 64 bits are zero: that run is always the one shortened.
function prefix6(top,rest) {
  const groups=[top>>>16,top&65535,rest>>>16,rest&65535];
  while (groups.at(-1)===0) groups.pop();
  return groups.map(group=>group.toString(16)).join(':')+'::';
}

export async function readAppleRanges(body) {
  const set=new RangeSet();
  const reader=body.getReader();
  let rest=new Uint8Array(0);
  let size=0;
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if (done) break;
      size+=value.length;
      if (size>maxBytes) throw Error('Apple list exceeds expected size');
      let from=0;
      if (rest.length) {
        // Finish the line the previous chunk cut off.
        const cut=value.indexOf(NEWLINE)+1 || value.length;
        const line=new Uint8Array(rest.length+cut);
        line.set(rest);
        line.set(value.subarray(0,cut),rest.length);
        from=cut;
        if (line.at(-1)!==NEWLINE) { rest=line; continue; }
        set.line(line,0,line.length-1);
      }
      for (let end;(end=value.indexOf(NEWLINE,from))>=0;from=end+1) if (end>from) set.line(value,from,end);
      rest=value.slice(from);
    }
    if (rest.length) set.line(rest,0,rest.length);
  } finally {
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
  return set.prefixes();
}
