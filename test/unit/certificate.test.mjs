import {test} from 'node:test';
import assert from 'node:assert/strict';
import {certificateError, certificateReason} from '../../public/certificate.js';
import {dictionaries} from '../../worker/messages.mjs';

test('only a certificate that a probe rejected is a problem', () => {
  assert.equal(certificateError({authorized: true}), '');
  assert.equal(certificateError({}), '', 'not reported is not rejected');
  assert.equal(certificateError(undefined), '', 'plain HTTP has no certificate');
  assert.equal(certificateError({authorized: false, error: 'CERT_HAS_EXPIRED'}), 'CERT_HAS_EXPIRED');
  assert.equal(certificateError({authorized: false, error: '<b>oops</b>'}), 'CERT_INVALID');
  assert.equal(certificateError({authorized: false}), 'CERT_INVALID');
});

test('every reason has a text, and an unknown one says that verification failed', () => {
  // The codes Globalping returned for badssl.com's test certificates, and an incomplete chain.
  const known = {CERT_HAS_EXPIRED: 'expired', ERR_TLS_CERT_ALTNAME_INVALID: 'issued for another name', DEPTH_ZERO_SELF_SIGNED_CERT: 'self-signed',
    SELF_SIGNED_CERT_IN_CHAIN: 'untrusted issuer', UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'incomplete chain', CERT_SIGNATURE_FAILURE: 'failed verification'};
  for (const [code, text] of Object.entries(known)) assert.equal(dictionaries.en[certificateReason(code)], text, code);
});
