// Services whose official status pages isup.today reads, shared by the Worker (adapters) and the browser (labels).
// Cloud providers with region-level incident data live in worker/sources.mjs instead; these are tracked as a whole.
// Ids are stable: they appear in watch keys ("ai:<id>"), badges, feeds and alert history, so never rename one.
import {viewHref} from './routes.js';
export const serviceCategories = ['compute','ai','work','media','commerce','games','dev','deploy','edge','observability','comms'];

export const serviceCatalog = {
  // AI and model APIs
  anthropic:{name:'Anthropic',category:'ai',mark:'A',url:'https://status.claude.com/',probe:'https://api.anthropic.com/v1/models'},
  openai:{name:'OpenAI',category:'ai',mark:'O',url:'https://status.openai.com/',probe:'https://api.openai.com/v1/models'},
  google:{name:'Google AI / Vertex',category:'ai',mark:'G',url:'https://status.cloud.google.com/',probe:'https://generativelanguage.googleapis.com/v1beta/models'},
  deepseek:{name:'DeepSeek',category:'ai',mark:'DS',url:'https://status.deepseek.com/',probe:'https://api.deepseek.com/models'},
  bedrock:{name:'Amazon Bedrock',category:'ai',mark:'BR',url:'https://health.aws.amazon.com/health/status',probe:'https://bedrock-runtime.us-east-1.amazonaws.com/ping',live:true},
  mistral:{name:'Mistral AI',category:'ai',mark:'M',url:'https://status.mistral.ai/',probe:'https://api.mistral.ai/v1/models'},
  cohere:{name:'Cohere',category:'ai',mark:'CO',url:'https://status.cohere.com/',probe:'https://api.cohere.com/v1/models'},
  groq:{name:'Groq',category:'ai',mark:'GQ',url:'https://groqstatus.com/',probe:'https://api.groq.com/openai/v1/models'},
  perplexity:{name:'Perplexity',category:'ai',mark:'PX',url:'https://status.perplexity.com/',probe:'https://api.perplexity.ai/chat/completions'},
  together:{name:'Together AI',category:'ai',mark:'TG',url:'https://status.together.ai/',probe:'https://api.together.xyz/v1/models'},
  huggingface:{name:'Hugging Face',category:'ai',mark:'HF',url:'https://status.huggingface.co/',probe:'https://huggingface.co/api/whoami-v2'},
  // Compute, GPU clouds and hosting. The first six take their official status from the cloud feeds (worker/sources.mjs);
  // these entries add independent probes. Cloudflare's own probe leaves from Cloudflare's network, so it is weak
  // evidence about Cloudflare itself (`selfHosted`); scripts/monitor.mjs checks it from outside.
  aws:{name:'AWS',category:'compute',mark:'AWS',url:'https://health.aws.amazon.com/health/status',probe:'https://ec2.us-east-1.amazonaws.com/ping',live:true},
  azure:{name:'Microsoft Azure',category:'compute',mark:'AZ',url:'https://azure.status.microsoft/en-us/status/',probe:'https://management.azure.com/metadata/endpoints?api-version=2020-09-01',live:true},
  gcp:{name:'Google Cloud',category:'compute',mark:'GCP',url:'https://status.cloud.google.com/',probe:'https://storage.googleapis.com/storage/v1/b/gcp-public-data-landsat',live:true},
  cloudflare:{name:'Cloudflare',category:'compute',mark:'CF',url:'https://www.cloudflarestatus.com/',probe:'https://api.cloudflare.com/client/v4/ips',live:true,selfHosted:true},
  alibaba:{name:'Alibaba Cloud',names:{zh:'阿里云'},category:'compute',mark:'ALI',url:'https://status.alibabacloud.com/',probe:'https://ecs.aliyuncs.com/'},
  tencent:{name:'Tencent Cloud',names:{zh:'腾讯云'},category:'compute',mark:'TC',url:'https://status.tencentcloud.com/',probe:'https://cvm.tencentcloudapi.com/'},
  digitalocean:{name:'DigitalOcean',category:'compute',mark:'DO',url:'https://status.digitalocean.com/',probe:'https://api.digitalocean.com/v2/account'},
  linode:{name:'Akamai Cloud (Linode)',category:'compute',mark:'LN',url:'https://status.linode.com/',probe:'https://api.linode.com/v4/regions',live:true},
  ovhcloud:{name:'OVHcloud Public Cloud',category:'compute',mark:'OVH',url:'https://public-cloud.status-ovhcloud.com/',probe:'https://eu.api.ovh.com/1.0/auth/time',live:true},
  scaleway:{name:'Scaleway',category:'compute',mark:'SW',url:'https://status.scaleway.com/',probe:'https://api.scaleway.com/account/v3/projects'},
  hetzner:{name:'Hetzner',category:'compute',mark:'HZ',url:'https://status.hetzner.com/',probe:'https://api.hetzner.cloud/v1/locations'},
  ibm:{name:'IBM Cloud',category:'compute',mark:'IBM',url:'https://cloud.ibm.com/status',probe:'https://iam.cloud.ibm.com/identity/.well-known/openid-configuration',live:true},
  oracle:{name:'Oracle Cloud (OCI)',category:'compute',mark:'OCI',url:'https://ocistatus.oraclecloud.com/',probe:'https://iaas.us-ashburn-1.oraclecloud.com/20160918/instances'},
  huawei:{name:'Huawei Cloud',names:{zh:'华为云'},category:'compute',mark:'HW',url:'https://status.service.huaweicloud.com/intl/',probe:'https://iam.myhuaweicloud.com/v3/auth/projects'},
  coreweave:{name:'CoreWeave',category:'compute',mark:'CW',url:'https://status.coreweave.com/',probe:'https://console.coreweave.com/'},
  nebius:{name:'Nebius',category:'compute',mark:'NB',url:'https://status.nebius.com/',probe:'https://console.nebius.com/'},
  lambda:{name:'Lambda',category:'compute',mark:'λ',url:'https://status.lambda.com/',probe:'https://cloud.lambda.ai/api/v1/instance-types'},
  // Everyday platforms and work tools
  apple:{name:'Apple',category:'work',mark:'AP',url:'https://www.apple.com/support/systemstatus/',probe:'https://itunes.apple.com/lookup?id=375380948',live:true},
  microsoft365:{name:'Microsoft 365 (personal)',names:{zh:'Microsoft 365（个人版）',es:'Microsoft 365 (personal)'},category:'work',mark:'M365',url:'https://status.cloud.microsoft/',probe:'https://login.microsoftonline.com/common/v2.0/.well-known/openid-configuration',live:true},
  googleworkspace:{name:'Google Workspace',category:'work',mark:'GW',url:'https://www.google.com/appsstatus/dashboard/',probe:'https://www.googleapis.com/discovery/v1/apis/gmail/v1/rest?fields=id',live:true},
  notion:{name:'Notion',category:'work',mark:'N',url:'https://www.notion-status.com/',probe:'https://api.notion.com/v1/users/me'},
  figma:{name:'Figma',category:'work',mark:'F',url:'https://status.figma.com/',probe:'https://api.figma.com/v1/me'},
  jira:{name:'Jira',category:'work',mark:'JR',url:'https://jira-software.status.atlassian.com/',probe:'https://api.atlassian.com/oauth/token/accessible-resources'},
  dropbox:{name:'Dropbox',category:'work',mark:'DB',url:'https://status.dropbox.com/',probe:'https://api.dropboxapi.com/2/check/app'},
  canva:{name:'Canva',category:'work',mark:'CV',url:'https://www.canvastatus.com/',probe:'https://www.canva.com/robots.txt'},
  salesforce:{name:'Salesforce',category:'work',mark:'SF',url:'https://status.salesforce.com/',probe:'https://login.salesforce.com/.well-known/openid-configuration',live:true},
  // Social networks, media and reference
  wikipedia:{name:'Wikipedia',names:{zh:'维基百科'},category:'media',mark:'W',url:'https://www.wikimediastatus.net/',probe:'https://en.wikipedia.org/api/rest_v1/page/summary/Internet',live:true},
  reddit:{name:'Reddit',category:'media',mark:'RD',url:'https://www.redditstatus.com/',probe:'https://www.reddit.com/robots.txt'},
  spotify:{name:'Spotify',category:'media',mark:'SP',url:'https://spotify.statuspage.io/',probe:'https://api.spotify.com/v1/me'},
  twitch:{name:'Twitch',category:'media',mark:'TV',url:'https://status.twitch.com/',probe:'https://api.twitch.tv/helix/streams'},
  meta:{name:'Meta business tools',names:{zh:'Meta 商业工具',es:'Herramientas empresariales de Meta'},category:'media',mark:'MT',url:'https://metastatus.com/',probe:'https://graph.facebook.com/'},
  // Payments and commerce
  stripe:{name:'Stripe',category:'commerce',mark:'S',url:'https://www.stripestatus.com/',probe:'https://api.stripe.com/v1/charges'},
  paypal:{name:'PayPal',category:'commerce',mark:'PP',url:'https://www.paypal-status.com/',probe:'https://api-m.paypal.com/v1/oauth2/token'},
  shopify:{name:'Shopify',category:'commerce',mark:'SH',url:'https://www.shopifystatus.com/',probe:'https://www.shopify.com/robots.txt'},
  square:{name:'Square',category:'commerce',mark:'SQ',url:'https://www.issquareup.com/',probe:'https://connect.squareup.com/v2/locations'},
  coinbase:{name:'Coinbase',category:'commerce',mark:'CB',url:'https://status.coinbase.com/',probe:'https://api.coinbase.com/v2/time',live:true},
  // Games
  playstation:{name:'PlayStation Network',category:'games',mark:'PS',url:'https://status.playstation.com/',probe:'https://ca.account.sony.com/api/authz/v3/oauth/authorize'},
  xbox:{name:'Xbox',category:'games',mark:'XB',url:'https://support.xbox.com/en-US/xbox-live-status',probe:'https://title.mgt.xboxlive.com/titles/default/endpoints?type=1',live:true},
  epicgames:{name:'Epic Games',category:'games',mark:'EG',url:'https://status.epicgames.com/',probe:'https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions',live:true},
  roblox:{name:'Roblox',category:'games',mark:'RB',url:'https://status.roblox.com/',probe:'https://users.roblox.com/v1/users/1',live:true},
  // Code hosting and package registries
  github:{name:'GitHub',category:'dev',mark:'GH',url:'https://www.githubstatus.com/',probe:'https://api.github.com/'},
  gitlab:{name:'GitLab',category:'dev',mark:'GL',url:'https://status.gitlab.com/',probe:'https://gitlab.com/api/v4/version'},
  bitbucket:{name:'Bitbucket',category:'dev',mark:'BB',url:'https://bitbucket.status.atlassian.com/',probe:'https://api.bitbucket.org/2.0/user'},
  npm:{name:'npm',category:'dev',mark:'npm',url:'https://status.npmjs.org/',probe:'https://registry.npmjs.org/-/ping',live:true},
  pypi:{name:'PyPI / Python',category:'dev',mark:'Py',url:'https://status.python.org/',probe:'https://pypi.org/simple/pip/',live:true},
  docker:{name:'Docker Hub',category:'dev',mark:'DK',url:'https://www.dockerstatus.com/',probe:'https://registry-1.docker.io/v2/'},
  // Deployment platforms and managed databases
  vercel:{name:'Vercel',category:'deploy',mark:'▲',url:'https://www.vercel-status.com/',probe:'https://api.vercel.com/v2/user'},
  netlify:{name:'Netlify',category:'deploy',mark:'NL',url:'https://www.netlifystatus.com/',probe:'https://api.netlify.com/api/v1/sites'},
  render:{name:'Render',category:'deploy',mark:'R',url:'https://status.render.com/',probe:'https://api.render.com/v1/services'},
  flyio:{name:'Fly.io',category:'deploy',mark:'FL',url:'https://status.flyio.net/',probe:'https://api.machines.dev/v1/apps'},
  heroku:{name:'Heroku',category:'deploy',mark:'HK',url:'https://status.heroku.com/',probe:'https://api.heroku.com/account'},
  supabase:{name:'Supabase',category:'deploy',mark:'SB',url:'https://status.supabase.com/',probe:'https://api.supabase.com/v1/projects'},
  mongodb:{name:'MongoDB Atlas',category:'deploy',mark:'MDB',url:'https://status.mongodb.com/',probe:'https://cloud.mongodb.com/api/atlas/v2'},
  // CDN, storage and certificates
  akamai:{name:'Akamai',category:'edge',mark:'AK',url:'https://www.akamaistatus.com/',probe:'https://www.akamai.com/'},
  letsencrypt:{name:"Let's Encrypt",category:'edge',mark:'LE',url:'https://letsencrypt.status.io/',probe:'https://acme-v02.api.letsencrypt.org/directory',live:true},
  wasabi:{name:'Wasabi',category:'edge',mark:'WS',url:'https://status.wasabi.com/',probe:'https://s3.wasabisys.com/'},
  cloudinary:{name:'Cloudinary',category:'edge',mark:'CL',url:'https://status.cloudinary.com/',probe:'https://api.cloudinary.com/v1_1/demo/resources/image'},
  // Observability
  sentry:{name:'Sentry',category:'observability',mark:'ST',url:'https://status.sentry.io/',probe:'https://sentry.io/api/0/'},
  grafana:{name:'Grafana Cloud',category:'observability',mark:'GF',url:'https://status.grafana.com/',probe:'https://grafana.com/api/plugins?limit=1',live:true},
  newrelic:{name:'New Relic',category:'observability',mark:'NR',url:'https://status.newrelic.com/',probe:'https://api.newrelic.com/v2/applications.json'},
  // Communication and collaboration
  slack:{name:'Slack',category:'comms',mark:'SL',url:'https://slack-status.com/',probe:'https://slack.com/api/api.test',live:true},
  zoom:{name:'Zoom',category:'comms',mark:'Z',url:'https://www.zoomstatus.com/',probe:'https://api.zoom.us/v2/users/me'},
  discord:{name:'Discord',category:'comms',mark:'DC',url:'https://discordstatus.com/',probe:'https://discord.com/api/v10/gateway',live:true},
  twilio:{name:'Twilio',category:'comms',mark:'TW',url:'https://status.twilio.com/',probe:'https://api.twilio.com/2010-04-01/Accounts.json'},
};

// No machine-readable official status (or one that refuses automated requests): tracked by independent probes only.
// Vultr's status.json answers elsewhere, but refused every request from the Worker in production (December 2026).
export const probeOnlyCatalog = {
  volcengine:{name:'Volcengine',names:{zh:'火山引擎'},mark:'VE',url:'https://www.volcengine.com/',probe:'https://open.volcengineapi.com/'},
  baidu:{name:'Baidu AI Cloud',names:{zh:'百度智能云'},mark:'BD',url:'https://cloud.baidu.com/',probe:'https://bce.baidu.com/'},
  kingsoft:{name:'Kingsoft Cloud',names:{zh:'金山云'},mark:'KS',url:'https://www.ksyun.com/',probe:'https://kec.api.ksyun.com/'},
  fastly:{name:'Fastly',mark:'FS',url:'https://www.fastlystatus.com/',probe:'https://api.fastly.com/public-ip-list',live:true},
  vultr:{name:'Vultr',mark:'VT',url:'https://status.vultr.com/',probe:'https://api.vultr.com/v2/regions',live:true},
  datadog:{name:'Datadog',mark:'DD',url:'https://status.datadoghq.com/',probe:'https://api.datadoghq.com/api/v1/validate'},
  // Everyday services without a machine-readable status page of their own.
  googlesearch:{name:'Google Search',names:{zh:'Google 搜索',es:'Búsqueda de Google'},category:'work',mark:'G',url:'https://www.google.com/',probe:'https://www.google.com/generate_204'},
  baidusearch:{name:'Baidu Search',names:{zh:'百度搜索',es:'Búsqueda de Baidu'},category:'work',mark:'百',url:'https://www.baidu.com/',probe:'https://www.baidu.com/robots.txt'},
  adobe:{name:'Adobe',category:'work',mark:'AD',url:'https://status.adobe.com/',probe:'https://ims-na1.adobelogin.com/ims/.well-known/openid-configuration',live:true},
  youtube:{name:'YouTube',category:'media',mark:'YT',url:'https://www.youtube.com/',probe:'https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=jNQXAC9IVRw&format=json',live:true},
  x:{name:'X',category:'media',mark:'X',url:'https://x.com/',probe:'https://api.x.com/2/tweets'},
  facebook:{name:'Facebook',category:'media',mark:'FB',url:'https://www.facebook.com/',probe:'https://www.facebook.com/robots.txt'},
  instagram:{name:'Instagram',category:'media',mark:'IG',url:'https://www.instagram.com/',probe:'https://www.instagram.com/robots.txt'},
  whatsapp:{name:'WhatsApp',category:'media',mark:'WA',url:'https://www.whatsapp.com/',probe:'https://web.whatsapp.com/'},
  telegram:{name:'Telegram',category:'media',mark:'TG',url:'https://telegram.org/',probe:'https://api.telegram.org/'},
  tiktok:{name:'TikTok',category:'media',mark:'TT',url:'https://www.tiktok.com/',probe:'https://www.tiktok.com/robots.txt'},
  netflix:{name:'Netflix',category:'media',mark:'NF',url:'https://help.netflix.com/en/is-netflix-down',probe:'https://www.netflix.com/robots.txt'},
  wechat:{name:'WeChat',names:{zh:'微信'},category:'media',mark:'微',url:'https://weixin.qq.com/',probe:'https://api.weixin.qq.com/cgi-bin/token'},
  bilibili:{name:'Bilibili',names:{zh:'哔哩哔哩'},category:'media',mark:'B',url:'https://www.bilibili.com/',probe:'https://api.bilibili.com/x/web-interface/zone',live:true},
  amazon:{name:'Amazon',names:{zh:'亚马逊'},category:'commerce',mark:'AM',url:'https://www.amazon.com/',probe:'https://www.amazon.com/robots.txt'},
  taobao:{name:'Taobao',names:{zh:'淘宝'},category:'commerce',mark:'淘',url:'https://www.taobao.com/',probe:'https://acs.m.taobao.com/gw/mtop.common.getTimestamp/',live:true},
  alipay:{name:'Alipay',names:{zh:'支付宝'},category:'commerce',mark:'支',url:'https://www.alipay.com/',probe:'https://openapi.alipay.com/gateway.do'},
  steam:{name:'Steam',category:'games',mark:'ST',url:'https://store.steampowered.com/',probe:'https://api.steampowered.com/ISteamWebAPIUtil/GetServerInfo/v1/',live:true},
};
// Every probed endpoint: catalogued services first, then the probe-only ones. Any HTTP answer below 500 counts as
// reachable (401/403 just mean "no credentials"), so these are cheap, unauthenticated requests. That proves only that
// the service's entrance answers. An endpoint marked `live` returns the service's own live data to anyone, so a 200
// from it says more; the page tells the two apart (probeDepth).
export const probeDepth = id=>(serviceCatalog[id] || probeOnlyCatalog[id])?.live ? 'live' : 'entrance';
export const probeTargets = Object.fromEntries([...Object.entries(serviceCatalog),...Object.entries(probeOnlyCatalog)]
  .filter(([,entry])=>entry.probe).map(([id,{probe}])=>[id,probe]));

// Endpoints developers everywhere depend on, measured from every region (worker/region-probes.mjs). `service` ties
// each host to the card that shows it.
export const reachTargets = {
  github:{service:'github',host:'github.com',path:'/'},
  'github-raw':{service:'github',host:'raw.githubusercontent.com',path:'/'},
  npm:{service:'npm',host:'registry.npmjs.org',path:'/-/ping'},
  pypi:{service:'pypi',host:'pypi.org',path:'/simple/pip/'},
  docker:{service:'docker',host:'registry-1.docker.io',path:'/v2/'},
  huggingface:{service:'huggingface',host:'huggingface.co',path:'/'},
  openai:{service:'openai',host:'api.openai.com',path:'/v1/models'},
  anthropic:{service:'anthropic',host:'api.anthropic.com',path:'/v1/models'},
  google:{service:'google',host:'generativelanguage.googleapis.com',path:'/v1beta/models'},
  gitlab:{service:'gitlab',host:'gitlab.com',path:'/api/v4/version'},
  vercel:{service:'vercel',host:'vercel.com',path:'/'},
};
// The site's six regions, plus mainland China, whose network differs enough from the rest of Asia to stand alone.
export const reachRegions = ['na','sa','eu','mea','asia','oc','cn'];

// Where a service's details live in the services directory.
export const serviceHref = id=>viewHref('services',{provider:id});

export const serviceNames = Object.fromEntries(Object.entries(serviceCatalog).map(([id,{name}])=>[id,name]));
export const servicesIn = category=>Object.keys(serviceCatalog).filter(id=>serviceCatalog[id].category===category);
