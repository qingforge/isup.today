<div align="center">

# 📡 isup.today

**Is the cloud up today? Official status from eleven cloud providers, browser-side egress checks, and a full network toolbox, all on one Cloudflare Worker.**

[![CI](https://github.com/qingforge/isup.today/actions/workflows/ci.yml/badge.svg)](https://github.com/qingforge/isup.today/actions/workflows/ci.yml)
[![Deploy](https://github.com/qingforge/isup.today/actions/workflows/deploy.yml/badge.svg)](https://github.com/qingforge/isup.today/actions/workflows/deploy.yml)
[![AWS status](https://isup.today/badge/v/aws.svg?style=flat&lang=en)](https://isup.today/status/incidents?vendor=aws)
[![Cloudflare status](https://isup.today/badge/v/cloudflare.svg?style=flat&lang=en)](https://isup.today/status/incidents?vendor=cloudflare)

[🌐 isup.today](https://isup.today) · [📖 中文文档](README.zh-CN.md) · [🔌 Public API](#-public-api) · [🧑‍💻 Development](#-development)

</div>

---

## ✨ Highlights

| | |
|---|---|
| ☁️ **Cloud status** | AWS, Azure, Google Cloud, Cloudflare, Alibaba Cloud, Tencent Cloud, Oracle Cloud, Huawei Cloud, DigitalOcean, Akamai Cloud (Linode) and OVHcloud, from their official feeds, on a world map with regional drill-down and a 30-day archive. |
| 🤖 **AI services** | Official status and components for Anthropic, OpenAI, Google AI / Vertex, DeepSeek, Amazon Bedrock, Mistral, Cohere, Groq, Perplexity, Together AI and Hugging Face. |
| 🧱 **Developer & infrastructure** | Six groups: compute and GPU clouds (the clouds above, DigitalOcean, Linode, OVHcloud, Scaleway, Hetzner, IBM Cloud, CoreWeave, Nebius, Lambda), code and packages (GitHub, GitLab, Bitbucket, npm, PyPI, Docker Hub), deployment and databases (Vercel, Netlify, Render, Fly.io, Heroku, Supabase, MongoDB Atlas), CDN, storage and certificates (Akamai, Let's Encrypt, Wasabi, Cloudinary), observability (Sentry, Grafana Cloud, New Relic) and communication (Slack, Zoom, Discord, Twilio). The list lives in `public/service-catalog.js`. |
| 🏠 **Everyday services** | Official status for Apple, Microsoft 365 (personal products), Google Workspace, Notion, Figma, Jira, Dropbox, Canva, Salesforce, Wikipedia, Reddit, Spotify, Twitch, Meta's business tools, Stripe, PayPal, Shopify, Square, Coinbase, PlayStation, Xbox, Epic Games and Roblox. Google Search, YouTube, X, Facebook, Instagram, WhatsApp, Telegram, TikTok, Netflix, WeChat, Bilibili, Amazon, Taobao, Alipay, Steam and others publish none this site can read, so only independent probes are shown for them. |
| 📡 **Independent probes** | Every other minute the site requests a public endpoint of all 98 services at the same time from Cloudflare data centres in North America, Europe and Asia (Durable Objects; `worker/service-probes.mjs`). Any answer below HTTP 500 is reachable. A service is unreachable only when most places fail twice in a row; one failing place is shown as just that, a place where most services fail is left out as our own problem, and a service that has never answered is "cannot be probed", not down. Cards name the places (region and airport code), say whether live data or only the entrance answered, and flag outages the official page has not reported. 23 services without a readable official status are tracked by probes alone. |
| 📏 **Reliability in public** | The About page and `/api/reliability` publish what the site actually recorded over 30 days: minutes from official report to this site, share of time with fresh data, probe outages with and without an official report, and major incidents the probes noticed. |
| 🛟 **Watched from outside** | About every ten minutes a GitHub Actions job (`scripts/monitor.mjs`) checks the site and the age of its data, opens an issue while it is failing, and builds a backup status page that depends on neither the site nor Cloudflare. |
| 🌐 **Reachability by region** | Globalping probes in North America, South America, Europe, the Middle East & Africa, Asia, Oceania and mainland China (two per region) request 11 hosts developers everywhere depend on: GitHub, raw.githubusercontent.com, npm, PyPI, Docker Hub, Hugging Face, the OpenAI, Anthropic and Gemini APIs, GitLab and Vercel. Hourly, or every 30 minutes with a Globalping token. The services page shows a host-by-region matrix with each probe's city, network and answer; cards summarise which regions cannot reach their hosts, and answers that are all HTTP 403 are flagged as likely regional refusals. |
| 🔗 **Possible upstream links** | When a tracked service's own notice names a cloud provider or one of its region codes ("AWS me-central-1", "us-central1") and that provider has an incident there, or when a service's problem begins between 30 minutes before and 2 hours after a provider incident, the services page, the cards and the home page show the link and its evidence. Nothing is assumed about who hosts what, and a coincidence in time is labelled as such. |
| ⭐ **My stack** | Follow services on their cards, then switch the services page to "Followed" for just your stack. A followed service whose probes fail while its official page is silent reads as "Unreachable (probe)" in Watch and in badges. Followers are alerted through every channel when probes fail twice in a row or a host has been unreachable from a region for two measurements in a row, and again when it recovers. |
| 🛰️ **Egress checks** | Your browser asks each service which IP it sees, with no server in the middle. Compare exits across Claude, ChatGPT, OpenAI API, Bedrock, Vertex AI, Copilot and more. |
| 🧰 **Network toolbox** | IP ownership, DNS, global DNS, WHOIS (RDAP), BGP, global ping, traceroute, MTR, TCP port, port scan and HTTP checks. Results are shareable. |
| 🔔 **Watch & alerts** | Follow providers, regions or services and get notified by email, webhook (Slack, Discord, Feishu, WeCom, DingTalk), Telegram, browser push or RSS. |
| 🛡️ **Privacy checks** | DNS leak, WebRTC leak, VPN/proxy list matching, DNS hijack hints, speed test and device details. |
| 🌏 **Multilingual** | English by default, with full Chinese and Spanish interfaces. Follows the browser, or `?lang=en` / `?lang=zh` / `?lang=es`. |
| 📴 **Works offline** | A service worker caches the app and the last known status, clearly marked as cached. |

## 🗺️ Pages

| Path | What you get |
|---|---|
| [`/`](https://isup.today/) | 🌍 Global status: acute outages, long-running incidents, map, AI status, maintenance |
| [`/status/incidents`](https://isup.today/status/incidents) | 📋 Incident browser with filters by time, provider and region |
| [`/status/region/asia`](https://isup.today/status/region/asia) | 🧭 Regional history and estimated availability. Asia and the Middle East & Africa split further: [`/status/region/asia/cn`](https://isup.today/status/region/asia/cn) (mainland China), `eastasia`, `southasia`, `seasia`, `mea/me`, `mea/africa` |
| [`/status/ai`](https://isup.today/status/ai) · [`/status/maintenance`](https://isup.today/status/maintenance) | 🤖 AI service status · 🛠️ Announced maintenance: the next 7 days and later (`/maintenance.ics`) |
| [`/status/services`](https://isup.today/status/services) | 🧱 Service status directory: every service in one list, problems first, with search, category filters, "problems only" and "followed" (`/status/ai` opens it filtered to AI) |
| [`/check`](https://isup.today/check) · [`/check/claude`](https://isup.today/check/claude) | 🛰️ Egress IP checks for all services or one service |
| [`/check/split/country`](https://isup.today/check/split/country) · [`/check/split/major`](https://isup.today/check/split/major) | 🔀 Split-routing checks by country and by major service |
| [`/me`](https://isup.today/me) · [`/me/leak`](https://isup.today/me/leak) · [`/me/speed`](https://isup.today/me/speed) | 🏠 My egress · 🕵️ Leak tests · ⚡ Speed test |
| [`/tools/ip`](https://isup.today/tools/ip?target=1.1.1.1) … [`/tools/http`](https://isup.today/tools/http) | 🧰 Network tools |
| [`/watch`](https://isup.today/watch) · [`/about`](https://isup.today/about) | 🔔 Watch & alerts, badges, RSS · 📚 Data, methods, API, privacy |

## 📈 Scaling

The site runs on Workers Free limits: 50 subrequests per invocation (D1 statements and Cache API calls included), D1's daily row quota and Globalping's anonymous 250 credits an hour. The design keeps every path inside them, and turns capacity into configuration:

- **Official feeds are fetched by a cron, not by visitors.** Eleven providers' feeds no longer fit one request's budget, so the `*/2` cron refreshes them in rotation into D1, and `/api/status` reads all of them with one query (cached per data centre for 30 s). A new provider without a snapshot is fetched live within a small per-request budget until the cron's next run.
- **Reads follow data centres, not visitors.** `/api/ai-status`, badges, feeds, region history and observations are computed once per data centre per 30–60 s (`worker/edge-cache.mjs`). The directory and home page load `/api/ai-status?view=summary` (a third of the size); component lists and per-probe details load when a service is opened.
- **Writes are budgeted batches.** Service status lives in D1 and is refreshed by an every-minute cron in rotation, oldest first: official pages on even minutes, independent probes on odd ones (from three places through Durable Objects, one call per place and 48 services) with more official pages in what is left of the budget, regional reachability hourly (every 30 minutes with `OBSERVE_TOKEN`). Batch sizes are variables — `SERVICE_REFRESH_BATCH` (default 20, or 9 with alerts), `EXTRA_REFRESH_BATCH` (14), `PROBE_BATCH` (43, or 36 with alerts; used only when the Worker has to probe by itself) and `REQUEST_REFRESH_BATCH` (8) — sized for 50 subrequests; on Workers Paid (1,000+) raise them and nothing else changes.
- **Adding things is data.** Services and probe targets live in `public/service-catalog.js`; cloud providers, regions and interface languages in `public/registry.js` (a new language is a `public/i18n/<id>.json`, checked against English by `npm run check:assets`).

## 🏗️ Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["SPA (public/)<br/>ES modules + i18n"]
    SW["Service worker<br/>offline cache"]
    Egress["Egress checks<br/>/cdn-cgi/trace on each service"]
  end
  subgraph Worker["Cloudflare Worker (worker/)"]
    Pages["pages.mjs<br/>routing, meta, 404"]
    API["/api/*<br/>status, incidents, tools"]
    Cron["Cron<br/>archive, observations, lists"]
    Queue["Queue consumer<br/>alert delivery"]
  end
  Sources[("Official status feeds<br/>AWS · Azure · GCP · Cloudflare<br/>Alibaba · Tencent · AI vendors")]
  GP[("Globalping probes")]
  RIPE[("RIPEstat · RDAP")]
  D1[("D1<br/>history, alerts, votes")]
  KV[("KV<br/>shared results")]

  UI --> Pages
  UI --> API
  UI -. direct .-> Egress
  API --> Sources
  API --> GP
  API --> RIPE
  API --> KV
  Cron --> Sources
  Cron --> D1
  API --> D1
  Queue --> D1
```

- **Static assets** (`*.js`, `*.css`, `/media/`, `/data/`, `/i18n/`) are served directly by Workers Static Assets.
- **Page navigations** go through `worker/pages.mjs`, which adds a route-specific `<title>`, description, canonical, Open Graph and hreflang tags, returns real **404**s for unknown pages, and sets security headers.
- **Egress checks run in your browser.** The Worker never acts as a proxy for them, because that would change the vantage point.

## 🚀 Quick start

> Requires **Node.js 22+**.

```sh
npm ci
npm run db:migrate:local   # apply D1 migrations to local storage
npm run dev                # http://localhost:8787
```

Hosting `public/` alone still gives you the egress checks; cloud status needs the Worker endpoints.

## 🧑‍💻 Development

| Command | Purpose |
|---|---|
| `npm run lint` | 🔍 ESLint (correctness rules; formatting is not enforced) |
| `npm run check:assets` | 🧩 Verifies module imports, the service worker precache list and its content-hashed cache name, `modulepreload` tags, and that every language has the same strings as English |
| `npm run check:assets -- --fix` | ♻️ Regenerates the cache name, `modulepreload` tags and per-page module list after changing `public/` |
| `npm test` | 🧪 Unit tests with `node:test` (`test/unit/`) |
| `npm run test:e2e` | 🎭 Playwright tests on desktop and mobile. Starts `wrangler dev` itself; status APIs are served from production snapshots in `test/fixtures/` with the browser clock pinned to the snapshot time |
| `npm run check` | ✅ Lint + asset checks + unit tests (run by CI and before `npm run deploy`) |

💡 Run the same end-to-end suite against a deployment with `E2E_BASE_URL=https://isup.today npm run test:e2e`.

### 🚢 CI/CD

- **`ci.yml`** runs lint, asset checks, unit and end-to-end tests on every pull request.
- **`deploy.yml`** runs the same checks on every push to `main`. If they pass, it deploys with the Wrangler version pinned in `package-lock.json` and smoke-tests production (key pages 200, unknown paths 404, retried while the new version propagates).
  - 🔑 Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_ID`, `CLOUDFLARE_KV_ID`.
  - 🗄️ D1 migrations are **never** applied automatically, because some are not idempotent. Run the Deploy workflow manually with `apply_migrations` checked.

- **`monitor.yml`** checks the live site from outside Cloudflare about every ten minutes (each run starts the next) and keeps one `site-monitor` issue open while it is failing. With the repository variable `BACKUP_PAGE_ENABLED`, it also publishes the backup status page to GitHub Pages; see [self-hosting](docs/self-hosting.md#outside-monitoring-and-the-backup-page).

### 🧭 Routing & permalinks

- When adding a page, update both `public/routes.js` (client) and `worker/pages.mjs` (server and sitemap). `test/unit/routing.test.mjs` checks that every sitemap entry resolves.
- Incident permalinks are `/incidents/<vendor>/<id>`. Ids containing `:`, `/` or other reserved characters (for example AWS ARNs) use `/incidents/<vendor>/~<base64url>`. Permalinks never contain `%3A` or `%2F`, which edge URL normalisation rewrote into a redirect loop. Legacy `/incidents/<vendor>%3A<id>` links redirect once (301).
- Pages are English by default. Another language (Chinese, Spanish) is served for `?lang=<id>` or when `Accept-Language` prefers it (`Vary: Accept-Language`); titles, descriptions and `hreflang` links exist for every language. The Worker writes the page shell's text in the served language (`data-copy*` attributes, the same dictionaries as the browser), so the first paint and readers without JavaScript need no translation step. Alert messages are sent in the subscriber's interface language. Plural forms follow `Intl.PluralRules` (`key_one`, `key_few`… next to `key`, the other form).

### 📐 Data rules

- ⏳ **Long-running incidents:** an incident still open after 14 days is counted separately (`public/incident-tiers.js`). It does not inflate the outage headline or light up the map.
- 🛰️ **Egress pools:** consistency is judged per network (IPv4 /24, IPv6 /48; `public/egress-pools.js`). A pool rotating addresses is one exit, one IPv4 plus one IPv6 exit is dual stack, and only several pools in one address family count as different exits.
- 🧮 **Incident totals** combine what vendors list today with this site's 30-day archive. The page states both parts.

## 📡 Status data

- **Sources:** AWS Health current events, Azure Status RSS and post-incident reviews, Google Cloud Service Health, the Cloudflare Status API, Alibaba Cloud Health Status, the Tencent Cloud Health Dashboard, the OCI Status incident history, Huawei Cloud Service Health, and the DigitalOcean, Akamai (Linode) and OVHcloud Public Cloud Statuspages. Data-centre codes in these feeds (`SFO3`, `GRA`, `ES-MAD (Madrid)`) are written out with their country before regions are assigned.
- **Freshness:** the `*/2` cron refreshes the feeds in rotation (stalest first, at most seven per run to stay within the cron's subrequest and CPU limits), so each provider is refreshed every two to four minutes, and keeps each provider's last good result in D1 (`cloud_sources`, `worker/cloud-store.mjs`). Requests read those snapshots with one query. Browsers refresh every minute while visible. A snapshot older than 10 minutes is marked stale; after 24 hours the source reads as unavailable.
- **Map:** only incidents with an identifiable region are placed; the rest stay under global events. Disclosure scope and delay vary by provider.
- **Maintenance:** the Statuspage maintenance feeds of Cloudflare, DigitalOcean, Akamai Cloud (Linode) and OVHcloud, and Alibaba Cloud's international announcements RSS. Alibaba windows are included only with explicit start, end and time zone. The page names the providers it does not cover. Subscribe via `/maintenance.ics` (optionally `?region=asia`).
- **Archive:** public incidents are archived every 15 minutes. Region pages count overlapping outages once and only estimate availability when the 30-day archive and incident durations allow it.
- **Independent observations** (optional): every two minutes, fixed provider endpoints are probed. A clue appears only after two consecutive rounds with more than 30% failures from at least two ASNs. The feature stays hidden until collection is configured.
- **Network tools:** ping, DNS, traceroute, MTR, TCP and HTTP measurements are forwarded to Globalping, which picks a probe on the visitor's continent by default. Globalping results are public. RDAP and BGP answers are cached at the edge (1 h / 10 min).

## 🔌 Public API

| Endpoint | Returns |
|---|---|
| `GET /api/status` | Official status and incidents from the eleven cloud providers |
| `GET /api/incidents?vendor=aws&vendor=gcp&region=asia` | Filtered incidents plus each source's state; global incidents are included in regional queries. `region` also takes a sub-region (`cn`, `eastasia`, `southasia`, `seasia`, `me`, `africa`) |
| `GET /api/ai-status` | Official status and components of every AI, developer and infrastructure service in the catalog |
| `GET /api/maintenance` | Published maintenance windows |
| `GET /api/region-history?region=asia` | Per-provider 30-day regional history |
| `GET /api/observe` | Independent observation clues |
| `GET /api/ip-lists?ip=66.249.66.1` | Matches against Tor, Mullvad, Apple Private Relay, Googlebot, Bingbot and Spamhaus DROP lists, with freshness and matched range; Apple Private Relay matches include Apple's stated country, region and city |
| `GET /api/tools/geofeed?ip=104.22.0.1` | Location stated by the network operator (RFC 8805 geofeed), found through the registry's RDAP record (RFC 9877 link or RFC 9092 remark) |
| `GET /api/vantage` | Experiment: the same hosts as the regional reachability matrix, probed from one Durable Object per Cloudflare location hint at minutes 15 and 45, with the data centre each actually ran in |
| `GET /api/health` | Worker Globalping quota snapshot, alert pipeline health, and each cloud feed's last refresh with the error of a failing one, and how fresh the service pages (`services`) and independent probes (`checks`) are (sends nothing, reveals no addresses) |
| `GET /api/reliability` | Recorded reliability over 30 days: report-to-site delay, freshness, probe outages compared with official reports. `null` where nothing is recorded |
| `GET /api/tools/rdap?target=example.com` · `GET /api/tools/bgp?target=AS13335` | Domain registration · routing for an IP, prefix or ASN |
| `GET /feed.xml` | RSS of all incidents; the Watch page generates filtered `?w=…` subscription URLs |
| `GET /badge/{type}/{id}.svg` | Status badge, e.g. `/badge/v/aws.svg?style=flat` |

Unknown `/api/*` paths return `404 {"error":"notFound"}`.

## 🛰️ Egress verification

- **Check all services** probes every candidate host from your browser, groups the echoed IPs into pools, and separates automatic, manual and missing answers.
- **Operator-stated location** (`worker/geofeed.mjs`): the IP tool follows the registry's RDAP record (walking up to covering networks) to the operator's geofeed, streams it, and accepts only entries inside the referencing network's range (RFC 9092 §5). Results show where the feed came from, or why there is none (not published, not listed, feed unreachable).
- **Network type** (`public/network-profile.js`) combines address-level evidence first (public relay/VPN/Tor/crawler lists, published cloud ranges, reverse DNS) with network-level evidence (well-known ASNs, the ASN class snapshot, PeeringDB). Every verdict shows a category, operator, confidence level, what it means in practice and the evidence behind it. For example, an address on Apple's Private Relay list is *privacy relay · iCloud Private Relay* (high confidence); a Fastly address on no list is a *CDN edge network* (medium confidence, usually a relay or proxy) rather than "hosting"; an AT&T address with `lightspeed…sbcglobal.net` reverse DNS is *residential broadband*.
- **IP details** come from RIPEstat (ASN, routing, registration, estimated location) and Cloudflare reverse DNS, with network type hints from public cloud ranges and an ASN classification snapshot. The site's own IP database (`/api/ip`, `/api/prefix`, `/api/asn`; format in [`pipeline/src/format.rs`](pipeline/src/format.rs)) supplies cloud ranges with their region, origin ASes, operators, RPKI origin validation and a fused location estimate with an error radius (operator geofeeds, DB-IP, IP2Location LITE, IPinfo Lite; the location layer is CC BY-SA 4.0). It is built daily from IANA, RIR, cloud-provider, RIPE RIS/RouteViews, rpki-client, RIR whois and PeeringDB data. Addresses sent to it are not logged or cached. `POST /api/ip/{ip}/verify` checks a location with Globalping RTTs; it is the one exception: the measured address, its network and the result are kept for 90 days to improve the database, as the page says next to the button. `POST /api/ip/{ip}/feedback` reports a correction, `?at=YYYY-MM-DD` queries a kept older version, and `GET /api/ipdb/manifest` lists the sources, licences and an accuracy report against RIPE Atlas probes. An ISP class describes the network, not a single address.
- **Leak tests:**
  - DNS uses one-time names answered by DNS Leak's authoritative servers.
  - WebRTC uses Cloudflare STUN, compared with an ipify HTTPS baseline.
  - VPN/proxy lists (Tor, Mullvad, Apple Private Relay, Google and Bing crawlers) are refreshed by the Worker about every 30 minutes (Apple's 12 MB list every 6 hours) and kept in D1 for up to 24 hours when a source fails. The leak test matches your own addresses in the browser; the IP tool asks `/api/ip-lists` for the one address you looked up, which is neither logged nor stored.
- **Speed test** connects directly to Cloudflare. Latency is time to first byte and jitter is the mean difference between neighbouring samples. Upload time runs from request start to response headers, and implausibly high uploads (usually a buffering proxy) are flagged and not saved.
- **Device details:** Canvas and WebGL fingerprints are computed locally. TLS and HTTP fields come from Cloudflare for the current request and are not stored.

## 🔔 Alerts configuration

Alerts use the `ALERT_QUEUE` queue and the `OBSERVATIONS` D1 database. Put secrets in an uncommitted `.dev.vars` file locally, and in Worker secrets in production.

| Channel | Variables | Notes |
|---|---|---|
| 🔐 Storage | `ALERT_STORAGE_KEY` | `openssl rand -hex 32`. Reuse an existing `ALERT_WEBHOOK_KEY` value so saved destinations stay decryptable |
| 🪝 Webhook | `ALERT_WEBHOOK_ENABLED` | Slack, Discord, Feishu, WeCom, DingTalk (Feishu/DingTalk signing supported); enabled after a test message is accepted |
| ✉️ Email | `ALERT_RESEND_TOKEN`, `ALERT_EMAIL_FROM` | Via [Resend](https://resend.com/docs/api-reference/emails/send-email); recipients confirm a one-time code (15 min) |
| ✈️ Telegram | `ALERT_TELEGRAM_TOKEN`, `ALERT_TELEGRAM_NAME`, `ALERT_TELEGRAM_SECRET` | Point [`setWebhook`](https://core.telegram.org/bots/api#setwebhook) at `/api/alerts/telegram/update` with the secret as `secret_token`; binding links last 15 min |
| 📲 Browser push | `ALERT_PUSH_PUBLIC_KEY`, `ALERT_PUSH_PRIVATE_KEY`, `ALERT_PUSH_CONTACT` | VAPID ([RFC 8292](https://www.rfc-editor.org/rfc/rfc8292.html)); iOS/iPadOS need the site added to the Home Screen |

Generate a VAPID key pair locally:

```sh
node -e 'const {generateKeyPairSync}=require("node:crypto"); const {x,y,d}=generateKeyPairSync("ec",{namedCurve:"P-256"}).privateKey.export({format:"jwk"}); console.log("ALERT_PUSH_PUBLIC_KEY="+Buffer.concat([Buffer.of(4),Buffer.from(x,"base64url"),Buffer.from(y,"base64url")]).toString("base64url")); console.log("ALERT_PUSH_PRIVATE_KEY="+d)'
```

🧪 **Local testing:** start the Worker with `--test-scheduled --var ALERT_EVENT_COLLECTION:true` to record alert events. Add `--var OBSERVE_ALLOW_ANONYMOUS:true` to run one round of independent observations (trigger cron jobs from the Wrangler Local Explorer). Continuous observations in production need their own `OBSERVE_TOKEN` and about 540 Globalping measurements per hour. Events and deliveries are kept for 14 days.

## 🧩 Other bindings

- 🔗 **`SHARE_RESULTS` (KV):** shared results are kept for 30 days. IPv4 addresses lose their last two octets and IPv6 their last six groups, common address-encoding hostnames are masked, and HTTP summaries omit path and query.
- 🔎 **`PORT_SCAN_TARGETS`:** port scans only accept these exact hostnames or public IPs (`isup.today` locally), one scan per source IP per minute, up to 20 ports.
- 🗳️ **Provider votes** and 📮 **service suggestions** are stored in D1. Votes use a random HttpOnly cookie id, one vote per browser and candidate, and can be withdrawn.

## 🛡️ Privacy

- 🧭 Egress checks, expected-IP comparison and manual echoes run in your browser. Results stay on your device unless you share them.
- ⭐ Watch lists, settings, egress history and speed history live in browser storage. They sync to D1 only when you enable an alert channel, and are removed when you disable it.
- 📤 Data sent to isup.today: WHOIS, BGP and Globalping targets, DNS leak test ids, and the address you look up with the IP tool.
- 🌐 Third parties see your requests only for the features that need them: the hosts you check, Cloudflare (DNS, STUN, speed test), ipify, RIPE NCC, DNS Leak, ip-api.dev, and the public DoH resolvers used by the DNS comparison.

## 🏠 Local gateway egress probe

`python3 scripts/check-gateway-egress.py --rounds 2` sends real IPv4 HTTPS requests to the 12 major-service domains that cannot echo the visitor IP. It reads RouterOS connection tracking, and optionally the Mihomo connection table, to see which exit each request used.

| Variable | Purpose |
|---|---|
| `ISUP_ROUTEROS_URL`, `ISUP_ROUTEROS_AUTH` (`user:password`) | RouterOS REST API |
| `ISUP_MIHOMO_URL`, `ISUP_MIHOMO_SECRET` | Optional Mihomo API |

Use `--allow-private-http` for trusted private HTTP interfaces and `--include-public-ip` to print observed addresses locally. The output is redacted and grouped by default.

- `gateway-snat`: the public source NAT address seen at this gateway.
- `remote-reflection`: the address echoed by the test site.
- `proxy-exit-unobserved`: the request went through a proxy whose final exit must be observed at that proxy.

## 📁 Project layout

```text
public/            SPA: HTML, CSS, ES modules, i18n/, data/, media/, sw.js
worker/            Cloudflare Worker: API, page routing, cron jobs, alert queue
migrations/        D1 schema migrations
pipeline/          IP database builder (Rust) and its data; run by .github/workflows/ipdb.yml
docs/              Self-hosting guide
scripts/           check-assets.mjs, monitor.mjs (outside check and backup page), check-gateway-egress.py
test/unit/         node:test unit tests
test/e2e/          Playwright end-to-end tests
test/fixtures/     Production API snapshots used by e2e tests
.github/workflows/ ci.yml, deploy.yml, monitor.yml, ipdb.yml, dco.yml
```

## 🙏 Data & credits

[AWS Health](https://health.aws.amazon.com/health/status) · [Azure Status](https://azure.status.microsoft/) · [Google Cloud Service Health](https://status.cloud.google.com/) · [Cloudflare Status](https://www.cloudflarestatus.com/) · [RIPEstat](https://stat.ripe.net/) · [IANA RDAP](https://data.iana.org/rdap/) · [Globalping](https://globalping.io/) · [DNS Leak](https://dnsleak.dev/api) · [Cloudflare speed test](https://github.com/cloudflare/speedtest) · DROP data © [The Spamhaus Project](https://www.spamhaus.org/drop/) · [Natural Earth](https://www.naturalearthdata.com/) · bundled data licences in [`public/data/NOTICE.txt`](public/data/NOTICE.txt)

## 🤝 Contributing & self-hosting

- 📝 [CONTRIBUTING.md](CONTRIBUTING.md): data, translation and bug-fix pull requests are welcome; open an issue first for UI changes and new features. Commits are signed off (DCO). Issues in Chinese are welcome too.
- 🏗️ [docs/self-hosting.md](docs/self-hosting.md): run your own copy on Cloudflare (without the IP database).
- 🔒 [SECURITY.md](SECURITY.md): report vulnerabilities privately.

## 📄 License

isup.today is licensed under the [GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0-only`). If you run a modified version as a network service, you must offer its users the corresponding source. Bundled data keeps its own licences, listed in [`public/data/NOTICE.txt`](public/data/NOTICE.txt).

<div align="center">

Made with ☁️ and ☕ · [isup.today](https://isup.today)

</div>
