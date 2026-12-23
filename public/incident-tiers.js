// Incident tiers.
// An incident that is still open after `chronicDays` (for example a region taken out of service for months)
// is a long-running condition, not breaking news. Counting it with acute outages inflates the headline and
// lights up whole continents, so the UI reports it separately.
export const chronicDays = 14;
const day = 86400000;

export function isChronic(event, now = Date.now()) {
  if (!event?.active || event.kind !== 'incident') return false;
  const started = Date.parse(event.startedAt);
  return Number.isFinite(started) && now - started > chronicDays * day;
}

export function isAcute(event, now = Date.now()) {
  return Boolean(event?.active) && event.kind === 'incident' && !isChronic(event, now);
}

// What a cloud's official feed says right now, in one word. A long-running incident is still an incident: it must never
// read as maintenance. `events` are the feed's events in the region shown; `region` is set when one is selected.
export function officialState(source, events, {region = null, now = Date.now()} = {}) {
  if (!source || source.availability === 'unavailable') return 'unavailable';
  if (source.availability === 'stale') return 'stale';
  if (events.some(event => isAcute(event, now))) return 'incident';
  if (region && source.incidents.some(event => isAcute(event, now) && event.unspecified)) return 'unlocated';
  if (events.some(event => isChronic(event, now))) return 'longRunning';
  return events.some(event => event.active) ? 'maintenance' : 'none';
}
// How each of those answers reads: its interface string and `service-status` class.
export const officialStateLabel = {
  unavailable: ['sourceUnavailable', 'unknown'], stale: ['dataStale', 'unknown'], incident: ['incidentReported', 'degraded'],
  unlocated: ['unlocatedOutage', 'unknown'], longRunning: ['longRunningOnly', 'long-running'],
  maintenance: ['maintenance', 'maintenance'], none: ['noPublicOutage', 'operational'],
};
