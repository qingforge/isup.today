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
