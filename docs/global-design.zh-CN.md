# 面向全球的设计反思

> 写于 2026-11-30，基于 `main`（27c5add）代码审阅。目的：回答"isup.today 作为面向全球用户、全球服务的产品，应该怎样设计"，并指出现有实现里与这个目标相冲突的地方。

## 0. 结论先行

1. **"全球"对状态类产品有三层含义**，现在只做好了第一层的一半：
   - **用户在全球**：语言、时区、书写方向、网络条件、法律环境各不相同；
   - **观测点在全球**："服务可用吗"的真实答案是"**从哪里看**可用吗"——这是本站相对官方状态页最大的差异化价值；
   - **覆盖对象在全球**：不同市场依赖的云和服务不同。
2. 架构层面的基础是对的：英文默认、`registry.js` 单一注册表、`Intl.*` 格式化、按数据中心而不是按访客的边缘缓存、hreflang、UTC/本地时间切换。**不需要推倒重来**。
3. 但实现里还残留着"中文站 + 英文版"的出身痕迹，最严重的四个问题（§2 P0）都已在代码中确认，建议优先修：
   - HTML 外壳的正文是**写死的中文**，英语用户和爬虫首先拿到的是中文；
   - 中文界面里**数量为 1 时显示英文**（复数回退 bug）；
   - 提醒（邮件/Webhook/Telegram）**只支持中英两种语言**；
   - "独立探测"实际上来自**单一、未标注的位置**，却被呈现为全局结论。
4. 核心设计原则一句话：**服务端只产出与语言、地域无关的事实（UTC 时间、稳定 ID、ISO 代码、观测点），所有本地化在呈现层完成；每一个结论都带上"从哪里、何时、几个观测点"。**

---

## 1. 现状：做对了的部分（应当保持）

| 方面 | 现状 | 位置 |
|---|---|---|
| 默认语言 | 英文为默认和回退语言，`?lang=` 或 `Accept-Language` 切换，`Vary: Accept-Language` | `worker/pages.mjs` |
| 维度注册表 | 云厂商、区域、语言集中在一处，新增语言 = 新增一个 JSON | `public/registry.js` |
| SEO | 每种语言都有 title/description/canonical/hreflang/x-default | `worker/pages.mjs` |
| 格式化 | 数字、百分比、相对时间、国家名均用 `Intl` | 多处 |
| 时区 | 用户可选本地时间或 UTC；提醒按订阅者时区 | `shell.js`、`alert-delivery.mjs` |
| 扩展成本 | 读请求按数据中心缓存，写入按预算分批 | `worker/edge-cache.mjs` |
| 厂商原文 | 含汉字的组件名自动标注 `lang="zh-CN"`，利于读屏与字体选择 | `ai-status.js:31` |
| 措辞中立 | 全部 403 只标为"可能的地区性拒绝"，不武断写成"被封锁" | README |

这些说明项目已经在朝全球化方向走，下面的问题多是**收尾不彻底**，不是方向错误。

---

## 2. 已确认的问题（按优先级）

### P0-1　HTML 外壳的正文是中文

- `public/index.html` 第 2 行 `<html lang="zh-CN">`，正文中有约 200 行中文（导航、按钮、标题、aria-label）。
- 服务端 `pages.mjs` 只改写 `<html lang>`、`<title>`、`description` 和 `<head>`，**正文不翻译**。
- 前端用 `data-hydrating` 把页面设为 `opacity:0` 最多 1.5 秒，等 JS 翻译后再显示。

后果：
- 爬虫、预览抓取（Slack/Twitter 卡片之外的正文）、无 JS 环境、阅读模式看到的是 **`lang="en"` 标注下的中文正文**，伤害英文 SEO；
- 所有非中文用户首屏多一次"隐藏 → 翻译 → 显示"，弱网下最长白屏 1.5 秒，然后可能闪出中文；
- 内联脚本只认识 `zh|en`（第 4 行），设置里选了西班牙语的用户同样被当成"非中文"处理，新增语言时必然漏改。

建议：**构建期按语言预渲染外壳**（`check:assets -- --fix` 已经在做类似的生成工作）：从 `i18n/<id>.json` 填充所有 `data-copy*` 节点，生成 `index.en.html / index.zh.html / index.es.html`，`pages.mjs` 按 `lang` 取对应外壳。零运行时成本、可缓存，并且可以删除 `data-hydrating` 的首屏隐藏。次选方案是在 `HTMLRewriter` 中对 `[data-copy]` 做服务端替换。

### P0-2　复数回退 bug，以及复数模型本身不够用

`shell.js:54`：

```js
const template = (values.n === 1 && (dictionary[key + '_one'] || fallback[key + '_one'])) || dictionary[key] || ...
```

`zh.json` 没有 `_one` 键（中文无单复数，这本身是对的），于是当 `n === 1` 时取到 **英文** 的 `_one`。英文字典会在 `requestIdleCallback` 时预加载，之后中文用户就会看到 `1 egress IP`、`Plus 1 long-running incident…`。已确认受影响的键有 12 个（`exitCount`、`chronicCount`、`staleCount` 等）。

更根本的问题：`n === 1 ? _one : 默认` 是英语的二分模型。俄语/波兰语有 one/few/many，阿拉伯语有 6 种形式，日语/韩语/中文只有 other。建议改为：

```js
const category = new Intl.PluralRules(lang).select(values.n);   // zero|one|two|few|many|other
const template = dictionary[key + '_' + category] ?? dictionary[key] ?? fallback[key] ?? key;
```

关键点：**只在当前语言的字典内选择复数形式，绝不跨语言回退复数形式**。`check:assets` 相应地改为校验"每个语言具备其 `PluralRules` 所需的类别"。

### P0-3　提醒只支持中英两种语言

- `worker/alert-subscriptions.mjs:21` 只接受 `['zh','en']`；
- `worker/alert-delivery.mjs:40` 用 `lang==='zh'?1:0` 从双元素数组取文案；
- 验证邮件、Webhook 测试消息直接写在 Worker 代码里（`alert-subscriptions.mjs:204,222`）；
- 前端 `watch.js:27,139` 也把语言压成 zh/en。

界面已有西班牙语，但西班牙语用户订阅后收到的是英文。提醒是"把用户叫回来"的最关键触点，应与界面同等对待。建议：提醒文案移入 `i18n/<id>.json`（如 `alert.*` 命名空间），Worker 通过 import 读取；订阅只校验 `languageIds.includes(lang)`；时间格式也改用订阅者语言的 `Intl.DateTimeFormat(lang, {timeZone})`，而不是固定的 `en-GB`。

### P0-4　观测点不透明："独立探测"来自哪里？

`worker/service-probes.mjs` 的注释说"从 Cloudflare 边缘"探测，但 Cron 触发的 Worker 运行在 Cloudflare 选择的**某一个**数据中心，代码里没有记录是哪一个（全仓库没有使用 `colo`/`cf.country`）。于是：

- "Unreachable (probe)" 实际意味着"从某个未知城市的 Cloudflare 机房访问失败"，却以全局结论呈现，并触发提醒；
- 一次 Cloudflare 与某服务之间的路由问题，会被呈现为该服务全球不可达。

已有的"多数探测失败视为我们自己的问题"能拦住一部分，但拦不住"单一路径故障"。建议见 §3.2。

### P1　散落的语言分支（"语言是数据，不是 if"）

| 位置 | 问题 | 替代 |
|---|---|---|
| `provider-votes.js:30` | `startsWith('zh')` 选名称 | `names[lang] ?? name` |
| `ai-status.js:208,259` | 中英双语组件名只按 zh 取 | 通用"按语言取名"函数 |
| `app.js:1213` | 中文全角括号特判 | 字典模板 `"{name}（{country}）"` |
| `registry.js:54` | `listSeparator` 只区分中/非中 | `Intl.ListFormat(lang,{type:'conjunction'})` |
| `worker/public-status.mjs:84` | 徽章只认 `lang==='zh'` | 走 `baseLanguage` + 字典 |
| `pages.mjs` | 工具名、页面元信息三份平行对象 | 移入 i18n 字典 |
| `registry.js:49` | `zh-TW`、`zh-HK`、`zh-Hant` 都映射为简体 | 见 §3.5 |

建议在 ESLint 中加一条自定义规则或 `check:assets` 检查：**禁止在 `public/`、`worker/` 中出现与具体语言代码比较的表达式**（`=== 'zh'`、`startsWith('zh')`）。

### P1　弱网与远距离用户的性能

- `public/` 下 JS+CSS 未压缩约 **750 KB**，`index.html` 对约 40 个模块做 `modulepreload`，任何页面首访都会全部拉取；
- 每种语言字典 90–105 KB，`shell.js:49` 在空闲时**把所有语言都下载一遍**——成本随语言数线性增长，加到 8 种语言就是每个访客多下载约 700 KB 用不到的数据；
- 中国大陆用户访问未接入 Cloudflare China Network 的站点延迟高、波动大，而本站恰恰有"中国大陆可达性"这一核心功能。

建议：
1. 只加载当前语言；切换语言时再按需加载；
2. 字典按路由拆分（状态页 / 检测 / 工具 / 关注），首屏只带外壳 + 当前路由；
3. 设定性能预算并在 CI 中检查（如首屏传输 ≤ 150 KB brotli，按 Slow 4G 测 LCP）；
4. 大陆访问：诚实地在文档中说明取舍。若要专门优化，可考虑只读 JSON 的国内镜像（需 ICP 备案，成本与合规代价大），短期更现实的是靠 Service Worker 的离线缓存与更小的首屏。

### P2　RTL 与多文字系统尚未就绪

- CSS 中约 55 处物理方向属性（`margin-left`、`left:`、`text-align:right` 等），未来加入阿拉伯语、波斯语、希伯来语（中东非洲是站点六大区域之一）时会整体错位。建议现在就改为逻辑属性（`margin-inline-start`、`inset-inline-end`、`text-align:start`），成本低、零风险；
- `registry.js` 的语言项增加 `dir: 'ltr'|'rtl'`，外壳输出 `<html dir>`；
- 字体栈需覆盖 CJK（简/繁/日/韩字形差异，需靠正确的 `lang` 属性选字形）、阿拉伯文、天城文；
- 文案长度：西语字典比英语长 12%，德语通常长 30%，导航和卡片需要按"+40%"测试不截断（可在 e2e 中用伪本地化 `?lang=xx-pseudo` 自动测试）。

### P2　隐私与合规（GDPR / CCPA / PIPL 等）

- **Globalping 的结果是公开的**：用户在工具里输入的目标（可能是内网外露的地址、未发布的域名）会被公开。需在**执行前**明确提示，而不只在"数据与方法"中说明；
- 订阅邮箱、Webhook URL 已加密存储（好），但需说明数据存放位置（D1 主库所在地区）、保存期限、删除方式；面向欧盟用户应提供一键删除全部订阅；
- 不使用 Cookie、偏好只存在 `localStorage` 是很好的默认，应在隐私页明确写出"无追踪"作为承诺；
- 若未来引入"按访客所在国家个性化"（§3.3），只在边缘读取 `request.cf.country`，不记录、不存储，并写入隐私说明。

### P2　提醒渠道的地域覆盖

现有：Slack、Discord、飞书、企业微信、钉钉、Telegram、邮件、浏览器推送、RSS——偏向中国与开发者社区。全球企业用户最常用但缺失的是：**Microsoft Teams**、**Google Chat**、**PagerDuty / Opsgenie**（值班系统，事件运维的标准入口），以及带 HMAC 签名的**通用 JSON Webhook**（其余都可由用户自行对接）。区域性 IM（LINE、KakaoTalk、WhatsApp）门槛和成本较高，建议靠投票数据决定。

---

## 3. 目标设计

### 3.1 原则

1. **事实与呈现分离**：API 与存储只含 UTC 时间（ISO 8601，带 `Z`）、稳定 ID、ISO 国家/地区代码、观测点元数据；任何自然语言只出现在呈现层和字典里。厂商原文保持原样并标注其语言。
2. **视角是一等公民**：每个"可达 / 不可达 / 故障"结论都附带 `{观测点数量, 所在地区/网络, 时间窗口}`，界面上能一眼看到"3/9 个地区失败"而不是一个红点。
3. **语言是数据，不是分支**：新增语言 = 新增字典文件 + 注册表一行，代码零修改；CI 检查完整性、复数类别、占位符一致性。
4. **默认中立，精确适配，绝不强制**：默认英文；按用户显式选择 > URL > `Accept-Language` 选择语言；**永远不按 IP 推断语言**（海外华人、在日本工作的工程师、VPN 用户都会被误判）。地理位置只用于"默认关注哪个区域"，且可改。
5. **成本随数据中心增长，而不是随访客或语言增长**（已做到，扩展时要守住）。
6. **为最差网络设计**：首屏小、可离线、关键状态有纯文本/JSON/RSS 的兜底入口。

### 3.2 观测模型（最重要的产品改进）

把观测点分成两类，并在数据模型里显式区分：

| 类型 | 代表什么 | 来源 | 成本 |
|---|---|---|---|
| **云边缘观测点** | 数据中心到服务的路径（"服务本身挂没挂"） | Cloudflare Durable Objects + `locationHint`（`wnam`、`enam`、`sam`、`weur`、`eeur`、`apac`、`oc`、`afr`、`me`），每个位置一个 DO 执行 HTTP 探测 | 在 Workers 平台内，不消耗 Globalping 额度 |
| **用户网络观测点** | 真实 ISP 网络到服务的路径（"我这里能不能用"） | Globalping（已有），中国大陆只能靠这一类 | 受 250 credits/小时限制 |

在此基础上：
- 每条探测记录增加 `vantage`（类型、地区、colo/城市、ASN）；当前单点 Cron 至少先记录并展示自己所在的 colo（可通过请求 `/cdn-cgi/trace` 获得）；
- **结论规则**：只有 ≥2 个地区的云边缘观测点同时失败，才判定"服务端故障"；只有某地区用户网络观测点失败而云边缘正常，判定为"地区性可达性问题"；全部失败但官方静默才是最强信号；
- 提醒文案带上视角："从 3/9 个地区无法访问（欧洲西部、南美、非洲）"。

### 3.3 区域模型：从 6 个大洲到"两级区域"

当前六个区域里，"亚洲"把中国大陆、日本、印度、东南亚放在一起，而这些地区的网络现实差异巨大；"中东与非洲"同理。建议：

- 一级（地图、汇总，保持不变）：NA、SA、EU、MEA、Asia、OC；
- 二级（筛选、可达性、个性化）：如 East Asia、Mainland China、South Asia、Southeast Asia、Middle East、Sub-Saharan Africa、Western/Eastern Europe 等；
- 云厂商的 region code 映射到 **ISO 国家 + 二级区域**，而不是直接映射到大洲；
- 首页增加"我的区域"视图：默认值由边缘的 `request.cf.country` 推断（不存储），用户可改，存在 `localStorage`。首页先回答"**我这里**受影响吗"，再展示全球。

### 3.4 时间

已有本地/UTC 切换，补充：
- 日历的一周起始日按地区（`new Intl.Locale(lang).weekInfo`，或用户设置）；
- 事件详情同时显示"厂商原文时间（及其时区）"和"你的时间"，避免厂商用 PT/北京时间书写时引起混淆；
- 相对时间（"12 分钟前"）与绝对时间并列，悬浮显示 UTC。

### 3.5 语言路线

选择语言的依据应是**数据**：`Accept-Language` 的分布（可在边缘按语言计数，不记录个人信息）+ 投票功能。先验判断（开发者人口 × 英语阅读门槛）大致顺序：

1. **日语**、**葡萄牙语（巴西）**、**韩语**——开发者多、英文门槛相对高；
2. **繁体中文（zh-Hant）**——现在 `zh-TW` 会被映射成简体。可以先用 OpenCC 从简体字典生成初稿再人工校对，成本很低；注意语言代码改为 `zh-Hans` / `zh-Hant`，而不是按国家划分；
3. 德语、法语、俄语、印尼语、越南语；
4. 阿拉伯语（需先完成 RTL 改造，见 §2 P2）。

流程配套：字典 key 带说明注释（给译者的上下文）、伪本地化测试、"未翻译时回退英文并在 CI 中报告覆盖率"，而不是要求所有语言 100% 完成才能上线。

### 3.6 覆盖对象

增加云厂商/服务的准入标准写进文档：①有机器可读的官方状态源；②能识别到区域粒度；③有实际需求（投票数、`Accept-Language` 对应市场）。候选：OVHcloud、Hetzner（欧洲，已在服务目录，可升级为区域级）、Oracle Cloud、Huawei Cloud（目前仅探测）、Naver Cloud（韩国）、Sakura Internet（日本）。地缘敏感的厂商只陈述事实，不做评价。

---

## 4. 实施路线

| 阶段 | 内容 | 规模 |
|---|---|---|
| **一（1–2 周）** | P0-1 预渲染外壳；P0-2 `Intl.PluralRules`；P0-3 提醒文案入字典、支持全部语言；P1 移除语言分支并加 CI 规则；只加载当前语言字典 | 小，低风险，见效快 |
| **二（2–4 周）** | 探测记录 `vantage`；DO + `locationHint` 多地区云边缘探测；结论规则与提醒文案带视角；二级区域模型与"我的区域"首页 | 中，产品核心差异化 |
| **三（持续）** | CSS 逻辑属性 + `dir`；性能预算进 CI；Teams/Google Chat/PagerDuty/通用 Webhook；隐私页与执行前公开提示；按数据新增语言（日、葡、韩、繁中） | 可拆分并行 |

## 5. 需要决策的问题

1. 多地区云边缘探测依赖 Durable Objects（SQLite 存储的 DO 在免费计划中也可用，但有请求与时长额度；`locationHint` 只是提示，不保证落点）——先在免费额度内验证，还是直接迁移到 Workers Paid（约 $5/月起，子请求上限也随之从 50 提高到 1000+）？这决定 §3.2 的规模。
2. 中国大陆的访问体验要做到什么程度？是否愿意承担 ICP 备案与境内托管的合规成本，还是接受"可用但不快"？
3. "我的区域"是否默认开启（按边缘推断的国家预选），还是仍默认展示全球视图、由用户主动选择？
