// The address bar. Pages have real paths (routes.js); moving between them stays in the page: a click on a link to
// another page, navigate(), or Back and Forward, each ending in one "isup-route" event that the views listen to.
import {canonicalHref,route} from './routes.js';

const changed = 'isup-route';
export const onRoute = listener => window.addEventListener(changed, listener);

// Writes the address without telling the views: for state a view keeps in its own address (filters, results).
// `?lang=` stays with the visitor until they choose a language in Settings.
export function setAddress(to, {replace = false} = {}) {
  const url = new URL(to, location.origin);
  const lang = new URLSearchParams(location.search).get('lang');
  if (lang && !url.searchParams.has('lang')) url.searchParams.set('lang', lang);
  if (url.href === location.href) return;
  if (replace) history.replaceState(history.state, '', url);
  else history.pushState(null, '', url);
  describeAddress();
}
export function navigate(to, options) {
  setAddress(to, options);
  window.dispatchEvent(new Event(changed));
}

// The server writes canonical and language links for the page that was requested (worker/pages.mjs); keep them on the
// page being shown. Titles are set by the views.
function describeAddress() {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  const move = address => {
    const url = new URL(address);
    url.pathname = path;
    return url.href;
  };
  for (const link of document.querySelectorAll('link[rel=canonical],link[rel=alternate][hreflang]')) link.href = move(link.href);
  const shared = document.querySelector('meta[property="og:url"]');
  if (shared) shared.content = move(shared.content);
}

// Addresses from before pages had real paths ("/#tools/dns?target=…") become the current form.
function modernize() {
  const current = canonicalHref();
  if (current) setAddress(current, {replace: true});
}
modernize();
window.addEventListener('popstate', () => {
  modernize();
  window.dispatchEvent(new Event(changed));
});

document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  // getAttribute, because links inside an SVG have no string `href`.
  const link = event.target instanceof Element && event.target.closest('a[href]');
  if (!link || link.hasAttribute('download') || (link.getAttribute('target') || '_self') !== '_self') return;
  const url = new URL(link.getAttribute('href'), location.href);
  // Files, feeds and shared reports are loaded from the server.
  if (url.origin !== location.origin || ['notfound', 'shared'].includes(route(url).parts[0])) return;
  event.preventDefault();
  navigate(url.pathname + url.search + url.hash);
});
