import {test} from 'node:test';
import assert from 'node:assert/strict';
import {retain} from '../../pipeline/manifest.mjs';

const day=(y,m,d)=>`${y}${String(m).padStart(2,'0')}${String(d).padStart(2,'0')}T0217Z`;

test('keeps the 14 newest versions and the newest of each of the last six months', () => {
  const versions={};
  for (let m=1;m<=9;m++) for (let d=1;d<=28;d+=3) versions[day(2026,m,d)]={bytes:1};
  const newest=day(2026,9,28);
  const keep=retain(versions,newest);
  const sorted=Object.keys(versions).sort().reverse();
  for (const id of sorted.slice(0,14)) assert.ok(keep.has(id),id);
  for (const m of [4,5,6,7,8,9]) assert.ok(keep.has(day(2026,m,28)),'month '+m);
  assert.ok(!keep.has(day(2026,3,28)), 'seventh month back is dropped');
  assert.ok(!keep.has(day(2026,1,1)));
});

test('stays within the storage budget but never drops the newest version', () => {
  const versions={};
  for (let d=1;d<=20;d++) versions[day(2026,11,d)]={bytes:1024**3};
  const keep=retain(versions,day(2026,11,20));
  assert.ok(keep.size<=7);
  assert.ok(keep.has(day(2026,11,20)));
  const huge={[day(2026,11,1)]:{bytes:1024**3},[day(2026,11,2)]:{bytes:20*1024**3}};
  assert.deepEqual([...retain(huge,day(2026,11,2))],[day(2026,11,2)]);
});
