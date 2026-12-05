// Official vendor logos, shared by the cloud overview and the services directory. Files live in /media (the first
// logos the site shipped) and /media/logos (see NOTICE.txt there for sources). A vendor without a file keeps its
// text mark, so a new catalog entry never shows a broken image.
const shipped = {aws:'aws.svg',bedrock:'aws.svg',azure:'azure.svg',gcp:'gcp.svg',google:'google.svg',cloudflare:'cloudflare.svg',
  alibaba:'alibaba.svg',tencent:'tencent.png',openai:'openai.svg'};
const raster = new Set(['cohere','coreweave','groq','heroku','ibm','kingsoft','lambda','nebius','oracle','slack','together','twilio','volcengine']);
const vector = new Set(['akamai','anthropic','baidu','bitbucket','cloudinary','datadog','deepseek','digitalocean','discord','docker','fastly',
  'flyio','github','gitlab','grafana','hetzner','huawei','huggingface','letsencrypt','linode','mistral','mongodb','netlify','newrelic','npm',
  'ovhcloud','perplexity','pypi','render','scaleway','sentry','stripe','supabase','vercel','vultr','wasabi','zoom']);

export function logoSrc(id) {
  if (shipped[id]) return '/media/' + shipped[id];
  if (vector.has(id)) return '/media/logos/' + id + '.svg';
  if (raster.has(id)) return '/media/logos/' + id + '.png';
  return null;
}

// A logo tile: the vendor's image when there is one, else the text mark it had before.
export function vendorMark(id, fallback, className) {
  const mark = document.createElement('span');
  mark.className = className + ' vendor-logo';
  mark.dataset.vendor = id;
  mark.setAttribute('aria-hidden', 'true');
  const src = logoSrc(id);
  if (!src) {
    mark.textContent = fallback;
    mark.dataset.text = '';
    return mark;
  }
  const img = document.createElement('img');
  img.src = src;
  img.alt = '';
  img.decoding = 'async';
  img.loading = 'lazy';
  // A file that fails to load falls back to the text mark rather than a broken image.
  img.onerror = () => { img.remove(); mark.textContent = fallback; mark.dataset.text = ''; };
  mark.append(img);
  return mark;
}
