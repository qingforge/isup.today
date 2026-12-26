import {test} from 'node:test';
import assert from 'node:assert/strict';
import {implausibleUpload, runSpeedMeasurement, uploadDuration} from '../../public/speed-measure.js';

const mib = 1024 * 1024;
// A test server that answers every transfer after a few milliseconds, except the sizes `fails` turns away.
async function measured(fails) {
  const saved = globalThis.fetch;
  const sizes = {download: [], upload: []};
  const pause = () => new Promise(resolve => setTimeout(resolve, 15));
  globalThis.fetch = async (url, {method, body} = {}) => {
    const phase = method === 'POST' ? 'upload' : 'download';
    const bytes = body?.length ?? Number(new URL(url).searchParams.get('bytes'));
    if (!bytes) return new Response('');
    sizes[phase].push(bytes / mib);
    await pause();
    const failure = fails(phase, bytes);
    if (failure) throw failure;
    if (phase === 'upload') return new Response('', {headers: {'cf-meta-upload-bytes': String(bytes)}});
    return new Response(new ReadableStream({async start(controller) { await pause(); controller.enqueue(new Uint8Array(bytes)); controller.close(); }}));
  };
  try {
    return {sizes, result: await runSpeedMeasurement(new AbortController().signal, {onUpdate() {}, onSample() {}})};
  } finally {
    globalThis.fetch = saved;
  }
}

test('a size the test server refuses is skipped, and the larger ones are still measured', async () => {
  const {sizes, result} = await measured((phase, bytes) => phase === 'download' && bytes === 8 * mib && TypeError('Failed to fetch'));
  assert.deepEqual(sizes.download, [0.25, 1, 4, 8, 32]);
  assert.deepEqual(sizes.upload, [0.25, 1, 4, 12, 24]);
  assert.deepEqual(result.cutShort, []);
  assert.ok(result.download > 0 && result.upload > 0);
});

test('a phase that ends on failed transfers says its reading was cut short', async () => {
  const refused = await measured((phase, bytes) => phase === 'download' && bytes > 4 * mib && TypeError('Failed to fetch'));
  assert.deepEqual([refused.sizes.download, refused.result.cutShort], [[0.25, 1, 4, 8, 32], ['download']]);
  assert.ok(refused.result.download > 0, 'the short reading is kept');
  // A stalled transfer already waited its full time limit; the next, larger one would only stall again.
  const stalled = await measured((phase, bytes) => phase === 'upload' && bytes === 4 * mib && new DOMException('Timed out', 'TimeoutError'));
  assert.deepEqual([stalled.sizes.upload, stalled.result.cutShort], [[0.25, 1, 4], ['upload']]);
  // Without any reading there is nothing to qualify: the test says the metric is missing.
  const blocked = await measured(phase => phase === 'download' && TypeError('Failed to fetch'));
  assert.deepEqual([blocked.sizes.download, blocked.result.download, blocked.result.cutShort], [[0.25, 1], null, []]);
});

test('upload duration spans request start to response headers, without subtracting server time', () => {
  // A 4 MiB upload that took 300 ms to send and acknowledge.
  assert.equal(uploadDuration({requestStart: 1000, responseStart: 1300}, 999), 300);
  assert.equal(uploadDuration({requestStart: 1000, responseStart: 1300, finalResponseHeadersStart: 1290}, 999), 290);
});

test('upload duration falls back to wall-clock time without usable resource timing', () => {
  assert.equal(uploadDuration(undefined, 420), 420);
  assert.equal(uploadDuration({requestStart: 0, responseStart: 0}, 420), 420);
});

test('implausibly high uploads are flagged', () => {
  assert.equal(implausibleUpload({download: 145, upload: 4320}), true);
  assert.equal(implausibleUpload({download: 500, upload: 480}), false);
  assert.equal(implausibleUpload({download: 20, upload: 100}), false); // small absolute values are not flagged
  assert.equal(implausibleUpload({download: null, upload: 4320}), false);
});

test('the exit is read from the headers the test server exposes, and only a valid address is kept', async () => {
  const {speedExit} = await import('../../public/speed-measure.js');
  const headers = values => new Headers(values);
  assert.deepEqual(speedExit(headers({'cf-meta-ip': '2003:e0::9', 'cf-meta-asn': '3320', 'cf-meta-country': 'DE'})),
    {ip: '2003:e0::9', asn: 3320, country: 'DE'});
  assert.deepEqual(speedExit(headers({'cf-meta-ip': '45.88.97.9', 'cf-meta-asn': 'x', 'cf-meta-country': 'Germany'})),
    {ip: '45.88.97.9', asn: null, country: null});
  assert.equal(speedExit(headers({'cf-meta-ip': '<script>'})), null);
  assert.equal(speedExit(headers({})), null);
});

test('history groups by exit with medians, and leaves out readings recorded without one', async () => {
  const {historyByExit} = await import('../../public/speed-measure.js');
  const vpn = {ip: '45.88.97.9', asn: 9009, country: 'NL'};
  const home = {ip: '2003:e0::9', asn: 3320, country: 'DE'};
  const groups = historyByExit([
    {time: 5, exit: vpn, download: 40, upload: 10, latency: 30, loadedDownload: 90},
    {time: 4, exit: home, download: 300, upload: 40, latency: 12, loadedDownload: 60},
    {time: 3, exit: vpn, download: 60, upload: 12, latency: 34, loadedDownload: null},
    {time: 2, download: 999},
  ]);
  assert.deepEqual(groups, [
    {exit: vpn, count: 2, download: 50, upload: 11, latency: 32, loadedDownload: 90},
    {exit: home, count: 1, download: 300, upload: 40, latency: 12, loadedDownload: 60},
  ]);
});
