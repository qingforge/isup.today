// Services whose official status pages isup.today reads, shared by the Worker (adapters) and the browser (labels).
// Cloud providers with region-level incident data live in worker/sources.mjs instead; these are tracked as a whole.
// Ids are stable: they appear in watch keys ("ai:<id>"), badges, feeds and alert history, so never rename one.
export const serviceCategories = ['ai','compute','dev','deploy','edge','observability','comms'];

export const serviceCatalog = {
  // AI and model APIs
  anthropic:{name:'Anthropic',category:'ai',mark:'A',url:'https://status.claude.com/'},
  openai:{name:'OpenAI',category:'ai',mark:'O',url:'https://status.openai.com/'},
  google:{name:'Google AI / Vertex',category:'ai',mark:'G',url:'https://status.cloud.google.com/'},
  deepseek:{name:'DeepSeek',category:'ai',mark:'DS',url:'https://status.deepseek.com/'},
  bedrock:{name:'Amazon Bedrock',category:'ai',mark:'BR',url:'https://health.aws.amazon.com/health/status'},
  mistral:{name:'Mistral AI',category:'ai',mark:'M',url:'https://status.mistral.ai/'},
  cohere:{name:'Cohere',category:'ai',mark:'CO',url:'https://status.cohere.com/'},
  groq:{name:'Groq',category:'ai',mark:'GQ',url:'https://groqstatus.com/'},
  perplexity:{name:'Perplexity',category:'ai',mark:'PX',url:'https://status.perplexity.com/'},
  together:{name:'Together AI',category:'ai',mark:'TG',url:'https://status.together.ai/'},
  huggingface:{name:'Hugging Face',category:'ai',mark:'HF',url:'https://status.huggingface.co/'},
  // Compute, GPU clouds and hosting
  digitalocean:{name:'DigitalOcean',category:'compute',mark:'DO',url:'https://status.digitalocean.com/'},
  linode:{name:'Akamai Cloud (Linode)',category:'compute',mark:'LN',url:'https://status.linode.com/'},
  ovhcloud:{name:'OVHcloud Public Cloud',category:'compute',mark:'OVH',url:'https://public-cloud.status-ovhcloud.com/'},
  scaleway:{name:'Scaleway',category:'compute',mark:'SW',url:'https://status.scaleway.com/'},
  hetzner:{name:'Hetzner',category:'compute',mark:'HZ',url:'https://status.hetzner.com/'},
  ibm:{name:'IBM Cloud',category:'compute',mark:'IBM',url:'https://cloud.ibm.com/status'},
  coreweave:{name:'CoreWeave',category:'compute',mark:'CW',url:'https://status.coreweave.com/'},
  nebius:{name:'Nebius',category:'compute',mark:'NB',url:'https://status.nebius.com/'},
  lambda:{name:'Lambda',category:'compute',mark:'λ',url:'https://status.lambda.com/'},
  // Code hosting and package registries
  github:{name:'GitHub',category:'dev',mark:'GH',url:'https://www.githubstatus.com/'},
  gitlab:{name:'GitLab',category:'dev',mark:'GL',url:'https://status.gitlab.com/'},
  bitbucket:{name:'Bitbucket',category:'dev',mark:'BB',url:'https://bitbucket.status.atlassian.com/'},
  npm:{name:'npm',category:'dev',mark:'npm',url:'https://status.npmjs.org/'},
  pypi:{name:'PyPI / Python',category:'dev',mark:'Py',url:'https://status.python.org/'},
  docker:{name:'Docker Hub',category:'dev',mark:'DK',url:'https://www.dockerstatus.com/'},
  // Deployment platforms and managed databases
  vercel:{name:'Vercel',category:'deploy',mark:'▲',url:'https://www.vercel-status.com/'},
  netlify:{name:'Netlify',category:'deploy',mark:'NL',url:'https://www.netlifystatus.com/'},
  render:{name:'Render',category:'deploy',mark:'R',url:'https://status.render.com/'},
  flyio:{name:'Fly.io',category:'deploy',mark:'FL',url:'https://status.flyio.net/'},
  heroku:{name:'Heroku',category:'deploy',mark:'HK',url:'https://status.heroku.com/'},
  supabase:{name:'Supabase',category:'deploy',mark:'SB',url:'https://status.supabase.com/'},
  mongodb:{name:'MongoDB Atlas',category:'deploy',mark:'MDB',url:'https://status.mongodb.com/'},
  // CDN, storage and certificates
  akamai:{name:'Akamai',category:'edge',mark:'AK',url:'https://www.akamaistatus.com/'},
  letsencrypt:{name:"Let's Encrypt",category:'edge',mark:'LE',url:'https://letsencrypt.status.io/'},
  wasabi:{name:'Wasabi',category:'edge',mark:'WS',url:'https://status.wasabi.com/'},
  cloudinary:{name:'Cloudinary',category:'edge',mark:'CL',url:'https://status.cloudinary.com/'},
  // Observability
  sentry:{name:'Sentry',category:'observability',mark:'ST',url:'https://status.sentry.io/'},
  grafana:{name:'Grafana Cloud',category:'observability',mark:'GF',url:'https://status.grafana.com/'},
  newrelic:{name:'New Relic',category:'observability',mark:'NR',url:'https://status.newrelic.com/'},
  // Communication and collaboration
  slack:{name:'Slack',category:'comms',mark:'SL',url:'https://slack-status.com/'},
  zoom:{name:'Zoom',category:'comms',mark:'Z',url:'https://www.zoomstatus.com/'},
  discord:{name:'Discord',category:'comms',mark:'DC',url:'https://discordstatus.com/'},
  twilio:{name:'Twilio',category:'comms',mark:'TW',url:'https://status.twilio.com/'},
};

export const serviceNames = Object.fromEntries(Object.entries(serviceCatalog).map(([id,{name}])=>[id,name]));
export const servicesIn = category=>Object.keys(serviceCatalog).filter(id=>serviceCatalog[id].category===category);
