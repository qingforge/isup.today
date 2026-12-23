import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diagnosisRows,diagnosisTargets,reachOverview} from '../../public/service-diagnosis.js';
import {serviceProfiles} from '../../public/service-profiles.js';

const claude = serviceProfiles.claude;
const region = (state,reachable,total,extra={})=>({state,reachable,total,...extra});
const reachEntry = regions=>({id:'anthropic',checkedAt:'2026-11-26T05:01:00.000Z',regions});
const source = {id:'anthropic',url:'https://status.claude.com/',availability:'fresh',state:'minor',fetchedAt:'2026-11-26T05:30:03.333Z',
  probe:{state:'up',checkedAt:'2026-11-26T05:29:00.000Z',ms:90,places:[{region:'eu',colo:'FRA',ok:true,status:401,ms:90}]}};

test('four rows in a fixed order, each with where and when it was observed, and no overall verdict', ()=>{
  const rows = diagnosisRows({profile:claude,source,status:source,
    reach:new Map([['anthropic',reachEntry({na:region('reachable',2,2),cn:region('reachable',2,2)})]]),
    browser:[{ip:true,time:1764134000000},{message:'checkRequestTimeout',time:1764134100000},undefined]});
  assert.deepEqual(rows.map(row=>row.id),['official','edge','reach','browser']);
  assert.equal(rows[0].host,'status.claude.com');
  assert.equal(rows[0].time,source.fetchedAt);
  assert.deepEqual(rows[1].places.map(place=>place.colo),['FRA']);
  assert.equal(rows[1].host,'api.anthropic.com');
  assert.equal(rows[1].time,source.probe.checkedAt);
  assert.equal(rows[2].targets[0].host,'api.anthropic.com');
  assert.equal(rows[2].targets[0].time,'2026-11-26T05:01:00.000Z');
  assert.deepEqual(rows[2].targets[0].cn,{reachable:2,total:2});
  assert.deepEqual(
    {state:rows[3].state,answered:rows[3].answered,timedOut:rows[3].timedOut,unchecked:rows[3].unchecked,time:rows[3].time},
    {state:'partial',answered:1,timedOut:1,unchecked:1,time:1764134100000});
  for (const row of rows) assert.ok(!('verdict' in row) && !('overall' in row));
});

test('missing data reads as no data, never as a sample', ()=>{
  const rows = diagnosisRows({profile:claude,source:undefined,status:undefined,reach:undefined,browser:[undefined,undefined]});
  assert.deepEqual(rows.map(row=>row.state),['none','none','none','none']);
  assert.equal(rows[2].tracked,true);
  assert.equal(rows[3].unchecked,2);
  const unavailable = diagnosisRows({profile:claude,source:{...source,availability:'unavailable',probe:undefined},status:source});
  assert.equal(unavailable[0].state,'none');
  assert.equal(unavailable[1].state,'none');
});

test('a region where every answer was HTTP 403 is reported as forbidden, not as unreachable', ()=>{
  const entry = reachEntry({na:region('reachable',2,2),cn:region('reachable',2,2,{forbidden:true})});
  const overview = reachOverview(entry);
  assert.deepEqual(overview.forbidden,['cn']);
  assert.deepEqual(overview.blocked,[]);
  // "Reachable everywhere" next to "HTTP 403 from mainland China" would contradict itself.
  assert.equal(overview.state,'refused');
  assert.equal(reachOverview(reachEntry({na:region('blocked',0,2),cn:region('reachable',2,2,{forbidden:true})})).state,'mixed');
  const [,,reach] = diagnosisRows({profile:claude,source,status:source,reach:new Map([['anthropic',entry]])});
  assert.deepEqual(reach.targets[0].overview.forbidden,['cn']);
});

test('browser rows separate timeouts, unreadable answers and manual-only hosts', ()=>{
  const row = records=>diagnosisRows({profile:claude,source,status:source,browser:records})[3];
  assert.equal(row([{ip:true,time:1},{ip:true,time:2}]).state,'reached');
  assert.equal(row([{message:'checkResponseUnreadable',time:1}]).state,'failed');
  assert.equal(row([{message:'checkResponseUnreadable',time:1}]).unreadable,1);
  assert.equal(row([{message:'checkManualOnly',manual:true}]).state,'manual');
  assert.equal(row([{busy:true,message:'checkRequesting'},{ip:true,time:1}]).state,'running');
});

test('reach targets come from the provider and from the service core hosts', ()=>{
  assert.deepEqual(diagnosisTargets(claude).map(target=>target.host),['api.anthropic.com']);
  assert.deepEqual(diagnosisTargets({provider:'none',core:['github.com']}).map(target=>target.host),['github.com']);
  const [,,reach] = diagnosisRows({profile:{provider:'none',core:[]},source:undefined,status:undefined});
  assert.equal(reach.tracked,false);
});
