// Incident permalinks.
//
// Ids look like "cloudflare:abc", "ai:anthropic:abc" or "aws:arn:aws:health:me-central-1::event/…".
// Encoded colons ("%3A"), encoded slashes ("%2F") and empty segments ("//") are all rewritten differently by
// edge URL normalisation, which once produced a redirect loop on /incidents/vendor%3Aid. Permalinks therefore
// only ever contain unreserved characters:
//   simple ids  -> /incidents/cloudflare/abc            (each colon-separated part is [A-Za-z0-9_.-]+)
//   other ids   -> /incidents/aws/~<base64url of the rest>
const simple = /^[A-Za-z0-9_.-]+$/;
const validId = /^[a-z0-9-]+:[^\u0000-\u001f]+$/i;
const maxId = 300;

function base64url(text) {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64url(value) {
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder('utf-8', {fatal: true}).decode(Uint8Array.from(binary, char => char.charCodeAt(0)));
}

export function incidentPath(id) {
  const parts = String(id).split(':');
  if (parts.length > 1 && parts.every(part => simple.test(part))) return '/incidents/' + parts.join('/');
  const [vendor, ...rest] = parts;
  return '/incidents/' + encodeURIComponent(vendor) + '/~' + base64url(rest.join(':'));
}

// Accepts the current forms and the legacy "/incidents/<encodeURIComponent(id)>" form.
// Returns null when the path is not a valid incident permalink.
export function incidentIdFromPath(pathname) {
  const match = /^\/incidents\/(.+?)\/?$/.exec(pathname);
  if (!match) return null;
  let id;
  try {
    const segments = match[1].split('/');
    if (segments.length === 2 && segments[1].startsWith('~')) id = decodeURIComponent(segments[0]) + ':' + fromBase64url(segments[1].slice(1));
    else id = segments.map(decodeURIComponent).join(':');
  } catch {
    return null;
  }
  return validId.test(id) && id.length <= maxId ? id : null;
}
