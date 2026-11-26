# isup.today

中文云服务状态和网络诊断工具。首页与事件页读取 Cloudflare Worker 的 `/api/status`，出口检测由访客浏览器直接请求目标主机。

## 本地运行

需要 Node.js 22 或更高版本。

```sh
npm ci
npm run db:migrate:local
npm run dev
```

打开 http://localhost:8787/。Worker 从 `public/` 提供页面并聚合六家官方公开来源。仅静态托管 `public/` 时，页面可提供出口检测，云状态需要 Worker 端点。

[国家分流](http://localhost:8787/check/split/country) 和 [主要服务分流](http://localhost:8787/check/split/major) 分别列出 25 个国家和地区的代表站点及 21 个服务。检测由浏览器直接请求目标主机。回显不可读时可手动粘贴核验。[规则导出](http://localhost:8787/check/rules) 可分别加入服务目录和当前页面会话中已核验的分流主机。已核验的精确主机规则优先，策略名可按出口修改。

[服务出口总览](http://localhost:8787/check) 包含七项服务和 52 个检测候选主机。Bedrock 和 Vertex AI 的地区按目标端点归类。只有目标返回有效回显，页面才显示该请求的实际出口。Copilot 的官方状态引用 GitHub 状态页的 Copilot 组件。 [AWS 端点文档](https://docs.aws.amazon.com/general/latest/gr/bedrock.html) · [Google Cloud 地区文档](https://docs.cloud.google.com/gemini-enterprise-agent-platform/machine-learning/general/locations) · [GitHub 状态组件](https://www.githubstatus.com/api/v2/components.json)

[公开服务目录](http://localhost:8787/me/dir) 包含 Claude 与相关依赖的 210 项公开参考资料。可按域名、用途和类型筛选，输入 IPv4 或 IPv6 地址可找出覆盖该地址的目录网段。链接支持保留搜索词、类型和页码。从目录进入规则导出时预选 Claude。

[IP 归属查询示例](http://localhost:8787/tools/ip?target=104.21.55.177) 可用目标地址直接打开。结果包括路由、登记、估计地区、网络类型线索和 PTR，并可展开 RIPEstat 原始响应。当 WHOIS 缺少网段记录时，会按 RIPEstat 返回的登记机构尝试官方 RDAP。 [RIPEstat Whois](https://stat.ripe.net/docs/data-api/api-endpoints/whois) · [IANA RDAP](https://data.iana.org/rdap/)

全球 Ping、全球 DNS、路由追踪、MTR、全球路由追踪、单端口 TCP 和 HTTP 检测完成后，页面链接保留测量编号。在编号仍有效时，打开或刷新链接会通过 Worker 读取同一份结果。HTTP 检测逐步恢复已测的跳转链。 [Globalping 测量接口](https://github.com/jsdelivr/globalping/blob/master/public/v1/spec.yaml)

[端口扫描](http://localhost:8787/tools/scan?target=isup.today) 使用常用、Web、远程管理和数据库四组选项。批量检测仅接受 `PORT_SCAN_TARGETS` 中已获授权的确切域名或公网 IP，本地默认只授权 `isup.today`。每个来源 IP 每分钟可发起一次，单次最多 20 个端口。Worker 固定公网解析地址并尽量沿用同一 Globalping 探针。测量深链保留 24 小时，单独创建的脱敏分享摘要保留 30 天。 [Globalping 测量接口](https://github.com/jsdelivr/globalping/blob/master/public/v1/spec.yaml)

结果分享使用 `SHARE_RESULTS` KV 绑定。当前配置指向 Wrangler 的本地预览存储。配置生产环境时，需要绑定该环境自有的 KV 命名空间。

独立观测使用 `OBSERVATIONS` D1 绑定。本地先运行 `npx wrangler d1 migrations apply OBSERVATIONS --local`。如需单轮实测，可用 `--test-scheduled --var OBSERVE_ALLOW_ANONYMOUS:true` 启动本地 Worker，并通过 Wrangler Local Explorer 手动触发计划任务。正式持续运行使用独立的 `OBSERVE_TOKEN` 和自有 D1。六个端点完整覆盖需每小时 540 次 Globalping 探针测量，应确认所配令牌的额度。

本地可用 `--test-scheduled --var ALERT_EVENT_COLLECTION:true` 检查提醒事件记录。每个来源的第一份有效数据建立基线，后续记录新事件、状态变化、厂商明确确认的恢复及独立观测线索。过期来源和从列表消失的事件不会触发恢复记录。事件和投递记录保留 14 天。

提醒使用本地 `ALERT_QUEUE`。应用本地 D1 迁移后，在未提交的 `.dev.vars` 里将 `ALERT_STORAGE_KEY` 设为 `openssl rand -hex 32` 生成的值，再使用上面的事件记录开关启动 Worker。已有 `ALERT_WEBHOOK_KEY` 可沿用同一个值，避免已有收件地址无法解密。启用提醒后，关注列表和提醒条件同步到 D1，静默期间的提醒在结束后发出。停用会移除该渠道的保存设置和待发送提醒。

- Webhook 支持 Slack、Discord、飞书、企业微信和钉钉，飞书和钉钉可填写签名密钥。对应聊天平台确认收到测试消息后启用。可设置 `ALERT_WEBHOOK_ENABLED=false` 关闭该渠道。
- 邮件使用 `ALERT_RESEND_TOKEN` 和已在 Resend 验证的 `ALERT_EMAIL_FROM`。收件人必须在关注页提交验证邮件中的一次性验证码，15 分钟内有效。 [Resend 邮件接口](https://resend.com/docs/api-reference/emails/send-email)
- Telegram 使用 `ALERT_TELEGRAM_TOKEN`、不含 `@` 的 `ALERT_TELEGRAM_NAME` 和 `ALERT_TELEGRAM_SECRET`。连接真实机器人时，使用 Telegram 的 `setWebhook` 将 HTTPS 回调设为 `/api/alerts/telegram/update`，并把同一个密钥作为 `secret_token`。关注页生成有效期 15 分钟的绑定链接，只有私聊中启动机器人才能完成绑定。 [Telegram Bot API](https://core.telegram.org/bots/api#setwebhook)
- 浏览器推送使用 `ALERT_PUSH_PUBLIC_KEY`、`ALERT_PUSH_PRIVATE_KEY` 和 `ALERT_PUSH_CONTACT`。公钥为 Base64URL 编码的未压缩 P-256 公钥，私钥为 Base64URL 编码的 32 字节标量，联系地址使用 `mailto:` 或 HTTPS。浏览器授权后，队列会通过相应浏览器的推送服务投递加密通知。iOS 和 iPadOS 需从主屏幕打开已添加的网站。 [Web Push 加密规范](https://www.rfc-editor.org/rfc/rfc8291.html) · [VAPID 规范](https://www.rfc-editor.org/rfc/rfc8292.html) · [Apple Web Push 文档](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)

本地可用 Node.js 生成 VAPID 密钥对。请将输出保存到未提交的 `.dev.vars`。

```sh
node -e 'const {generateKeyPairSync}=require("node:crypto"); const {x,y,d}=generateKeyPairSync("ec",{namedCurve:"P-256"}).privateKey.export({format:"jwk"}); console.log("ALERT_PUSH_PUBLIC_KEY="+Buffer.concat([Buffer.of(4),Buffer.from(x,"base64url"),Buffer.from(y,"base64url")]).toString("base64url")); console.log("ALERT_PUSH_PRIVATE_KEY="+d)'
```

服务添加申请使用同一个本地 D1。应用迁移后，服务检测菜单、总览和页脚的表单会将服务名称、官网、说明及可选联系邮箱存入 `service_suggestions`。

## 开发流程

| 命令 | 作用 |
|---|---|
| `npm run lint` | ESLint（正确性规则，不强制格式） |
| `npm run check:assets` | 校验模块导入、Service Worker 预缓存清单与按内容哈希生成的缓存名、`modulepreload` 列表、中英文案键一致 |
| `npm run check:assets -- --fix` | 改动 `public/` 后重新生成缓存名与 `modulepreload` 列表 |
| `npm test` | `node:test` 单元测试（`test/unit/`） |
| `npm run test:e2e` | Playwright 端到端测试，自动启动 `wrangler dev`；状态接口使用 `test/fixtures/` 中的生产快照，浏览器时钟固定在快照时间 |
| `npm run check` | lint + 资源校验 + 单元测试，CI 与 `npm run deploy` 都会先执行 |

设 `E2E_BASE_URL=https://isup.today npm run test:e2e` 可对预览或线上部署跑同一套端到端测试。

### 持续集成与部署

- `.github/workflows/ci.yml`：拉取请求时运行 lint、资源校验、单元测试和端到端测试。
- `.github/workflows/deploy.yml`：推送到 `main` 时先复用上述全部检查，通过后用锁定版本的 Wrangler 部署到 Cloudflare Workers，并对线上做冒烟测试（关键页面 200、未知路径 404）。需要仓库机密 `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_D1_ID`、`CLOUDFLARE_KV_ID`。
- D1 迁移不会自动执行（部分迁移不是幂等的）。需要时手动运行 Deploy 工作流并勾选 `apply_migrations`。

### 路由

页面导航先经过 Worker（`worker/pages.mjs`），静态资源（`*.js`、`*.css`、`/media/`、`/data/`、`/i18n/`）直接由 Static Assets 返回。已知路由返回带专属 `<title>`、描述、canonical、Open Graph 与 hreflang 的页面；未知路由返回 404 和站内的未找到视图；未知 `/api/*` 返回 JSON 404。`robots.txt` 与 `sitemap.xml` 由 Worker 生成。新增页面路由时，同时更新 `public/routes.js`（客户端）和 `worker/pages.mjs`（服务端与站点地图），`test/unit/routing.test.mjs` 会检查站点地图中的每条路径都能解析。

事件永久链接为 `/incidents/<厂商>/<编号>`；编号含冒号、斜杠等字符时使用 `/incidents/<厂商>/~<base64url>`，避免边缘 URL 规范化把 `%3A`、`%2F` 改写造成重定向循环。旧的 `/incidents/<厂商>%3A<编号>` 链接会 301 到新格式。

### 数据口径

- 仍未结束且已持续超过 14 天的事件计为“长期事件”（`public/incident-tiers.js`），不计入首页“起故障正在通报”和地图高亮，单独显示。
- 出口一致性按地址池判断（IPv4 /24、IPv6 /48，`public/egress-pools.js`）：同一地址池内轮换的多个 IP 视为同一出口，IPv4 与 IPv6 各一个出口视为双栈，同一地址族出现多个地址池才判定为不同出口。
- 事件页总数包含厂商当前列出的事件与本站 30 天存档，页头会分别列出两部分。

## 状态数据

- AWS Health 当前事件、Azure Status RSS 和公开复盘、Google Cloud Service Health 事件、Cloudflare Status API、阿里云 Health Status 和腾讯云 Health Dashboard。
- 浏览器在页面可见时每分钟刷新。同一缓存位置每家来源的两分钟内结果可复用，刷新失败时最多保留 24 小时的最后一份成功数据并标记为过期。
- 首次联网打开后，支持 Service Worker 的浏览器会缓存站点页面和六家云厂商最近一次公开状态。离线重载时显示缓存时间，地图移除实时故障高亮，检测按钮停用。当前页面已读到的 AI 状态、维护和独立观测也会立即标为过期。重新联网时自动刷新当前页面的来源。可从设置或浏览器菜单安装应用。
- 地图只定位有可识别区域的公开通报。未定位通报保留在全球事件中。公开来源的披露范围和延迟因厂商而异。
- 维护日历合并 Cloudflare 的计划维护 API 和阿里云的国际站服务公告 RSS。阿里云只纳入有明确起止时间和时区的维护窗口，执行状态由公告范围单独标明。 [Cloudflare 维护窗口](https://www.cloudflarestatus.com/api/v2/scheduled-maintenances/upcoming.json) · [阿里云公告](https://www.alibabacloud.com/notice/intl/list?_p_lc=1)
- 维护日历右上角可复制订阅链接或下载当前日历快照。公开订阅地址为 `/maintenance.ics`，可加 `?region=asia` 等区域参数，返回未来七天内的公开维护窗口。订阅的刷新频率和提醒方式由日历应用决定。
- `GET /api/incidents?vendor=aws&vendor=gcp&region=asia` 返回筛选后的事件与相应厂商的来源状态。区域匹配沿用事件页规则，有全球影响的通报也会纳入区域查询。
- `GET /api/health` 返回 Globalping 观察到的 Worker 出口额度快照，以及提醒配置、采集和近期投递状态。该接口不发起测量、不发送测试提醒，也不返回投递地址。 [Globalping 接口](https://github.com/jsdelivr/globalping/blob/master/public/v1/spec.yaml)
- 每 15 分钟归档六家厂商的公开事件。区域详情对重叠故障只扣除一次，并在 30 天档案覆盖和事件时长足够时才显示估算可用率。平均恢复时长使用有完整开始和恢复时间的已结束事件。
- 首页候选厂商投票由 D1 汇总。每个浏览器对同一候选厂商有一票，可撤回。首次投票时生成随机编号，保存为仅发送给投票接口的 HttpOnly Cookie。数据库保存编号和候选厂商编号。
- 独立观测每两分钟检查六个固定厂商公开端点。每轮需有三个可判定结果，超过 30% 异常且至少来自两个不同 ASN，连续两轮才会公开显示线索。官方通报匹配另列。
- 「关注与提醒」可生成按关注对象筛选的 RSS 地址和状态徽章。关注列表与提醒偏好保存在当前浏览器。关注对象较多时会生成多条订阅地址。服务的 RSS 采用对应厂商的官方事件来源。徽章编辑器链接可保留对象和样式，例如 `/watch?tab=badge&target=region%3Aasia&style=dot`。 [RSS 2.0 规范](https://www.rssboard.org/rss-specification)
- 分享出口报告或网络工具结果时，链接持有人可在 30 天内查看预览中的摘要。默认隐藏 IPv4 后两段和 IPv6 后六组。常见的地址编码域名也会脱敏。HTTP 摘要省略请求路径和查询参数。
- 公网 Ping、全球 DNS、路由追踪、MTR、单端口 TCP 和 HTTP 测量由 Worker 转发给 Globalping。探测受站点与来源额度限制，结果包含探针位置。Globalping 的测量结果为公开数据。
- 出口检测、预期 IPv4/IPv6 比对和手动回显在浏览器执行。公开目录包含域名、匹配类型、网段和原始资料。

## 出口核验

「检测所有服务」会检查 Claude、ChatGPT、OpenAI API 和 Google Antigravity 的 45 个候选主机，按回显 IP 汇总，区分自动取得、手动核验与未回显。IP 详情支持按需查询 RIPEstat 的 ASN、路由、登记与估计位置，以及 Cloudflare 的反向 DNS。网络类型结合公开云网段与 ASN 分类快照。ISP 分类只能说明网络类别，无法确认单个地址的家宽或移动接入方式。[数据来源](public/data/NOTICE.txt)

出口汇总会按不同 IP 自动向 RIPEstat 获取路由、ASN 运营组织和 GeoLite 估计地区。DNS 自查由访客浏览器请求一次性探针，通过 DNS Leak 的权威端读取解析器记录。WebRTC 使用 Cloudflare STUN，和同协议的 ipify HTTPS 基准对照。安全线索在浏览器内匹配 Tor 出口、Mullvad 活跃服务器地址、Apple 私密转送前缀及 Google、Bing 的官方爬虫网段。记录区分命中、可用名单未命中和缺少数据。 [Google 官方说明](https://developers.google.com/crawling/docs/crawlers-fetchers/verify-google-requests) · [Bing 官方说明](https://www.bing.com/webmasters/help/Verify-Bingbot-2195837f)

单项检测的使用环境评估并列显示核心主机回显和厂商官方状态。连接质量随所选出口切换。浏览器计时可读时，TTFB 使用请求起点到首字节的时间，复用连接标注复用。回显中的 TLS 版本、密钥交换和 HTTP 协议单独显示。DNS 和 WebRTC 可在评估区直接重新检测。 [W3C Resource Timing](https://www.w3.org/TR/resource-timing/)

公开名单由 Worker 约每 30 分钟刷新，并在 D1 保留每个来源最近一次成功的数据。来源暂时失败时最多沿用 24 小时并标记为旧数据。Apple 的随站快照仅在实时来源及近期缓存均不可用时作为后备。网页下载名单并在浏览器内匹配。直接调用 `GET /api/ip-lists?ip=66.249.66.1` 可获得每个来源的状态、检查时间和命中范围。查询 IP 不会发给名单提供方。 [Apple 私密转送名单说明](https://developer.apple.com/icloud/prepare-your-network-for-icloud-private-relay/)

[设备信息](http://localhost:8787/me/device) 在浏览器内计算 Canvas 和 WebGL 指纹。连接卡片只显示 Cloudflare 为当前 HTTPS 请求提供的字段，应用不保存回显。JA3 和 JA4 是否显示取决于该站点的 Bot Management 数据。HTTP 协议字段来自实际协商结果。 [Worker 请求对象](https://developers.cloudflare.com/workers/runtime-apis/request/) · [Bot Management 字段](https://developers.cloudflare.com/bots/reference/bot-management-variables/)

[测速](http://localhost:8787/me/speed) 由浏览器直连 Cloudflare。延迟按 HTTP 首字节测量，抖动按相邻测量差的平均值计算。下载样本只在完整收到请求字节后入图，上传需服务端确认字节数。读数取决于当前浏览器至测速节点的路径。历史仅保存在当前浏览器，可清除。 [Cloudflare 测速接口](https://github.com/cloudflare/speedtest/blob/main/README.md)

### 本地网关出口探针

`python3 scripts/check-gateway-egress.py --rounds 2` 对主要服务分流中尚不能读取访客 IP 的 12 个域名发送真实 IPv4 HTTPS 请求。它读取 RouterOS 连接跟踪，并可用 Mihomo 连接表识别经代理的请求。管理接口配置使用环境变量 `ISUP_ROUTEROS_URL`、`ISUP_ROUTEROS_AUTH`（用户名和密码以冒号分隔），以及可选的 `ISUP_MIHOMO_URL`、`ISUP_MIHOMO_SECRET`。现有可信私网接口仅支持 HTTP 时，可使用 `--allow-private-http`。探针在本机运行，默认输出脱敏分组。需要在本机查看观测 IP 时可加 `--include-public-ip`。

`gateway-snat` 表示在当前网关观察到同一 TCP 连接的公网源 NAT 地址。该地址的观测范围截至此网关。`remote-reflection` 表示对照站点自行返回的访客地址。`proxy-exit-unobserved` 表示本地管理接口只能关联到代理连接，远端出站地址需要在该代理的最终出口观测。[RouterOS 连接跟踪](https://manual.mikrotik.com/docs/firewall-and-quality-of-service/connection-tracking/) · [RouterOS REST API](https://manual.mikrotik.com/docs/developer-guides/rest-api/)
