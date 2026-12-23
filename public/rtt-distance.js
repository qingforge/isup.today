// What a round-trip time says about distance. Pure and DOM-free; used by the Worker's measured check
// (worker/ipdb-verify.mjs) and the route tools (test/unit/rtt-distance.test.mjs).
export const KM_PER_MS=100;      // light in fibre covers about 200 km per ms one way, so RTT r ms bounds distance by 100·r km
export const PROBE_SLACK_KM=50;  // probe positions are city-level

export function distanceKm(a,b) {
  const rad=Math.PI/180;
  const h=Math.sin((b.lat-a.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;
  return 6371*2*Math.asin(Math.min(1,Math.sqrt(h)));
}

// Whether an address that answered this Globalping probe in `rtt` ms cannot be where the database's `geo` puts it.
// Only an upper bound on the distance is used, widened by both positions' uncertainty, so a true place is never ruled
// out. False when there is nothing to compare: no reply, no coordinates, or anycast.
export function rttRulesOut(probe,geo,rtt) {
  if (!(rtt>0) || !geo || geo.level==='anycast' || geo.anycast) return false;
  const from={lat:probe?.latitude,lon:probe?.longitude};
  if (![from.lat,from.lon,geo.lat,geo.lon].every(Number.isFinite)) return false;
  return distanceKm(from,geo)>KM_PER_MS*rtt+PROBE_SLACK_KM+Math.max(PROBE_SLACK_KM,geo.radiusKm || 0);
}
