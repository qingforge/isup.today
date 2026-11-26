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
