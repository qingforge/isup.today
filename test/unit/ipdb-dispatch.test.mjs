import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dispatchDailyBuild,dispatchDue} from '../../worker/ipdb-dispatch.mjs';

test('the fallback fires on the 03:15 UTC run of the quarter-hour cron only', () => {
  assert.equal(dispatchDue(Date.parse('2026-11-28T03:15:00Z')),true);
  assert.equal(dispatchDue(Date.parse('2026-11-28T03:00:00Z')),false);
  assert.equal(dispatchDue(Date.parse('2026-11-28T03:30:00Z')),false);
  assert.equal(dispatchDue(Date.parse('2026-11-28T15:15:00Z')),false);
});

async function withFetch(runs,fn) {
  const calls=[], real=globalThis.fetch;
  globalThis.fetch=async(url,init)=>{
    calls.push([init?.method||'GET',String(url)]);
    return init?.method==='POST' ? new Response(null,{status:204}) : Response.json({workflow_runs:runs});
  };
  try { return [await fn(),calls]; } finally { globalThis.fetch=real; }
}

const now=Date.parse('2026-11-28T03:15:00Z');
test('without a token nothing is called', async () => {
  const [r,calls]=await withFetch([],()=>dispatchDailyBuild({},now));
  assert.equal(r.skipped,'no token');
  assert.equal(calls.length,0);
});

test('a successful scheduled or manual run in the last 20 hours prevents a second build', async () => {
  const [r,calls]=await withFetch([{id:1,event:'schedule',status:'completed',conclusion:'success',created_at:'2026-11-28T02:40:00Z'}],
    ()=>dispatchDailyBuild({GITHUB_DISPATCH_TOKEN:'t'},now));
  assert.equal(r.skipped,'recent run');
  assert.ok(!calls.some(([m])=>m==='POST'));
});

test('with only old, failed or pull-request runs the build is dispatched', async () => {
  const [r,calls]=await withFetch([
    {id:1,event:'workflow_dispatch',status:'completed',conclusion:'success',created_at:'2026-11-27T05:00:00Z'},
    {id:2,event:'schedule',status:'completed',conclusion:'failure',created_at:'2026-11-28T02:30:00Z'},
    {id:3,event:'pull_request',status:'completed',conclusion:'success',created_at:'2026-11-28T01:00:00Z'}],
  ()=>dispatchDailyBuild({GITHUB_DISPATCH_TOKEN:'t'},now));
  assert.equal(r.dispatched,true);
  assert.ok(calls.some(([m,u])=>m==='POST' && u.endsWith('/actions/workflows/ipdb.yml/dispatches')));
});

test('a fork dispatches its own repository through IPDB_REPO; anything malformed falls back to upstream', async () => {
  const [,forked]=await withFetch([],()=>dispatchDailyBuild({GITHUB_DISPATCH_TOKEN:'t',IPDB_REPO:'someone/isup-fork'},now));
  assert.ok(forked.every(([,u])=>u.startsWith('https://api.github.com/repos/someone/isup-fork/')));
  const [,fallback]=await withFetch([],()=>dispatchDailyBuild({GITHUB_DISPATCH_TOKEN:'t',IPDB_REPO:'../../evil'},now));
  assert.ok(fallback.every(([,u])=>u.startsWith('https://api.github.com/repos/qingforge/isup.today/')));
});
