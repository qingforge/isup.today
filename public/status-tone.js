// One table from a state to its colour, for every place that shows it: the services pages, the followed list and the
// README badges. `serviceStateCode` reads what an official status page reports (page indicators and component states)
// as one of the site's own codes (i18n watchState_<code>); `stateTone` gives a code's `service-status` class.
export const serviceStateCode = {
  none:'normal',operational:'normal',noReports:'noReports',minor:'minor',degraded_performance:'minor',major:'major',partial_outage:'major',
  critical:'critical',major_outage:'critical',reported:'reported',longRunning:'longRunning',maintenance:'maintenance',under_maintenance:'maintenance',
};
// Red is an outage. Amber is a minor or long-running problem, or an incident whose source publishes no severity.
export const stateTone = {
  normal:'operational',noReports:'operational',resolved:'operational',active:'degraded',major:'degraded',critical:'degraded',unreachable:'degraded',
  minor:'minor',reported:'minor',longRunning:'long-running',maintenance:'maintenance',
  stale:'unknown',incomplete:'unknown',unavailable:'unknown',
};
