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

export function readEgressHistory() {
  try {
    const rows = JSON.parse(localStorage.getItem(historyKey) || '[]');
    return Array.isArray(rows) ? rows.filter(row=>row && typeof row.target === 'string' &&
      typeof row.ip === 'string' && Number.isFinite(row.time)).slice(0,200) : [];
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
