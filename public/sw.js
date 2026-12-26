const shellCache = 'isup-shell-c47077bd6c58';
const statusCache = 'isup-public-status-v1';
const statusPath = '/api/status';
const shell = [
  '/', '/manifest.webmanifest',
  '/style.css', '/dashboard.css', '/network.css', '/workspace.css', '/console.css', '/theme.css',
  '/check.js', '/check-state.js', '/service-assessment.js', '/mine.js', '/self-probes.js', '/manual-check.js', '/echo.js', '/ip-lookup.js','/ipdb-client.js','/rtt-distance.js', '/ip-details.js',
  '/dom.js', '/labels.js', '/fact-list.js', '/sections.js', '/section-modules.js',
  '/atlas.js', '/catalog.js', '/console-state.js', '/routes.js', '/navigation.js', '/shell.js',
  '/dashboard.js', '/map-paths.js', '/about.js', '/ai-status.js', '/maintenance.js', '/watch.js', '/watch-targets.js', '/watch-alerts.js', '/split.js',
  '/sharing.js', '/share-model.js', '/service-profiles.js', '/service-catalog.js', '/service-diagnosis.js', '/registry.js', '/translate.js',
  '/observe.js',
  '/region-detail.js', '/region-history.js', '/region-classification.js',
  '/incident-trends.js',
  '/provider-candidates.js', '/provider-votes.js',
  '/speed.js', '/speed-measure.js', '/device-info.js', '/probes.js', '/dns-compare.js', '/port-groups.js', '/scan-results.js',
  '/incident-path.js', '/incident-tiers.js', '/status-tone.js', '/search-match.js', '/egress-pools.js', '/network-profile.js', '/network-verdict.js', '/toolbox.js', '/address-tools.js', '/cidr.js', '/bulk-ip.js', '/reach-tool.js', '/reach-check.js', '/certificate.js', '/dual-stack.js', '/site-view.js', '/service-regions.js', '/cloud-latency.js', '/cloud-endpoints.js', '/probe-results.js', '/http-results.js', '/http-target.js', '/query-target.js', '/registry-results.js', '/ip-ownership.js','/ip-facts.js', '/ip-address.js', '/ip-lists.js', '/egress-assessment.js', '/discovery.js', '/logos.js',
  '/data/apple-relay.json', '/data/region-heuristics.json',
  '/media/app-192.png', '/media/app-512.png', '/media/activity.svg', '/media/alibaba.svg',
  '/media/aws.svg', '/media/azure.svg', '/media/claude.svg', '/media/cloud.svg',
  '/media/cloudflare.svg', '/media/external-link.svg', '/media/filter.svg', '/media/gcp.svg',
  '/media/git-branch.svg', '/media/globe.svg', '/media/globe.webp', '/media/google.svg',
  '/media/layers.svg', '/media/link.svg', '/media/list.svg', '/media/map-pin.svg',
  '/media/openai.svg', '/media/play.svg', '/media/server.svg', '/media/tencent.png',
  '/media/tool.svg', '/media/world-land.webp',
];
const shellPaths = new Set(shell);
// Dictionaries are not precached (a visitor needs one language, not all); the ones a visitor uses are kept for offline.
const dictionaryPath = /^\/i18n\/[\w-]+\.json$/;
async function usedDictionaries() {
  const paths=new Set();
  for (const key of await caches.keys()) {
    if (!key.startsWith('isup-shell-') || key===shellCache) continue;
    for (const {url} of await (await caches.open(key)).keys()) paths.add(new URL(url).pathname);
  }
  return [...paths].filter(path=>dictionaryPath.test(path));
}
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(shellCache);
    const fresh=path=>new Request(path,{cache:'reload'});
    await cache.addAll(shell.map(fresh));
    // A new version starts with the languages the previous one had; one that is gone must not stop the update.
    await Promise.all((await usedDictionaries()).map(path=>cache.add(fresh(path)).catch(()=>{})));
  })());
});
// The first visit loads its dictionary before this worker exists, so the page names it (console-state.js).
self.addEventListener('message',event=>{
  const path=event.data?.dictionary;
  if (typeof path!=='string' || !dictionaryPath.test(path)) return;
  event.waitUntil(caches.open(shellCache).then(async cache=>{
    if (!await cache.match(path)) await cache.add(path);
  }).catch(()=>{}));
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for (const key of await caches.keys()) {
      if (key.startsWith('isup-shell-') && key!==shellCache) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

async function fromNetwork(request,cacheName,path,{keep=false}={}) {
  try {
    const response=await fetch(request);
    if (keep && response.ok) {
      const copy=response.clone();
      void caches.open(cacheName).then(cache=>cache.put(path,copy)).catch(()=>{});
    }
    if (response.ok || response.status<500) return response;
    const cache=await caches.open(cacheName);
    return await cache.match(path) || response;
  } catch {
    const cache=await caches.open(cacheName);
    return await cache.match(path) || Response.error();
  }
}

self.addEventListener('fetch',event=>{
  const {request}=event;
  const url=new URL(request.url);
  if (request.method!=='GET' || url.origin!==self.location.origin || url.pathname==='/maintenance.ics') return;
  if (url.pathname===statusPath && !url.search) {
    event.respondWith(fromNetwork(request,statusCache,statusPath));
  } else if (request.mode==='navigate' && !url.pathname.startsWith('/api/')) {
    event.respondWith(fromNetwork(request,shellCache,'/'));
  } else if (shellPaths.has(url.pathname)) {
    event.respondWith(fromNetwork(request,shellCache,url.pathname));
  } else if (dictionaryPath.test(url.pathname) || /^\/media\/[\w./-]+$/.test(url.pathname)) {
    // Service logos, like dictionaries, are kept once used.
    event.respondWith(fromNetwork(request,shellCache,url.pathname,{keep:true}));
  }
});

function alertUrl(input) {
  try {
    const url=new URL(input,self.location.origin);
    const paths=['/status/incidents','/status/services','/status/ai','/status/observe'];
    if (url.origin===self.location.origin && paths.includes(url.pathname)) return url.href;
  } catch {}
  return new URL('/watch',self.location.origin).href;
}

self.addEventListener('push',event=>{
  let payload;
  try { payload=event.data?.json(); } catch {}
  if (typeof payload?.title!=='string' || typeof payload.body!=='string') return;
  event.waitUntil(self.registration.showNotification(payload.title.slice(0,100),{
    body:payload.body.slice(0,700),
    icon:'/media/app-192.png',
    tag:typeof payload.tag==='string' ? payload.tag.slice(0,64) : undefined,
    data:{url:alertUrl(payload.url)},
  }));
});

self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=alertUrl(event.notification.data?.url);
  event.waitUntil((async()=>{
    const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const page=clients.find(client=>client.url===target);
    if (page) await page.focus();
    else await self.clients.openWindow(target);
  })());
});
