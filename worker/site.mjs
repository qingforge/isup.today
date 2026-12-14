// The site's public origin: canonical and sitemap URLs, links in alerts, and the cache keys the crons fill for the
// request path. A fork sets SITE_ORIGIN in wrangler.jsonc vars (docs/self-hosting.md); isup.today is the default.
export const defaultOrigin='https://isup.today';

export function siteOrigin(env) {
  try {
    const url=new URL(env?.SITE_ORIGIN || '');
    if (url.protocol==='https:' || url.hostname==='localhost' || url.hostname==='127.0.0.1') return url.origin;
  } catch {}
  return defaultOrigin;
}
