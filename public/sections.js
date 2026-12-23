// Loads the modules of the page being shown. What every page shares is in index.html; the rest arrives with the first
// page that needs it, then stays. Each module draws the current page when it loads and follows "isup-route" from then on.
import {route,sectionsOf} from './routes.js';
import {onRoute} from './navigation.js';
import {sectionModules} from './section-modules.js';

const load = {
  'check.js': () => import('./check.js'),
  'provider-votes.js': () => import('./provider-votes.js'),
  'region-detail.js': () => import('./region-detail.js'),
  'speed.js': () => import('./speed.js'),
  'toolbox.js': () => import('./toolbox.js'),
};
const loading = new Map();

// Announces a section's whole module graph, so it arrives in parallel instead of one import level at a time. The server
// already did so for the first page (worker/pages.mjs).
function preload(section) {
  for (const file of sectionModules[section]) {
    if (document.querySelector('link[rel=modulepreload][href="/' + file + '"]')) continue;
    const link = document.createElement('link');
    link.rel = 'modulepreload';
    link.href = '/' + file;
    document.head.append(link);
  }
}

const reloadKey = 'isup-section-reload';
function reloadedRecently(now) {
  try {
    if (now - Number(sessionStorage.getItem(reloadKey)) < 60000) return true;
    sessionStorage.setItem(reloadKey, String(now));
    return false;
  } catch {
    return true;
  }
}
function open(section) {
  if (!loading.has(section)) {
    preload(section);
    loading.set(section, load[section]().then(() => ready.add(section), error => {
      loading.delete(section);
      // A page opened before a deployment may not match the modules served now; a reload brings a matching set.
      if (navigator.onLine && !reloadedRecently(Date.now())) location.reload();
      console.error(error);
    }));
  }
  return loading.get(section);
}

// Buttons and forms used before their module has loaded act once it has. (No form in index.html has a server action:
// method="dialog" keeps the browser from sending what was typed, script or no script.)
const ready = new Set();
let early;
const waiting = () => sectionsOf(route().parts).some(section => !ready.has(section));
function hold(event) {
  if (!waiting() || !(event.target instanceof Element)) return;
  const target = event.target.closest(event.type === 'submit' ? 'main form' : 'main button');
  if (!target) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  early = () => { if (target.isConnected) event.type === 'submit' ? target.requestSubmit() : target.click(); };
}
for (const type of ['click', 'submit']) document.addEventListener(type, hold, true);

async function show() {
  early = undefined;
  await Promise.all(sectionsOf(route().parts).map(open));
  if (waiting()) return;
  const act = early;
  early = undefined;
  act?.();
}

onRoute(show);
void show().then(() => requestAnimationFrame(() => document.documentElement.removeAttribute('data-hydrating')));
