# isup.today 全球 IP 与路由信息方案 v2（只用免费源，基于现有架构）

> v2 根据一份外部评审（9 条）重写。每条意见都对照仓库代码和数据源官方说明核实过，采纳情况见第 0 节。
> 本方案的所有容量数字都是**估算**，P0 阶段会用真实构建结果校准，并设了硬门禁（第 5.6 节）。

---

## 0. 变更摘要与评审采纳情况

| # | 评审意见 | 核实结论 | v2 的处理 |
|---|---|---|---|
| 1 | `registry.mjs` 的 RDAP 只支持域名，IP RDAP 在 `geofeed.mjs` | **属实**。另外发现：浏览器端 `public/app.js` 的 `registrationData()` 也在直接查 RIPEstat whois 和各 RIR 的 RDAP | 抽出 `worker/rdap-ip.mjs`，`geofeed.mjs` 和新的 `/api/ip` 共用；浏览器端注册查询改到服务端（第 2.2 节） |
| 2 | 首页出口检测也依赖前端静态数据 | **基本属实**：`app.js` 的 `cloudRanges()`、`loadAsnTypes()` 直接读 `/data/*.json`，首页 `inlineProfile()` 和 IP 工具页都在用。两处需要修正：`network-profile.js` 是纯函数分类器，不读静态文件；`check-assets.mjs` 没有点名这些文件，但会校验 `sw.js` 预缓存列表和内容哈希 | 新增 `/api/ip/bulk` 和前端批量合并器，分两步下线静态文件，同时改造 `check-assets.mjs`（第 2.3 节） |
| 3 | R2 对象数和 Class A 操作会打穿免费额度；冷查询要读 4 次；版本保留会超出 10GB | **数量级高估**：非空的 IPv6 /16 大约一百多个，不是数千个；按 v1 方案每次构建约 1,900 个对象，每月约 5.7 万次 PUT，只占 100 万免费额度的 6%。**但方向正确**：多对象带来冷读放大，切换版本也不原子，容量没有预算 | 改为**每个版本一个文件、内部分块、按 Range 读取**的格式，四个图层在同一区间索引里合一，并重新估算体积和操作次数（第 5 节） |
| 4 | 路由层拍平后父前缀会丢失 | **属实** | 路由层单独存放，保留嵌套关系：按先序排列，记录 parent 和 subtree_end（第 6 节） |
| 5 | Actions 内存和磁盘不够 | **方向属实，数字需修正**：GitHub 当前文档写的是公开仓库 4 vCPU / 16GB，私有仓库 2 vCPU / 8GB，磁盘都是 14GB | 改用 Rust 做流式聚合，DuckDB 做外部排序，按私有仓库 8GB 的规格设计（第 8 节） |
| 6 | Worker 128MB 内存，不能缓存解析后的 JS 对象 | **属实** | LRU 只缓存解压后的 `Uint8Array` 块，用 `DataView` 原地二分查找，只解码命中的那一条字典项（第 7 节） |
| 7 | geofeed 全量抓取和 Globalping 额度是瓶颈 | **属实**。Globalping 免费额度是匿名每小时 250 次、注册后每小时 500 次，每个探针算一次 | 信誉分持久化，新增和变更优先，存量每天滚动抽检；补上 SSRF 防护、按主机限并发和总时长预算（第 9 节） |
| 8 | 许可问题和“单票退化” | **部分有误**：IPinfo Lite 按 IPinfo 官方文档是 **CC BY-SA 4.0**，不是 CC BY（v1 的说法是对的）。GeoLite2 有“新版本发布后 30 天内销毁旧版本”的合同条款，确实不适合默认启用。ASdb 的使用条款查不到公开文本，按谨慎原则移除。单票退化问题**属实** | 默认去掉 GeoLite2 和 ASdb；IPinfo Lite 和 IP2Location LITE 只在“开放数据模式”下启用；地理裁决表按不依赖第二个城市库的思路重写（第 10、13 节） |
| 9 | anycast 一刀切、RTT 用法不严谨 | **部分有误**：CloudFront 不是 anycast（它靠 DNS 把用户调度到各边缘节点，边缘 IP 是单播），所以不能把云厂商的 `GLOBAL` 段一律当 anycast。另外 `min_RTT ≤ 8ms` 换算出的距离上界是 800km，定不了城市。区域 anycast 和 RTT 的“证伪/定位”区分**属实** | 区分全局 anycast 和区域 anycast；`GLOBAL` 段单独处理；把 RTT 证伪条件和正向定位条件分开写成公式（第 10.2 节） |

**语言选型**：离线流水线改用 **Rust + DuckDB**，Worker 继续用 JavaScript，理由见第 8.1 节。

**已定决策（2026-11-26）**：

| 决策 | 结论 | 对方案的影响 |
|---|---|---|
| 开放数据模式 | **启用** | IPinfo Lite 和 IP2Location LITE 进入融合；地理图层按 CC BY-SA 4.0 对外提供（第 10.3、13 节） |
| Workers 计划 | **免费计划** | 每次调用 10 ms CPU、全站每天 10 万次请求。块大小改为 32 KiB，批量接口上限改为 10 个（第 5.1、7.3、12 节） |
| 构建在哪里运行 | 仓库是**私有**的，GitHub 免费版每月只有 2,000 分钟，每日完整构建约需 9,000 分钟 | 改用自托管 runner，或者降低构建频率（第 8.6 节和 `docs/ipdb-infra-setup.md`） |

---

## 1. 目标与原则

- **覆盖范围**：全量 IPv4、IPv6（以区间存储，IPv6 粒度为 /64）和全部 ASN。
- **数据源**：只用免费公开的数据，许可证逐个核实（第 13 节）。
- **三个归属分开建模**：注册持有者、宣告者（Origin AS）、实际使用者。
- **每个结论都附带**：值、等级（城市、省、国家或无）、置信度、误差半径、来源和命中的规则编号。证据不足就降级输出。
- **架构增量最小**：现有 Worker、D1、KV、Cron 继续使用，新增 Actions 离线构建（Rust）和 R2 存储（每个版本一个文件）。

---

## 2. 现有代码的事实与改造边界

### 2.1 现状：IP 信息在哪里获取

| 调用方 | 当前的数据来源 |
|---|---|
| 首页出口检测 `app.js` 的 `inlineProfile()` | 浏览器直连 RIPEstat 的 `network-info`、`as-overview`、`maxmind-geo-lite`；读取 `/data/cloud-ip-ranges.json` 和 `/data/asn-types.json`；用 Cloudflare DoH 查反向 DNS；调用 `/api/tools/asn`（PeeringDB）和 `/api/ip-lists` |
| IP 工具页 `app.js` 的 `lookupIpOwnership()` | 上面这些，再加上浏览器直连 RIPEstat `whois` 和各 RIR 的 RDAP（`ipRdapAuthorities`），以及 `/api/tools/geofeed` |
| 网络分类 `network-profile.js` 的 `classifyNetwork()` | 纯函数，只接收传入的证据（`cloud` 名称、`asnClass`、`peeringdb`、`ptr` 等），不发任何请求 |
| `worker/registry.mjs` | `/api/tools/rdap` 只查域名，传入 IP 时返回 400 `registryUseNetworkTool`；`/api/tools/bgp` 走 RIPEstat |
| `worker/geofeed.mjs` | IP 的 RDAP bootstrap（`data.iana.org/rdap/ipv4.json`、`ipv6.json`）、`rdap-up` 父网段追溯、geofeed 抓取和范围校验 |

### 2.2 模块拆分（评审第 1 条）

新增 `worker/rdap-ip.mjs`，把 `geofeed.mjs` 中与 geofeed 无关的部分原样搬过去：

```js
export async function rdapBaseFor(ip, signal)           // IANA bootstrap，最长前缀匹配，只用 https
export async function fetchRdapNetwork(url, signal)     // 主机白名单：rdap.{arin,db.ripe,apnic,lacnic,afrinic}
export async function* walkUp(ip, signal, {maxHops=3})  // 依次产出当前对象和各级父对象（rdap-up / up）
export function recordRange(record)                     // 从现有代码搬过来
export function upLink(record)                          // 从现有代码搬过来
export function summarizeNetwork(record)               // 提取 handle、name、country、type、registrant、起止地址
```

- `geofeed.mjs` 改为 `import {walkUp, recordRange} from './rdap-ip.mjs'`，行为不变。现有 `test/unit/geofeed-lists.test.mjs` 必须全部通过，另外为 `rdap-ip.mjs` 补单元测试。
- `/api/ip` 的实时注册叠加层只在两种情况下调用 `walkUp()`：地址属于 ARIN 或 LACNIC（这两家没有离线批量库），或者用户请求了 `live=1`。结果用 Cache API 缓存 24 小时，**缓存键按网段而不是单个 IP**：IPv4 按 /24，IPv6 按 /48，避免逐个 IP 打到 RIR。
- `/api/tools/rdap` 保持“只查域名”不变。现在对 IP 返回 `registryUseNetworkTool`，前端据此引导到 IP 工具，这是有意的交互设计，不改。
- 浏览器端的 `registrationData()` 和 `ipRdapAuthorities` 在 P0 阶段改为调用 `/api/ip`，P2 结束时删除。

### 2.3 前端迁移（评审第 2 条）

**新接口**：`POST /api/ip/bulk`，请求体为 `{"ips":[…最多 10 个],"fields":["routing","registry","geo","network","lists"]}`。上限 10 个是为了守住免费计划每次调用 10 ms 的 CPU 预算。

- 用 POST 是为了不让 IP 出现在 URL 和访问日志里。响应头 `Cache-Control: no-store`，Worker 不记录 IP。
- 新增限流绑定 `IP_BULK`，每个客户端 IP 每分钟 30 次。

**首页 `inlineProfile()` 的改法**：

```
inlineProfile(ip) → profileBatcher.enqueue(ip)
  └ 攒批 30ms 或满 10 个就发一次 POST /api/ip/bulk
  └ 返回结果映射成 classifyNetwork() 的现有输入：
      cloud:[provider]  asnClass  peeringdb  asns  holders  lists  ptr（反向 DNS 仍在浏览器查）
      新增可选字段：cloudRegion、anycast、geo{level, cc, region, city, radius_km}
```

`network-profile.js` 的接口不变，只增加两个可选输入（`cloudRegion`、`anycast`），单元测试相应补充。

**IP 工具页**：`lookupIpOwnership()` 改为调用 `GET /api/ip/{ip}?live=1`。一次请求取代现在浏览器端的 RIPEstat whois、network-info、maxmind-geo-lite、RIR RDAP、`networkEvidence()` 和 `/api/tools/geofeed` 共 6 类请求。反向 DNS 继续在浏览器里查。

**回退策略**：

| 阶段 | 行为 |
|---|---|
| A（P0 到 P2） | `/api/ip*` 失败时退回旧路径（浏览器直连 RIPEstat 加静态 JSON）。这段时间静态文件保留，但不再更新 |
| B（P2 验收后） | 删除旧路径。接口失败时显示“暂不可用”，和现在离线时的行为一致 |

**阶段 B 静态文件下线清单**：

1. 删除 `public/data/cloud-ip-ranges.json` 和 `public/data/asn-types.json`，以及 `app.js` 里的 `cloudRanges()`、`loadAsnTypes()`。
2. 从 `public/sw.js` 的预缓存列表中移除这两个文件，然后运行 `npm run check:assets -- --fix` 重新生成 `shellCache` 哈希。
3. 更新 `public/data/NOTICE.txt`，把 ip-api.dev、云厂商段等署名移到 `/about` 页面的“数据来源”中，由 manifest 自动生成。
4. `apple-relay.json` 是中继列表的离线兜底，与本次迁移无关，保留。
5. `/api/ip*` 的响应**不进入** Service Worker 缓存。内容和访客自己的出口相关，不做离线保存。

**`scripts/check-assets.mjs` 新增两条检查**：

- 在 `public/*.js` 中扫描 `'/data/…'` 字面量，引用的文件不存在就报错（现在只检查预缓存列表里的文件是否存在）。
- `public/data/` 下的 `.json` 文件如果没有被任何模块或 `sw.js` 引用，就报错，防止遗留过期快照。

**测试**：

- `test/e2e/helpers.js` 增加对 `/api/ip` 和 `/api/ip/bulk` 的 mock，返回 `test/fixtures/ip-bulk.json`。
- `egress.spec.js` 和 `tools.spec.js` 改为断言新的数据流。
- 单元测试用 Rust 构建器生成的迷你库 `test/fixtures/ipdb-mini.bin`（第 7.5 节）。

**隐私说明**：IP 补全查询从“浏览器直连 RIPEstat”改为“经过 isup.today 的 Worker”。需要同步修改 `/about` 页面和 README 的隐私说明：出口检测本身仍然在浏览器里完成；补全查询经过 Worker，不记录、不缓存访客 IP。

---

## 3. 总体架构

```
┌──────────── 离线构建（GitHub Actions，Rust + DuckDB，每日） ────────────┐
│ rib-agg ×10（matrix，并行） 从 URL 流式解析 MRT → 每个收集器一份聚合     │
│                             Parquet（约 60MB），不落盘明细               │
│ rpki       rpki-client → VRP、ASPA 的 JSON                               │
│ registry   流式解析 IANA、delegated、RIPE/APNIC/AFRINIC 批量库 → Parquet │
│ geo-src    云厂商段、运营商 CSV、DB-IP Lite、PeeringDB、aspop、普查、     │
│            Atlas 真值 → Parquet                                          │
│ geofeed    增量抓取（R2 状态文件、条件请求、预算 40 分钟）                │
│ fuse-pack  DuckDB 外部排序 → Rust 扫描线融合 → 写 IPDB v2 单文件         │
│ verify     金标、真值精度、变化幅度、体积门禁                             │
│ upload     S3 兼容接口分片上传 → 最后写 manifest → D1 抽检队列            │
└──────────────────────────────┬──────────────────────────────────────────┘
                               ▼
   R2（私有）：ipdb/v/{ver}/ipdb.bin、ipdb/manifest.json、state/*
                               ▼
┌──────────── Worker（JavaScript，现有工程） ─────────────────────────────┐
│ worker/ipdb.mjs     Range 读取 → Cache API 块缓存 → isolate 内字节 LRU   │
│                     → DataView 二分查找                                  │
│ worker/rdap-ip.mjs  ARIN/LACNIC 实时 RDAP 叠加（按网段缓存）             │
│ worker/registry.mjs RIPEstat 实时路由叠加（现有）                        │
│ Cron */15（现有）   新增：从 geo_verify_queue 取任务 → Globalping →      │
│                     写回 geo_checks                                      │
│ D1                  ipdb_versions、ipdb_overrides、geo_checks、          │
│                     geo_verify_queue、geo_feedback                       │
└──────────────────────────────────────────────────────────────────────────┘
```

R2 存储桶**保持私有**。RIPE 数据库的使用条款不允许批量再分发 WHOIS 数据，所以对外只能按单次查询返回结果。

---

## 4. 数据源（v2）

### 4.1 注册、路由、RPKI、IXP

| 源 | 频率 | 备注 |
|---|---|---|
| IANA 地址空间、特殊用途和 ASN 注册表 | 每周 | 保留地址和 bogon 判定 |
| 五大 RIR 的 delegated-extended 文件 | 每天 | 全量骨架 |
| RIPE、APNIC、AFRINIC 批量库（inetnum、inet6num、organisation、aut-num） | 每天 | 只保留 /24 及更大的 IPv4 对象、/48 及更大的 IPv6 对象，更细的对象并入父对象，以控制体积和个人信息 |
| ARIN、LACNIC | 实时 | 通过 `rdap-ip.mjs` 查询，按网段缓存 |
| RouteViews、RIS 全表 RIB，10 个收集器 | 每天 | 用 bgpkit-parser 从 URL 流式解析 |
| rpki-client 输出的 VRP 和 ASPA | 每天 | 在 Actions 里运行，缓存目录用 `actions/cache` 保存 |
| AS 关系 | 每月 | 优先用 CAIDA serial-2，前提是 AUP 核实允许（第 13 节）。不允许时，用 RIB 路径做 valley-free 简化推断 |
| PeeringDB（net、ix、ixpfx、netixlan、fac、netfac） | 每天 | 免费 API key |
| IX-F 成员 JSON | 每周 | IXP 成员的一手数据 |

### 4.2 地理

| 源 | 角色 | 许可 |
|---|---|---|
| 云厂商官方段（AWS、GCP、Azure、Oracle、Cloudflare、Fastly、GitHub meta） | 声明，Region 级 | 官方公开文件 |
| 运营商 CSV（Apple Private Relay、Starlink、DigitalOcean、Linode 等） | 声明，城市级 | 运营商公开发布 |
| RFC 8805 geofeed（从批量库中发现） | 声明，带信誉分 | 运营商公开发布 |
| **DB-IP Lite City** | 城市库，唯一的第三方城市票 | CC BY 4.0 |
| **PeeringDB ixpfx 和 fac 坐标** | 基础设施：IXP 交换网段 → IX 所在城市 | PeeringDB 的使用条款 |
| **rDNS 规则**（主机名中的 IATA 机场码、城市码） | 基础设施，城市级；只启用经真值验证的后缀规则 | 自建规则 |
| **APNIC Labs aspop** | 国家级信号：AS 用户集中在哪个国家，也是判定接入网的信号 | APNIC Labs 公开数据，需核实引用要求 |
| 登记国家（delegated 和 inetnum 的 country 字段） | 国家级的弱信号 | — |
| 中国 netname 到省份的映射表 | 省级 | 自建规则 |
| RIPE Atlas 探针和 anchor | **只作真值**，用于校准 | Atlas 公开 API |
| RIPE IPmap | 实时查询，只用于基础设施 IP | RIPE NCC 服务 |
| Globalping | 证伪和定位测量 | 注册账号免费，每小时 500 次 |
| **IPinfo Lite**（国家、ASN） | 国家信号，第二个国家票 | CC BY-SA 4.0，需免费账号 token |
| **IP2Location LITE DB11**（城市、经纬度） | 第二个城市库 | CC BY-SA 4.0，需免费账号下载 token |

**开放数据模式已启用**：IPinfo Lite 和 IP2Location LITE 进入融合，地理图层因此按 CC BY-SA 4.0 对外提供。注册、路由和属性图层不含这两个来源，不受相同方式共享条款约束。

### 4.3 网络属性

| 属性 | 来源 |
|---|---|
| 网络类型 | 按优先级：云厂商段 > PeeringDB `info_type` > ip-api.dev ASN 数据集（CC BY 4.0，现有）> aspop（用户量大的 AS 判为接入网）> 现有的名称和 PTR 正则。**不使用 ASdb** |
| Anycast | Anycast Census（每日，v4 和 v6）及其站点估计，加上官方声明的 anycast 段 |
| 隐私与黑名单 | Tor、Mullvad、Apple、爬虫、DROP（现有，由 Worker Cron 维护）；有公开服务器 API 的 VPN 厂商；X4BNet（只作为机房信号） |

---

## 5. 存储格式 IPDB v2（评审第 3 条）

### 5.1 设计要点

- **每个版本一个文件**：`ipdb/v/{ver}/ipdb.bin`。对象数极少，切换版本靠最后写入 manifest，天然原子。
- **文件开头是索引区**：header、section 目录和所有块索引，不压缩，预计 200KB 以内。每个 isolate 只读一次。
- **数据区按块存放**：每块解压后 32 KiB，用 `deflate-raw` 压缩，Worker 端用原生的 `DecompressionStream` 解压。选 32 KiB 而不是 64 KiB，是为了让免费计划下一次冷查询的解压时间控制在几毫秒以内。
- **四个图层合一**：IV4 和 IV6 两个区间索引的每条记录同时携带注册、地理、属性和路由四个 ID，一次区间查找拿到全部图层的 ID。
- 所有整数都是**小端序**。

### 5.2 字节布局

**Header（64 B）**

| 偏移 | 类型 | 字段 |
|---|---|---|
| 0 | u8[8] | 魔数 `ISUPIPDB` |
| 8 | u16 | format = 2 |
| 10 | u16 | flags（bit0 表示开放数据模式） |
| 12 | u32 | section_count |
| 16 | u64 | index_region_len（从 0 开始到这个长度为索引区） |
| 24 | u64 | file_len |
| 32 | u8[16] | build_id（内容 SHA-256 的前 16 字节） |
| 48 | u32 | created_unix |
| 52 | u8[12] | 保留 |

**Section 目录项（每项 48 B）**

| 类型 | 字段 |
|---|---|
| u16 | section_id |
| u8 | codec（0 为原始，1 为 deflate-raw） |
| u8 | key_kind（0 无键，1 u32，2 u64，3 u128+len） |
| u32 | record_size（0 表示变长字典） |
| u64 | data_offset |
| u64 | data_len |
| u64 | record_count |
| u32 | block_count |
| u32 | records_per_block |
| u64 | block_index_offset（指向索引区内） |

**块索引项**

| section 类型 | 布局 |
|---|---|
| 定长记录，u32 键 | `first_key u32 · file_offset u64 · comp_len u32 · n u32` = 20 B |
| 定长记录，u64 键 | `first_key u64 · file_offset u64 · comp_len u32 · n u32` = 24 B |
| 定长记录，u128 键 | `key_hi u64 · key_lo u64 · len u8 · pad[3] · file_offset u64 · comp_len u32` = 32 B |
| 变长字典 | `file_offset u64 · comp_len u32 · raw_len u32` = 16 B |

**Section 列表**

| id | 名称 | 记录布局 | 说明 |
|---|---|---|---|
| 1 | IV4 | `start u32 · reg u32 · geo u32 · attr u32 · route u32`，共 20 B | 记录首尾相接覆盖整个 IPv4 空间，下一条的 start − 1 就是本条的 end。无数据的段用 ID 0 表示，`route` 为 `0xFFFFFFFF` 表示未路由 |
| 2 | IV6 | `start_hi u64 · reg u32 · geo u32 · attr u32 · route u32`，共 24 B | 粒度 /64，比 /64 更细的声明向上取整，在文档和 API 里写明 |
| 3 | R4 | 第 6 节 | 24 B |
| 4 | R6 | 第 6 节 | 36 B |
| 5 | ORIG | 变长：`n u8`，然后 n 组 `(asn u32, rov u8, vis u16)` | Origin 集合，去重存放 |
| 6 | UPS | 变长：`n u8`，然后 n 组 `(asn u32, share u16)` | 上游集合，最多 8 个 |
| 7 | DREG | 变长 JSON | 注册信息字典 |
| 8 | DGEO | 变长 JSON | 地理字典 |
| 9 | DATTR | 变长 JSON | 属性字典 |
| 10 | ASN | `asn u32 · dict_ref u32`（8 B），加一个变长 JSON 子区 | ASN 信息 |

**字典 ID 编码**：`id = (block_no << 16) | offset_in_block`。条目不跨块，每条格式为 `u16 len` 加 UTF-8 JSON。查到一个 ID 只需读一个块。

### 5.3 单版本体积估算

| Section | 记录数假设 | 原始大小 | 压缩后估计 |
|---|---|---|---|
| IV4 | 500 万到 800 万条区间（注册对象、DB-IP 和 geofeed 的边界合并后，再合并相邻且相同的区间） | 100–160 MB | 35–60 MB |
| IV6 | 100 万到 200 万 | 24–48 MB | 10–20 MB |
| R4 和 R6 | 约 110 万和 25 万个前缀 | 26 + 9 MB | 约 14 MB |
| ORIG 和 UPS | 去重后约 15 万和 20 万组 | 约 5 MB | 约 2 MB |
| DREG | 200 万到 300 万个对象 × 约 90 B | 180–270 MB | 45–70 MB |
| DGEO | 30 万到 50 万 × 约 70 B | 21–35 MB | 6–10 MB |
| DATTR 和 ASN | 约 12 万个 ASN | 约 25 MB | 约 8 MB |
| **合计** | | | **约 120–185 MB** |

**体积门禁**：单版本超过 300 MB 时构建失败。最主要的调节手段是提高 DREG 的最小对象粒度。

### 5.4 版本保留与 R2 额度

R2 免费额度：每月 10 GB 存储、100 万次 Class A（写入、列表）、1000 万次 Class B（读取）。

**保留策略**：最近 14 个每日版本，加 6 个每月 1 日的版本，共 20 个。按每版 185 MB 计，约 3.7 GB；加上 `state/` 约 0.3 GB，合计约 4 GB。

清理脚本按预算工作：总量超过 7 GB 时，从最老的每日版本开始删除。DeleteObject 在 R2 中不计费。

**Class A（写入）每月估算**：

| 操作 | 次数 |
|---|---|
| 每次构建：分片上传（1 次创建 + ⌈185/32⌉ = 6 个分片 + 1 次完成） | 8 |
| manifest 写入 | 1 |
| `state/` 下的文件（geofeed 状态、信誉、ETag 等，含分片上传） | 约 10 |
| 列出对象 | 1 |
| **每天合计** | **约 20 次，每月约 600 次，占额度 0.06%** |

**Class B（读取）每月估算**：读取只发生在本地机房 Cache API 未命中时。

- 一次冷查询的读取：IV 块、DREG 块、DGEO 块、DATTR 块、R 块、ORIG 块，**最多 6 次**。索引区按 isolate 读一次，忽略不计。
- 计算公式：每月读取次数 ≈ 30 × 每日查询量 L × 6 × 未命中率 m。
  - L = 10 万、m = 0.3：约 540 万次，在额度内。
  - L = 10 万、m = 0.1：约 180 万次。

**保护措施**：

- Worker 统计当月的 R2 读取次数，记在 D1 里，每小时写一次计数。超过 800 万次时，`/api/ip` 自动降级为只走实时叠加层，并发出告警。
- 后续优化（P4）：给 R2 存储桶绑定自定义域，启用 **Tiered Cache**，并用 WAF 规则要求 Worker 才持有的密钥请求头，防止公开下载。下层机房未命中时由上层机房回源，R2 读取次数可以再降一个数量级。

### 5.5 manifest

`ipdb/manifest.json` 最后写入：

```json
{"current":"2026-11-27T0217Z","format":2,
 "versions":{"2026-11-27T0217Z":{"key":"ipdb/v/2026-11-27T0217Z/ipdb.bin","size":182334112,"sha256":"…","index_region_len":187392,
   "sources":[{"name":"dbip-lite","version":"2026-11","license":"CC BY 4.0"}],
   "quality":{"cc_accuracy":0.981,"city_median_err_km":38,"atlas_n":11234}}}}
```

### 5.6 构建门禁

| 门禁 | 条件 |
|---|---|
| 体积 | 单版本不超过 300 MB；索引区不超过 1 MB |
| 金标 | 金标 IP 全部通过 |
| 变化幅度 | 与上一版相比，国家变化的地址占比不超过 2%，已路由前缀数下降不超过 3% |
| 精度 | Atlas 真值的国家准确率和城市中位误差不得退化超过阈值 |

---

## 6. 路由层：保留嵌套关系的结构（评审第 4 条）

### 6.1 记录布局

R4 和 R6 按 `(start 升序, len 升序)` 排列。这个顺序就是前缀树的**先序遍历**：父前缀一定排在子前缀前面，同一个子树在数组中是连续的。

**R4 记录（24 B）**

| 偏移 | 类型 | 字段 |
|---|---|---|
| 0 | u32 | start |
| 4 | u8 | len |
| 5 | u8 | flags |
| 6 | u16 | vis_permille（全表 peer 中能看到该前缀的千分比） |
| 8 | u32 | parent_idx（最近的覆盖前缀，`0xFFFFFFFF` 表示没有） |
| 12 | u32 | subtree_end（子树最后一条记录的下标） |
| 16 | u32 | orig_ref（指向 ORIG） |
| 20 | u32 | ups_ref（指向 UPS） |

**R6 记录（36 B）**：结构相同，只是 start 换成 `start_hi u64 · start_lo u64`。

**flags 位定义**

| 位 | 含义 |
|---|---|
| bit0 | MOAS（多个 Origin） |
| bit1 | 至少有一个 Origin 的 ROV 结果为 invalid |
| bit2 | 是另一个 Origin 宣告的前缀的 more-specific，即疑似子前缀劫持 |
| bit3 | 未分配地址或 bogon ASN 作为 Origin |
| bit4 | 观测到违反 ASPA 的路径 |
| bit5 | 可见度低于 30% |

### 6.2 查询方式

| 查询 | 实现 |
|---|---|
| IP 的最长前缀匹配 | IV4/IV6 记录的 `route` 字段在离线时就算好了，指向最具体的覆盖前缀，一次就能拿到 |
| 覆盖它的父前缀 | 沿 `parent_idx` 向上走，最多 32 或 128 步，实际通常 1 到 3 步 |
| `/api/prefix/{cidr}` 精确查询 | 按 `(start, len)` 二分查找。命中时返回 ROV、可见度、Origin 和上游；没有命中时，返回最长覆盖前缀，并标注 `exact:false` |
| 子前缀列表 | 在 `[idx+1, subtree_end]` 区间内扫描，取 `parent_idx == idx` 的记录作为直接子前缀，最多返回 256 个。子前缀总数直接用 `subtree_end − idx` 算出 |

被子前缀完全覆盖的父前缀仍然保留在 R 表里，IV 的拍平只影响“IP 到最具体前缀”这一个映射。

---

## 7. Worker 查询实现（评审第 6 条）

### 7.1 内存预算（isolate 总共 128 MB）

| 用途 | 上限 |
|---|---|
| 现有应用的基线 | 约 30 MB（以实测为准） |
| 索引区 `Uint8Array` | ≤ 1 MB，每个版本一份 |
| 块 LRU（只存解压后的 `Uint8Array`） | **≤ 16 MB**，即 512 个 32 KiB 块 |
| 单个请求的临时内存 | ≤ 2 MB（解压缓冲加 1 到 4 条 JSON） |

**禁止**缓存解析后的 JS 对象或数组。字典项只在命中时解码，用完即丢。

### 7.2 读取路径

```js
// worker/ipdb.mjs（示意）
const LRU = new ByteLRU(16 << 20);                       // Map<key, Uint8Array>，按 byteLength 计费

async function block(ver, sec, b, env, ctx) {
  const key = `${ver}/${sec.id}/${b.no}`;
  let u8 = LRU.get(key);
  if (u8) return u8;
  const cacheKey = new Request(`https://ipdb.cache/${key}`);
  let res = await caches.default.match(cacheKey);        // 机房内缓存，内容不可变，缓存 30 天
  if (!res) {
    const obj = await env.IPDB.get(sec.objectKey, {range: {offset: b.offset, length: b.compLen}});
    res = new Response(obj.body, {headers: {'Cache-Control': 'public, max-age=2592000, immutable'}});
    ctx.waitUntil(caches.default.put(cacheKey, res.clone()));
  }
  u8 = new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  LRU.set(key, u8);
  return u8;
}

// IV4 块内原地二分：找最后一条 start <= ip 的记录
function findIv4(u8, ip) {                               // ip 是 u32 数值
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let lo = 0, hi = u8.byteLength / 20 - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (dv.getUint32(mid * 20, true) <= ip) lo = mid; else hi = mid - 1;
  }
  const o = lo * 20;
  return {reg: dv.getUint32(o + 4, true), geo: dv.getUint32(o + 8, true),
          attr: dv.getUint32(o + 12, true), route: dv.getUint32(o + 16, true)};
}

// 字典：读一个块，只解码一条
function dictEntry(u8, id) {
  const off = id & 0xffff;
  const len = u8[off] | (u8[off + 1] << 8);
  return JSON.parse(new TextDecoder().decode(u8.subarray(off + 2, off + 2 + len)));
}
```

- 块索引也是索引区里的字节数组，同样用 `DataView` 做二分查找。
- IPv6 的 64 位键用 `getBigUint64` 比较，或者拆成两个 u32 比较。
- 版本切换：manifest 在 isolate 内缓存 5 分钟。发现新版本后，旧版本的块会被 LRU 自然淘汰。

### 7.3 CPU 预算

站点使用 **Workers 免费计划**，约束如下：每次调用 10 ms CPU（等待网络和 R2 的时间不计入）、每次调用最多 50 个外部子请求、全站每天 10 万次请求。

- 解压一个 32 KiB 的 `deflate-raw` 块约 0.2 到 0.5 ms。一次冷查询最多 6 块，约 1.5 到 3 ms；热查询不到 0.3 ms。
- `/api/ip/bulk` 最多 10 个 IP，先按块分组，同一块只解压一次。实现时在请求开始和每解压一块后计时，CPU 已用超过 7 ms 时，剩余 IP 返回 `{"deferred":true}`，前端稍后补发。
- 实时叠加层（RDAP、RIPEstat）只在单个 IP 查询的 `live=1` 时启用，批量接口不启用，以免超出子请求上限。
- 每天 10 万次请求的额度由全站共享，包括页面访问。`/api/ip` 的成功响应带 `Cache-Control: public, max-age=3600`，同一个 IP 的重复查询直接命中边缘缓存，不进 Worker；`/api/ip/bulk` 因为隐私原因不缓存。
- 如果日后经常触顶，再考虑升级到付费计划。届时把批量上限放宽到 20 个、块大小改为 64 KiB 即可，格式不需要改。

### 7.4 其他接口

`/api/prefix`、`/api/asn` 复用同一套读取函数。`/api/ip?live=1` 在离线结果之上并行叠加 `rdap-ip.mjs` 和 RIPEstat，两边不一致时都显示，并标注“最新观测”。

### 7.5 格式的一致性保证

- 格式规范单独写成 `docs/ipdb-format.md`。
- Rust 端提供 `ipdb pack --fixture`，生成一个约 50 KB 的 `test/fixtures/ipdb-mini.bin` 和对应的期望结果 `ipdb-mini.expect.json`，提交到仓库。
- JS 端的 `node --test` 读这个迷你库，逐条断言；Rust 端的 `cargo test` 也读同一份期望结果。两边各自实现，共用同一份测试向量。

---

## 8. 构建流水线（评审第 5 条）

### 8.1 语言选型

| 部分 | 选择 | 理由 |
|---|---|---|
| 离线流水线 | **Rust** | bgpkit-parser 是最成熟的 MRT 流式解析库，能直接从 URL 边下载边解压边解析；没有 GC，处理数亿条记录时内存可控；单个二进制部署方便 |
| 外部排序和关联 | **DuckDB**（CLI 或 Rust crate） | 自带磁盘溢出，设置 `memory_limit` 后，排序和 JOIN 不会撑爆内存，SQL 也便于审查 |
| Worker | **JavaScript**（维持现状） | 查询逻辑只有两三百行，`DataView` 足够快。改成 Rust→Wasm 会增加包体积和启动开销，Wasm 线性内存还要占用同一个 128 MB 上限，收益不大 |
| 备选 | Go | 可行，但 MRT 生态较弱（gobgp 的 mrt 包），大量小对象的 GC 开销更大。只有团队更熟悉 Go 时才考虑 |

仓库结构：`pipeline/`（Cargo workspace）包含 `ipdb-core`（格式、编解码、区间工具）和 `ipdb-cli`（子命令 `rib-agg`、`whois-extract`、`geofeed-crawl`、`fuse`、`pack`、`verify`）。

### 8.2 资源预算

按私有仓库规格设计：2 vCPU、8 GB 内存、14 GB 磁盘。仓库公开时可以用到 4 vCPU 和 16 GB，属于额外余量。

- 每个 job 开头先清理磁盘：删除 runner 预装的 .NET、Android SDK、GHC 等，可以腾出 20 GB 以上。
- 峰值约束：内存不超过 4 GB，磁盘不超过 12 GB，DuckDB 的 `memory_limit` 设为 `3GB`。

### 8.3 RIB 流式聚合（不落盘明细）

每个收集器一个 matrix job，并行运行。单个 job 读取的 RIB 有几千万条记录，只在内存中保留每个前缀的聚合结果：

```rust
struct Agg {
    seen:      BitVec,                        // 本收集器 peer 序号的位图，≤ 1024 位，128 B
    origins:   SmallVec<[(u32, u32); 2]>,     // (asn, 出现次数)
    upstreams: SmallVec<[(u32, u32); 4]>,     // 倒数第二跳，只保留前 8 个
}
HashMap<Prefix, Agg>                          // 约 130 万个前缀 × 约 250 B ≈ 330 MB
```

- **路径清洗**：去掉重复的 prepend；忽略 AS_SET；丢弃含环路或私有 ASN 的路径。
- **全表 peer 的判定**：扫描结束后，宣告前缀数达到该收集器最大值 90% 以上的 peer 算作全表 peer。可见度 = 位图与全表 peer 集合交集中的 1 的个数 ÷ 全表 peer 数。整个过程只需一遍扫描。
- **输出**：`agg-<collector>.parquet`，约 60 MB，字段为 `prefix, seen_full, total_full, origins, upstreams`。
- **合并**：在 `fuse` 阶段用 DuckDB 合并。可见度 = Σ seen_full ÷ Σ total_full；Origin 和上游的次数相加。

### 8.4 批量库和其他源

- RPSL 批量库从 gzip 流式解析，一次只解析一个对象，只输出需要的字段到 Parquet（单表约 200 MB）。
- DB-IP Lite 的 CSV.gz 流式转成 Parquet。
- 其他源体积都很小。

### 8.5 区间融合：外部排序加扫描线

1. **生成事件**：DuckDB 把所有区间类数据（注册对象、云段、运营商 CSV、geofeed、DB-IP、ixpfx、普查、覆盖层）展开成 `(family, addr, kind=open|close, layer, source, claim_ref)` 事件，`ORDER BY family, addr, kind, …`，结果写成 Parquet。DuckDB 会自动把排序溢出到磁盘。
2. **Rust 扫描线**：流式读取已排序的事件，按图层维护当前生效的声明：
   - 注册层：同一个源内部的区间是嵌套的，用栈维护；不同源之间按优先级取值。
   - 地理和属性层：按源保存当前生效的声明。
   - 路由层：一个游标在已排序的前缀表上前进，同时维护一个栈，得到最长匹配前缀的下标。

   每到一个边界点，就按第 10 节和第 11 节的规则裁决，得到 `(reg, geo, attr, route)` 四元组。
3. **字典驻留**：注册字典用 128 位指纹作哈希键，约 300 万项、约 100 MB；地理和属性字典更小。
4. **流式写出**：IV 记录按地址顺序直接写入临时文件，字典内容也流式写入临时文件。最后由 `pack` 组装成块、压缩、写索引区，输出单个文件。
5. **路由树**：约 135 万个前缀可以全部放进内存，排序后用一个栈求出 `parent_idx` 和 `subtree_end`，同时用 VRP 的前缀树计算 ROV，用 ASPA 校验路径。

### 8.6 工作流 `.github/workflows/ipdb.yml`

| Job | 依赖 | 预计耗时 | 内容 |
|---|---|---|---|
| `rib`（matrix ×10） | — | 10–25 min | 流式聚合，产物作为 artifact 上传 |
| `rpki` | — | 10–30 min | rpki-client，缓存目录用 `actions/cache` 保存 |
| `registry` | — | 10 min | IANA、delegated、批量库 |
| `geo-src` | — | 10 min | 云段、运营商 CSV、DB-IP、PeeringDB、aspop、普查、Atlas 真值 |
| `geofeed` | — | ≤ 40 min | 第 9 节 |
| `fuse-pack` | 以上全部 | 20 min | 事件排序、扫描线融合、打包 |
| `verify` | fuse-pack | 5 min | 门禁不通过就失败，不发布 |
| `publish` | verify | 5 min | 用 S3 兼容接口分片上传；写 manifest；写 D1 的 `ipdb_versions` 和 `geo_verify_queue`；按预算清理旧版本 |

- 每天 UTC 02:17 定时运行，也支持手动触发，整体约 1 到 1.5 小时。
- **运行位置**：仓库是私有的，GitHub 免费版每月只有 2,000 分钟。上表的完整构建每天约消耗 300 runner 分钟，每月约 9,000 分钟，超出额度。按以下顺序处理：
  1. **首选：自托管 runner。** 用 Oracle Cloud Always Free 的 Ampere A1 实例（最多 4 OCPU、24 GB 内存、200 GB 块存储），注册为本仓库的 self-hosted runner，标签为 `ipdb`。工作流用 `runs-on: [self-hosted, ipdb]`，不占 GitHub 分钟数，内存和磁盘也更宽裕。RIB 的 10 个收集器改为在一台机器上用 4 个并发进程处理。
  2. **备选：节约模式。** 如果没有可用的自托管机器，就仍然用 GitHub runner，但降低频率：每天跑一次轻量任务（云厂商段、delegated、公开 VRP JSON、CAIDA pfx2as、小列表），约 15 分钟；每周跑一次完整构建（RIB 只用 4 个收集器、批量库、geofeed、城市库），约 150 分钟。每月约 1,050 分钟，再加上现有 CI 的用量，可以控制在 2,000 分钟以内。代价是路由的可见度、上游和地理数据变成每周更新一次。
  3. 把仓库改成公开也能解决分钟数问题。但 `CODEX-HANDOFF.md` 里有私人网络环境的描述，公开前需要先清理，所以不作为默认方案。
- 工作流用一个 `IPDB_RUNNER` 仓库变量切换上面两种运行方式，代码只维护一份。
- 上传使用 rclone 或 `aws s3 cp`，以 32 MB 为一片，不用 `wrangler r2 object put` 上传大文件。
- 所有下载内容都按不可信数据处理，存放在独立目录。
- 需要的密钥：R2 的 S3 访问密钥对；带 D1 编辑权限的 Cloudflare API Token；可选的 PeeringDB API key。

---

## 9. Geofeed 抓取与信誉（评审第 7 条）

### 9.1 持久化状态

状态存放在 R2 的 `state/geofeeds.parquet`，每次构建先读后写：

| 字段 | 用途 |
|---|---|
| `url`、`host` | 地址和主机 |
| `etag`、`last_modified` | 条件请求 |
| `last_ok_at`、`last_try_at`、`consecutive_failures`、`next_attempt_at` | 重试和退避 |
| `sha256`、`entries`、`scope_violations` | 内容变化检测、条目数、越界条目数 |
| `rep_alpha`、`rep_beta`、`rep_updated_at`、`samples` | 信誉分 |
| `last_good_object` | 最近一次成功下载的压缩副本在 R2 中的位置，用于抓取失败时回退 |

### 9.2 抓取策略

| 项 | 设定 |
|---|---|
| 调度 | 只抓到期的 feed（`next_attempt_at <= now`）。成功的 feed 每天抓一次，并发送 `If-None-Match` 和 `If-Modified-Since` 条件请求，大部分应返回 304 |
| 失败退避 | 1 天 → 2 天 → 4 天 → … 最长 30 天。失败期间使用 `last_good_object`，超过 30 天没有成功就作废 |
| 并发 | 全局 32；**每个主机 2**（大量 feed 托管在同一个主机上，例如 GitHub raw） |
| 超时 | 建连 5 秒，单个 feed 总共 30 秒；整个阶段预算 40 分钟，没轮到的 feed 顺延到下一次构建，并继续使用旧副本 |
| 大小 | 响应体最多 24 MB，流式计数，超出就中止；最多 200 万行 |

### 9.3 SSRF 防护

Actions runner 运行在云主机上，可以访问 `169.254.169.254` 这类元数据地址，所以必须做 SSRF 防护：

- 只允许 `https://`，端口只能是 443，URL 中不能带用户名和密码。
- **自己做 DNS 解析**，解析结果中任意一个地址是私网、环回、链路本地、CGNAT、文档地址或组播地址，就拒绝。然后**直接连接这个已解析的 IP**，同时设置 SNI 和 Host 头，防止 DNS 重绑定。
- 重定向最多 3 次，**每一跳都重新做上面的全部校验**。
- 内容逐行按 RFC 8805 校验。超出“引用该 feed 的 inetnum 范围”的条目直接丢弃，并计入 `scope_violations`（沿用现有 `geofeed.mjs` 的规则）。

### 9.4 抽检队列

由构建生成，Worker Cron 消费。

**队列表** `geo_verify_queue(prefix, target_ip, claim_json, feed_url, priority, reason, enqueued_at)`。

**入队优先级和每天的上限**：

| 优先级 | 内容 | 每天上限 |
|---|---|---|
| P1 | 新出现的 feed，或内容哈希变化的 feed 中新增、变更的条目，每个 feed 最多 5 条 | 600 |
| P2 | geofeed 与 DB-IP、aspop 的**国家**冲突 | 400 |
| P3 | 样本数少于 5 的 feed | 200 |
| P4 | 已受信 feed 的随机滚动抽检，每天抽取存量的 0.5% | 200 |

**Globalping 额度分配**（注册账号每小时 500 次，每个探针算一次）：

- 后台抽检：每小时不超过 **240 次**，每次检查用 3 个探针，即每小时 80 次检查、每天约 1,900 次。
- 用户在页面上手动触发的 `verify`：每小时不超过 200 次，沿用现有的 `PROBE_CREATE` 限流。
- 留出约 60 次作为余量。
- 现有的 `*/15` Cron 每次从队列取 20 条任务，同时用 Globalping 的 `/v1/limits` 接口检查剩余额度，额度不足就跳过。

**选择测量目标**：

- IPv4 依次尝试 `.1` 和过去测通过的地址；IPv6 使用 TUM IPv6 Hitlist 中落在该前缀内的地址。
- 测不通的记为 `unmeasurable`，**不影响信誉**。

### 9.5 信誉分

- **模型**：Beta(α, β)，先验为 α₀ = 2、β₀ = 1。检查通过时 α+1，被证伪时 β+1，越界条目每抽中一次 β+1。
- **衰减**：每 90 天把 (α − α₀, β − β₀) 减半。
- **决策**（LB 为 Beta 分布的 10% 分位数）：

| 状态 | 条件 |
|---|---|
| `trusted` | LB ≥ 0.8，且样本数 ≥ 3 |
| `distrusted` | 均值 < 0.5，且样本数 ≥ 5 |
| `provisional` | 其余情况 |

---

## 10. 地理裁决 v2（评审第 8、9 条）

### 10.1 证据分级

| 类别 | 证据 |
|---|---|
| D 声明 | 云厂商 Region、运营商 CSV、geofeed（带信誉状态） |
| M 实测 | `geo_checks` 中的正向定位结果、证伪结果 |
| I 基础设施 | PeeringDB ixpfx → IX 所在城市；经过验证的 rDNS 规则；RIPE IPmap（只用于实时查询） |
| B 城市库 | DB-IP Lite 和 IP2Location LITE，共两张城市票 |
| C 国家信号 | geofeed 声明的国家、aspop 主导国家（某国用户占比 ≥ 90%）、DB-IP 的国家、IP2Location 的国家、IPinfo Lite 的国家、登记国家 |

### 10.2 RTT 的数学条件

**基本量**：光在光纤中约为 2/3 c，单程约 200 km/ms，所以往返时延 RTT 为 r 毫秒时，距离上界为 **d ≤ 100·r km**。

**测量协议**：

- 至少 3 个探针，每个探针至少发 3 个包，取每个探针的**最小 RTT**，记为 rₚ。
- Globalping 的探针位置只到城市级，记位置误差 εₚ = 50 km。

**(a) 证伪：判断声明的位置 X 不可能。** 只用上界，**不扣除接入延迟**，这样只会少判，不会误判：

> 当**至少 2 个**探针满足 dist(p, X) > 100·rₚ + εₚ 时，X 不可能成立。要求 2 个探针，是为了防止单个探针位置标错造成误判。

用途：证伪 geofeed（β+1）；否决 DB-IP 给出的城市；否决运营商 CSV 中的条目。

**(b) 正向定位到城市**：

> 当存在探针 p 满足 rₚ ≤ 1.5 ms 时，判定目标在 p 所在城市，误差半径 = 100·rₚ + εₚ ≤ 200 km。

- 评审建议的 `min_RTT ≤ 8 ms` 只能得出 800 km 以内的上界，**不足以定位到城市**，不采用。
- 住宅和移动网络的接入延迟通常有 2 到 20 ms，几乎不可能满足 1.5 ms 的条件。所以对这类地址**只做证伪，不做正向定位**；正向定位主要适用于机房和基础设施地址。

**(c) 在候选位置之间裁决**：

> 可行域 F = ∩ₚ Disk(p, 100·(rₚ − δ) + εₚ)，其中 δ 是对接入延迟的保守估计：δ = max(0, minₚ rₚ − 2·dist(p★, 最近的候选位置)/200)，p★ 是 RTT 最小的探针。

- 只在**已有的候选位置**（geofeed、DB-IP、rDNS 等给出的位置）里挑出落在 F 内的那个，不会凭空生成新位置。
- 如果 F 为空，说明数据有冲突（例如探针位置错误），本次结果作废。

**探针选择**：验证声明 X 时，选 1 个 100 km 以内的探针（如果有），再选 2 个距离 500 到 2000 km、方向不同的探针。近处的探针用于 (b)，远处的探针用于 (a)。

### 10.3 裁决表（命中即停）

| 规则 | 条件 | 输出 | 半径 / 置信度 |
|---|---|---|---|
| G0 | `ipdb_overrides` 中有人工修正 | 修正值 | 修正时给定 / 高 |
| G1a | 普查判定为 anycast，且所有站点在同一个国家（普查的站点估计或官方声明） | `level=country`，`cc` 保留，`anycast="regional"` | — / 高 |
| G1b | 普查判定为 anycast，站点分布在多个国家 | `level=none`，`anycast="global"`，`sites=n` | — / 高 |
| G2 | 云厂商段带明确 Region | 查 `cloud-regions.json` 得到城市 | 50 km / 高 |
| G2b | 云厂商段，但 Region 为 `GLOBAL` 或缺失 | **不自动当作 anycast**：记录 `cloud.region=null`，先走 G1 的普查判断，否则继续往下（CloudFront 的边缘 IP 通常能在 G5 由 rDNS 中的 IATA 码定位） | — |
| G3 | `geo_checks` 中有 30 天内满足 10.2(b) 的结果 | 实测城市 | 100·rₚ + 50 km / 高 |
| G4 | 运营商 CSV 或 geofeed 为 `trusted`，且没有被 10.2(a) 证伪 | 声明的城市 | 有邮编时 25 km，否则 50 km / 中高 |
| G4p | geofeed 为 `provisional` | 只有当 DB-IP 城市在 100 km 以内、或 rDNS 一致时才给城市，否则只给国家（且需与至少一个 C 类信号一致），同时加入抽检队列 | 50 km 或国家尺度 / 中 |
| G5 | IXP 交换网段命中 ixpfx，或命中精确率 ≥ 0.9 的 rDNS 规则 | 城市 | 50 km / 中高 |
| G6 | DB-IP 和 IP2Location 的城市相距 ≤ 50 km，两者的国家与多数 C 类信号一致，并且都没有被实测证伪 | 两点的中点 | max(两点距离, 该分桶误差的 80% 分位) / 中高 |
| G6s | 只有一个库给出城市，或者两个库的城市相距超过 50 km。这时按单库处理，必须同时满足：① 该库的国家与多数 C 类信号一致；② 校准后，该库在该国家 × 网络类型分桶的中位误差 ≤ 100 km；③ 没有被实测证伪。两个库都满足时，取校准误差更小的那个 | 该库的城市 | 该分桶误差的 80% 分位 / 中 |
| G6r | 满足 G6s 的条件 ①③ 但不满足 ②，或者两个库的城市不同但省份相同 | 省级（如果省级误差达标），否则降为国家级 | 省或国家尺度 / 中低 |
| G7 | 中国地址段，netname 能映射到省份，且不在骨干池排除表中（如 `CHINANET-BACKBONE`） | 省级加运营商；G4 到 G6 已给出同省城市的，保留城市 | 省尺度 / 中 |
| G8 | 国家加权投票：geofeed 国家 3 分，DB-IP、IP2Location、IPinfo Lite、aspop 主导国家各 2 分，登记国家 1 分（持有者在 3 个以上国家有分配时记 0 分）。胜者 ≥ 4 分且至少是第二名的 2 倍 | 国家 | 国家尺度 / 中 |
| G9 | 以上都不满足 | 登记国家，`conflict=true` | 国家尺度 / 低 |

**校准**：每次构建都用 Atlas 真值（以 anchor 为主）按“国家 × 网络类型”分桶，计算 DB-IP 的误差分布、rDNS 规则的精确率和 geofeed 的通过率，结果写进 manifest 的 `quality` 字段。G6 的 100 km 阈值和半径都取自这次校准结果，不写死。

**输出字段**：`level`、`cc`、`region`、`city`、`lat`、`lon`、`radius_km`、`confidence`、`rule`（例如 `"G4"`）、`sources[]`、`anycast`、`cloud{provider, region, service}`。

---

## 11. 网络属性裁决

1. **地址级列表**直接认定，并给出列表名或厂商名：DROP、Tor、Apple Relay、VPN 厂商、爬虫。沿用 `network-profile.js` 现有的优先级。
2. **云厂商段**判为 `cloud`，带 provider 和 region。
3. **基于 ASN 的类型**按 4.3 节的优先级取值，记录主要来源和次要来源，两者矛盾时降低置信度。
4. **Anycast** 按 G1 的结果输出 `anycast=regional|global`。
5. **住宅代理**固定输出 `"unknown"`。

---

## 12. 对外 API

| 接口 | 说明 |
|---|---|
| `GET /api/ip/{ip}?fields=&live=1` | 单个 IP，限流 `IP_LOOKUP`（每分钟 60 次） |
| `POST /api/ip/bulk` | 最多 10 个 IP，限流 `IP_BULK`（每分钟 30 次），响应 `no-store` |
| `GET /api/prefix/{cidr}` | 精确前缀、覆盖前缀和子前缀（最多 256 个，另给总数） |
| `GET /api/asn/{asn}` | 组织、类型、上下游、宣告数量、IXP 和机房 |
| `POST /api/ip/{ip}/verify` | 触发 10.2 节的测量，复用 `PROBE_CREATE` 限流 |
| `POST /api/ip/{ip}/feedback` | 位置纠错。按 /24 或 /48 哈希记录，同一前缀需 ≥ 3 个来源一致，并且不被实测否定，才进入构建 |
| `GET /api/ipdb/manifest` | 当前版本、数据来源和许可、质量指标 |

不提供整库下载，也不提供超过 10 个 IP 的批量查询。

`/api/ip` 和 `/api/ip/bulk` 的响应里，`geo` 对象附带 `"license":"CC BY-SA 4.0"` 和署名列表（IPinfo、IP2Location、DB-IP）。这一点与 RIPE 数据库使用条款的要求一致，也避免了被当作批量数据接口。

---

## 13. 合规与许可（已更正）

| 数据源 | 许可或条款 | 在本方案中的处理 |
|---|---|---|
| DB-IP Lite | CC BY 4.0，需要署名 | 使用；在显示位置的地方标注 DB-IP |
| IPinfo Lite | **CC BY-SA 4.0**（以 IPinfo 官方文档为准），需要署名并链接到 IPinfo | 已启用（开放数据模式） |
| IP2Location LITE | CC BY-SA 4.0，需要标注“本站使用了 IP2Location LITE 数据”并链接到 lite.ip2location.com | 已启用（开放数据模式） |
| 融合后的地理图层 | 因为包含上面两个来源，**整体按 CC BY-SA 4.0 提供** | 在 `/about` 页面和 API 响应中声明 |
| MaxMind GeoLite2 | EULA：需要账号；新版本发布后 30 天内必须销毁旧版本；限制再分发 | **默认不用**。现有前端通过 RIPEstat 的 `maxmind-geo-lite` 接口查询，在阶段 B 一并下线 |
| Stanford ASdb | 查不到公开的使用条款，属于学术项目 | **不用** |
| CAIDA（AS 关系、AS2Org） | CAIDA AUP | 接入前核实。不允许时，改用 RIB 自行推断 AS 关系 |
| APNIC Labs aspop | 公开数据 | 核实引用要求后使用 |
| RIPE、APNIC、AFRINIC 批量库 | 各自的使用条款 | 只提取需要的字段；R2 存储桶私有；只按单次查询返回结果 |
| ARIN、LACNIC | RDAP 使用条款 | 只做实时 RDAP 查询，遵守限速，并按网段缓存 |
| PeeringDB | PeeringDB 使用条款 | 使用 API key，每天同步一次 |
| ip-api.dev ASN 数据集 | CC BY 4.0（现有） | 使用 |
| Spamhaus DROP、Tor、Apple、云厂商段 | 各自的公开发布条款（现有） | 使用 |

`/about` 页面的署名列表由 manifest 中的 `sources` 字段自动生成。

---

## 14. 实施阶段

| 阶段 | 交付内容 | 验收标准 |
|---|---|---|
| **P0** | `rdap-ip.mjs` 拆分（行为不变）；`docs/ipdb-format.md`；Rust 的 `ipdb-core` 和 `pack`；JS 读取器和迷你库测试；注册骨架加云厂商段；`/api/ip` 和 `/api/ip/bulk`；前端批量合并器（保留回退路径）；R2 和 D1 迁移 `0010_ipdb.sql` | 现有测试全部通过；迷你库的期望结果在 JS 和 Rust 两端都通过；缓存命中时 `/api/ip` 的 P95 < 50 ms |
| **P1** | `rib-agg`、rpki、R4/R6、`/api/prefix`、`/api/asn` | 与 RIPEstat 抽样比对，Origin 一致率 > 99%；父前缀和子前缀查询正确 |
| **P2** | DB-IP、运营商 CSV、geofeed 抓取器和状态文件、ixpfx、rDNS 规则、aspop、Atlas 校准、G0–G9；**前端阶段 B**（下线静态文件、改造 `check-assets.mjs`） | 国家级准确率 ≥ 97%；质量报告写入 manifest |
| **P3** | 抽检队列、Cron 消费、信誉分、`verify` 和 `feedback` 接口、人工修正表 | 抽检结果能在下一次构建中生效；Globalping 用量不超过分配额度 |
| **P4** | `?at=` 历史查询；Tiered Cache 加 WAF 密钥头；`/about` 显示数据新鲜度；构建失败告警 | R2 的 Class B 用量下降；能回滚到任一保留版本 |

---

### 14.1 P0 实施记录（2026-11-27）

已完成：

| 项 | 实现 |
|---|---|
| RDAP 拆分 | `worker/rdap-ip.mjs`；`geofeed.mjs` 改为引用它，现有测试全部通过 |
| 格式 | `docs/ipdb-format.md`；Rust 写入器 `pipeline/src/format.rs`；JS 读取器 `worker/ipdb-format.mjs`。两端用同一个迷你库 `test/fixtures/ipdb-mini.*` 校验，另用真实数据随机抽 500 个地址比对，结果完全一致 |
| 数据 | IANA 特殊用途地址、五大 RIR delegated-extended、AWS、Google Cloud、Oracle、Cloudflare、Fastly 的官方网段（含 Region）。实测单版本 13 MB，构建 4 秒；IPv4 约 28 万个区间，IPv6 约 39 万个区间 |
| 接口 | `GET /api/ip/{ip}`（`?live=1` 叠加实时 RDAP，按 /24 或 /48 缓存）、`POST /api/ip/bulk`（最多 10 个） |
| 前端 | `networkEvidence()` 通过 `/api/ip/bulk` 攒批查询云网段（显示 Region），数据库不可用时退回 `/data/cloud-ip-ranges.json` |
| 构建 | `.github/workflows/ipdb.yml`：每天 UTC 02:17，在 GitHub runner 上运行，约 4 分钟；`IPDB_RUNNER=self-hosted` 时切换到自托管 runner |
| 检查 | `check-assets.mjs` 新增“引用的 `/data/*.json` 必须存在”；新增单元测试和 e2e 测试 |

与原计划的差异：

- Workers 无法测量单次请求的 CPU 时间（`Date.now()` 只在 I/O 时前进），所以批量接口改为按“本次请求最多新解压 12 个块”来控制预算，超出的 IP 返回 `deferred`，前端重试一次。
- Azure ServiceTags 的下载地址每周变化，需要解析下载页面，放到 P2 和其他地理来源一起做。
- D1 迁移 `0010_ipdb.sql` 推迟到 P3：P0 不需要这些表，版本信息由 manifest 记录。
- 浏览器端的 RIPEstat 查询（路由、whois、地理）暂时保留，等 P1、P2 补齐路由和地理图层后再迁移。

### 14.2 P1 实施记录（2026-11-27）

已完成：

| 项 | 实现 |
|---|---|
| 路由数据 | 每天解析 RIPE RIS rrc00 和 RouteViews route-views2 的全表 RIB（7500 万条路由、约 125 个 peer），用 bgpkit-parser 流式聚合；不落盘任何单条路由明细。约 115 万个 IPv4 和 27 万个 IPv6 前缀。在 4 核机器上解析约 50 秒，峰值内存约 2.7 GB |
| 可见度 | 全表 peer 指宣告前缀数达到最大 peer 90% 以上的 peer；只收录至少 2 个全表 peer 看到的前缀 |
| RPKI | 按 RFC 6811 用 rpki-client 公开的 VRP 计算每个（前缀，起源）的 ROV。实测约 74% 有效、0.2% 无效 |
| 嵌套结构 | R4/R6 段按先序排列，记录 parent 和 subtree_end；区间索引的 route 字段指向最具体的覆盖路由。跨块的同起点前缀也能精确查找（有专门的测试数据覆盖） |
| ASN | 约 12.4 万个 ASN，其中约 8.4 万个有名称。名称来自 RIPE、APNIC、AFRINIC 的 aut-num 和 organisation 对象以及 PeeringDB；类型来自 ip-api.dev 数据集；另有宣告前缀数和观测到的上游邻居 |
| 接口 | `/api/ip` 增加 `routing`（批量接口为精简版，不含上游和父前缀）；新增 `/api/prefix/{cidr}`、`/api/asn/{asn}` |
| 前端 | 起源 AS、运营组织、路由前缀优先使用数据库，并显示 RPKI 起源校验行；数据库没有结果时退回 RIPEstat |
| 体积 | 单版本约 39 MB，整体构建约 65 秒 |

注意事项：

- “上游”是从采集点视角看到的倒数第二跳，可能包含对等方而不只是付费上游。接口和文档都这样说明。
- 每次冷启动的批量查询，在免费计划的 CPU 预算内约能完成 4 个 IP，其余返回 `deferred`，由前端最多重试 3 次（此时块已在 isolate 中缓存）。
- ASPA 已读入（计数写在 manifest 中），路径校验留到后续阶段。

### 14.3 P2 实施记录（2026-11-27）

已完成：

| 项 | 实现 |
|---|---|
| 来源 | DB-IP Lite City（约 780 万行，CC BY 4.0）、IP2Location LITE DB11、IPinfo Lite（后两者需要 token，CC BY-SA 4.0）、运营商 geofeed（Starlink、DigitalOcean、Linode、Apple Private Relay）、RIR 登记国家。月度大文件用 Actions 缓存，按月更新 |
| 融合 | 每个来源单独占一个覆盖层，扒平后逐区间裁决：①Cloudflare 官方段标为 anycast；②运营商 geofeed 直接采用；③两库城市相距 ≤ 50 km 时取中点（db-agree）；④两库省份相同则给省级；⑤国家加权投票（每个库 2 分，登记国家 1 分，胜者至少 2 分且不少于第二名 2 倍），其他信号都一致时保留单库城市（db-single）；⑥退回登记国家并标记冲突。特殊用途地址不给位置 |
| 真值校验 | 每次构建都用约 1.5 万个 RIPE Atlas 在线探针的位置计算精度，写入 manifest；国家准确率低于 85% 时不发布。只用 DB-IP 时实测：国家 97.1%，城市中位误差 15.3 km，72% 在 100 km 以内 |
| 体积与资源 | 单版本约 77 MB（只有 DB-IP 时），构建约 90 秒，峰值内存约 3.6 GB。覆盖层的 claim 和事件压缩到 24 B 和 16 B |
| 前端 | 位置、云网段和 ASN 分类改为来自数据库，显示误差半径和来源；anycast 地址显示为“多地宣告”。静态文件 `cloud-ip-ranges.json` 和 `asn-types.json` 已下线，ASN 数据集移到 `pipeline/data/` |

与计划的差异：

- Anycast Census 的许可是 CC BY-NC-SA 4.0，非商业条款与地理层的 CC BY-SA 不兼容，因此不使用。anycast 目前只来自 Cloudflare 官方段，加上 P3 的实测证伪。
- 全量 WHOIS geofeed 发现、中国 netname 省级映射和云 Region 坐标表推迟：geofeed 发现依赖 P3 的抽检信誉机制；后两项需要人工维护的表。

### 14.4 P3 实施记录（2026-11-27）

| 项 | 实现 |
|---|---|
| 实测校验 | `POST /api/ip/{ip}/verify`：用 Globalping 探针 ping 目标（声称国家内 2 个探针、全球 3 个探针，各 3 个包，取最小 RTT），按 10.2 节判定：至少 2 个探针证伪才判为 `falsified`；RTT ≤ 1.5 ms 时 `located`；两个探针的距离超过两者 RTT 上界之和时 `anycast`；回复不足为 `unmeasurable`。结果写入 D1 `geo_checks`，限流复用 `PROBE_CREATE`，有 `GLOBALPING_TOKEN` 时使用注册额度 |
| 访客纠错 | `POST /api/ip/{ip}/feedback`：只存网段（/24、/48）和加盐哈希后的报告者标识，同一网段每个报告者一条；构建时只采用 180 天内 ≥ 3 个独立报告一致的结果 |
| 人工修正 | D1 `ipdb_overrides`，优先级最高 |
| 回流 | 构建前用 D1 REST API（`IPDB_CF_API_TOKEN`）导出：30 天内各网段的最新实测、纠错和人工修正，成为第五个地理覆盖层，按“人工修正 > 实测 > 纠错”的优先级应用于融合结果。表不存在或凭据缺失时构建照常进行 |
| 界面 | IP 工具页的位置行下有“实测校验位置”按钮和“位置不对？报告正确位置”表单 |

与计划的差异：后台抽检队列（每日滚动抽检和 geofeed 信誉分）没有实现，因为全量 WHOIS geofeed 发现还没做；现有的运营商 geofeed 直接来自运营商，不需要信誉分。

### 14.5 P4 实施记录（2026-11-27）

| 项 | 实现 |
|---|---|
| 历史查询 | `/api/ip`、`/api/prefix`、`/api/asn` 支持 `?at=YYYY-MM-DD` 或版本号，取当时或之前最新的已保留版本；isolate 内最多缓存 3 个版本的索引区 |
| 版本与许可 | `GET /api/ipdb/manifest`：当前版本、保留版本列表、各层规模、Atlas 精度报告、每个来源及其许可、位置层的 CC BY-SA 署名 |
| 监控 | `/api/health` 增加 `ipdb`：当前版本的构建时长，超过 48 小时标为 `stale`；关于页的健康卡片和新的“IP 数据库”卡片显示版本、规模、精度和来源许可 |
| 失败告警 | 定时构建失败时 GitHub 会通知仓库所有者；构建失败时线上继续使用上一版，健康检查会在 48 小时后显示 stale |

浏览器端的登记查询（第 2.2 节）已改为先调用 `/api/ip/{ip}?live=1`（服务端 RDAP，按 /24、/48 缓存，带 RIPEstat 兜底），浏览器直连 RIPEstat whois 只在接口不可用时运行。至此 IP 工具页的路由、运营组织、RPKI、位置和登记信息都由本站接口提供。

未做：R2 自定义域加 Tiered Cache（需要在 Cloudflare 后台配置域名和 WAF 规则）。目前 Cache API 已经足够，R2 读取远低于免费额度。

### 14.6 补完记录（2026-11-27）

此前推迟的各项均已完成：

| 项 | 实现 |
|---|---|
| WHOIS geofeed 全量发现 | `ipdb discover` 流式读取 RIPE、APNIC 的 inetnum 和 inet6num 全量库（约 710 万个对象，18 秒），提取 `geofeed:` 属性和 `Geofeed https://…` 备注：约 6,400 个 feed，3.2 万个合并后的作用范围 |
| 抓取 | `pipeline/geofeed-crawl.mjs`：增量抓取，每次构建 12 分钟预算，用 Actions 缓存保存副本和状态，条件请求，失败指数退避，最近成功副本保留 30 天。安全措施：只允许 https 443、连接时校验解析出的地址必须是公网（防 DNS 重绑定）、重定向逐跳复核且最多 3 次、单个 feed 不超过 24 MB 和 30 秒、单主机 2 个并发、全局 32 个并发 |
| 作用范围 | 条目只在引用该 feed 的 inetnum 范围内生效（RFC 9092 §5） |
| 信誉与抽检 | 未有足够实测的 feed 是“待定”：城市须与数据库一致才采用，否则只采用国家（`geofeed-country`），与所有信号都矛盾则忽略。构建为每个待定 feed 主机排一个可测样本（每天最多 60 个，30 天内测过的跳过）写入 D1 `geo_verify_queue`；Worker 每 15 分钟实测 4 个（每小时最多 80 次 Globalping 测试），结果连同 feed 写入 `geo_checks`；下次构建按 Beta(2,1) 先验计算信誉：10% 下界 ≥ 0.8 且样本 ≥ 3 为可信，均值 < 0.5 且样本 ≥ 5 为不可信并丢弃 |
| 中国省级 | APNIC 中国运营商 netname（CHINANET-GD、UNICOM-FJLY、CNC-FJFZ、CMNET-ningxia 等）按 ISO 3166-2:CN 映射为省份，约 1.4 万段；国家级结论在中国范围内升为省级（`cn-netname`） |
| 云 Region 坐标 | `pipeline/data/cloud-regions.json` 覆盖 AWS 36、Google Cloud 42、Azure 44、Oracle 37 个 Region；落在官方区域网段内的地址给出 Region 所在都市（`cloud-region`，半径 50 km）。Atlas 实测中位误差 1.6 km |
| Azure | 从微软下载页解析每周的 ServiceTags 地址，使用 `AzureCloud.<region>` 区域标签，约 2.1 万个网段 |
| ASN 名称 | 加入 RIPE NCC 的全量 ASN 名称表（`asn.txt`，覆盖所有 RIR），有名称的 ASN 从约 8.2 万增至约 12.3 万，AFRINIC 不再缺名 |
| R2 用量 | 每个响应带 `X-IPDB-Blocks: lru=…, cache=…, r2=…` 头；每个 isolate 每分钟最多向 D1 `ipdb_usage` 累加一次当日 R2 读取和缓存命中；`/api/health` 报告当月用量；月度超过 800 万次时只从缓存回答，返回 `ipdbBudget` |
| Tiered Cache | 代码已支持：设置 Worker 变量 `IPDB_ORIGIN`（R2 自定义域）和密钥 `IPDB_ORIGIN_KEY` 后，经由 Cloudflare 的分层缓存读取。需要的后台配置见 `docs/ipdb-infra-setup.md` 第 9 节 |

本地全量构建（只有 DB-IP 时）对照 Atlas：城市中位误差从 15.3 km 降到 13.8 km，`geofeed` 规则中位误差 3.7 km，`cloud-region` 1.6 km，国家准确率不变。

## 15. 已知限制

1. **住宅代理无法识别**，没有免费数据源能覆盖。
2. **城市级精度有限。** 两个免费城市库的数据来源有一定重叠，彼此一致不等于正确，所以仍然需要 Atlas 校准和实测证伪来把关。
3. **住宅和移动网络无法正向实测定位**，只能证伪。
4. **ARIN、LACNIC 只有实时 RDAP**，没有离线全量明细。
5. **路由数据每天更新一次。** 分钟级的劫持检测只能依赖 RIPEstat 实时查询。
6. **IPv6 粒度为 /64**，更细的 geofeed 声明会被向上取整。
7. **容量和 R2 用量都是估算值**，以 P0 的实测结果为准，超过门禁时构建会失败。
