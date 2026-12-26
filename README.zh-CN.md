<div align="center">

# 📡 isup.today

**今天云服务正常吗？十一家云厂商的官方状态、在浏览器里完成的出口检测，再加一整套网络工具，全部跑在一个 Cloudflare Worker 上。**

[![CI](https://github.com/qingforge/isup.today/actions/workflows/ci.yml/badge.svg)](https://github.com/qingforge/isup.today/actions/workflows/ci.yml)
[![Deploy](https://github.com/qingforge/isup.today/actions/workflows/deploy.yml/badge.svg)](https://github.com/qingforge/isup.today/actions/workflows/deploy.yml)
[![AWS 状态](https://isup.today/badge/v/aws.svg?style=flat&lang=zh)](https://isup.today/status/incidents?vendor=aws&lang=zh)
[![Cloudflare 状态](https://isup.today/badge/v/cloudflare.svg?style=flat&lang=zh)](https://isup.today/status/incidents?vendor=cloudflare&lang=zh)

[🌐 isup.today](https://isup.today/?lang=zh) · [📖 English](README.md) · [🔌 开放 API](#-开放-api) · [🧑‍💻 开发](#-开发)

</div>

---

## ✨ 功能亮点

| | |
|---|---|
| ☁️ **云服务状态** | AWS、Azure、Google Cloud、Cloudflare、阿里云、腾讯云、Oracle Cloud、华为云、DigitalOcean、Akamai Cloud（Linode）和 OVHcloud 的官方来源，配世界地图、区域详情和 30 天存档。 |
| 🤖 **AI 服务** | Anthropic、OpenAI、Google AI / Vertex、DeepSeek、Amazon Bedrock、Mistral、Cohere、Groq、Perplexity、Together AI、Hugging Face 的官方状态与组件。 |
| 🧱 **开发者与基础设施** | 分六组：云主机与 GPU 算力（上述云厂商、DigitalOcean、Linode、OVHcloud、Scaleway、Hetzner、IBM Cloud、CoreWeave、Nebius、Lambda）、代码托管与软件包（GitHub、GitLab、Bitbucket、npm、PyPI、Docker Hub）、部署平台与数据库（Vercel、Netlify、Render、Fly.io、Heroku、Supabase、MongoDB Atlas）、CDN、存储与证书（Akamai、Let's Encrypt、Wasabi、Cloudinary）、监控与可观测（Sentry、Grafana Cloud、New Relic）、通信与协作（Slack、Zoom、Discord、Twilio）。服务目录在 `public/service-catalog.js`。 |
| 🏠 **日常服务** | Apple、Microsoft 365（个人版产品）、Google Workspace、Notion、Figma、Jira、Dropbox、Canva、Salesforce、维基百科、Reddit、Spotify、Twitch、Meta 商业工具、Stripe、PayPal、Shopify、Square、Coinbase、PlayStation、Xbox、Epic Games 和 Roblox 的官方状态。Google 搜索、YouTube、X、Facebook、Instagram、WhatsApp、Telegram、TikTok、Netflix、微信、哔哩哔哩、亚马逊、淘宝、支付宝、Steam 等没有本站能读取的官方状态，只显示独立探测。 |
| 📡 **独立探测** | 每两分钟从 Cloudflare 位于北美、欧洲和亚洲的机房同时请求全部 98 项服务的公开端点（Durable Objects，见 `worker/service-probes.mjs`）。收到 500 以下的 HTTP 响应即视为可达。多数地点连续两次失败才判定为不可达；只有一个地点失败就只写那个地点；某个地点大多数服务都失败时视为我方问题，不计入；从未探测成功的服务标为“无法探测”，不算故障。卡片写明探测地点（地区和机场代码）、返回的是实时数据还是只有入口响应，并标出官方尚未通报的故障。其中 23 项没有可读取的官方状态，只靠独立探测。 |
| 📏 **公开可靠性** | “数据与方法”页和 `/api/reliability` 公布最近 30 天实际记录到的数字：官方通报后多久出现在本站、数据保持新鲜的时间占比、探测发现的故障中有多少官方也有通报，以及官方标为重大的事件中探测发现了多少。 |
| 🛟 **站外监控** | GitHub Actions 约每十分钟运行一次 `scripts/monitor.mjs`，检查网站能否访问、数据是否过期；异常期间保持一个 issue，并生成一个不依赖本站和 Cloudflare 的备用状态页。 |
| 🌐 **各地区可达性** | Globalping 在北美、南美、欧洲、中东与非洲、亚洲、大洋洲和中国大陆各派 2 个探针，请求 11 个全球开发者常用地址：GitHub、raw.githubusercontent.com、npm、PyPI、Docker Hub、Hugging Face、OpenAI / Anthropic / Gemini API、GitLab 和 Vercel。每小时一次，配置 Globalping token 后每 30 分钟一次。服务页以“地址 × 地区”矩阵展示，单元格可查看每个探针的城市、网络和响应；卡片会概括哪些地区无法访问；如果某地区的可达探针全部返回 HTTP 403，会标注“可能受地区限制”。 |
| 🔗 **可能的上游关联** | 当某个服务自己的通报点名了云厂商或其区域代码（如“AWS me-central-1”“us-central1”），且该厂商在那里有进行中的事件；或者服务的问题出现在云厂商事件开始前 30 分钟到开始后 2 小时之间，服务页、卡片和首页都会显示这条关联及其依据。不对“谁托管在哪里”做任何假设，时间上的重合也会明确标注。 |
| ⭐ **我的技术栈** | 在卡片上关注服务，然后把服务页切换到“我关注的”，就只看自己的技术栈。关注的服务如果独立探测连续失败而官方未通报，在关注列表和徽章里会显示“探测不可达”。独立探测连续两次失败、或某个地址在某个地区连续两次测量都无法访问时，会通过所有已启用的渠道提醒关注者，恢复时也会再提醒一次。 |
| 🛰️ **出口检测** | 由你的浏览器直接询问各服务看到的 IP，中间不经过服务器。可比较 Claude、ChatGPT、OpenAI API、Bedrock、Vertex AI、Copilot 等服务的出口。 |
| 🧰 **网络工具** | IP 归属、DNS、全球 DNS、WHOIS（RDAP）、BGP、全球 Ping、路由追踪、MTR、TCP 端口、端口扫描、HTTP 检测，结果可分享。 |
| 🔔 **关注与提醒** | 关注厂商、区域或服务，通过邮件、Webhook（Slack、Discord、飞书、企业微信、钉钉）、Telegram、浏览器推送或 RSS 接收提醒。 |
| 🛡️ **隐私自查** | DNS 泄露、WebRTC 泄露、VPN／代理名单匹配、DNS 污染线索、测速和设备信息。 |
| 🌏 **多语言** | 默认英文，完整支持中文和西班牙语。跟随浏览器语言，也可用 `?lang=en` / `?lang=zh` / `?lang=es` 指定。 |
| 📴 **离线可用** | Service Worker 缓存应用和最近一次状态，并明确标注为缓存数据。 |

## 🗺️ 页面

| 路径 | 内容 |
|---|---|
| [`/`](https://isup.today/?lang=zh) | 🌍 全球状态：急性故障、长期事件、地图、AI 状态、维护 |
| [`/status/incidents`](https://isup.today/status/incidents?lang=zh) | 📋 事件浏览，可按时间、厂商、区域筛选 |
| [`/status/region/asia`](https://isup.today/status/region/asia?lang=zh) | 🧭 区域历史与估算可用率。亚洲、中东与非洲再细分：[`/status/region/asia/cn`](https://isup.today/status/region/asia/cn?lang=zh)（中国大陆）、`eastasia`、`southasia`、`seasia`、`mea/me`、`mea/africa` |
| [`/status/ai`](https://isup.today/status/ai?lang=zh) · [`/status/maintenance`](https://isup.today/status/maintenance?lang=zh) | 🤖 AI 服务状态 · 🛠️ 已公布的维护：未来 7 天及以后（`/maintenance.ics`） |
| [`/status/services`](https://isup.today/status/services?lang=zh) | 🧱 服务状态目录：所有服务一个列表，异常置顶，可搜索、按类别筛选、只看异常或只看关注（`/status/ai` 打开即筛选为 AI） |
| [`/check`](https://isup.today/check?lang=zh) · [`/check/claude`](https://isup.today/check/claude?lang=zh) | 🛰️ 全部服务或单项服务的出口 IP 检测 |
| [`/check/split/country`](https://isup.today/check/split/country?lang=zh) · [`/check/split/major`](https://isup.today/check/split/major?lang=zh) | 🔀 按国家和按主要服务的分流检测 |
| [`/me`](https://isup.today/me?lang=zh) · [`/me/leak`](https://isup.today/me/leak?lang=zh) · [`/me/speed`](https://isup.today/me/speed?lang=zh) | 🏠 本机出口 · 🕵️ 泄露检测 · ⚡ 测速 |
| [`/tools/ip`](https://isup.today/tools/ip?target=1.1.1.1&lang=zh) … [`/tools/http`](https://isup.today/tools/http?lang=zh) | 🧰 网络工具 |
| [`/watch`](https://isup.today/watch?lang=zh) · [`/about`](https://isup.today/about?lang=zh) | 🔔 关注、提醒、徽章与 RSS · 📚 数据与方法、API、隐私 |

## 📈 扩展性

站点按 Workers 免费计划的限制运行：每次调用最多 50 个子请求（D1 语句和 Cache API 调用都算），D1 每日行数额度，以及 Globalping 匿名每小时 250 个点数。所有路径都控制在这些限制内，并且把容量做成了配置：

- **官方来源由定时任务抓取，而不是由访客触发。** 十一家云厂商的来源已无法在一次请求的预算内抓完，所以由 `*/2` 定时任务轮转刷新到 D1，`/api/status` 一次查询读取全部（每个数据中心缓存 30 秒）。尚无快照的新厂商在每次请求的小额预算内实时抓取，直到下一次定时任务运行。
- **读取量随数据中心增长，而不是随访客增长。** `/api/ai-status`、徽章、RSS、区域历史和独立观测，在每个数据中心每 30–60 秒只计算一次（`worker/edge-cache.mjs`）。服务目录和首页加载 `/api/ai-status?view=summary`（约为完整数据的三分之一）；组件列表和每个探针的明细在展开服务时才加载。
- **写入是有预算的批次。** 服务状态存放在 D1，由每分钟的定时任务按"最久未更新优先"轮转刷新：偶数分钟刷新官方状态，奇数分钟做独立探测（经 Durable Objects 从三个地点发出，每个地点每 48 项服务一次调用），剩余预算再刷新一部分官方状态，各地区可达性每小时一次（配置 `OBSERVE_TOKEN` 后每 30 分钟一次）。批次大小是环境变量：`SERVICE_REFRESH_BATCH`（默认 20，开启告警时 9）、`EXTRA_REFRESH_BATCH`（14）、`PROBE_BATCH`（43，开启告警时 36；只在 Worker 需要自己探测时使用）、`REQUEST_REFRESH_BATCH`（8），按 50 个子请求的上限设定；升级到 Workers 付费计划（1000 个以上）后调大它们即可，代码不用改。
- **新增内容只改数据。** 服务和探测目标在 `public/service-catalog.js`；云厂商、区域和界面语言在 `public/registry.js`（新增语言就是加一个 `public/i18n/<id>.json`，`npm run check:assets` 会对照英文检查缺失的键）。

## 🏗️ 架构

```mermaid
flowchart LR
  subgraph 浏览器
    UI["单页应用（public/）<br/>ES 模块 + 中英文案"]
    SW["Service Worker<br/>离线缓存"]
    Egress["出口检测<br/>直接请求各服务的 /cdn-cgi/trace"]
  end
  subgraph Worker["Cloudflare Worker（worker/）"]
    Pages["pages.mjs<br/>路由、页面元信息、404"]
    API["/api/*<br/>状态、事件、工具"]
    Cron["定时任务<br/>存档、独立观测、名单"]
    Queue["队列消费者<br/>提醒投递"]
  end
  Sources[("官方状态源<br/>AWS · Azure · GCP · Cloudflare<br/>阿里云 · 腾讯云 · AI 厂商")]
  GP[("Globalping 探针")]
  RIPE[("RIPEstat · RDAP")]
  D1[("D1<br/>历史、提醒、投票")]
  KV[("KV<br/>分享结果")]

  UI --> Pages
  UI --> API
  UI -. 直连 .-> Egress
  API --> Sources
  API --> GP
  API --> RIPE
  API --> KV
  Cron --> Sources
  Cron --> D1
  API --> D1
  Queue --> D1
```

- **静态资源**（`*.js`、`*.css`、`/media/`、`/data/`、`/i18n/`）由 Workers Static Assets 直接返回。
- **页面导航**经过 `worker/pages.mjs`：按路由写入 `<title>`、描述、canonical、Open Graph 和 hreflang，未知页面返回真正的 **404**，并设置安全响应头。
- **出口检测在浏览器内完成**，Worker 不会代为请求，否则观测位置就变了。

## 🚀 快速开始

> 需要 **Node.js 22** 或更高版本。

```sh
npm ci
npm run db:migrate:local   # 把 D1 迁移应用到本地存储
npm run dev                # http://localhost:8787
```

只静态托管 `public/` 时仍可使用出口检测，云状态则需要 Worker 端点。

## 🧑‍💻 开发

| 命令 | 作用 |
|---|---|
| `npm run lint` | 🔍 ESLint（只检查正确性，不强制格式） |
| `npm run check:assets` | 🧩 校验模块导入、Service Worker 预缓存清单和按内容哈希生成的缓存名、`modulepreload` 标签，以及每种语言的文案键是否与英文一致 |
| `npm run check:assets -- --fix` | ♻️ 改动 `public/` 后重新生成缓存名、`modulepreload` 标签和各页面的模块清单 |
| `npm test` | 🧪 `node:test` 单元测试（`test/unit/`） |
| `npm run test:e2e` | 🎭 Playwright 端到端测试，覆盖桌面和手机。会自动启动 `wrangler dev`；状态接口使用 `test/fixtures/` 中的生产快照，浏览器时钟固定在快照时间 |
| `npm run check` | ✅ lint、资源校验、单元测试，CI 和 `npm run deploy` 都会先执行 |

💡 用 `E2E_BASE_URL=https://isup.today npm run test:e2e` 可以对任意部署运行同一套端到端测试。

### 🚢 持续集成与部署

- **`ci.yml`**：每个拉取请求都运行 lint、资源校验、单元测试和端到端测试。
- **`deploy.yml`**：每次推送到 `main` 都先运行同样的检查，全部通过后，用 `package-lock.json` 锁定的 Wrangler 版本部署，再对线上做冒烟测试（关键页面 200、未知路径 404，新版本生效期间自动重试）。
  - 🔑 仓库机密：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_D1_ID`、`CLOUDFLARE_KV_ID`。
  - 🗄️ D1 迁移**不会**自动执行，因为部分迁移不是幂等的。需要时手动运行 Deploy 工作流并勾选 `apply_migrations`。
- **`monitor.yml`**：约每十分钟（每次运行结束后启动下一次）从 Cloudflare 之外检查线上站点，异常期间保持一个 `site-monitor` issue。设置仓库变量 `BACKUP_PAGE_ENABLED` 后，还会把备用状态页发布到 GitHub Pages，见[自托管文档](docs/self-hosting.md#outside-monitoring-and-the-backup-page)。

### 🧭 路由与永久链接

- 新增页面时，同时更新 `public/routes.js`（客户端）和 `worker/pages.mjs`（服务端与站点地图）。`test/unit/routing.test.mjs` 会检查站点地图中的每条路径都能解析。
- 事件永久链接为 `/incidents/<厂商>/<编号>`。编号含 `:`、`/` 等保留字符时（例如 AWS ARN）使用 `/incidents/<厂商>/~<base64url>`。链接中不会出现 `%3A`、`%2F`，因为边缘 URL 规范化曾把它们改写成重定向循环。旧的 `/incidents/<厂商>%3A<编号>` 链接会一次 301 到新格式。
- 页面默认英文。带 `?lang=<id>` 或 `Accept-Language` 偏好中文、西班牙语时返回对应语言（响应带 `Vary: Accept-Language`），每种语言都有标题、描述和 `hreflang`。Worker 按返回的语言写好页面外壳的文案（`data-copy*` 属性，与浏览器使用同一套字典），首屏和不运行 JavaScript 的读者无需等待翻译。提醒消息使用订阅者的界面语言发送。复数形式遵循 `Intl.PluralRules`（`key` 为 other 形式，旁边可有 `key_one`、`key_few` 等）。

### 📐 数据口径

- ⏳ **长期事件**：持续超过 14 天仍未结束的事件单独统计（`public/incident-tiers.js`），不抬高故障数，也不让地图亮起。
- 🛰️ **出口地址池**：按网段判断一致性（IPv4 /24、IPv6 /48，`public/egress-pools.js`）。同一地址池内轮换的 IP 算一个出口，IPv4 与 IPv6 各一个出口算双栈，同一地址族出现多个地址池才算不同出口。
- 🧮 **事件总数**包含厂商当前列出的事件和本站 30 天存档，页面会分别列出两部分。

## 📡 状态数据

- **来源**：AWS Health 当前事件、Azure Status RSS 与事后复盘、Google Cloud Service Health、Cloudflare Status API、阿里云 Health Status、腾讯云 Health Dashboard、OCI Status 事件历史、华为云服务健康看板，以及 DigitalOcean、Akamai（Linode）和 OVHcloud Public Cloud 的 Statuspage。这些来源中的数据中心代码（`SFO3`、`GRA`、`ES-MAD (Madrid)`）会先补全国家名，再归入区域。
- **新鲜度**：`*/2` 定时任务按"最久未刷新优先"轮转刷新各来源（每次最多 7 家，以符合定时任务的子请求和 CPU 限制），每家每 2–4 分钟刷新一次，最后一份成功结果存于 D1（`cloud_sources`，`worker/cloud-store.mjs`），请求用一次查询读取全部来源。页面可见时浏览器每分钟刷新。超过 10 分钟的快照标记为过期，超过 24 小时视为不可用。
- **地图**：只定位能识别区域的通报，其余留在全球事件中。各厂商的披露范围和延迟不同。
- **维护**：Cloudflare、DigitalOcean、Akamai Cloud (Linode) 与 OVHcloud 的 Statuspage 维护接口，以及阿里云国际站公告 RSS。阿里云只纳入有明确起止时间和时区的维护窗口。页面会列出未覆盖的厂商。可订阅 `/maintenance.ics`（可加 `?region=asia`）。
- **存档**：每 15 分钟归档一次公开事件。区域页对重叠故障只计一次，只有 30 天存档和事件时长足够时才估算可用率。
- **独立观测**（可选）：每两分钟探测固定的厂商端点，连续两轮超过 30% 异常且来自至少两个 ASN 才显示线索。未配置采集时该功能隐藏。
- **网络工具**：Ping、DNS、路由追踪、MTR、TCP、HTTP 由 Worker 转发给 Globalping，默认使用访客所在大洲的探针。Globalping 的结果是公开数据。RDAP 和 BGP 结果在边缘缓存（1 小时／10 分钟）。

## 🔌 开放 API

| 接口 | 返回 |
|---|---|
| `GET /api/status` | 十一家云厂商的官方状态与事件 |
| `GET /api/incidents?vendor=aws&vendor=gcp&region=asia` | 筛选后的事件和各来源状态，区域查询包含全球性事件。`region` 也可以是细分区域（`cn`、`eastasia`、`southasia`、`seasia`、`me`、`africa`） |
| `GET /api/ai-status` | 服务目录中所有 AI、开发者与基础设施服务的官方状态与组件 |
| `GET /api/maintenance` | 已公布的维护窗口 |
| `GET /api/region-history?region=asia` | 各厂商在该区域近 30 天的历史 |
| `GET /api/observe` | 独立观测线索 |
| `GET /api/ip-lists?ip=66.249.66.1` | Tor、Mullvad、Apple 私密转送、Googlebot、Bingbot、Spamhaus DROP 名单的匹配结果、新鲜度和命中网段；命中 Apple 私密转送时附带 Apple 公布的国家、地区和城市 |
| `GET /api/tools/geofeed?ip=104.22.0.1` | 网络运营商自行声明的位置（RFC 8805 geofeed），通过登记机构 RDAP 记录中的 RFC 9877 链接或 RFC 9092 备注找到 |
| `GET /api/vantage` | 实验：每个 Cloudflare 位置提示（location hint）一个 Durable Object，在每小时第 15、45 分钟探测与地区可达性矩阵相同的主机，并给出各自实际运行的数据中心 |
| `GET /api/health` | Worker 的 Globalping 额度快照、提醒链路状态，每个云厂商来源最近一次刷新的情况（失败时附错误原因），以及服务官方状态（`services`）和独立探测（`checks`）的新鲜程度（不发送任何内容，也不返回投递地址） |
| `GET /api/reliability` | 最近 30 天记录到的可靠性：官方通报到本站的延迟、数据新鲜度、探测故障与官方通报的对照；没有记录的项为 `null` |
| `GET /api/tools/rdap?target=example.com` · `GET /api/tools/bgp?target=AS13335` | 域名登记 · IP、前缀或 ASN 的路由 |
| `GET /feed.xml` | 全部事件的 RSS；关注页会生成按关注对象筛选的 `?w=…` 订阅地址 |
| `GET /badge/{type}/{id}.svg` | 状态徽章，例如 `/badge/v/aws.svg?style=flat` |

未知的 `/api/*` 路径返回 `404 {"error":"notFound"}`。

## 🛰️ 出口核验

- **检测所有服务**：浏览器逐一请求候选主机，把回显的 IP 按地址池汇总，并区分自动取得、手动核验和未回显。
- **运营商声明位置**（`worker/geofeed.mjs`）：IP 工具沿登记机构的 RDAP 记录（必要时向上查找覆盖网段）找到运营商的 geofeed，流式读取，并且只采信位于引用该 geofeed 的网段范围内的条目（RFC 9092 第 5 节）。结果会注明来源，或说明为何没有（未发布、未收录、无法访问）。
- **网络类型**（`public/network-profile.js`）：优先采用地址级证据（公开转送／VPN／Tor／爬虫名单、云厂商公开网段、反向解析），再结合网络级证据（知名 ASN、ASN 分类快照、PeeringDB）。每个结论都给出类别、运营方、可信度、实际影响和判定依据。例如：Apple 私密转送名单中的地址判定为 *隐私转送 · iCloud 私密转送*（高可信）；不在任何名单中的 Fastly 地址判定为 *CDN 边缘网络*（中等可信，通常说明经过转送或代理），而不是“托管网络”；反向解析为 `lightspeed…sbcglobal.net` 的 AT&T 地址判定为 *住宅宽带*。
- **IP 详情**：来自 RIPEstat（ASN、路由、登记、估计位置）和 Cloudflare 反向 DNS，网络类型参考公开云网段和 ASN 分类快照。本站 IP 数据库（`/api/ip`、`/api/prefix`、`/api/asn`，格式见 [`pipeline/src/format.rs`](pipeline/src/format.rs)）提供公开云网段（含 Region）、起源 AS、运营组织、RPKI 起源校验和带误差半径的融合位置（运营商 geofeed、DB-IP、IP2Location LITE、IPinfo Lite；位置层按 CC BY-SA 4.0 提供）。数据库每日由 IANA、RIR、云厂商、RIPE RIS/RouteViews、rpki-client、RIR whois 和 PeeringDB 数据构建，所查地址不记录、不缓存。`POST /api/ip/{ip}/verify` 用 Globalping 的 RTT 实测校验位置，这是唯一的例外：被测地址、所在网段和结果会保存 90 天，用于改进 IP 库，页面在按钮旁有说明；`POST /api/ip/{ip}/feedback` 报告纠错，`?at=YYYY-MM-DD` 查询保留的历史版本，`GET /api/ipdb/manifest` 列出来源、许可和对照 RIPE Atlas 探针的精度报告。ISP 分类只描述网络类别，不代表单个地址。
- **泄露检测**：
  - DNS 使用由 DNS Leak 权威服务器应答的一次性域名。
  - WebRTC 使用 Cloudflare STUN，与 ipify 的 HTTPS 基准对照。
  - VPN／代理名单（Tor、Mullvad、Apple 私密转送、Google 与 Bing 爬虫）由 Worker 约每 30 分钟刷新，来源失败时在 D1 中最多沿用 24 小时。泄露检测在浏览器内匹配你自己的地址；IP 工具只把你查询的那个地址发给 `/api/ip-lists`。
- **测速**：浏览器直连 Cloudflare。延迟取首字节时间，抖动取相邻样本差的平均值。上传时长从请求开始计到响应头到达；明显偏高的上传读数（通常是代理先行缓冲）会提示，并且不写入历史。
- **设备信息**：Canvas 与 WebGL 指纹在本地计算。TLS 与 HTTP 字段来自 Cloudflare 对当前请求的记录，不会保存。

## 🔔 提醒配置

提醒使用 `ALERT_QUEUE` 队列和 `OBSERVATIONS` D1 数据库。本地把机密写入未提交的 `.dev.vars`，生产环境使用 Worker 机密。

| 渠道 | 变量 | 说明 |
|---|---|---|
| 🔐 存储 | `ALERT_STORAGE_KEY` | 用 `openssl rand -hex 32` 生成。已有 `ALERT_WEBHOOK_KEY` 时沿用同一个值，避免已保存的地址无法解密 |
| 🪝 Webhook | `ALERT_WEBHOOK_ENABLED` | 支持 Slack、Discord、飞书、企业微信、钉钉（飞书和钉钉可填签名密钥），对方确认收到测试消息后启用 |
| ✉️ 邮件 | `ALERT_RESEND_TOKEN`、`ALERT_EMAIL_FROM` | 通过 [Resend](https://resend.com/docs/api-reference/emails/send-email) 发送；收件人需填写一次性验证码（15 分钟内有效） |
| ✈️ Telegram | `ALERT_TELEGRAM_TOKEN`、`ALERT_TELEGRAM_NAME`、`ALERT_TELEGRAM_SECRET` | 用 [`setWebhook`](https://core.telegram.org/bots/api#setwebhook) 把回调设为 `/api/alerts/telegram/update`，同一密钥作为 `secret_token`；绑定链接 15 分钟内有效 |
| 📲 浏览器推送 | `ALERT_PUSH_PUBLIC_KEY`、`ALERT_PUSH_PRIVATE_KEY`、`ALERT_PUSH_CONTACT` | VAPID（[RFC 8292](https://www.rfc-editor.org/rfc/rfc8292.html)）；iOS／iPadOS 需先把网站添加到主屏幕 |

在本地生成 VAPID 密钥对：

```sh
node -e 'const {generateKeyPairSync}=require("node:crypto"); const {x,y,d}=generateKeyPairSync("ec",{namedCurve:"P-256"}).privateKey.export({format:"jwk"}); console.log("ALERT_PUSH_PUBLIC_KEY="+Buffer.concat([Buffer.of(4),Buffer.from(x,"base64url"),Buffer.from(y,"base64url")]).toString("base64url")); console.log("ALERT_PUSH_PRIVATE_KEY="+d)'
```

🧪 **本地调试**：用 `--test-scheduled --var ALERT_EVENT_COLLECTION:true` 启动 Worker 可记录提醒事件；加上 `--var OBSERVE_ALLOW_ANONYMOUS:true` 可试跑一轮独立观测（在 Wrangler Local Explorer 中手动触发定时任务）。生产环境持续观测需要独立的 `OBSERVE_TOKEN`，每小时约 540 次 Globalping 测量。事件与投递记录保留 14 天。

## 🧩 其他绑定

- 🔗 **`SHARE_RESULTS`（KV）**：分享结果保留 30 天。IPv4 隐藏后两段，IPv6 隐藏后六组，常见的地址编码域名也会脱敏，HTTP 摘要省略路径和查询参数。
- 🔎 **`PORT_SCAN_TARGETS`**：端口扫描只接受这里列出的确切域名或公网 IP（本地为 `isup.today`）；每个来源 IP 每分钟一次，单次最多 20 个端口。
- 🗳️ **厂商投票**与 📮 **服务添加申请**保存在 D1。投票使用随机的 HttpOnly Cookie 编号，每个浏览器对每个候选厂商一票，可撤回。

## 🛡️ 隐私

- 🧭 出口检测、预期 IP 比对和手动回显都在浏览器内完成，除非你主动分享，结果只留在本机。
- ⭐ 关注列表、设置、出口历史和测速历史保存在浏览器中，只有启用提醒渠道时才同步到 D1，停用即删除。
- 📤 会发送给 isup.today 的内容：WHOIS、BGP 与 Globalping 的查询目标、DNS 泄露测试编号，以及你在 IP 工具中查询的地址。
- 🌐 第三方只在对应功能需要时收到请求：你检测的主机、Cloudflare（DNS、STUN、测速）、ipify、RIPE NCC、DNS Leak、ip-api.dev，以及 DNS 对比使用的公共 DoH 解析器。

## 🏠 本地网关出口探针

`python3 scripts/check-gateway-egress.py --rounds 2` 对主要服务分流中 12 个无法回显访客 IP 的域名发送真实的 IPv4 HTTPS 请求。它读取 RouterOS 连接跟踪，也可读取 Mihomo 连接表，判断每个请求走了哪个出口。

| 变量 | 用途 |
|---|---|
| `ISUP_ROUTEROS_URL`、`ISUP_ROUTEROS_AUTH`（`用户名:密码`） | RouterOS REST API |
| `ISUP_MIHOMO_URL`、`ISUP_MIHOMO_SECRET` | 可选的 Mihomo API |

可信私网接口只支持 HTTP 时加 `--allow-private-http`；需要在本机查看观测到的地址时加 `--include-public-ip`。默认输出脱敏并分组。

- `gateway-snat`：在当前网关观察到的公网源 NAT 地址。
- `remote-reflection`：对照站点自行回显的访客地址。
- `proxy-exit-unobserved`：请求经过代理，最终出口需要在该代理上观测。

## 📁 目录结构

```text
public/            单页应用：HTML、CSS、ES 模块、i18n/、data/、media/、sw.js
worker/            Cloudflare Worker：API、页面路由、定时任务、提醒队列
migrations/        D1 数据库迁移
pipeline/          IP 数据库构建程序（Rust）及其数据，由 .github/workflows/ipdb.yml 运行
docs/              自部署指南
scripts/           check-assets.mjs、monitor.mjs（站外检查与备用页）、check-gateway-egress.py
test/unit/         node:test 单元测试
test/e2e/          Playwright 端到端测试
test/fixtures/     端到端测试使用的生产接口快照
.github/workflows/ ci.yml、deploy.yml、monitor.yml、ipdb.yml、dco.yml
```

## 🙏 数据来源与致谢

[AWS Health](https://health.aws.amazon.com/health/status) · [Azure Status](https://azure.status.microsoft/) · [Google Cloud Service Health](https://status.cloud.google.com/) · [Cloudflare Status](https://www.cloudflarestatus.com/) · [RIPEstat](https://stat.ripe.net/) · [IANA RDAP](https://data.iana.org/rdap/) · [Globalping](https://globalping.io/) · [DNS Leak](https://dnsleak.dev/api) · [Cloudflare 测速](https://github.com/cloudflare/speedtest) · DROP 数据 © [The Spamhaus Project](https://www.spamhaus.org/drop/) · [Natural Earth](https://www.naturalearthdata.com/) · 随附数据的许可见 [`public/data/NOTICE.txt`](public/data/NOTICE.txt)

## 🤝 参与贡献与自部署

- 📝 [CONTRIBUTING.md](CONTRIBUTING.md)：数据、翻译和 bug 修复欢迎直接提 PR；UI 改动和新功能请先开 issue 讨论。提交需要 DCO 签名（`git commit -s`）。欢迎用中文提 issue。
- 🏗️ [docs/self-hosting.md](docs/self-hosting.md)：在自己的 Cloudflare 账户上部署一份（不含 IP 库）。
- 🔒 [SECURITY.md](SECURITY.md)：安全漏洞请私下报告。

## 📄 许可证

isup.today 采用 [GNU Affero 通用公共许可证 v3.0](LICENSE)（`AGPL-3.0-only`）。如果你以网络服务的形式运行修改后的版本，必须向其用户提供对应的源代码。随附数据沿用各自的许可，见 [`public/data/NOTICE.txt`](public/data/NOTICE.txt)。

<div align="center">

用 ☁️ 和 ☕ 制作 · [isup.today](https://isup.today/?lang=zh)

</div>
