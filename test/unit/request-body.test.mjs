import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readJsonBody} from '../../worker/request-body.mjs';

const post = (body, headers = {'Content-Type': 'application/json'}) => new Request('https://isup.today/api/x', {method: 'POST', headers, body, duplex: 'half'});

test('a JSON body is read up to its limit, however it is sent', async () => {
  assert.deepEqual(await readJsonBody(post('{"a":"é"}'), 100), {a: 'é'});
  assert.deepEqual(await readJsonBody(post('{"a":1}', {'Content-Type': 'application/json; charset=utf-8'}), 100), {a: 1});
  assert.equal(await readJsonBody(post('{"a":"' + 'x'.repeat(100) + '"}'), 100), null);
  // Without a Content-Length the reader itself stops, and stops asking for more.
  let sent = 0;
  const endless = new ReadableStream({pull(controller) { sent++; controller.enqueue(new Uint8Array(64).fill(32)); }});
  assert.equal(await readJsonBody(post(endless), 100), null);
  assert.ok(sent < 6, `read ${sent} chunks`);
});
test('a body of another type, broken JSON or invalid UTF-8 is no body', async () => {
  assert.equal(await readJsonBody(post('{"a":1}', {'Content-Type': 'text/plain'}), 100), null);
  assert.deepEqual(await readJsonBody(post('{"a":1}', {'Content-Type': 'text/plain'}), 100, {anyType: true}), {a: 1});
  assert.equal(await readJsonBody(post('{"a":'), 100), null);
  assert.equal(await readJsonBody(post(new Uint8Array([0x22, 0xff, 0x22])), 100), null);
  assert.equal(await readJsonBody(new Request('https://isup.today/', {method: 'POST', headers: {'Content-Type': 'application/json'}}), 100), null);
});
