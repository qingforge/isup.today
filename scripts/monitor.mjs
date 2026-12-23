#!/usr/bin/env node
// Watches isup.today from outside Cloudflare, and builds the backup status page (.github/workflows/monitor.yml).
//
// The site, its database and its crons all run on Cloudflare, so nothing there can report that Cloudflare, or a stopped
// cron, took the site down. This runs on a GitHub Actions runner and:
//  1. checks that the site answers and that its data is fresh (GET /api/health), and fails when three tries in a row do;
//  2. reads every official status page and probes every service itself, without the site, and writes the result as plain
//     pages (index.html, zh.html, es.html, status.json) that GitHub Pages can serve while the site is unreachable.
//
//   node scripts/monitor.mjs --out _site [--site https://isup.today] [--retry-seconds 20]
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {aiSources} from '../worker/ai-status.mjs';
import {adapters} from '../worker/sources.mjs';
import {probeAll} from '../worker/service-probes.mjs';
import {message} from '../worker/messages.mjs';
import {cloudName, languages, localName} from '../public/registry.js';
import {probeOnlyCatalog, probeTargets, serviceCatalog, serviceCategories} from '../public/service-catalog.js';
import {isChronic, officialState, officialStateLabel} from '../public/incident-tiers.js';
import {serviceStateCode, stateTone} from '../public/status-tone.js';

const minute = 60000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// What is wrong with the site, as short sentences; empty when nothing is. `get(path)` resolves to {status, body}.
export async function siteProblems(get, now = Date.now()) {
  const problems = [];
  const page = await get('/').catch(error => ({error}));
  if (page.status !== 200) problems.push(`The home page answered ${page.status ?? page.error?.message ?? 'nothing'}.`);
  const {status, body: health, error} = await get('/api/health').catch(failure => ({error: failure}));
  if (status !== 200 || !health) return [...problems, `/api/health answered ${status ?? error?.message ?? 'nothing'}.`];
  const clouds = Array.isArray(health.cloud) ? health.cloud : [];
  const fresh = clouds.filter(source => now - Date.parse(source.fetchedAt) < 20 * minute);
  if (fresh.length * 2 <= clouds.length || !clouds.length) problems.push(`Only ${fresh.length} of ${clouds.length} cloud feeds were read in the last 20 minutes.`);
  // A site version from before these two were reported has no such keys; that is not a fault.
  if (!('services' in health) || !('checks' in health)) return problems;
  if (health.services?.state !== 'fresh') problems.push(`The official service status refresh is ${health.services?.state ?? 'not reported'}.`);
  else if (health.services.fresh * 2 < health.services.total) problems.push(`Only ${health.services.fresh} of ${health.services.total} official service pages are fresh.`);
  if (health.checks?.state !== 'fresh') problems.push(`The independent probes are ${health.checks?.state ?? 'not reported'}.`);
  return problems;
}

// Every official source and every probe, read from here. A source that cannot be read says so.
export async function readEverything(fetcher = fetch) {
  const all = async (ids, read) => new Map(await Promise.all(ids.map(async id => [id, await read(id).catch(error => ({error: error?.message || 'failed'}))])));
  const [clouds, services, probes] = await Promise.all([
    all(Object.keys(adapters), async id => ({id, availability: 'fresh', incidents: await adapters[id](fetcher)})),
    all(Object.keys(aiSources).filter(id => !aiSources[id].source), id => aiSources[id].read(fetcher)),
    probeAll(Object.keys(probeTargets), probeTargets, fetcher).then(results => new Map(results.map(result => [result.id, result]))),
  ]);
  return {clouds, services, probes};
}

// One row per cloud and service: its official state as one of the site's codes, and what the probe from here saw.
export function summary({clouds, services, probes}) {
  const probeOf = id => probes.has(id) ? {ok: probes.get(id).ok, status: probes.get(id).status ?? null} : null;
  const rows = [];
  for (const [id, source] of clouds) {
    const state = source.error ? 'unavailable' : officialState(source, source.incidents);
    rows.push({id, group: 'cloud', state, ...(state === 'longRunning' ? {count: source.incidents.filter(event => isChronic(event)).length} : {}), probe: probeOf(id)});
  }
  for (const [id, entry] of [...Object.entries(serviceCatalog), ...Object.entries(probeOnlyCatalog)]) {
    if (clouds.has(id)) continue;
    const spec = aiSources[id];
    const cloud = spec?.source && clouds.get(spec.source);
    const status = !spec ? null : cloud ? cloud.error ? {error: cloud.error} : spec.fromEvents(cloud.incidents) : services.get(id);
    rows.push({id, group: entry.category || 'probe', state: !spec ? 'none' : !status || status.error ? 'unavailable' : serviceStateCode[status.state] || 'unavailable',
      ...(status?.openCount ? {count: status.openCount} : {}), ...(spec ? {} : {probeOnly: true}), probe: probeOf(id)});
  }
  return rows;
}

const escape = text => String(text).replace(/[&<>"]/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[char]);
const file = lang => lang === 'en' ? 'index.html' : lang + '.html';

export function backupPage(lang, {rows, problems, site, at}) {
  const t = (key, values) => message(lang, key, values);
  const nameOf = row => row.group === 'cloud' ? cloudName(row.id, lang) : localName((serviceCatalog[row.id] || probeOnlyCatalog[row.id]).names, lang, (serviceCatalog[row.id] || probeOnlyCatalog[row.id]).name);
  const official = row => {
    if (row.probeOnly) return [t('dirNoOfficial'), 'unknown'];
    if (row.group === 'cloud') return [t(officialStateLabel[row.state][0], {n: row.count || 1}), officialStateLabel[row.state][1]];
    return [t('watchState_' + row.state, {n: row.count || 1}), stateTone[row.state]];
  };
  const bad = row => ['degraded', 'minor'].includes(official(row)[1]) || row.probe && !row.probe.ok;
  const cell = ([text, tone]) => `<td class="${tone}">${escape(text)}</td>`;
  const probe = row => !row.probe ? ['—', 'unknown'] : row.probe.ok ? [t('probeState_up'), 'operational'] : [t('backupProbeFailed'), 'minor'];
  const line = row => `<tr><th scope="row">${escape(nameOf(row))}</th>${cell(official(row))}${cell(probe(row))}</tr>`;
  const table = (title, list) => list.length ? `<h2>${escape(title)}</h2><table><thead><tr><th>${escape(t('dirService'))}</th><th>${escape(t('aiOfficialLabel'))}</th><th>${escape(t('backupProbe'))}</th></tr></thead><tbody>${list.map(line).join('')}</tbody></table>` : '';
  const groups = [['cloud', t('providerStatus')], ...[...serviceCategories, 'probe'].map(group => [group, t('serviceGroup_' + group)])];
  const htmlLang = languages.find(entry => entry.id === lang).htmlLang;
  return `<!DOCTYPE html>
<html lang="${htmlLang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="300">
<title>${escape(t('backupTitle'))}</title>
<style>:root{color-scheme:light dark;--ink:#172034;--muted:#5b6474;--line:#dfe3ea;--bg:#fff;--ok:#10604a;--bad:#ac303a;--warn:#7b5200;--info:#0b56ab}
@media(prefers-color-scheme:dark){:root{--ink:#e8ecf4;--muted:#a3adbd;--line:#2b3342;--bg:#10151f;--ok:#5fd0a8;--bad:#ff8f98;--warn:#f0bd62;--info:#83b8ff}}
body{margin:0 auto;padding:24px 16px 48px;max-width:860px;font:16px/1.6 system-ui,sans-serif;color:var(--ink);background:var(--bg)}
h1{font-size:26px;line-height:1.3;margin:0 0 8px}h2{font-size:18px;margin:28px 0 6px}p{margin:6px 0}small,.muted{color:var(--muted)}a{color:var(--info)}
table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{padding:7px 8px 7px 0;text-align:left;border-bottom:1px solid var(--line);overflow-wrap:anywhere;font-weight:400}thead th{color:var(--muted);font-size:13px}
.operational{color:var(--ok)}.degraded{color:var(--bad);font-weight:600}.minor,.long-running{color:var(--warn)}.maintenance{color:var(--info)}.unknown{color:var(--muted)}
.site{padding:12px 14px;border:1px solid var(--line);border-radius:10px;margin:16px 0}nav a{margin-right:12px}</style></head><body>
<nav>${languages.map(entry => entry.id === lang ? `<span class="muted">${escape(entry.label)}</span> &nbsp; ` : `<a href="${file(entry.id)}" lang="${entry.htmlLang}">${escape(entry.label)}</a>`).join('')}</nav>
<h1>${escape(t('backupTitle'))}</h1>
<p>${escape(t('backupIntro'))}</p>
<div class="site"><strong class="${problems.length ? 'degraded' : 'operational'}">${escape(t(problems.length ? 'backupSiteDown' : 'backupSiteUp'))}</strong> <a href="${escape(site)}">${escape(new URL(site).hostname)}</a></div>
<p class="muted">${escape(t('backupChecked', {time: at.slice(0, 16).replace('T', ' ') + ' UTC'}))}</p>
${table(t('backupProblems'), rows.filter(bad))}
${groups.map(([group, title]) => table(title, rows.filter(row => row.group === group))).join('\n')}
</body></html>
`;
}

async function main() {
  const option = (name, fallback) => { const index = process.argv.indexOf('--' + name); return index > 0 ? process.argv[index + 1] : fallback; };
  const site = option('site', process.env.SITE_ORIGIN || 'https://isup.today'), out = option('out', '_site');
  const get = async path => {
    const response = await fetch(new URL(path, site), {headers: {'User-Agent': 'isup.today external monitor'}, signal: AbortSignal.timeout(20000)});
    return {status: response.status, body: response.headers.get('content-type')?.includes('json') ? await response.json() : null};
  };
  const watch = async () => {
    let problems = [];
    // One failed try is often the network; the site counts as down only when three in a row say so.
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await sleep(Number(option('retry-seconds', 20)) * 1000);
      problems = await siteProblems(get);
      if (!problems.length) break;
    }
    return problems;
  };
  const [problems, readings] = await Promise.all([watch(), readEverything()]);
  const at = new Date().toISOString(), rows = summary(readings);
  mkdirSync(out, {recursive: true});
  for (const {id} of languages) writeFileSync(join(out, file(id)), backupPage(id, {rows, problems, site, at}));
  writeFileSync(join(out, 'status.json'), JSON.stringify({checkedAt: at, site: {url: site, ok: !problems.length, problems}, services: rows}, null, 2) + '\n');
  const unread = rows.filter(row => row.state === 'unavailable').map(row => row.id), failed = rows.filter(row => row.probe && !row.probe.ok).map(row => row.id);
  console.log(problems.length ? 'Site problems:\n- ' + problems.join('\n- ') : 'The site is up and its data is fresh.');
  console.log(`Read ${rows.length} rows. Official status unreadable from here: ${unread.join(', ') || 'none'}. Not reached from here: ${failed.join(', ') || 'none'}.`);
  if (process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT, 'healthy=' + !problems.length + '\n', {flag: 'a'});
  if (problems.length) writeFileSync(join(out, 'problems.md'), problems.map(problem => '- ' + problem).join('\n') + '\n');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
