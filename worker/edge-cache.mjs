// Response caching for the hot read APIs. Worker responses are not cached by Cloudflare's CDN on their own, so without
// this every page refresh would read D1 again; on an outage day, when traffic spikes, that is exactly when the
// read quota and latency matter most. Each data centre now computes a response at most once per `ttl` and serves it
// from its cache meanwhile, so D1 reads follow the number of data centres, not the number of visitors.
//
// The key is the path plus only the parameters the answer depends on (`params`), or a `key` URL the caller has already
// made canonical. Anything else in the query is ignored: "?a=1", "?a=2"… must not each cost a computation.
const stamp = 'X-Isup-Cached-At';

// Cloudflare does not hand a cached copy back with the Cache-Control it was stored with: a shorter lifetime becomes the
// zone's Browser Cache TTL, four hours by default, and a browser given that shows a 30-second answer for hours. The
// lifetime meant for the browser is therefore stored under a second name as well, and every hit puts it back.
const browserLifetime = 'X-Isup-Cache-Control';
export function toCache(response,seconds) {
  const headers = new Headers(response.headers);
  headers.set(browserLifetime,headers.get('Cache-Control') || 'max-age=' + seconds);
  headers.set('Cache-Control','max-age=' + seconds);
  return new Response(response.body,{status:response.status,headers});
}
export function fromCache(hit,seconds) {
  const headers = new Headers(hit.headers);
  headers.set('Cache-Control',headers.get(browserLifetime) || 'max-age=' + seconds);
  headers.delete(browserLifetime);
  return new Response(hit.body,{status:hit.status,headers});
}

function cacheKey(request,params) {
  const url = new URL(request.url);
  const kept = new URLSearchParams();
  for (const name of params) if (url.searchParams.has(name)) kept.set(name,url.searchParams.get(name));
  return url.pathname + (kept.size ? '?' + kept : '');
}
export async function edgeCached(request,context,{ttl,params = [],key,compute}) {
  const cache = globalThis.caches?.default;
  const seconds = Math.ceil(ttl / 1000);
  const name = key ? new URL(key).pathname + new URL(key).search : cacheKey(request,params);
  const id = new Request(new URL('/api/edge-cache/v1?' + new URLSearchParams({key:name}),new URL(request.url).origin));
  if (request.method === 'GET' && cache) {
    try {
      const hit = await cache.match(id);
      if (hit && Date.now() - Number(hit.headers.get(stamp)) < ttl) {
        const answer = fromCache(hit,seconds);
        answer.headers.delete(stamp);
        answer.headers.set('X-Isup-Cache','hit');
        return answer;
      }
    } catch {
      // A cache outage only costs a fresh computation.
    }
  }
  const response = await compute();
  if (request.method !== 'GET' || !cache || response.status !== 200) return response;
  const body = await response.arrayBuffer();
  const headers = new Headers(response.headers);
  const stored = toCache(new Response(body,{headers}),seconds);
  stored.headers.set(stamp,String(Date.now()));
  context?.waitUntil?.(cache.put(id,stored).catch(()=>{}));
  headers.set('X-Isup-Cache','miss');
  return new Response(body,{status:200,headers});
}
