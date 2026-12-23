export const discovery = {
  "history": [
    {"date":"2026-11-23","revision":"ed1ac7e","description":"directoryNormalized"},
    {"date":"2026-11-23","revision":"6beff84","description":"directoryAdded"}
  ],
  "groupLabels": {
    "Anthropic 入站": "directoryAnthropicIngress",
    "Anthropic 规则集": "directoryAnthropicRules",
    "Apple 登录": "directoryAppleSignIn",
    "Artifact 资源": "directoryArtifactAssets",
    "Claude 客户端": "directoryClaudeClients",
    "Datadog US5 日志": "directoryDatadogLogs",
    "Google 登录": "directoryGoogleSignIn",
    "Intercom 可选嵌入": "directoryIntercomEmbed",
    "Sentry 事件入口": "directorySentryIngest",
    "Statsig 入站": "directoryStatsigIngress",
    "云端沙箱": "directoryCloudSandbox",
    "安装与插件": "directoryInstallPlugins"
  },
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
      "note": "directoryNoteHostname"
    },
    {
      "target": "assets-proxy.anthropic.com",
      "kind": "DOMAIN",
      "group": "Anthropic",
      "note": "directoryNoteHostname"
    },
    {
      "target": "downloads.claude.ai",
      "kind": "DOMAIN",
      "group": "Anthropic",
      "note": "directoryNoteHostname"
    },
    {
      "target": "platform.claude.com",
      "kind": "DOMAIN",
      "group": "Anthropic",
      "note": "directoryNoteHostname"
    },
    {
      "target": "153.61.224.0/22",
      "kind": "IP-CIDR",
      "group": "Anthropic 入站",
      "note": "directoryNoteDestination"
    },
    {
      "target": "160.79.104.0/23",
      "kind": "IP-CIDR",
      "group": "Anthropic 入站",
      "note": "directoryNoteDestination"
    },
    {
      "target": "2607:6bc0::/48",
      "kind": "IP-CIDR6",
      "group": "Anthropic 入站",
      "note": "directoryNoteDestination"
    },
    {
      "target": "ant.dev",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "directoryNoteGeosite"
    },
    {
      "target": "anthropic.com",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "directoryNoteGeosite"
    },
    {
      "target": "anthropic.team",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "directoryNoteGeosite"
    },
    {
      "target": "antspace.dev",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "directoryNoteGeosite"
    },
    {
      "target": "chatbotclaude.com",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "directoryNoteGeosite"
    },
    {
      "target": "clau.de",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "directoryNoteGeosite"
    },
    {
      "target": "claude.dev",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "directoryNoteGeosite"
    },
    {
      "target": "claude.new",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "directoryNoteGeosite"
    },
    {
      "target": "claude.site",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "directoryNoteGeosite"
    },
    {
      "target": "claudeacademy.com",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "directoryNoteGeosite"
    },
    {
      "target": "claudemcpclient.com",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "directoryNoteGeosite"
    },
    {
      "target": "claudemcpcontent.com",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "directoryNoteGeosite"
    },
    {
      "target": "claudepages.dev",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "directoryNoteGeosite"
    },
    {
      "target": "claudestudio.com",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "directoryNoteGeosite"
    },
    {
      "target": "claudeusercontent.com",
      "kind": "DOMAIN-SUFFIX",
      "group": "Anthropic 规则集",
      "note": "directoryNoteGeosite"
    },
    {
      "target": "appleid.apple.com",
      "kind": "DOMAIN",
      "group": "Apple 登录",
      "note": "directoryNoteIdentity"
    },
    {
      "target": "cdn.jsdelivr.net",
      "kind": "DOMAIN",
      "group": "Artifact 资源",
      "note": "directoryNoteArtifact"
    },
    {
      "target": "cdn.tailwindcss.com",
      "kind": "DOMAIN",
      "group": "Artifact 资源",
      "note": "directoryNoteArtifact"
    },
    {
      "target": "cdnjs.cloudflare.com",
      "kind": "DOMAIN",
      "group": "Artifact 资源",
      "note": "directoryNoteArtifact"
    },
    {
      "target": "code.jquery.com",
      "kind": "DOMAIN",
      "group": "Artifact 资源",
      "note": "directoryNoteArtifact"
    },
    {
      "target": "fonts.googleapis.com",
      "kind": "DOMAIN",
      "group": "Artifact 资源",
      "note": "directoryNoteArtifact"
    },
    {
      "target": "fonts.gstatic.com",
      "kind": "DOMAIN",
      "group": "Artifact 资源",
      "note": "directoryNoteArtifact"
    },
    {
      "target": "unpkg.com",
      "kind": "DOMAIN",
      "group": "Artifact 资源",
      "note": "directoryNoteArtifact"
    },
    {
      "target": "<tenant-custom-domain>",
      "kind": "TEMPLATE",
      "group": "Auth0",
      "note": "directoryNoteAccount"
    },
    {
      "target": "anthropic.auth0.com",
      "kind": "DOMAIN",
      "group": "Auth0",
      "note": "directoryNoteAccount"
    },
    {
      "target": "app-site-association.cdn-apple.com",
      "kind": "DOMAIN",
      "group": "Auth0",
      "note": "directoryNoteAccount"
    },
    {
      "target": "cdn.<locality>.auth0.com",
      "kind": "TEMPLATE",
      "group": "Auth0",
      "note": "directoryNoteAccount"
    },
    {
      "target": "cdn.auth0.com",
      "kind": "DOMAIN",
      "group": "Auth0",
      "note": "directoryNoteAccount"
    },
    {
      "target": "bedrock-mantle.{region}.api.aws",
      "kind": "TEMPLATE",
      "group": "Bedrock",
      "note": "directoryNoteBedrock"
    },
    {
      "target": "bedrock-runtime.{region}.amazonaws.com",
      "kind": "TEMPLATE",
      "group": "Bedrock",
      "note": "directoryNoteBedrock"
    },
    {
      "target": "servd-anthropic-website.b-cdn.net",
      "kind": "DOMAIN",
      "group": "Bunny",
      "note": "directoryNoteHostname"
    },
    {
      "target": "aws-external-anthropic.{region}.api.aws",
      "kind": "TEMPLATE",
      "group": "Claude on AWS",
      "note": "directoryNoteAwsRegion"
    },
    {
      "target": "*.claudemcpcontent.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "*.claudeusercontent.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "*.frame.claudeusercontent.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "*.livepreview.claude.ai",
      "kind": "DOMAIN-WILDCARD",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "*.livepreview.claude.app",
      "kind": "DOMAIN-WILDCARD",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "a.claude.ai",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "assets.claude.ai",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "assets.claude.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "bridge.claudeusercontent.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "claude.ai",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "claude.app",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "claude.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "code.claude.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "mcp-proxy.anthropic.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "releases.claude.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "s-cdn.anthropic.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "sso.claude.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "status.claude.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "support.claude.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "trust.anthropic.com",
      "kind": "DOMAIN",
      "group": "Claude 客户端",
      "note": "directoryNoteClient"
    },
    {
      "target": "*.challenges.cloudflare.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Cloudflare",
      "note": "directoryNoteAccount"
    },
    {
      "target": "anthropic.com.cdn.cloudflare.net",
      "kind": "DOMAIN",
      "group": "Cloudflare",
      "note": "directoryNoteAccount"
    },
    {
      "target": "challenges.cloudflare.com",
      "kind": "DOMAIN",
      "group": "Cloudflare",
      "note": "directoryNoteAccount"
    },
    {
      "target": "stun.cloudflare.com",
      "kind": "DOMAIN",
      "group": "Cloudflare",
      "note": "directoryNoteAccount"
    },
    {
      "target": "turn.cloudflare.com",
      "kind": "DOMAIN",
      "group": "Cloudflare",
      "note": "directoryNoteAccount"
    },
    {
      "target": "www.cloudflare.com",
      "kind": "DOMAIN",
      "group": "Cloudflare",
      "note": "directoryNoteAccount"
    },
    {
      "target": "198.41.192.0/19",
      "kind": "IP-CIDR",
      "group": "Cloudflare MCP Tunnel",
      "note": "directoryNoteTunnel"
    },
    {
      "target": "2606:4700:a0::/44",
      "kind": "IP-CIDR6",
      "group": "Cloudflare MCP Tunnel",
      "note": "directoryNoteTunnel"
    },
    {
      "target": "browser-intake-us5-datadoghq.com",
      "kind": "DOMAIN",
      "group": "Datadog",
      "note": "directoryNoteHostname"
    },
    {
      "target": "http-intake.logs.us5.datadoghq.com",
      "kind": "DOMAIN",
      "group": "Datadog",
      "note": "directoryNoteHostname"
    },
    {
      "target": "2600:1901:0:3084::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "directoryNoteLogs"
    },
    {
      "target": "2600:1901:0:3ff3::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "directoryNoteLogs"
    },
    {
      "target": "2600:1901:0:5a37::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "directoryNoteLogs"
    },
    {
      "target": "2600:1901:0:5a5a::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "directoryNoteLogs"
    },
    {
      "target": "2600:1901:0:635b::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "directoryNoteLogs"
    },
    {
      "target": "2600:1901:0:658::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "directoryNoteLogs"
    },
    {
      "target": "2600:1901:0:778c::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "directoryNoteLogs"
    },
    {
      "target": "2600:1901:0:8a8e::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "directoryNoteLogs"
    },
    {
      "target": "2600:1901:0:a954::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "directoryNoteLogs"
    },
    {
      "target": "2600:1901:0:b7a3::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "directoryNoteLogs"
    },
    {
      "target": "2600:1901:0:c6b2::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "directoryNoteLogs"
    },
    {
      "target": "2600:1901:0:c7b8::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "directoryNoteLogs"
    },
    {
      "target": "2600:1901:0:d24e::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "directoryNoteLogs"
    },
    {
      "target": "2600:1901:0:e402::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "directoryNoteLogs"
    },
    {
      "target": "2600:1901:0:e7bf::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "directoryNoteLogs"
    },
    {
      "target": "2600:1901:0:fd32::/128",
      "kind": "IP-CIDR6",
      "group": "Datadog US5 日志",
      "note": "directoryNoteLogs"
    },
    {
      "target": "34.149.66.128/26",
      "kind": "IP-CIDR",
      "group": "Datadog US5 日志",
      "note": "directoryNoteLogs"
    },
    {
      "target": "cdn.usefathom.com",
      "kind": "DOMAIN",
      "group": "Fathom",
      "note": "directoryNoteHostname"
    },
    {
      "target": "anthropic-com.ghost.io",
      "kind": "DOMAIN",
      "group": "Ghost",
      "note": "directoryNoteHostname"
    },
    {
      "target": "aiplatform.eu.rep.googleapis.com",
      "kind": "DOMAIN",
      "group": "Google Cloud",
      "note": "directoryNoteAdministration"
    },
    {
      "target": "aiplatform.googleapis.com",
      "kind": "DOMAIN",
      "group": "Google Cloud",
      "note": "directoryNoteAdministration"
    },
    {
      "target": "aiplatform.us.rep.googleapis.com",
      "kind": "DOMAIN",
      "group": "Google Cloud",
      "note": "directoryNoteAdministration"
    },
    {
      "target": "claude.googleapis.com",
      "kind": "DOMAIN",
      "group": "Google Cloud",
      "note": "directoryNoteAdministration"
    },
    {
      "target": "{region}-aiplatform.googleapis.com",
      "kind": "TEMPLATE",
      "group": "Google Cloud",
      "note": "directoryNoteAdministration"
    },
    {
      "target": "accounts.google.com",
      "kind": "DOMAIN",
      "group": "Google 登录",
      "note": "directoryNoteIdentity"
    },
    {
      "target": "*.au.intercom-attachments.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "*.intercom-attachments-1.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "*.intercom-attachments-2.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "*.intercom-attachments-3.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "*.intercom-attachments-4.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "*.intercom-attachments-5.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "*.intercom-attachments-6.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "*.intercom-attachments-7.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "*.intercom-attachments-8.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "*.intercom-attachments-9.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "*.intercom-attachments.eu",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "*.intercom-messenger.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "api-iam.au.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "api-iam.eu.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "api-iam.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "api-ping.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "api.au.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "api.eu.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "api.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "app.au.intercom.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "app.eu.intercom.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "app.intercom.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "app.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "downloads.au.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "downloads.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "downloads.intercomcdn.eu",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "fonts.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "gifs.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "intercom-sheets.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "intercom.help",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "js.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "messenger-apps.au.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "messenger-apps.eu.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "messenger-apps.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "nexus-australia-websocket.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "nexus-europe-websocket.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "nexus-websocket-a.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "nexus-websocket-b.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "static.au.intercomassets.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "static.intercomassets.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "static.intercomassets.eu",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "uploads.au.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "uploads.eu.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "uploads.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "uploads.intercomcdn.eu",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "uploads.intercomusercontent.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "via.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "video-messages.intercomcdn.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "widget.intercom.io",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "www.intercom-reporting.com",
      "kind": "DOMAIN",
      "group": "Intercom",
      "note": "directoryNoteAccount"
    },
    {
      "target": "fast.wistia.net",
      "kind": "DOMAIN",
      "group": "Intercom 可选嵌入",
      "note": "directoryNoteVideo"
    },
    {
      "target": "player.vimeo.com",
      "kind": "DOMAIN",
      "group": "Intercom 可选嵌入",
      "note": "directoryNoteVideo"
    },
    {
      "target": "www.youtube.com",
      "kind": "DOMAIN",
      "group": "Intercom 可选嵌入",
      "note": "directoryNoteVideo"
    },
    {
      "target": "{resource}.services.ai.azure.com",
      "kind": "TEMPLATE",
      "group": "Microsoft Foundry",
      "note": "directoryNoteResource"
    },
    {
      "target": "api.parallel.ai",
      "kind": "DOMAIN",
      "group": "Parallel",
      "note": "directoryNoteSearch"
    },
    {
      "target": "cdn.withpersona.com",
      "kind": "DOMAIN",
      "group": "Persona",
      "note": "directoryNoteHostedAuth"
    },
    {
      "target": "inquiry.withpersona.com",
      "kind": "DOMAIN",
      "group": "Persona",
      "note": "directoryNoteHostedAuth"
    },
    {
      "target": "stun.l.google.com",
      "kind": "DOMAIN",
      "group": "STUN",
      "note": "directoryNoteHostname"
    },
    {
      "target": "stun1.l.google.com",
      "kind": "DOMAIN",
      "group": "STUN",
      "note": "directoryNoteHostname"
    },
    {
      "target": "stun2.l.google.com",
      "kind": "DOMAIN",
      "group": "STUN",
      "note": "directoryNoteHostname"
    },
    {
      "target": "stun3.l.google.com",
      "kind": "DOMAIN",
      "group": "STUN",
      "note": "directoryNoteHostname"
    },
    {
      "target": "stun4.l.google.com",
      "kind": "DOMAIN",
      "group": "STUN",
      "note": "directoryNoteHostname"
    },
    {
      "target": "*.sentry-cdn.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "Sentry",
      "note": "directoryNoteAccount"
    },
    {
      "target": "app.getsentry.com",
      "kind": "DOMAIN",
      "group": "Sentry",
      "note": "directoryNoteAccount"
    },
    {
      "target": "browser.sentry-cdn.com",
      "kind": "DOMAIN",
      "group": "Sentry",
      "note": "directoryNoteAccount"
    },
    {
      "target": "de.sentry.io",
      "kind": "DOMAIN",
      "group": "Sentry",
      "note": "directoryNoteAccount"
    },
    {
      "target": "js.sentry-cdn.com",
      "kind": "DOMAIN",
      "group": "Sentry",
      "note": "directoryNoteAccount"
    },
    {
      "target": "o<number>.ingest.de.sentry.io",
      "kind": "TEMPLATE",
      "group": "Sentry",
      "note": "directoryNoteAccount"
    },
    {
      "target": "o<number>.ingest.sentry.io",
      "kind": "TEMPLATE",
      "group": "Sentry",
      "note": "directoryNoteAccount"
    },
    {
      "target": "sentry.io",
      "kind": "DOMAIN",
      "group": "Sentry",
      "note": "directoryNoteAccount"
    },
    {
      "target": "us.sentry.io",
      "kind": "DOMAIN",
      "group": "Sentry",
      "note": "directoryNoteAccount"
    },
    {
      "target": "2600:1901:0:5e8a::/64",
      "kind": "IP-CIDR6",
      "group": "Sentry 事件入口",
      "note": "directoryNoteEvents"
    },
    {
      "target": "2600:1901:0:7edb::/64",
      "kind": "IP-CIDR6",
      "group": "Sentry 事件入口",
      "note": "directoryNoteEvents"
    },
    {
      "target": "34.102.210.18/32",
      "kind": "IP-CIDR",
      "group": "Sentry 事件入口",
      "note": "directoryNoteEvents"
    },
    {
      "target": "34.160.81.0/32",
      "kind": "IP-CIDR",
      "group": "Sentry 事件入口",
      "note": "directoryNoteEvents"
    },
    {
      "target": "mcp.shop.com",
      "kind": "DOMAIN",
      "group": "Shop",
      "note": "directoryNoteConnector"
    },
    {
      "target": "shop.app",
      "kind": "DOMAIN",
      "group": "Shop",
      "note": "directoryNoteConnector"
    },
    {
      "target": "api.sift.com",
      "kind": "DOMAIN",
      "group": "Sift",
      "note": "directoryNoteAccount"
    },
    {
      "target": "api3.siftscience.com",
      "kind": "DOMAIN",
      "group": "Sift",
      "note": "directoryNoteAccount"
    },
    {
      "target": "cdn.sift.com",
      "kind": "DOMAIN",
      "group": "Sift",
      "note": "directoryNoteAccount"
    },
    {
      "target": "console.sift.com",
      "kind": "DOMAIN",
      "group": "Sift",
      "note": "directoryNoteAccount"
    },
    {
      "target": "mcp.sift.com",
      "kind": "DOMAIN",
      "group": "Sift",
      "note": "directoryNoteAccount"
    },
    {
      "target": "api.statsig.com",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "directoryNoteAccount"
    },
    {
      "target": "api.statsigcdn.com",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "directoryNoteAccount"
    },
    {
      "target": "assetsconfigcdn.org",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "directoryNoteAccount"
    },
    {
      "target": "beyondwickedmapping.org",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "directoryNoteAccount"
    },
    {
      "target": "cdn.console.statsig.com",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "directoryNoteAccount"
    },
    {
      "target": "cloudflare-dns.com",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "directoryNoteAccount"
    },
    {
      "target": "console.statsig.com",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "directoryNoteAccount"
    },
    {
      "target": "console.statsigcdn.com",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "directoryNoteAccount"
    },
    {
      "target": "events.statsigapi.net",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "directoryNoteAccount"
    },
    {
      "target": "featureassets.org",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "directoryNoteAccount"
    },
    {
      "target": "featuregates.org",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "directoryNoteAccount"
    },
    {
      "target": "idliststorage.blob.core.windows.net",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "directoryNoteAccount"
    },
    {
      "target": "prodregistryv2.org",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "directoryNoteAccount"
    },
    {
      "target": "statsigapi.net",
      "kind": "DOMAIN",
      "group": "Statsig",
      "note": "directoryNoteAccount"
    },
    {
      "target": "34.120.214.181/32",
      "kind": "IP-CIDR",
      "group": "Statsig 入站",
      "note": "directoryNoteSharedApi"
    },
    {
      "target": "34.128.128.0/29",
      "kind": "IP-CIDR",
      "group": "Statsig 入站",
      "note": "directoryNoteSharedApi"
    },
    {
      "target": "app.link.com",
      "kind": "DOMAIN",
      "group": "Stripe Link",
      "note": "directoryNotePayment"
    },
    {
      "target": "<custom-auth-domain>",
      "kind": "TEMPLATE",
      "group": "WorkOS",
      "note": "directoryNoteAccount"
    },
    {
      "target": "<tenant>.authkit.app",
      "kind": "TEMPLATE",
      "group": "WorkOS",
      "note": "directoryNoteAccount"
    },
    {
      "target": "api.workos.com",
      "kind": "DOMAIN",
      "group": "WorkOS",
      "note": "directoryNoteAccount"
    },
    {
      "target": "setup.workos.com",
      "kind": "DOMAIN",
      "group": "WorkOS",
      "note": "directoryNoteAccount"
    },
    {
      "target": "workoscdn.com",
      "kind": "DOMAIN",
      "group": "WorkOS",
      "note": "directoryNoteAccount"
    },
    {
      "target": "age.yoti.com",
      "kind": "DOMAIN",
      "group": "Yoti",
      "note": "directoryNoteAge"
    },
    {
      "target": "*.hcaptcha.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "hCaptcha",
      "note": "directoryNoteVerification"
    },
    {
      "target": "api.hcaptcha.com",
      "kind": "DOMAIN",
      "group": "hCaptcha",
      "note": "directoryNoteVerification"
    },
    {
      "target": "hcaptcha.com",
      "kind": "DOMAIN",
      "group": "hCaptcha",
      "note": "directoryNoteVerification"
    },
    {
      "target": "js.hcaptcha.com",
      "kind": "DOMAIN",
      "group": "hCaptcha",
      "note": "directoryNoteVerification"
    },
    {
      "target": "statsig.anthropic.com",
      "kind": "DOMAIN",
      "group": "云端沙箱",
      "note": "directoryNoteCloudFiles"
    },
    {
      "target": "*-review.googlesource.com",
      "kind": "DOMAIN-WILDCARD",
      "group": "安装与插件",
      "note": "directoryNoteInstall"
    },
    {
      "target": "formulae.brew.sh",
      "kind": "DOMAIN",
      "group": "安装与插件",
      "note": "directoryNoteInstall"
    },
    {
      "target": "github.com",
      "kind": "DOMAIN",
      "group": "安装与插件",
      "note": "directoryNoteInstall"
    },
    {
      "target": "raw.githubusercontent.com",
      "kind": "DOMAIN",
      "group": "安装与插件",
      "note": "directoryNoteInstall"
    },
    {
      "target": "registry.npmjs.org",
      "kind": "DOMAIN",
      "group": "安装与插件",
      "note": "directoryNoteInstall"
    },
    {
      "target": "storage.googleapis.com",
      "kind": "DOMAIN",
      "group": "安装与插件",
      "note": "directoryNoteInstall"
    }
  ]
};
