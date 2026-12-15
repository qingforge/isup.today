import {test} from 'node:test';
import assert from 'node:assert/strict';
import {implausibleUpload, uploadDuration} from '../../public/speed-measure.js';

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
