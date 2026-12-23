const historyKey = 'isup-egress-history-v1';
export const assessmentDeductions = {hosting:25,rtc:15,timezone:10,dns:10,language:5,relay:30};

export function assessmentRows({ip, hosting, rtc, country, zones, languageMatch, dns, dnsObserved, relay}) {
  const comparableRtc = (rtc || []).filter(other => other.includes(':') === ip.includes(':'));
  const mismatch = (values, expected) => values?.length && expected ? !values.includes(expected) : null;
  const flags = {
    hosting:hosting ?? null,
    rtc:comparableRtc.length ? comparableRtc.some(other=>other !== ip) : null,
    timezone:mismatch(zones,country),
    dns:dns?.length ? mismatch(dns,country) : dnsObserved ? false : null,
    language:languageMatch == null ? null : !languageMatch,
    relay:relay ?? null,
  };
  return Object.entries(assessmentDeductions).map(([key,points])=>[key,points,flags[key]]);
}

// The trust score is isup.today's own estimate, not a provider's rating. Two or more exits seen by one service's
// echoing hosts zero it outright, and so does any exit IP placed outside the service's published supported regions
// (service-regions.js); otherwise each finding deducts its points from 100. Unevaluated factors deduct nothing, and
// the grade is given only once every factor has been evaluated.
export function trustScore(rows, multipleExits, outsideRegion = false) {
  const evaluated = rows.filter(([, , finding])=>finding != null).length;
  if (multipleExits || outsideRegion) return {score:0, evaluated, grade:'scoreRisk'};
  const score = evaluated ? Math.max(0,100-rows.reduce((sum,[,points,finding])=>sum+(finding ? points : 0),0)) : null;
  return {score, evaluated, grade:score == null || evaluated < rows.length ? null : trustGrade(score)};
}
export const trustGrade = score => score >= 85 ? 'scoreClean' : score >= 70 ? 'scoreGood' : score >= 50 ? 'scoreFair' : 'scoreRisk';

// Records saved before 2026-12 name their source in Chinese.
const olderSources = {'手动录入':'manual','浏览器直测':'direct'};
export function readEgressHistory() {
  try {
    const rows = JSON.parse(localStorage.getItem(historyKey) || '[]');
    return Array.isArray(rows) ? rows.filter(row=>row && typeof row.target === 'string' &&
      typeof row.ip === 'string' && Number.isFinite(row.time)).slice(0,200)
      .map(row=>Object.hasOwn(olderSources,row.source) ? {...row,source:olderSources[row.source]} : row) : [];
  } catch { return []; }
}

let history = readEgressHistory();

export function rememberEgress(target, ip, source) {
  const last = history.find(row=>row.target === target && row.source === source);
  if (last?.ip === ip) return;
  history = [{target,ip,source,time:Date.now(),previous:last?.ip},...history].slice(0,200);
  try { localStorage.setItem(historyKey,JSON.stringify(history)); } catch { /* Keep session history. */ }
}

export function egressHistory(targets) {
  return history.filter(row=>targets.has(row.target)).slice(0,12);
}

export function clearEgressHistory(targets) {
  history = history.filter(row=>!targets.has(row.target));
  try { localStorage.setItem(historyKey,JSON.stringify(history)); } catch { /* Session history is cleared. */ }
}
