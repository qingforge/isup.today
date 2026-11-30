// Response caching for the hot read APIs. Worker responses are not cached by Cloudflare's CDN on their own, so without
// this every page refresh would read D1 again; on an outage day, when traffic spikes, that is exactly when the
// read quota and latency matter most. Each data centre now computes a response at most once per `ttl` and serves it
// from its cache meanwhile, so D1 reads follow the number of data centres, not the number of visitors.
const stamp = 'X-Isup-Cached-At';

export async function edgeCached(request,context,{ttl,key = request.url,compute}) {
  const cache = globalThis.caches?.default;
  const id = new Request(new URL('/api/edge-cache/v1?' + new URLSearchParams({key:new URL(key).pathname + new URL(key).search}),
    new URL(request.url).origin));
  if (request.method === 'GET' && cache) {
    try {
      const hit = await cache.match(id);
      if (hit && Date.now() - Number(hit.headers.get(stamp)) < ttl) {
        const headers = new Headers(hit.headers);
        headers.delete(stamp);
        headers.set('X-Isup-Cache','hit');
        return new Response(hit.body,{status:hit.status,headers});
      }
    } catch {
      // A cache outage only costs a fresh computation.
    }
  }
  const response = await compute();
  if (request.method !== 'GET' || !cache || response.status !== 200) return response;
  const body = await response.arrayBuffer();
  const headers = new Headers(response.headers);
  const stored = new Headers(headers);
  stored.set(stamp,String(Date.now()));
  stored.set('Cache-Control','max-age=' + Math.ceil(ttl / 1000));
  context?.waitUntil?.(cache.put(id,new Response(body,{status:200,headers:stored})).catch(()=>{}));
  headers.set('X-Isup-Cache','miss');
  return new Response(body,{status:200,headers});
}
