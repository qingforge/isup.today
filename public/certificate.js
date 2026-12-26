// What a probe's TLS report says about a site's certificate. Globalping fetches a page even when it cannot verify the
// certificate, so an HTTP 200 alone does not mean that a visitor can open the site: a browser refuses it. Pure and
// DOM-free; the names are OpenSSL's, as Node reports them (test/unit/certificate.test.mjs).
const reasons={
  CERT_HAS_EXPIRED:'certExpired',
  CERT_NOT_YET_VALID:'certNotYetValid',
  CERT_REVOKED:'certRevoked',
  ERR_TLS_CERT_ALTNAME_INVALID:'certOtherName',
  DEPTH_ZERO_SELF_SIGNED_CERT:'certSelfSigned',
  SELF_SIGNED_CERT_IN_CHAIN:'certUntrusted',
  UNABLE_TO_GET_ISSUER_CERT:'certUntrusted',
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY:'certUntrusted',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE:'certIncomplete',
};

// The code of a certificate that failed verification; '' when it passed or the probe reported none.
export function certificateError(tls) {
  if (tls?.authorized!==false) return '';
  const code=typeof tls.error==='string'?tls.error.trim():'';
  return /^[A-Z][A-Z0-9_]{2,59}$/.test(code)?code:'CERT_INVALID';
}
// The interface text for such a code ("expired"), to stand after "Certificate:".
export const certificateReason=code=>Object.hasOwn(reasons,code)?reasons[code]:'certInvalid';
