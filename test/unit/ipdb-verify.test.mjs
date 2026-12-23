import {test} from 'node:test';
import assert from 'node:assert/strict';
import {judge,networkOf} from '../../worker/ipdb-verify.mjs';
import {distanceKm} from '../../public/rtt-distance.js';

const frankfurt={lat:50.11,lon:8.68}, amsterdam={lat:52.37,lon:4.89}, tokyo={lat:35.68,lon:139.69}, nyc={lat:40.71,lon:-74.01};
const probe=(at,rtt,city)=>({...at,rtt,city,country:'XX'});

test('distances', () => {
  assert.ok(Math.abs(distanceKm(frankfurt,amsterdam)-365)<10);
  assert.ok(Math.abs(distanceKm(frankfurt,nyc)-6200)<100);
});

test('networks are /24 and /48', () => {
  assert.equal(networkOf('203.0.113.77'),'203.0.113.0/24');
  assert.equal(networkOf('2001:db8:abcd:12::1'),'2001:db8:abcd::/48');
  assert.equal(networkOf('2a00:1450:4001::1'),'2a00:1450:4001::/48');
});

test('a close probe locates the target', () => {
  const r=judge([probe(frankfurt,0.9,'Frankfurt'),probe(tokyo,230,'Tokyo'),probe(nyc,85,'New York')],frankfurt);
  assert.equal(r.verdict,'located');
  assert.equal(r.located.city,'Frankfurt');
  assert.equal(r.located.radiusKm,140);
});

test('a claim is falsified only when two probes rule it out', () => {
  // Target really near Amsterdam (3 ms from Amsterdam), claimed in Tokyo.
  const probes=[probe(amsterdam,3,'Amsterdam'),probe(frankfurt,7,'Frankfurt'),probe(nyc,80,'New York')];
  const r=judge(probes,tokyo);
  assert.equal(r.verdict,'falsified');
  assert.ok(r.violations.length>=2);
  // One violating probe is not enough.
  assert.notEqual(judge([probe(amsterdam,3,'Amsterdam'),probe(tokyo,240,'Tokyo')],tokyo).verdict,'falsified');
});

test('a residential target with access delay is consistent, never falsified, near its true place', () => {
  const r=judge([probe(frankfurt,12,'Frankfurt'),probe(amsterdam,18,'Amsterdam'),probe(nyc,95,'New York')],frankfurt);
  assert.equal(r.verdict,'consistent');
});

test('speed-of-light violations reveal anycast', () => {
  const r=judge([probe(frankfurt,1.1,'Frankfurt'),probe(tokyo,1.4,'Tokyo'),probe(nyc,2,'New York')],null);
  assert.equal(r.verdict,'anycast');
});

test('too few replies are unmeasurable', () => {
  assert.equal(judge([probe(frankfurt,null,'Frankfurt'),probe(tokyo,5,'Tokyo')],frankfurt).verdict,'unmeasurable');
});

test('the geofeed sampling cron measures pending samples and records them with their feed', async () => {
  const {consumeGeoQueue}=await import('../../worker/ipdb-verify.mjs');
  const writes=[];
  const db={prepare(sql) {
    return {bind(...args) { return {
      all:async()=>({results:[{id:7,network:'203.0.113.0/24',ip:'203.0.113.1',feed:'geo.example.net',
        claim:JSON.stringify({cc:'DE',city:'Frankfurt',lat:50.11,lon:8.68})}]}),
      run:async()=>{ writes.push([sql.split(' ').slice(0,3).join(' '),args]); },
    }; }};
  },async batch() {}};
  const realFetch=globalThis.fetch, realTimeout=globalThis.setTimeout;
  globalThis.setTimeout=(fn)=>realTimeout(fn,0);
  globalThis.fetch=async(url,init)=>{
    if (init?.method==='POST') return Response.json({id:'m1'});
    return Response.json({status:'finished',results:[
      {probe:{latitude:50.11,longitude:8.68,city:'Frankfurt',country:'DE'},result:{stats:{min:0.8}}},
      {probe:{latitude:40.71,longitude:-74.01,city:'New York',country:'US'},result:{stats:{min:82}}}]});
  };
  try {
    const result=await consumeGeoQueue({OBSERVATIONS:db});
    assert.equal(result.measured,1);
    const insert=writes.find(([sql])=>sql.startsWith('INSERT INTO geo_checks'));
    assert.equal(insert[1][2],'located');
    assert.equal(insert[1][6],'geo.example.net');
    assert.ok(writes.some(([sql,args])=>sql.startsWith('UPDATE geo_verify_queue') && args[0]==='done' && args[2]===7));
  } finally {
    globalThis.fetch=realFetch;
    globalThis.setTimeout=realTimeout;
  }
});

test('measurements of IPv6 addresses send no ipVersion, which Globalping refuses for address targets', async () => {
  const {consumeGeoQueue}=await import('../../worker/ipdb-verify.mjs');
  const bodies=[];
  const db={prepare() { return {bind() { return {
    all:async()=>({results:[{id:1,network:'2001:db8:1::/48',ip:'2001:db8:1::1',feed:'f',claim:JSON.stringify({cc:'DE',lat:50.11,lon:8.68})}]}),
    run:async()=>{},
  }; }}; },async batch() {}};
  const realFetch=globalThis.fetch, realTimeout=globalThis.setTimeout;
  globalThis.setTimeout=(fn)=>realTimeout(fn,0);
  globalThis.fetch=async(url,init)=>{
    if (init?.method==='POST') { bodies.push(JSON.parse(init.body)); return Response.json({id:'m1'}); }
    return Response.json({status:'finished',results:[]});
  };
  try {
    await consumeGeoQueue({OBSERVATIONS:db});
    assert.equal(bodies[0].target,'2001:db8:1::1');
    assert.equal(bodies[0].measurementOptions.ipVersion,undefined);
  } finally {
    globalThis.fetch=realFetch;
    globalThis.setTimeout=realTimeout;
  }
});

test('a sampling run stays within the subrequest budget and leaves unfinished samples pending', async () => {
  const {consumeGeoQueue}=await import('../../worker/ipdb-verify.mjs');
  const updates=[];
  let calls=0, d1=0, kv=0;
  const rows=Array.from({length:6},(_,i)=>({id:i,network:'203.0.113.0/24',ip:'203.0.113.'+(i+1),feed:'f',claim:'{}'}));
  const db={prepare(sql) { return {bind(...args) { return {
    all:async()=>{ d1++; return {results:rows}; },
    run:async()=>{ d1++; if (sql.startsWith('UPDATE')) updates.push(args[0]); },
  }; }}; },async batch() { d1++; }};
  const kvStore={put:async()=>{ kv++; }};
  const realFetch=globalThis.fetch, realTimeout=globalThis.setTimeout;
  globalThis.setTimeout=(fn)=>realTimeout(fn,0);
  // Measurements never finish, so every sample polls until the shared budget is spent.
  globalThis.fetch=async(url,init)=>{ calls++; return init?.method==='POST' ? Response.json({id:'m'}) : Response.json({status:'in-progress'}); };
  try {
    const run=await consumeGeoQueue({OBSERVATIONS:db,SHARE_RESULTS:kvStore});
    // Every finished sample would add two D1 writes; none finished here, so reserve them as the budget does.
    assert.ok(calls+d1+kv+2*rows.length<=50,`made ${calls} fetches, ${d1} D1 and ${kv} KV calls`);
    assert.equal(run.failed,0);
    assert.equal(run.quota,6);
    assert.equal(updates.length,0,'unfinished samples stay pending');
  } finally {
    globalThis.fetch=realFetch;
    globalThis.setTimeout=realTimeout;
  }
});

test('visitor-requested measurements are deleted after 90 days and location reports after 180; sampled geofeed checks are kept', async () => {
  const {consumeGeoQueue,FEEDBACK_RETENTION,VISITOR_CHECK_RETENTION}=await import('../../worker/ipdb-verify.mjs');
  const statements=[];
  const db={prepare(sql) { return {bind(...args) { return {statement:[sql,args],all:async()=>({results:[]})}; }}; },
    batch:async list=>{ statements.push(...list.map(item=>item.statement)); }};
  const now=Date.parse('2026-12-14T00:00:00Z');
  await consumeGeoQueue({OBSERVATIONS:db},6,now);
  const deletion=statements.find(([sql])=>sql.startsWith('DELETE FROM geo_checks'));
  assert.ok(deletion,'the run prunes geo_checks');
  assert.match(deletion[0],/feed IS NULL/);
  assert.equal(VISITOR_CHECK_RETENTION,90*24*3600*1000);
  assert.deepEqual(deletion[1],[now-VISITOR_CHECK_RETENTION]);
  assert.deepEqual(statements.find(([sql])=>sql.startsWith('DELETE FROM geo_feedback'))?.[1],[now-FEEDBACK_RETENTION]);
});

test('the sampling budget leaves room for every D1 and KV call of the run', async () => {
  const {samplingFetchBudget}=await import('../../worker/ipdb-verify.mjs');
  for (const picked of [0,1,6]) assert.equal(samplingFetchBudget(picked)+3+2*picked,50);
});
