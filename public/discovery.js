export const discovery = {
  "sources": {
    "Anthropic": [
      "https://code.claude.com/docs/en/network-config"
    ],
    "WorkOS": [
      "https://workos.com/blog/workos-security-review",
      "https://workos.com/docs/reference/authkit/authentication/password",
      "https://workos.com/docs/authkit/radar-integration"
    ],
    "Fathom": [
      "https://usefathom.com/data"
    ],
    "Bunny": [
      "https://api.bunny.net/system/edgeserverlist"
    ],
    "Auth0": [
      "https://support.auth0.com/center/s/article/static-IP-addresses-for",
      "https://support.auth0.com/center/s/article/Configure-a-Firewall-Allowlist-for-Auth0-Authentication",
      "https://support.auth0.com/center/s/article/Domains-the-New-Universal-Login-refers-to",
      "https://support.auth0.com/center/s/article/An-error-occurred-when-fetching-client-data-for-Lock-https-cdn-auth0-com-client-CLIENT-ID-js-could-not-be-loaded"
    ],
    "Ghost": [
      "https://ghost.org/help/run-ghost-from-a-subdirectory/"
    ],
    "Datadog": [
      "https://code.claude.com/docs/en/network-config"
    ],
    "Sentry": [
      "https://docs.sentry.io/security-legal-pii/security/ip-ranges/",
      "https://docs.sentry.io/platforms/javascript/install/loader/"
    ],
    "Statsig": [
      "https://docs.statsig.com/infrastructure/statsig_domains",
      "https://docs.statsig.com/infrastructure/statsig_ip_ranges"
    ],
    "Sift": [
      "https://developers.sift.com/docs"
    ],
    "Intercom": [
      "https://www.intercom.com/help/en/articles/3894-using-intercom-with-content-security-policy",
      "https://developers.intercom.com/docs/build-an-integration/learn-more/ip-allowlisting"
    ],
    "Cloudflare": [
      "https://developers.cloudflare.com/fundamentals/reference/http-headers/",
      "https://developers.cloudflare.com/cloudflare-challenges/troubleshooting/challenge-solve-issues/",
      "https://developers.cloudflare.com/realtime/turn/",
      "https://api.cloudflare.com/client/v4/ips"
    ],
    "STUN": [
      "https://developers.cloudflare.com/realtime/turn/"
    ],
    "Claude 客户端": [
      "https://code.claude.com/docs/en/network-config",
      "https://code.claude.com/docs/en/desktop#network-access-requirements"
    ],
    "云端沙箱": [
      "https://support.claude.com/en/articles/12111783-create-and-edit-files-with-claude"
    ],
    "hCaptcha": [
      "https://docs.hcaptcha.com/"
    ],
    "Persona": [
      "https://docs.withpersona.com/hosted-flow"
    ],
    "Yoti": [
      "https://developers.yoti.com/age-verification/launch-the-user-view"
    ],
    "Google 登录": [
      "https://developers.google.com/identity/openid-connect/reference"
    ],
    "Apple 登录": [
      "https://developer.apple.com/documentation/signinwithapple/incorporating-sign-in-with-apple-into-other-platforms"
    ],
    "Stripe Link": [
      "https://support.claude.com/en/articles/17666484-how-to-use-link-by-stripe-with-claude-duet"
    ],
    "Shop": [
      "https://claude.com/marketplace/connectors/shop"
    ],
    "Parallel": [
      "https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool",
      "https://parallel.ai/products/search"
    ],
    "安装与插件": [
      "https://code.claude.com/docs/en/network-config"
    ],
    "Artifact 资源": [
      "https://code.claude.com/docs/en/network-config"
    ],
    "Claude on AWS": [
      "https://platform.claude.com/docs/en/build-with-claude/claude-platform-on-aws"
    ],
    "Bedrock": [
      "https://code.claude.com/docs/en/amazon-bedrock"
    ],
    "Google Cloud": [
      "https://platform.claude.com/docs/en/build-with-claude/claude-models-on-google-cloud/overview"
    ],
    "Microsoft Foundry": [
      "https://code.claude.com/docs/en/microsoft-foundry"
    ],
    "Intercom 可选嵌入": [
      "https://www.intercom.com/help/en/articles/3894-using-intercom-with-content-security-policy"
    ],
    "Anthropic 规则集": [
      "https://github.com/v2fly/domain-list-community/blob/master/data/anthropic"
    ],
    "Anthropic 入站": [
      "https://platform.claude.com/docs/en/api/ip-addresses"
    ],
    "Statsig 入站": [
      "https://docs.statsig.com/infrastructure/statsig_ip_ranges"
    ],
    "Sentry 事件入口": [
      "https://docs.sentry.io/security-legal-pii/security/ip-ranges/"
    ],
    "Datadog US5 日志": [
      "https://ip-ranges.us5.datadoghq.com/"
    ],
    "Cloudflare MCP Tunnel": [
      "https://platform.claude.com/docs/en/agents-and-tools/mcp-tunnels/overview"
    ]
  },
  "entries": [
    {
      "target": "api.anthropic.com",
      "kind": "DOMAIN",
      "group": "Anthropic",
      "note": "可按主机名识别此端点。"
    },
    {
      "target": "assets-proxy.anthropic.com",
      "kind": "DOMAIN",
      "group": "Anthropic",
      "note": "可按主机名识别此端点。"
    },
    {
      "target": "downloads.claude.ai",
      "kind": "DOMAIN",
      "group": "Anthropic",
      "note": "可按主机名识别此端点。"
    },
    {
      "target": "platform.claude.com",
      "kind": "DOMAIN",
      "group": "Anthropic",
      "note": "可按主机名识别此端点。"
    },
    {
      "target": "153.61.224.0/22",
      "kind": "IP-CIDR",
      "group": "Anthropic 入站",
      "note": "客户端访问 API／Console 的目的段。"
    },
    {
      "target": "160.79.104.0/23",
      "kind": "IP-CIDR",
      "group": "Anthropic 入站",
      "note": "客户端访问 API／Console 的目的段。"
    },
    {
      "target": "2607:6bc0::/48",
      "kind": "IP-CIDR6",
      "group": "Anthropic 入站",
      "note": "客户端访问 API／Console 的目的段。"
    },
    {
      "target": "ant.dev",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。"
    },
    {
      "target": "anthropic.com",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。"
    },
    {
      "target": "anthropic.team",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。"
    },
    {
      "target": "antspace.dev",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。"
    },
    {
      "target": "chatbotclaude.com",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。"
    },
    {
      "target": "clau.de",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。"
    },
    {
      "target": "claude.dev",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。"
    },
    {
      "target": "claude.new",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。"
    },
    {
      "target": "claude.site",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。"
    },
    {
      "target": "claudeacademy.com",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。"
    },
    {
      "target": "claudemcpclient.com",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。"
    },
    {
      "target": "claudemcpcontent.com",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。"
    },
    {
      "target": "claudepages.dev",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。"
    },
    {
      "target": "claudestudio.com",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。"
    },
    {
      "target": "claudeusercontent.com",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。"
    },
    {
      "target": "appleid.apple.com",
      "kind": "DOMAIN",
      "group": "Apple 登录",
      "note": "共享身份提供商。"
    },
    {
      "target": "cdn.jsdelivr.net",
      "kind": "DOMAIN",
      "group": "Artifact 资源",
      "note": "Artifact 可选字体和脚本，共享 CDN。"
    },
    {
      "target": "cdn.tailwindcss.com",
      "kind": "DOMAIN",
      "group": "Artifact 资源",
      "note": "Artifact 可选字体和脚本，共享 CDN。"
    },
    {
      "target": "cdnjs.cloudflare.com",
      "kind": "DOMAIN",
      "group": "Artifact 资源",
      "note": "Artifact 可选字体和脚本，共享 CDN。"
    },
    {
      "target": "code.jquery.com",
      "kind": "DOMAIN",
      "group": "Artifact 资源",
      "note": "Artifact 可选字体和脚本，共享 CDN。"
    },
    {
      "target": "fonts.googleapis.com",
      "kind": "DOMAIN",
      "group": "Artifact 资源",
      "note": "Artifact 可选字体和脚本，共享 CDN。"
    },
    {
      "target": "fonts.gstatic.com",
      "kind": "DOMAIN",
      "group": "Artifact 资源",
      "note": "Artifact 可选字体和脚本，共享 CDN。"
    },
    {
      "target": "unpkg.com",
      "kind": "DOMAIN",
      "group": "Artifact 资源",
      "note": "Artifact 可选字体和脚本，共享 CDN。"
    },
    {
      "target": "<tenant-custom-domain>",
      "kind": "模板",
      "group": "Auth0",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "anthropic.auth0.com",
      "kind": "DOMAIN",
      "group": "Auth0",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "app-site-association.cdn-apple.com",
      "kind": "DOMAIN",
      "group": "Auth0",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "cdn.<locality>.auth0.com",
      "kind": "模板",
      "group": "Auth0",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "cdn.auth0.com",
      "kind": "DOMAIN",
      "group": "Auth0",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "bedrock-mantle.{region}.api.aws",
      "kind": "模板",
      "group": "Bedrock",
      "note": "仅适用于 Bedrock 路径。"
    },
    {
      "target": "bedrock-runtime.{region}.amazonaws.com",
      "kind": "模板",
      "group": "Bedrock",
      "note": "仅适用于 Bedrock 路径。"
    },
    {
      "target": "servd-anthropic-website.b-cdn.net",
      "kind": "DOMAIN",
      "group": "Bunny",
      "note": "可按主机名识别此端点。"
    },
    {
      "target": "aws-external-anthropic.{region}.api.aws",
      "kind": "模板",
      "group": "Claude on AWS",
      "note": "按实际使用的 AWS 区域实例化。"
    },
    {
      "target": "*.claudemcpcontent.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "*.claudeusercontent.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "*.frame.claudeusercontent.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "*.livepreview.claude.ai",
      "kind": "DOMAIN-WILDCARD",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "*.livepreview.claude.app",
      "kind": "DOMAIN-WILDCARD",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "a.claude.ai",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "assets.claude.ai",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "assets.claude.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "bridge.claudeusercontent.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "claude.ai",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "claude.app",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "claude.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "code.claude.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "mcp-proxy.anthropic.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "releases.claude.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "s-cdn.anthropic.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "sso.claude.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "status.claude.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "support.claude.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "trust.anthropic.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。"
    },
    {
      "target": "*.challenges.cloudflare.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Cloudflare",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "anthropic.com.cdn.cloudflare.net",
      "kind": "DOMAIN",
      "group": "Cloudflare",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "challenges.cloudflare.com",
      "kind": "DOMAIN",
      "group": "Cloudflare",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "stun.cloudflare.com",
      "kind": "DOMAIN",
      "group": "Cloudflare",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "turn.cloudflare.com",
      "kind": "DOMAIN",
      "group": "Cloudflare",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "www.cloudflare.com",
      "kind": "DOMAIN",
      "group": "Cloudflare",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "198.41.192.0/19",
      "kind": "IP-CIDR",
      "group": "Cloudflare MCP Tunnel",
      "note": "仅适用于连接器到边缘的 TCP / UDP 7844。"
    },
    {
      "target": "2606:4700:a0::/44",
      "kind": "IP-CIDR6",
      "group": "Cloudflare MCP Tunnel",
      "note": "仅适用于连接器到边缘的 TCP / UDP 7844。"
    },
    {
      "target": "browser-intake-us5-datadoghq.com",
      "kind": "DOMAIN",
      "group": "Datadog",
      "note": "可按主机名识别此端点。"
    },
    {
      "target": "http-intake.logs.us5.datadoghq.com",
      "kind": "DOMAIN",
      "group": "Datadog",
      "note": "可按主机名识别此端点。"
    },
    {
      "target": "2600:1901:0:3084::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "共享 US5 日志入口。"
    },
    {
      "target": "2600:1901:0:3ff3::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "共享 US5 日志入口。"
    },
    {
      "target": "2600:1901:0:5a37::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "共享 US5 日志入口。"
    },
    {
      "target": "2600:1901:0:5a5a::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "共享 US5 日志入口。"
    },
    {
      "target": "2600:1901:0:635b::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "共享 US5 日志入口。"
    },
    {
      "target": "2600:1901:0:658::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "共享 US5 日志入口。"
    },
    {
      "target": "2600:1901:0:778c::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "共享 US5 日志入口。"
    },
    {
      "target": "2600:1901:0:8a8e::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "共享 US5 日志入口。"
    },
    {
      "target": "2600:1901:0:a954::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "共享 US5 日志入口。"
    },
    {
      "target": "2600:1901:0:b7a3::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "共享 US5 日志入口。"
    },
    {
      "target": "2600:1901:0:c6b2::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "共享 US5 日志入口。"
    },
    {
      "target": "2600:1901:0:c7b8::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "共享 US5 日志入口。"
    },
    {
      "target": "2600:1901:0:d24e::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "共享 US5 日志入口。"
    },
    {
      "target": "2600:1901:0:e402::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "共享 US5 日志入口。"
    },
    {
      "target": "2600:1901:0:e7bf::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "共享 US5 日志入口。"
    },
    {
      "target": "2600:1901:0:fd32::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "共享 US5 日志入口。"
    },
    {
      "target": "34.149.66.128/26",
      "kind": "IP-CIDR",
      "group": "Datadog US5 日志",
      "note": "共享 US5 日志入口。"
    },
    {
      "target": "cdn.usefathom.com",
      "kind": "DOMAIN",
      "group": "Fathom",
      "note": "可按主机名识别此端点。"
    },
    {
      "target": "anthropic-com.ghost.io",
      "kind": "DOMAIN",
      "group": "Ghost",
      "note": "可按主机名识别此端点。"
    },
    {
      "target": "aiplatform.eu.rep.googleapis.com",
      "kind": "DOMAIN",
      "group": "Google Cloud",
      "note": "区分 Anthropic 管理入口和 Google 管理入口。"
    },
    {
      "target": "aiplatform.googleapis.com",
      "kind": "DOMAIN",
      "group": "Google Cloud",
      "note": "区分 Anthropic 管理入口和 Google 管理入口。"
    },
    {
      "target": "aiplatform.us.rep.googleapis.com",
      "kind": "DOMAIN",
      "group": "Google Cloud",
      "note": "区分 Anthropic 管理入口和 Google 管理入口。"
    },
    {
      "target": "claude.googleapis.com",
      "kind": "DOMAIN",
      "group": "Google Cloud",
      "note": "区分 Anthropic 管理入口和 Google 管理入口。"
    },
    {
      "target": "{region}-aiplatform.googleapis.com",
      "kind": "模板",
      "group": "Google Cloud",
      "note": "区分 Anthropic 管理入口和 Google 管理入口。"
    },
    {
      "target": "accounts.google.com",
      "kind": "DOMAIN",
      "group": "Google 登录",
      "note": "共享身份提供商。"
    },
    {
      "target": "*.au.intercom-attachments.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "*.intercom-attachments-1.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "*.intercom-attachments-2.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "*.intercom-attachments-3.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "*.intercom-attachments-4.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "*.intercom-attachments-5.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "*.intercom-attachments-6.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "*.intercom-attachments-7.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "*.intercom-attachments-8.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "*.intercom-attachments-9.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "*.intercom-attachments.eu",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "*.intercom-messenger.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "api-iam.au.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "api-iam.eu.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "api-iam.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "api-ping.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "api.au.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "api.eu.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "api.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "app.au.intercom.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "app.eu.intercom.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "app.intercom.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "app.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "downloads.au.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "downloads.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "downloads.intercomcdn.eu",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "fonts.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "gifs.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "intercom-sheets.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "intercom.help",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "js.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "messenger-apps.au.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "messenger-apps.eu.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "messenger-apps.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "nexus-australia-websocket.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "nexus-europe-websocket.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "nexus-websocket-a.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "nexus-websocket-b.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "static.au.intercomassets.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "static.intercomassets.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "static.intercomassets.eu",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "uploads.au.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "uploads.eu.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "uploads.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "uploads.intercomcdn.eu",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "uploads.intercomusercontent.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "via.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "video-messages.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "widget.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "www.intercom-reporting.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "fast.wistia.net",
      "kind": "DOMAIN",
      "group": "Intercom 可选嵌入",
      "note": "第三方视频嵌入，仅在加载对应内容时使用。"
    },
    {
      "target": "player.vimeo.com",
      "kind": "DOMAIN",
      "group": "Intercom 可选嵌入",
      "note": "第三方视频嵌入，仅在加载对应内容时使用。"
    },
    {
      "target": "www.youtube.com",
      "kind": "DOMAIN",
      "group": "Intercom 可选嵌入",
      "note": "第三方视频嵌入，仅在加载对应内容时使用。"
    },
    {
      "target": "{resource}.services.ai.azure.com",
      "kind": "模板",
      "group": "Microsoft Foundry",
      "note": "具体资源的 /anthropic/ 路径。"
    },
    {
      "target": "api.parallel.ai",
      "kind": "DOMAIN",
      "group": "Parallel",
      "note": "供应商公共 API，Claude 搜索在云端执行；客户端是否直连取决于具体功能。"
    },
    {
      "target": "cdn.withpersona.com",
      "kind": "DOMAIN",
      "group": "Persona",
      "note": "托管身份验证，依实际跳转。"
    },
    {
      "target": "inquiry.withpersona.com",
      "kind": "DOMAIN",
      "group": "Persona",
      "note": "托管身份验证，依实际跳转。"
    },
    {
      "target": "stun.l.google.com",
      "kind": "DOMAIN",
      "group": "STUN",
      "note": "可按主机名识别此端点。"
    },
    {
      "target": "stun1.l.google.com",
      "kind": "DOMAIN",
      "group": "STUN",
      "note": "可按主机名识别此端点。"
    },
    {
      "target": "stun2.l.google.com",
      "kind": "DOMAIN",
      "group": "STUN",
      "note": "可按主机名识别此端点。"
    },
    {
      "target": "stun3.l.google.com",
      "kind": "DOMAIN",
      "group": "STUN",
      "note": "可按主机名识别此端点。"
    },
    {
      "target": "stun4.l.google.com",
      "kind": "DOMAIN",
      "group": "STUN",
      "note": "可按主机名识别此端点。"
    },
    {
      "target": "*.sentry-cdn.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "app.getsentry.com",
      "kind": "DOMAIN",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "browser.sentry-cdn.com",
      "kind": "DOMAIN",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "de.sentry.io",
      "kind": "DOMAIN",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "js.sentry-cdn.com",
      "kind": "DOMAIN",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "o<number>.ingest.de.sentry.io",
      "kind": "模板",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "o<number>.ingest.sentry.io",
      "kind": "模板",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "sentry.io",
      "kind": "DOMAIN",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "us.sentry.io",
      "kind": "DOMAIN",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "2600:1901:0:5e8a::/64",
      "kind": "IP-CIDR6",
      "group": "Sentry 事件入口",
      "note": "共享组织事件接收端点。"
    },
    {
      "target": "2600:1901:0:7edb::/64",
      "kind": "IP-CIDR6",
      "group": "Sentry 事件入口",
      "note": "共享组织事件接收端点。"
    },
    {
      "target": "34.102.210.18/32",
      "kind": "IP-CIDR",
      "group": "Sentry 事件入口",
      "note": "共享组织事件接收端点。"
    },
    {
      "target": "34.160.81.0/32",
      "kind": "IP-CIDR",
      "group": "Sentry 事件入口",
      "note": "共享组织事件接收端点。"
    },
    {
      "target": "mcp.shop.com",
      "kind": "DOMAIN",
      "group": "Shop",
      "note": "按需连接器或用户页面。"
    },
    {
      "target": "shop.app",
      "kind": "DOMAIN",
      "group": "Shop",
      "note": "按需连接器或用户页面。"
    },
    {
      "target": "api.sift.com",
      "kind": "DOMAIN",
      "group": "Sift",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "api3.siftscience.com",
      "kind": "DOMAIN",
      "group": "Sift",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "cdn.sift.com",
      "kind": "DOMAIN",
      "group": "Sift",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "console.sift.com",
      "kind": "DOMAIN",
      "group": "Sift",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "mcp.sift.com",
      "kind": "DOMAIN",
      "group": "Sift",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "api.statsig.com",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "api.statsigcdn.com",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "assetsconfigcdn.org",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "beyondwickedmapping.org",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "cdn.console.statsig.com",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "cloudflare-dns.com",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "console.statsig.com",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "console.statsigcdn.com",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "events.statsigapi.net",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "featureassets.org",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "featuregates.org",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "idliststorage.blob.core.windows.net",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "prodregistryv2.org",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "statsigapi.net",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "34.120.214.181/32",
      "kind": "IP-CIDR",
      "group": "Statsig 入站",
      "note": "厂商共享 API 入口。"
    },
    {
      "target": "34.128.128.0/29",
      "kind": "IP-CIDR",
      "group": "Statsig 入站",
      "note": "厂商共享 API 入口。"
    },
    {
      "target": "app.link.com",
      "kind": "DOMAIN",
      "group": "Stripe Link",
      "note": "按需支付流程。"
    },
    {
      "target": "<custom-auth-domain>",
      "kind": "模板",
      "group": "WorkOS",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "<tenant>.authkit.app",
      "kind": "模板",
      "group": "WorkOS",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "api.workos.com",
      "kind": "DOMAIN",
      "group": "WorkOS",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "setup.workos.com",
      "kind": "DOMAIN",
      "group": "WorkOS",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "workoscdn.com",
      "kind": "DOMAIN",
      "group": "WorkOS",
      "note": "厂商端点，具体调用取决于客户端和账户。"
    },
    {
      "target": "age.yoti.com",
      "kind": "DOMAIN",
      "group": "Yoti",
      "note": "按需年龄验证。"
    },
    {
      "target": "*.hcaptcha.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "hCaptcha",
      "note": "共享验证服务；API 也用于服务端校验。"
    },
    {
      "target": "api.hcaptcha.com",
      "kind": "DOMAIN",
      "group": "hCaptcha",
      "note": "共享验证服务；API 也用于服务端校验。"
    },
    {
      "target": "hcaptcha.com",
      "kind": "DOMAIN",
      "group": "hCaptcha",
      "note": "共享验证服务；API 也用于服务端校验。"
    },
    {
      "target": "js.hcaptcha.com",
      "kind": "DOMAIN",
      "group": "hCaptcha",
      "note": "共享验证服务；API 也用于服务端校验。"
    },
    {
      "target": "statsig.anthropic.com",
      "kind": "DOMAIN",
      "group": "云端沙箱",
      "note": "云端文件创建环境公开列出的主机。"
    },
    {
      "target": "*-review.googlesource.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "安装与插件",
      "note": "按安装方式、仓库和插件触发的共享服务。"
    },
    {
      "target": "formulae.brew.sh",
      "kind": "DOMAIN",
      "group": "安装与插件",
      "note": "按安装方式、仓库和插件触发的共享服务。"
    },
    {
      "target": "github.com",
      "kind": "DOMAIN",
      "group": "安装与插件",
      "note": "按安装方式、仓库和插件触发的共享服务。"
    },
    {
      "target": "raw.githubusercontent.com",
      "kind": "DOMAIN",
      "group": "安装与插件",
      "note": "按安装方式、仓库和插件触发的共享服务。"
    },
    {
      "target": "registry.npmjs.org",
      "kind": "DOMAIN",
      "group": "安装与插件",
      "note": "按安装方式、仓库和插件触发的共享服务。"
    },
    {
      "target": "storage.googleapis.com",
      "kind": "DOMAIN",
      "group": "安装与插件",
      "note": "按安装方式、仓库和插件触发的共享服务。"
    }
  ]
};
