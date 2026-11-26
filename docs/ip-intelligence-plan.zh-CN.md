# isup.today 全球 IP 与路由信息方案（只用免费源，基于现有架构）

## 0. 目标与原则

- **覆盖范围**：全量 IPv4 和 IPv6（按区间存储），以及全部 ASN。
- **数据源**：只用免费公开的数据，不引入任何商业库。部分数据集还要满足许可要求：CC BY-SA 等相同方式共享协议的数据不进入对外发布的结果；有使用条款的数据，接入前逐项核实（见第 8 节）。
- **三个归属分开建模**：注册持有者（RIR 登记）、宣告者（Origin AS）、实际使用者（云租户或 geofeed 声明方）。
- **每个结论都附带**：值、置信度、来源、观测时间，地理位置另带误差半径。证据不足就降级输出（城市降到省，省降到国家），不硬给答案。
- **架构增量最小**：现有 Worker、D1、KV、Cron 不动，新增 **GitHub Actions 离线构建**和 **R2 分片存储**。

---

## 1. 总体架构

```
┌──────────────── 离线构建层（新增，GitHub Actions 每日） ────────────────┐
│ fetch:  IANA / RIR / WHOIS dump / RIB(MRT) / rpki-client / CAIDA /       │
│         PeeringDB / 云厂商官方段 / geofeed / DB-IP Lite / 普查 / VPN 列表 │
│ parse:  统一转成 claims（NDJSON）                                        │
│ fuse:   四个图层分别裁决：registry / routing / geo / network             │
│ build:  拍平区间 → 二进制分片 + 字典 + manifest                          │
│ verify: 金标 IP 回归 + Atlas 真值精度 + 变化幅度阈值，不通过则中止发布    │
│ upload: 先传分片，最后写 manifest（原子切换版本）                         │
└───────────────────────────────┬──────────────────────────────────────────┘
                                ▼
                     R2: ipdb/{version}/... + ipdb/manifest.json
                                ▼
┌──────────────── 在线层（现有 Worker 扩展） ─────────────────────────────┐
│ /api/ip, /api/prefix, /api/asn, /api/ip/bulk                             │
│   读 manifest → 读分片（Cache API + isolate 内 LRU）→ 二分查找 → 合并图层 │
│   叠加实时层：RIPEstat 路由现状、geofeed 现查（现有代码）                 │
│ Cron（现有）：Tor / Mullvad / Apple / 爬虫 / DROP 小列表，30 到 60 分钟一次 │
│ D1：版本记录、人工修正、RTT 实测结果、用户纠错                            │
│ Globalping（现有）：低置信 IP 按需做 RTT 校验，结果回流下一次构建         │
└──────────────────────────────────────────────────────────────────────────┘
```

成本：R2 免费额度 10GB，Actions 公开仓库免费，所有数据源免费，整体接近零成本。

### 现有代码的去留

| 现有模块 | 处理方式 |
|---|---|
| `worker/registry.mjs`（RDAP、RIPEstat 实时查询） | 保留，作为 `live` 实时叠加层 |
| `worker/geofeed.mjs`（单 IP geofeed 现查与范围校验） | 保留，作为实时叠加层；其范围校验规则复用到离线 geofeed 全量发现 |
| `worker/ip-lists.mjs`（Tor、Mullvad、Apple、爬虫、DROP） | 保留在 Worker Cron，继续用 D1 快照 |
| `public/data/cloud-ip-ranges.json`（手动快照，无 Region） | 由离线构建替代，带 Region，每日更新 |
| `public/data/asn-types.json`（ip-api.dev 数据集） | 保留，作为网络类型的一个来源，进入离线融合 |
| `public/ip-ownership.js` | 改为调用 `/api/ip` |

---

## 2. 数据源清单

### 2.1 注册层（registry）

| 源 | 地址 | 频率 | 用途 |
|---|---|---|---|
| IANA | `iana.org/assignments/` 下的 `ipv4-address-space.csv`、`ipv6-unicast-address-assignments.csv`、`iana-ipv4-special-registry.csv`、`iana-ipv6-special-registry.csv`、`as-numbers.csv` | 每周 | 顶层分配、保留地址、bogon 判定 |
| 五大 RIR delegated-extended | `ftp.{ripe.net/pub/stats/ripencc, arin.net/pub/stats/arin, apnic.net/stats/apnic, lacnic.net/pub/stats/lacnic, afrinic.net/pub/stats/afrinic}/delegated-*-extended-latest` | 每天 | 全量骨架：区间、RIR、登记国家、状态、opaque-id |
| RIPE 批量库 | `ftp.ripe.net/ripe/dbase/split/ripe.db.{inetnum,inet6num,organisation,aut-num}.gz` | 每天 | 最细的分配对象、组织、netname、`geofeed:` 属性 |
| APNIC 批量库 | `ftp.apnic.net/apnic/whois/apnic.db.{inetnum,inet6num,organisation,aut-num}.gz` | 每天 | 同上；中国的 netname 可用于省级推断 |
| AFRINIC 批量库 | `ftp.afrinic.net` 下的 dbase 目录 | 每天 | 同上 |
| ARIN、LACNIC | 不使用批量库（需另签协议），按需走 RDAP（现有代码），Worker 缓存 1 天 | 按需 | 补齐这两家地址段的细节 |
| RIR 转让日志 | 各 RIR 公开的 transfer 数据 | 每天 | 所有权变更时，让该区间的旧结论失效 |

### 2.2 路由层（routing）

| 源 | 获取方式 | 频率 | 用途 |
|---|---|---|---|
| RouteViews 和 RIS 全表 RIB | 用 BGPKIT Broker 定位最新 RIB 文件。选 8 到 10 个全表收集器，例如 route-views2、route-views.linx、route-views.sg、route-views.saopaulo、rrc00、rrc01、rrc06、rrc11、rrc12、rrc25，用 **bgpkit-parser** 解析 | 每天 1 次 | 前缀、Origin、可见度、AS 路径、上游 |
| CAIDA AS Relationships（serial-2）、AS2Org | `publicdata.caida.org/datasets/` | 每月 / 每季 | AS 上下游关系、AS 对应组织 |
| RPKI | 在 Actions 里用 apt 安装 **rpki-client** 跑一遍完整验证，输出 VRP 和 ASPA 的 JSON | 每天，可提到每 6 小时 | ROV 状态判定 |
| PeeringDB | 官方 API（免费注册拿 API key）：net、ix、ixpfx、netixlan、fac、netfac | 每天 | IXP、机房、网络类型 |
| IX-F 成员导出 | IXPDB 列出的各 IXP 成员 JSON | 每周 | IXP 成员的一手数据，优先于 PeeringDB |
| RIPEstat（现有） | 实时 API | 按需 | 叠加当前路由状态 |

### 2.3 地理层（geo）

| 源 | 地址 | 频率 | 定位 |
|---|---|---|---|
| 云厂商官方段 | AWS `ip-ranges.amazonaws.com/ip-ranges.json`；GCP `gstatic.com/ipranges/cloud.json`；Azure ServiceTags（每周发布，需要从下载页解析出最新文件名）；Oracle `docs.oracle.com/en-us/iaas/tools/public_ip_ranges.json`；Cloudflare `cloudflare.com/ips-v4` 和 `ips-v6`；Fastly `api.fastly.com/public-ip-list`；GitHub `api.github.com/meta` | 每天 | **Region 级最高优先级** |
| 运营商 geofeed CSV | DigitalOcean、Linode、Starlink、Apple Private Relay 等直接公开的 CSV | 每天 | 运营商自声明 |
| geofeed 全量发现 | 从 RIPE、APNIC、AFRINIC 批量库里提取 `geofeed:` 属性和 `Geofeed https://…` 备注，抓取 CSV，只接受登记网段范围内的条目（沿用现有 `geofeed.mjs` 的规则） | 每天 | 运营商自声明 |
| DB-IP Lite City | `download.db-ip.com/free/` 下的月度 CSV（CC BY 4.0） | 每月 | 通用城市库，第 1 票 |
| GeoLite2 City（可选） | 需要免费账号和 license key | 每周 | 通用城市库，第 2 票。如果 EULA 评估不能用，退回现在的 RIPEstat 现查 |
| 中国省级 | APNIC/CNNIC 的 netname 和 descr，用规则表映射，例如 `CHINANET-GD` → 广东电信、`UNICOM-SH` → 上海联通 | 每天 | 省级加运营商 |
| RIPE Atlas 探针和 anchor | Atlas 公开 API 中带坐标的探针 | 每周 | **真值集**，用于精度评估和权重校准，不直接产出位置 |
| RIPE IPmap | 公开 API | 按需 | 路由器等基础设施 IP |
| Globalping（现有） | 现有接入 | 按需 | RTT 光速校验 |

另外维护一张仓库内的人工表 `pipeline/data/cloud-regions.json`，把云厂商 Region 代码对应到城市和坐标，例如 `us-east-1` → Ashburn, VA。

### 2.4 网络属性层（network）

| 属性 | 源 |
|---|---|
| 机房、接入、移动、教育 | 按优先级：云官方段 > PeeringDB `info_type` > Stanford ASdb 分类 > ip-api.dev 数据集（现有 `asn-types.json`）> 名称正则（现有）。APNIC Labs 每 AS 用户量作为“接入网”的辅助信号 |
| Anycast | Anycast Census（Twente 大学，每日，v4 和 v6，GitHub）；Cloudflare 等官方 anycast 段 |
| Tor | `check.torproject.org/torbulkexitlist`（现有） |
| VPN | Mullvad（现有）；有公开服务器 API 的厂商，例如 NordVPN；X4BNet `lists_vpn`（只作为机房信号，不直接判定为 VPN） |
| 隐私中继 | Apple Private Relay（现有） |
| 爬虫 | Googlebot、Bingbot（现有） |
| 黑名单 | Spamhaus DROP（现有） |

---

## 3. 数据模型

### 3.1 Claim（离线中间格式，NDJSON）

```json
{"start":"1.0.0.0","end":"1.0.0.255","layer":"geo","field":"location",
 "value":{"cc":"AU","region":"QLD","city":"Brisbane","lat":-27.47,"lon":153.02},
 "source":"dbip-lite","evidence":"inferred","observed_at":"2026-11-01","source_version":"2026-11"}
```

`evidence` 取值：`registry`（注册）、`signed`（RPKI）、`declared`（云官方段和 geofeed）、`measured`（RTT 实测）、`inferred`（第三方库和规则推断）、`curated`（人工修正）。

### 3.2 R2 分片格式

```
ipdb/manifest.json                      最后写入，用于原子切换版本
ipdb/{ver}/{layer}/v4/{0..255}.bin      IPv4 按第一个字节分 256 片
ipdb/{ver}/{layer}/v6/{hex16}.bin       IPv6 按前 16 位分片，只生成有数据的分片
ipdb/{ver}/asn/{asn/1000}.json          ASN 信息，每 1000 个 ASN 一片
```

单个 `.bin` 文件的结构：

```
header:  magic "IPDB" | 格式版本 | family | 记录数 | 字典偏移
records: [start(4或16字节) | end | dict_id(u32)]   按 start 排序且互不重叠
dict:    UTF-8 JSON 数组，dict_id 指向其中的元素（值组合去重存放）
```

manifest 的结构：

```json
{"version":"2026-11-27T0217Z","built_at":"...",
 "layers":{"registry":{"sources":[{"name":"ripe-dump","fetched_at":"...","sha256":"...","license":"RIPE DB ToU"}]}},
 "stats":{"v4_ranges":0,"geo_city_share":0,"atlas_median_err_km":0}}
```

版本保留策略：最近 7 个每日版本，加 12 个月度版本，用 R2 生命周期规则自动清理。每版大小要实测，预计在百 MB 量级。

### 3.3 D1 新增迁移 `0010_ipdb.sql`

| 表 | 用途 |
|---|---|
| `ipdb_versions(version, built_at, manifest, status)` | 发布记录，支持回滚 |
| `ipdb_overrides(range_start, range_end, layer, field, value, reason, author, created_at)` | 人工修正，优先级最高，必须填写原因 |
| `geo_checks(ip, prefix, candidates, result, probes, measured_at)` | Globalping 实测结果，下一次构建作为 `measured` 证据读入 |
| `geo_feedback(prefix, reporter_hash, value, created_at)` | 用户纠错，只存 /24 或 /48 级的哈希，不存原始 IP |

Actions 在构建时用 `wrangler d1 execute --remote --json` 读取后三张表。

---

## 4. 融合与裁决规则

规则全部是确定性的、可以解释的；每条结论都带 `reason` 字段，说明命中了哪条规则。

### 4.1 注册层

1. IANA 的保留和特殊用途地址直接认定（`bogon`/`special`），其余图层不再输出。
2. 区间、RIR、登记国家、状态取自 delegated-extended。
3. 叠加批量库：取覆盖该地址的**最具体** inetnum/inet6num，提取 netname、org（通过 organisation 关联）、`geofeed` 地址和最后修改时间。
4. ARIN、LACNIC 的地址段只有骨架，详细信息在线上按需用 RDAP 补齐。
5. 出现转让记录的区间，旧 org 信息作废，以新登记为准。

### 4.2 路由层

1. 对每个前缀统计看到它的 peer 数占全表 peer 总数的比例，即可见度。可见度 ≥ 30% 记为 `global`，低于 30% 记为 `partial`，没有收集器看到记为 `unrouted`。阈值可调。
2. Origin 取路径末尾的 ASN，集合大于 1 时标记 `moas`（多源宣告），不强行选一个，按可见度排序全部保留。
3. 用 VRP 判定每个（前缀，Origin）的 ROV 状态：`valid`、`invalid`（ASN 不符或长度超限）、`not-found`。`invalid` 同时出现 `moas` 时，标记为疑似劫持或配置错误。
4. 上游 ASN 取路径中倒数第二跳，按出现次数排序。关系类型（客户/对等/提供方）取自 CAIDA；有 ASPA 记录的，用 ASPA 校验路径合法性。
5. IP 查询返回包含它的**最长匹配前缀**；需要覆盖前缀时，在线走 RIPEstat。
6. 线上叠加：离线结果是每天一版，RIPEstat 的实时结果和离线结果不一致时，页面同时显示两者，并标注“最新观测”。

### 4.3 地理层（核心）

按下面的顺序裁决，命中即停：

| 序号 | 条件 | 输出 | 置信度 / 误差半径 |
|---|---|---|---|
| 0 | `ipdb_overrides` 中有人工修正 | 修正值 | 高 |
| 1 | Anycast Census 判定为 anycast，或属于官方 anycast 段 | `anycast`，不给单点位置 | — |
| 2 | 落在云厂商官方段且有 Region | Region 所在城市 | 高，约 50 km |
| 2b | 云官方段但 Region 为 `global` 或缺失 | 只给云厂商名，位置留空 | — |
| 3 | `geo_checks` 有 30 天内的实测结果 | 实测可行区域的中心 | 高，半径等于可行区域半径 |
| 4 | geofeed 或运营商 CSV 有条目，且该 feed 的信誉分达标 | 声明的城市 | 中高，约 25 到 50 km |
| 5 | DB-IP 与 GeoLite 国家一致、城市距离 ≤ 50 km | 两点中点 | 中，半径取两者距离与 50 km 的较大值 |
| 6 | 两库国家一致、城市不一致但省份一致 | 省级 | 中，半径为省的尺度 |
| 7 | 中国地址段，netname 能映射到省，且与库结果不矛盾 | 省级加运营商 | 中 |
| 8 | 两库只在国家上一致 | 国家级 | 中低 |
| 9 | 两库国家都不一致 | 采用登记国家，标记 `conflict` | 低 |

附加机制：

- **geofeed 信誉分。** 每次构建，从每个 feed 随机抽 K 个前缀，用 Globalping 在免费额度内做光速校验：RTT 每 1 ms 对应的最大距离约 100 km，声明位置超出探针能覆盖的距离即判为失败。失败率超过阈值的 feed 整体降级，退回规则 5 及以后；常见于 VPN 厂商把出口声明成别的国家。
- **登记国家只作参考。** 它是持有者的注册地址，不是使用地点，所以不参与城市判定，只用于冲突提示。
- **用户纠错。** 同一前缀收到 ≥ 3 个不同来源的一致纠错，并且不被实测结果否定，才作为低权重证据进入下一次构建。
- **权重校准。** 每次构建用 Atlas 真值集统计各源在“国家 × 网络类型”分桶下的准确率；规则 5 和 6 的 50 km 阈值按统计结果调整。

### 4.4 网络属性层

- **网络类型**：按 2.4 的优先级取第一个有值的来源，同时记录次级来源，相互矛盾时降低置信度。
- **隐私标记**：Tor、Apple Relay、VPN 厂商列表按精确 IP 或前缀命中，直接认定并给出厂商名。X4BNet 的机房段只设置 `hosting=true`，不设置 `vpn=true`。
- **住宅代理**：免费数据无法识别，固定输出 `residential_proxy: "unknown"`，页面上说明原因。

---

## 5. 在线 API（Worker 扩展）

| 接口 | 说明 |
|---|---|
| `GET /api/ip/{ip}?fields=registry,routing,geo,network&live=1` | 主查询。`live=1` 时叠加 RIPEstat 和 geofeed 的实时结果 |
| `GET /api/prefix/{cidr}` | 前缀信息：Origin、ROV 状态、可见度、子前缀 |
| `GET /api/asn/{asn}` | ASN 信息：组织、类型、上下游、宣告数量、IXP 和机房 |
| `POST /api/ip/bulk` | 批量查询，每次最多 100 个 IP |
| `POST /api/ip/{ip}/verify` | 按需触发 Globalping 实测，复用现有的 `PROBE_CREATE` 限流 |
| `POST /api/ip/{ip}/feedback` | 提交位置纠错，新增限流 |
| `GET /api/ipdb/manifest` | 当前版本、各源采集时间和许可信息 |

返回示例：

```json
{"ip":"203.0.113.9","build":{"version":"2026-11-27T0217Z"},
 "registry":{"rir":"apnic","country":"JP","org":"...","netname":"...","range":"203.0.113.0 - 203.0.113.255","source":"apnic-dump"},
 "routing":{"prefix":"203.0.113.0/24","origins":[{"asn":64500,"name":"...","rpki":"valid","visibility":0.97}],
            "moas":false,"upstreams":[64501,64502],"live":{"observed_at":"..."}},
 "geo":{"level":"city","cc":"JP","region":"Tokyo","city":"Tokyo","lat":35.68,"lon":139.76,"radius_km":50,
        "confidence":0.82,"rule":"db-agree","sources":["dbip-lite","geolite2"],"cloud":null},
 "network":{"type":"isp","anycast":false,"privacy":{"tor":false,"vpn":null,"relay":false,"residential_proxy":"unknown"},
            "blocklists":[]}}
```

### 实现要点

- **分片读取。** 先读 manifest（缓存 5 分钟），再按 `version + 分片路径` 用 Cache API 缓存分片；isolate 内用 LRU 保存已解析的分片，上限约 32 MB，然后二分查找。正常情况下一次查询只读 1 到 4 个分片（每个图层最多一个）。
- **复用现有代码。** 前端 `ip-ownership.js` 改为调用 `/api/ip`；现有 `registry.mjs` 和 `geofeed.mjs` 保留，作为 `live` 叠加层。
- **限流。** `wrangler.jsonc` 增加 `IP_LOOKUP`、`IP_BULK`、`GEO_FEEDBACK` 三个限流绑定，以及 R2 绑定 `IPDB`。

---

## 6. 构建流水线

### 6.1 目录结构

```
pipeline/
  sources/        每个数据源一个 .mjs：fetch() → raw/，parse() → claims/*.ndjson
  data/           cloud-regions.json、cn-netname-province.json、golden-ips.json
  fuse/           registry.mjs  routing.mjs  geo.mjs  network.mjs
  build.mjs       拍平区间、生成分片和字典、写 manifest
  verify.mjs      金标回归、真值精度、变化幅度检查
  upload.mjs      先传分片，最后传 manifest
public/ip-db.js   分片编解码，Worker 和测试共用
worker/ipdb.mjs   在线查询
```

### 6.2 工作流 `.github/workflows/ipdb.yml`

| 任务 | 内容 |
|---|---|
| 触发 | 每天 UTC 02:17 定时触发，也可手动触发 |
| `fetch` | 按 ETag/Last-Modified 增量下载，原始文件放入 `actions/cache`。下载内容按不可信数据处理，放在独立目录，只解析，不执行 |
| `rib` | 用 matrix 并行解析 8 到 10 个收集器的 RIB |
| `rpki` | 运行 `rpki-client`，耗时约 10 到 30 分钟 |
| `fuse-build` | 依赖以上任务，执行融合和构建 |
| `verify` | 不通过就让工作流失败，不发布，线上继续使用上一版 |
| `upload` | 上传到 R2，写入 D1 的 `ipdb_versions` |

### 6.3 发布前的门禁（verify）

- **金标 IP 必须全部通过。** 例如：
  - `1.1.1.1` → AS13335、anycast；
  - `8.8.8.8` → AS15169；
  - AWS 各 Region 各取一个 IP，Region 必须正确；
  - 一个当前的 Tor 出口；
  - 一个 DROP 段；
  - 一个 RPKI invalid 的测试前缀；
  - IANA 保留段。
- **变化幅度不得超过阈值。** 与上一版相比，国家变化的地址比例 > 2%、已路由前缀数量下降 > 3%，或任一分片缺失，都判定失败。
- **真值精度不得退化。** 用 Atlas 真值集计算国家准确率和城市级中位误差，退化超过阈值即失败。

### 6.4 所需密钥

| 密钥 | 是否必需 |
|---|---|
| R2 写权限的 Cloudflare API Token、bucket 名 | 必需 |
| `PEERINGDB_API_KEY` | 可选，用于提高 API 额度 |
| `MAXMIND_LICENSE_KEY` | 可选，仅在启用 GeoLite 时需要 |
| `GLOBALPING_TOKEN` | 可选，用于提高免费额度 |

---

## 7. 更新频率总表

| 数据 | 频率 | 运行位置 |
|---|---|---|
| Tor、Mullvad、Apple、爬虫、DROP | 30 到 60 分钟 | Worker Cron（现有） |
| 路由实时状态 | 按需 | Worker 调 RIPEstat（现有） |
| RIR、WHOIS 批量库、RIB、VRP、PeeringDB、云官方段、geofeed、VPN 列表、Anycast Census | 每天 | Actions |
| Azure ServiceTags、IX-F、Atlas 真值、IANA | 每周 | Actions |
| DB-IP Lite、CAIDA 关系数据 | 每月 | Actions |
| CAIDA AS2Org | 每季 | Actions |
| RTT 实测、用户纠错 | 实时写入 D1，下一次构建时纳入 | Worker 加 Actions |

---

## 8. 合规与署名

- **署名。** `public/data/NOTICE.txt` 和 `/about` 页面列出所有来源及其许可：DB-IP（CC BY 4.0，在显示位置的地方注明）、CAIDA、RIPE NCC、APNIC、AFRINIC、PeeringDB、Spamhaus、Anycast Census、ip-api.dev 等。
- **RIPE、APNIC、AFRINIC 批量库**只提取需要的字段，不对外转发原始数据，不处理个人信息（官方发布的数据已经脱敏）。
- **ARIN、LACNIC** 只走 RDAP，遵守限速并做缓存。
- **CAIDA 数据**需要按它的 AUP（使用协议）确认，免费公开网站使用通常可行，接入前再核对一次。
- **GeoLite2** 先按 EULA 评估，不满足条件就不启用。
- **CC BY-SA 许可的数据**（IPinfo Lite、IP2Location LITE）不使用。

---

## 9. 实施阶段

| 阶段 | 交付内容 | 验收标准 |
|---|---|---|
| **P0 基础设施** | R2 绑定；分片编解码和单元测试；manifest 与原子切换；IANA + RIR 骨架；云官方段带 Region；`/api/ip` 的 registry 和云厂商部分；IP 页面接入 | 金标通过；查询 P95 < 50 ms（缓存命中时） |
| **P1 路由** | RIB 解析；rpki-client；可见度、MOAS、ROV、上游；CAIDA 关系和 AS2Org；PeeringDB 和 IX-F；`/api/prefix`、`/api/asn` | 与 RIPEstat 抽样比对，Origin 一致率 > 99% |
| **P2 地理** | DB-IP 和可选的 GeoLite；geofeed 全量发现与信誉分；中国 netname 映射；第 4.3 节裁决表；Atlas 真值评估 | 输出精度报告，国家级 ≥ 97% |
| **P3 属性与闭环** | Anycast Census、ASdb、VPN 列表；`verify` 实测接口和 `feedback` 纠错接口回流；人工修正表 | 实测结果能在下一次构建中生效 |
| **P4 运营** | `?at=` 历史查询（基于保留的版本）；`/about` 页面展示数据新鲜度和精度报告；构建失败告警（复用现有告警队列） | 能回滚到任意保留版本 |

---

## 10. 已知限制（会在页面上如实说明）

1. **住宅代理无法识别。** 没有免费数据源能覆盖。
2. **城市级精度有限。** 有 geofeed 或云厂商 Region 的地址段可信；其余只有两个免费库投票，误差半径会比较大。移动网络通常只能到省或国家。
3. **ARIN、LACNIC 的细粒度信息**依赖在线 RDAP 查询，没有离线全量数据。
4. **路由数据每天更新一次。** 分钟级的劫持检测只能依靠 RIPEstat 实时查询；如果以后需要更快的告警，要另加一台 VPS 订阅 RIS Live。
5. **IPv6 精度更低。** 很多 IPv6 段没有 geofeed，免费库的覆盖也不完整，只能做到粗粒度。
