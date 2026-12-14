import test from 'node:test';
import assert from 'node:assert/strict';
import {adapterCosts, adapters} from '../../worker/sources.mjs';
import {readCloudSources} from '../../worker/cloud-store.mjs';

// Every scheduled invocation must stay inside the Workers Free limit of 50 subrequests, D1 and KV calls included
// (AGENTS.md). These tests run the real scheduled handler with every adapter spending exactly the subrequests it declares,
// so a provider's worst case is what gets counted, not a first request that fails.

const LIMIT = 50;

// A D1 stand-in: cloud_sources keeps state (the rotation depends on it), every other table answers empty. Every
// statement and every batch counts as one subrequest.
function fakeD1(counter) {
  const clouds = new Map();
  const cloudWrite = ({sql, args}) => {
    const old = clouds.get(args[0]) || {};
    if (/payload=excluded.payload/.test(sql)) clouds.set(args[0], {id: args[0], fetched_at: args[1], attempted_at: args[2], payload: args[3], error: null});
    else clouds.set(args[0], {fetched_at: null, payload: null, ...old, id: args[0], attempted_at: args[1], error: args[2]});
  };
  const execute = statement => {
    const {sql} = statement;
    if (/^INSERT INTO cloud_sources/.test(sql)) { cloudWrite(statement); return {meta: {changes: 1}, results: []}; }
    if (/FROM cloud_sources/.test(sql)) return {results: [...clouds.values()].map(row => ({...row}))};
    return {meta: {changes: 1}, results: /RETURNING id/.test(sql) ? [] : []};
  };
  const prepare = sql => {
    const statement = {sql: sql.trim(), args: [], bind(...args) { return {...statement, args}; },
      async all() { counter.d1++; return execute(this); },
      async run() { counter.d1++; return execute(this); },
      async first() { counter.d1++; return null; }};
    return statement;
  };
  return {clouds, prepare, async batch(list) { counter.d1++; return list.map(execute); }};
}

const fakeKv = counter => ({async get() { counter.kv++; return null; }, async put() { counter.kv++; }});

// Globalping measurements finish at once; status pages and lists answer with something the readers reject.
function countingFetch(counter) {
  return async (url, init) => {
    counter.fetch++;
    const href = String(url?.url ?? url);
    if (href.startsWith('https://api.globalping.io/')) {
      return init?.method === 'POST' ? Response.json({id: 'm' + counter.fetch}) : Response.json({status: 'finished', results: []});
    }
    if (href.startsWith('https://api.github.com/') && /dispatches$/.test(href)) return new Response(null, {status: 204});
    if (href.startsWith('https://api.github.com/')) return Response.json({workflow_runs: []});
    return new Response('{}', {status: 503});
  };
}

// Each adapter makes exactly the subrequests it declares, then reports no incidents.
function worstCaseAdapters() {
  const saved = {...adapters};
  for (const id of Object.keys(saved)) {
    adapters[id] = async fetcher => {
      for (let i = 0; i < adapterCosts[id]; i++) await fetcher('https://status.example/' + id + '/' + i);
      return [];
    };
  }
  return () => Object.assign(adapters, saved);
}

function environment(counter, {alerts, observe, vantage = false, dispatch = false}) {
  return {
    OBSERVATIONS: fakeD1(counter),
    SHARE_RESULTS: fakeKv(counter),
    ...(alerts ? {ALERT_EVENT_COLLECTION: 'true', ALERT_STORAGE_KEY: 'a'.repeat(64),
      ALERT_QUEUE: {async sendBatch() { counter.queue++; }, async send() { counter.queue++; }}} : {}),
    ...(observe ? {OBSERVE_ALLOW_ANONYMOUS: 'true'} : {}),
    ...(vantage ? {VANTAGE: {idFromName: name => name, get: () => ({fetch: async () => { counter.fetch++; return Response.json({results: {}}); }})}} : {}),
    ...(dispatch ? {GITHUB_DISPATCH_TOKEN: 't'} : {}),
  };
}

async function invoke(worker, cron, scheduledTime, env) {
  const waits = [];
  worker.scheduled({cron, scheduledTime}, env, {waitUntil: promise => waits.push(promise)});
  return Promise.all(waits);
}

const used = counter => counter.fetch + counter.d1 + counter.kv + counter.queue;
const combinations = [false, true].flatMap(alerts => [false, true].map(observe => ({alerts, observe})));

test('the */2 cloud cron stays inside the limit for every alert and observation setting, at worst-case adapter cost', async () => {
  const {default: worker} = await import('../../worker/index.mjs');
  const restore = worstCaseAdapters();
  const original = globalThis.fetch;
  try {
    for (const flags of combinations) {
      const counter = {fetch: 0, d1: 0, kv: 0, queue: 0};
      globalThis.fetch = countingFetch(counter);
      const [result] = await invoke(worker, '*/2 * * * *', Date.parse('2026-12-02T05:00:00Z'), environment(counter, flags));
      assert.ok(result.refreshed.length >= 1, `some provider was refreshed (${JSON.stringify(flags)})`);
      assert.ok(used(counter) <= LIMIT, `${JSON.stringify(flags)} used ${used(counter)} subrequests`);
    }
  } finally {
    globalThis.fetch = original;
    restore();
  }
});

// The heaviest quarter-hour run: the IP lists all due (this is the first refresh in this process), every provider
// fresh so each is archived, the 03:15 build dispatch, and alerts and observations on, so Tencent is refreshed here.
test('the */15 cron stays inside the limit in its heaviest run', async () => {
  const {default: worker} = await import('../../worker/index.mjs');
  const restore = worstCaseAdapters();
  const original = globalThis.fetch;
  const now = Date.parse('2026-12-02T03:15:00Z');
  try {
    const counter = {fetch: 0, d1: 0, kv: 0, queue: 0};
    globalThis.fetch = countingFetch(counter);
    const env = environment(counter, {alerts: true, observe: true, dispatch: true});
    for (const id of Object.keys(adapters)) {
      env.OBSERVATIONS.clouds.set(id, {id, fetched_at: Date.now(), attempted_at: Date.now(), payload: JSON.stringify({incidents: []}), error: null});
    }
    await invoke(worker, '*/15 * * * *', now, env);
    assert.ok(counter.fetch > adapterCosts.tencent, 'the lists, the dispatch and Tencent were all fetched');
    assert.ok(used(counter) <= LIMIT, `used ${used(counter)} subrequests (${JSON.stringify(counter)})`);
  } finally {
    globalThis.fetch = original;
    restore();
  }
});

test('with alerts and observations both on, every provider is refreshed at least every quarter hour', async () => {
  const {default: worker, starvedProviders} = await import('../../worker/index.mjs');
  const restore = worstCaseAdapters();
  const original = globalThis.fetch;
  const counter = {fetch: 0, d1: 0, kv: 0, queue: 0};
  const env = environment(counter, {alerts: true, observe: true});
  assert.deepEqual(starvedProviders(env), ['tencent'], 'Tencent cannot fit a */2 run with both on');
  globalThis.fetch = countingFetch(counter);
  const start = Date.parse('2026-12-02T06:00:00Z');
  const lastFetched = new Map();
  try {
    for (let minute = 0; minute <= 120; minute += 1) {
      const now = start + minute * 60000;
      if (minute % 2 === 0) await invoke(worker, '*/2 * * * *', now, env);
      if (minute % 15 === 0) await invoke(worker, '*/15 * * * *', now, env);
      for (const [id, row] of env.OBSERVATIONS.clouds) if (row.fetched_at) lastFetched.set(id, row.fetched_at);
      if (minute >= 30) {
        for (const id of Object.keys(adapters)) {
          assert.ok(now - (lastFetched.get(id) ?? -Infinity) <= 15 * 60000, `${id} not refreshed for 15 minutes at minute ${minute}`);
        }
      }
    }
    const stored = await readCloudSources(env.OBSERVATIONS, start + 120 * 60000);
    for (const id of Object.keys(adapters)) assert.notEqual(stored.get(id)?.availability, 'unavailable', id);
  } finally {
    globalThis.fetch = original;
    restore();
  }
});

test('no provider is starved when alerts or observations are off', async () => {
  const {starvedProviders} = await import('../../worker/index.mjs');
  for (const flags of combinations.filter(({alerts, observe}) => !(alerts && observe))) {
    assert.deepEqual(starvedProviders(environment({fetch: 0, d1: 0, kv: 0, queue: 0}, flags)), [], JSON.stringify(flags));
  }
});
