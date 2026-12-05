// Official vendor logos, shared by the cloud overview and the services directory. Files live in /media (the first
// logos the site shipped) and /media/logos (see NOTICE.txt there for sources). A vendor without a file keeps its
// text mark, so a new catalog entry never shows a broken image.
const shipped = {aws:'aws.svg',bedrock:'aws.svg',azure:'azure.svg',gcp:'gcp.svg',google:'google.svg',cloudflare:'cloudflare.svg',
  alibaba:'alibaba.svg',tencent:'tencent.png',openai:'openai.svg'};
const raster = new Set(['cohere','coreweave','groq','heroku','ibm','kingsoft','lambda','nebius','oracle','slack','together','twilio','volcengine',
  'nexusmods','hltv','linkedin','shein','canva','ipip','mir6','zoom','coinbase']);
const vector = new Set(['akamai','anthropic','baidu','bitbucket','cloudinary','datadog','deepseek','digitalocean','discord','docker','fastly',
  'flyio','github','gitlab','grafana','hetzner','huawei','huggingface','letsencrypt','linode','mistral','mongodb','netlify','newrelic','npm',
  'ovhcloud','perplexity','pypi','render','scaleway','sentry','stripe','supabase','vercel','vultr','wasabi',
  'claude','quora','substack','epicgames','unrealengine','steamdb','humblebundle','itchio','curseforge','faceit','bungie','netflix','spotify',
  'crunchyroll','vimeo','patreon','x','notion','medium','stackoverflow','linear','paypal','shopify','wise','udemy','fragment']);
// The routing check's sites, by the host they are checked on.
const siteLogos = {'claude.ai':'claude','chatgpt.com':'openai','www.perplexity.ai':'perplexity','www.quora.com':'quora','substack.com':'substack',
  'www.epicgames.com':'epicgames','www.unrealengine.com':'unrealengine','steamdb.info':'steamdb','www.humblebundle.com':'humblebundle',
  'itch.io':'itchio','www.nexusmods.com':'nexusmods','www.curseforge.com':'curseforge','www.faceit.com':'faceit','www.hltv.org':'hltv',
  'www.bungie.net':'bungie','www.netflix.com':'netflix','open.spotify.com':'spotify','www.crunchyroll.com':'crunchyroll','vimeo.com':'vimeo',
  'www.patreon.com':'patreon','x.com':'x','discord.com':'discord','fragment.com':'fragment','www.linkedin.com':'linkedin','www.notion.so':'notion',
  'medium.com':'medium','www.zoom.us':'zoom','gitlab.com':'gitlab','stackoverflow.com':'stackoverflow','registry.npmjs.org':'npm',
  'hub.docker.com':'docker','www.cloudflare.com':'cloudflare','www.digitalocean.com':'digitalocean','linear.app':'linear',
  'www.paypal.com':'paypal','www.shopify.com':'shopify','www.shein.com':'shein','wise.com':'wise','www.coinbase.com':'coinbase',
  'www.canva.com':'canva','www.udemy.com':'udemy','myip.ipip.net':'ipip','api.mir6.com':'mir6'};
export const siteLogo = host=>siteLogos[host] || null;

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
