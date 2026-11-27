// Adds a freshly built version to the IPDB manifest and decides which old versions to delete.
//
//   node pipeline/manifest.mjs --stats stats.json --version 20261127T0217Z --out manifest.json --prune prune.txt
//                             [--previous previous-manifest.json]
//
// Retention: the 14 newest versions, plus the newest version of each of the last 6 months, within a 7 GB budget
// (the R2 free tier is 10 GB). prune.txt lists the object keys to delete, one per line.
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {parseArgs} from 'node:util';

const KEEP_RECENT=14;
const KEEP_MONTHS=6;
const BUDGET_BYTES=7*1024**3;

export function retain(versions,newest) {
  const ids=Object.keys(versions).sort().reverse();
  const keep=new Set(ids.slice(0,KEEP_RECENT));
  const months=new Set();
  for (const id of ids) {
    const month=id.slice(0,6);
    if (months.has(month)) continue;
    months.add(month);
    if (months.size<=KEEP_MONTHS) keep.add(id);
  }
  keep.add(newest);
  // Within budget, dropping the oldest kept versions first; the newest version is always kept.
  let total=[...keep].reduce((sum,id)=>sum+(versions[id].bytes || 0),0);
  for (const id of [...keep].sort()) {
    if (total<=BUDGET_BYTES) break;
    if (id===newest) continue;
    keep.delete(id);
    total-=versions[id].bytes || 0;
  }
  return keep;
}

function main() {
  const {values}=parseArgs({options:{stats:{type:'string'},version:{type:'string'},out:{type:'string'},prune:{type:'string'},
    previous:{type:'string'}}});
  if (!values.stats || !values.version || !values.out || !values.prune) throw Error('missing arguments');
  if (!/^\d{8}T\d{4}Z$/.test(values.version)) throw Error('version must look like 20261127T0217Z');
  const stats=JSON.parse(readFileSync(values.stats,'utf8'));
  const previous=values.previous && existsSync(values.previous) ? JSON.parse(readFileSync(values.previous,'utf8')) : null;
  const versions={...(previous?.format===2 ? previous.versions : {})};
  versions[values.version]={
    key:`ipdb/v/${values.version}/ipdb.bin`,
    bytes:stats.bytes,indexRegionLen:stats.indexRegionLen,buildId:stats.buildId,createdUnix:stats.createdUnix,
    openData:stats.openData,layers:stats.layers,quality:stats.quality,
    counts:Object.fromEntries(['v4Intervals','v6Intervals','registryEntries','attributeEntries','v4Routes','v6Routes','asns']
      .filter(key=>Number.isFinite(stats[key])).map(key=>[key,stats[key]])),
    sources:stats.sources.map(({name,license,sha256})=>({name,license,sha256})),
  };
  const keep=retain(versions,values.version);
  const prune=Object.keys(versions).filter(id=>!keep.has(id));
  const manifest={format:2,current:values.version,
    versions:Object.fromEntries(Object.keys(versions).filter(id=>keep.has(id)).sort().map(id=>[id,versions[id]]))};
  writeFileSync(values.out,JSON.stringify(manifest,null,2)+'\n');
  writeFileSync(values.prune,prune.map(id=>versions[id].key).join('\n')+(prune.length?'\n':''));
  console.log(`manifest: current ${values.version}, ${keep.size} versions kept, ${prune.length} to delete`);
}

if (import.meta.url===`file://${process.argv[1]}`) main();
