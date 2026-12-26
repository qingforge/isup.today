// The Worker's own routing for HTML pages and cached public files, through its real fetch handler.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker/index.mjs';
import {incidentPath} from '../../public/incident-path.js';

// The parts of HTMLRewriter the page shell needs: element handlers for <title>; everything else is left alone.
class TitleRewriter {
  handlers = new Map();
  on(selector, handler) { this.handlers.set(selector, handler); return this; }
  transform(response) {
    let title = '';
    this.handlers.get('title').element({setInnerContent: value => { title = value; }});
    return new Response('<title>' + title + '</title>', response);
  }
}
function database(rows, counter = {n: 0}) {
  const statement = sql => ({bind() { return this; }, async first() { counter.n++; return null; }, async run() { counter.n++; return {}; },
    async all() { counter.n++; return {results: /FROM cloud_sources/.test(sql) ? rows : []}; }});
  return {counter, prepare: statement, async batch(list) { counter.n++; return list.map(() => ({results: []})); }};
}
async function visit(path, env = {}, waits = []) {
  const saved = {rewriter: globalThis.HTMLRewriter, fetch: globalThis.fetch};
  globalThis.HTMLRewriter = TitleRewriter;
  globalThis.fetch = async url => { throw Error('unexpected fetch of ' + url); };
  try {
    // Like the asset binding: only real files are served, "/" being index.html.
    const ASSETS = {fetch: async request => new URL(request.url).pathname === '/' ? new Response('shell') : new Response(null, {status: 404})};
    return await worker.fetch(new Request('https://isup.today' + path), {ASSETS, ...env}, {waitUntil: promise => waits.push(promise)});
  } finally {
    globalThis.HTMLRewriter = saved.rewriter;
    globalThis.fetch = saved.fetch;
  }
}

test('share links open the site, unindexed and with the page security headers', async () => {
  const id = '0123456789abcdef0123456789abcdef';
  for (const path of ['/r/' + id, '/t/gping/' + id]) {
    const response = await visit(path);
    assert.equal(response.status, 200, path);
    assert.match(await response.text(), /<title>/);
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
    assert.equal(response.headers.get('X-Frame-Options'), 'DENY');
  }
});

test('an incident page takes its title from the stored snapshot of any provider, in one query', async () => {
  const now = Date.now();
  // Tencent's live fetch costs more than a page may spend, so it only ever had a title once this read D1.
  for (const vendor of ['tencent', 'huawei', 'aws']) {
    const db = database([{id: vendor, fetched_at: now, attempted_at: now, error: null,
      payload: JSON.stringify({incidents: [{id: vendor + ':x1', provider: vendor, title: 'Elevated errors in ' + vendor, regions: []}]})}]);
    const response = await visit('/incidents/' + vendor + '/x1', {OBSERVATIONS: db});
    assert.match(await response.text(), new RegExp('Elevated errors in ' + vendor));
    assert.equal(db.counter.n, 1);
  }
});

test('an incident whose official id has dots opens as a page; a missing file is still a missing file', async () => {
  const now = Date.now();
  const id = 'oracle:ocid1.oraclecloudincident.oc1.phx.amaaaaaavwew44aa6l2t3sna';
  const db = database([{id: 'oracle', fetched_at: now, attempted_at: now, error: null,
    payload: JSON.stringify({incidents: [{id, provider: 'oracle', title: 'Compute launch failures', regions: []}]})}]);
  const response = await visit(incidentPath(id), {OBSERVATIONS: db});
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Compute launch failures/);
  for (const path of ['/missing.png', '/incidents/missing.png', '/status/incidents.txt']) {
    const missing = await visit(path, {OBSERVATIONS: db});
    assert.deepEqual([missing.status, await missing.text()], [404, ''], path);
  }
});

test('parameters a badge or feed does not use cannot buy another database read', async () => {
  const entries = new Map(), waits = [];
  const savedCaches = globalThis.caches;
  globalThis.caches = {default: {
    async match(request) { const hit = entries.get(request.url); return hit && new Response(hit.body, {headers: hit.headers}); },
    async put(request, response) { entries.set(request.url, {body: await response.text(), headers: response.headers}); },
  }};
  try {
    const now = Date.now();
    const db = database([{id: 'aws', fetched_at: now, attempted_at: now, error: null, payload: '{"incidents":[]}'}]);
    const reads = async paths => {
      const before = db.counter.n;
      for (const path of paths) {
        const response = await visit(path, {OBSERVATIONS: db}, waits);
        assert.equal(response.status, 200, path);
        await response.text();
        await Promise.all(waits);
      }
      return db.counter.n - before;
    };
    const once = await reads(['/badge/v/aws.svg']);
    assert.ok(once > 0);
    assert.equal(await reads(['/badge/v/aws.svg?a=1', '/badge/v/aws.svg?a=2', '/badge/v/%61ws.svg', '/badge/v/aws.svg?style=flat&lang=en', '/badge/v/aws.svg?lang=xx']), 0);
    assert.ok(await reads(['/badge/v/aws.svg?lang=zh']) > 0, 'another language is another badge');
    assert.ok(await reads(['/feed.xml?w=v-aws,r-eu']) > 0);
    assert.equal(await reads(['/feed.xml?w=r-eu,v-aws', '/feed.xml?w=v-aws,r-eu,v-aws&utm_source=x']), 0);
    for (const path of ['/badge/v/nope.svg', '/badge/v/aws.svg?style=nope', '/feed.xml?w=v-nope']) {
      const before = db.counter.n;
      assert.ok((await visit(path, {OBSERVATIONS: db})).status >= 400, path);
      assert.equal(db.counter.n, before, path);
    }
  } finally {
    globalThis.caches = savedCaches;
  }
});

test('the observation page is offered to crawlers only while observation is configured', async () => {
  const observe = async env => ({map: (await (await visit('/sitemap.xml', env)).text()).includes('/status/observe'),
    robots: (await visit('/status/observe', env)).headers.get('X-Robots-Tag')});
  assert.deepEqual(await observe({}), {map: false, robots: 'noindex, nofollow'});
  assert.deepEqual(await observe({OBSERVE_TOKEN: 'x'}), {map: true, robots: null});
});
