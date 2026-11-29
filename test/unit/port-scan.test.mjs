import {test} from 'node:test';
import assert from 'node:assert/strict';
import {portScan} from '../../worker/port-scan.mjs';
import {portGroups} from '../../public/port-groups.js';

const probe={country:'NG',city:'Lagos',network:'SiteHUB',asn:214354};
const ip='172.67.150.130';

// A Globalping stand-in: measurements finish after `pollsToFinish` reads; ports 80 and 443 answer.
async function scan({pollsToFinish=1}={}) {
  let calls=0, created=0;
  const reads=new Map(), ports=new Map();
  const realFetch=globalThis.fetch, realTimeout=globalThis.setTimeout;
  globalThis.setTimeout=(fn)=>realTimeout(fn,0);
  globalThis.fetch=async(url,init)=>{
    calls++;
    url=String(url);
    if (url.startsWith('https://cloudflare-dns.com/')) {
      const type=Number(new URL(url).searchParams.get('type'));
      return Response.json({Status:0,Answer:type===1?[{type:1,data:ip}]:[]});
    }
    if (init?.method==='POST') {
      const body=JSON.parse(init.body);
      assert.equal(body.measurementOptions.ipVersion,undefined);
      const id='m'+String(++created).padStart(8,'0')+'aaaaaaaaaaaaaaa';
      ports.set(id,body.measurementOptions.port);
      return Response.json({id,probesCount:1},{status:202});
    }
    const id=url.split('/').pop(), port=ports.get(id);
    const n=(reads.get(id) || 0)+1; reads.set(id,n);
    const open=port===80 || port===443;
    const done=n>=pollsToFinish;
    return Response.json({id,type:'ping',status:done?'finished':'in-progress',target:ip,measurementOptions:{protocol:'TCP',packets:1,port},
      results:[{probe,result:done?{status:'finished',rawOutput:open?'':'timed out',stats:{total:1,rcv:open?1:0},timings:open?[{rtt:100}]:[]}:{status:'in-progress'}}]});
  };
  const env={PORT_SCAN_TARGETS:'isup.today',PORT_SCAN:{limit:async()=>({success:true})},SHARE_RESULTS:{put:async()=>{}}};
  const request=new Request('https://isup.today/api/tools/port-scan',{method:'POST',headers:{'content-type':'application/json',origin:'https://isup.today'},
    body:JSON.stringify({target:'isup.today',group:'common'})});
  try {
    const response=await portScan(request,env);
    return {status:response.status,body:await response.json(),calls};
  } finally {
    globalThis.fetch=realFetch;
    globalThis.setTimeout=realTimeout;
  }
}

test('a scan of every common port stays within the Workers subrequest limit and confirms each port', async () => {
  const {status,body,calls}=await scan();
  assert.equal(status,201);
  assert.ok(calls<=50,`made ${calls} subrequests`);
  assert.equal(body.checks.length,portGroups.common.length);
  assert.deepEqual(body.checks.filter(c=>c.state==='open').map(c=>c.port).sort((a,b)=>a-b),[80,443]);
  assert.equal(body.checks.filter(c=>c.state==='unknown').length,0);
  assert.deepEqual(body.probe,probe);
});

test('measurements that keep running leave their ports unknown without exceeding the limit', async () => {
  const {status,body,calls}=await scan({pollsToFinish:1000});
  assert.equal(status,201);
  assert.ok(calls<=50,`made ${calls} subrequests`);
  assert.ok(body.checks.every(c=>c.state==='unknown'));
});
