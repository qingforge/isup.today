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
    "Unverified IP echo": [],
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
      "group": "Anthropic",
      "note": "规则研究清单中的目标。",
      "kind": "DOMAIN",
      "covered": [
        2,
        5,
        33
      ]
    },
    {
      "target": "platform.claude.com",
      "group": "Anthropic",
      "note": "规则研究清单中的目标。",
      "kind": "DOMAIN",
      "covered": [
        3,
        33
      ]
    },
    {
      "target": "downloads.claude.ai",
      "group": "Anthropic",
      "note": "规则研究清单中的目标。",
      "kind": "DOMAIN",
      "covered": [
        2,
        4,
        33
      ]
    },
    {
      "target": "assets-proxy.anthropic.com",
      "group": "Anthropic",
      "note": "规则研究清单中的目标。",
      "kind": "DOMAIN",
      "covered": [
        2,
        5,
        33
      ]
    },
    {
      "target": "api.workos.com",
      "group": "WorkOS",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        1
      ]
    },
    {
      "target": "setup.workos.com",
      "group": "WorkOS",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        1
      ]
    },
    {
      "target": "<tenant>.authkit.app",
      "group": "WorkOS",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "模板",
      "covered": [],
      "rule": "DOMAIN-REGEX,^[a-z0-9-]+\\.authkit\\.app$,🧠 Claude"
    },
    {
      "target": "<custom-auth-domain>",
      "group": "WorkOS",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "模板",
      "covered": [],
      "pending": true
    },
    {
      "target": "workoscdn.com",
      "group": "WorkOS",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,workoscdn.com,🧠 Claude"
    },
    {
      "target": "cdn.usefathom.com",
      "group": "Fathom",
      "note": "规则研究清单中的目标。",
      "kind": "DOMAIN",
      "covered": [
        2
      ]
    },
    {
      "target": "servd-anthropic-website.b-cdn.net",
      "group": "Bunny",
      "note": "规则研究清单中的目标。",
      "kind": "DOMAIN",
      "covered": [
        11,
        33
      ]
    },
    {
      "target": "anthropic.auth0.com",
      "group": "Auth0",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        12
      ]
    },
    {
      "target": "cdn.auth0.com",
      "group": "Auth0",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,cdn.auth0.com,🧠 Claude"
    },
    {
      "target": "cdn.<locality>.auth0.com",
      "group": "Auth0",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "模板",
      "covered": [],
      "rule": "DOMAIN-REGEX,^cdn\\.[a-z0-9-]+\\.auth0\\.com$,🧠 Claude"
    },
    {
      "target": "<tenant-custom-domain>",
      "group": "Auth0",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "模板",
      "covered": [],
      "pending": true
    },
    {
      "target": "app-site-association.cdn-apple.com",
      "group": "Auth0",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,app-site-association.cdn-apple.com,🧠 Claude"
    },
    {
      "target": "anthropic-com.ghost.io",
      "group": "Ghost",
      "note": "规则研究清单中的目标。",
      "kind": "DOMAIN",
      "covered": [
        13
      ]
    },
    {
      "target": "browser-intake-us5-datadoghq.com",
      "group": "Datadog",
      "note": "规则研究清单中的目标。",
      "kind": "DOMAIN",
      "covered": [
        14,
        15
      ]
    },
    {
      "target": "http-intake.logs.us5.datadoghq.com",
      "group": "Datadog",
      "note": "规则研究清单中的目标。",
      "kind": "DOMAIN",
      "covered": [
        15,
        33
      ]
    },
    {
      "target": "sentry.io",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        16
      ]
    },
    {
      "target": "us.sentry.io",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        16
      ]
    },
    {
      "target": "de.sentry.io",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        16
      ]
    },
    {
      "target": "o<number>.ingest.sentry.io",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "模板",
      "covered": [
        16,
        18
      ]
    },
    {
      "target": "o1158394.ingest.us.sentry.io",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        16,
        33
      ]
    },
    {
      "target": "o<number>.ingest.de.sentry.io",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "模板",
      "covered": [
        16
      ]
    },
    {
      "target": "app.getsentry.com",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,app.getsentry.com,🧠 Claude"
    },
    {
      "target": "*.sentry-cdn.com",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [
        17
      ]
    },
    {
      "target": "browser.sentry-cdn.com",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        17
      ]
    },
    {
      "target": "js.sentry-cdn.com",
      "group": "Sentry",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        17
      ]
    },
    {
      "target": "console.statsig.com",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,console.statsig.com,🧠 Claude"
    },
    {
      "target": "cdn.console.statsig.com",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,cdn.console.statsig.com,🧠 Claude"
    },
    {
      "target": "console.statsigcdn.com",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,console.statsigcdn.com,🧠 Claude"
    },
    {
      "target": "api.statsig.com",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,api.statsig.com,🧠 Claude"
    },
    {
      "target": "featuregates.org",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,featuregates.org,🧠 Claude"
    },
    {
      "target": "statsigapi.net",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        19
      ]
    },
    {
      "target": "events.statsigapi.net",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        19
      ]
    },
    {
      "target": "api.statsigcdn.com",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,api.statsigcdn.com,🧠 Claude"
    },
    {
      "target": "featureassets.org",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,featureassets.org,🧠 Claude"
    },
    {
      "target": "assetsconfigcdn.org",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,assetsconfigcdn.org,🧠 Claude"
    },
    {
      "target": "prodregistryv2.org",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,prodregistryv2.org,🧠 Claude"
    },
    {
      "target": "cloudflare-dns.com",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,cloudflare-dns.com,🧠 Claude"
    },
    {
      "target": "beyondwickedmapping.org",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,beyondwickedmapping.org,🧠 Claude"
    },
    {
      "target": "idliststorage.blob.core.windows.net",
      "group": "Statsig",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,idliststorage.blob.core.windows.net,🧠 Claude"
    },
    {
      "target": "cdn.sift.com",
      "group": "Sift",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        21
      ]
    },
    {
      "target": "api.sift.com",
      "group": "Sift",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        21
      ]
    },
    {
      "target": "api3.siftscience.com",
      "group": "Sift",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        20
      ]
    },
    {
      "target": "console.sift.com",
      "group": "Sift",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        21
      ]
    },
    {
      "target": "mcp.sift.com",
      "group": "Sift",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        21
      ]
    },
    {
      "target": "app.intercom.io",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        22
      ]
    },
    {
      "target": "widget.intercom.io",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        22
      ]
    },
    {
      "target": "js.intercomcdn.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        23
      ]
    },
    {
      "target": "via.intercom.io",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        22
      ]
    },
    {
      "target": "api.intercom.io",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        22
      ]
    },
    {
      "target": "api.au.intercom.io",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        22
      ]
    },
    {
      "target": "api.eu.intercom.io",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        22
      ]
    },
    {
      "target": "api-iam.intercom.io",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        22
      ]
    },
    {
      "target": "api-iam.eu.intercom.io",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        22
      ]
    },
    {
      "target": "api-iam.au.intercom.io",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        22
      ]
    },
    {
      "target": "api-ping.intercom.io",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        22
      ]
    },
    {
      "target": "*.intercom-messenger.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [],
      "rule": "DOMAIN-REGEX,^[a-z0-9-]+\\.intercom\\-messenger\\.com$,🧠 Claude"
    },
    {
      "target": "nexus-websocket-a.intercom.io",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        22
      ]
    },
    {
      "target": "nexus-websocket-b.intercom.io",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        22
      ]
    },
    {
      "target": "nexus-europe-websocket.intercom.io",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        22
      ]
    },
    {
      "target": "nexus-australia-websocket.intercom.io",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        22
      ]
    },
    {
      "target": "uploads.intercomcdn.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        23
      ]
    },
    {
      "target": "uploads.intercomcdn.eu",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,uploads.intercomcdn.eu,🧠 Claude"
    },
    {
      "target": "uploads.au.intercomcdn.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        23
      ]
    },
    {
      "target": "uploads.eu.intercomcdn.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        23
      ]
    },
    {
      "target": "uploads.intercomusercontent.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,uploads.intercomusercontent.com,🧠 Claude"
    },
    {
      "target": "intercom-sheets.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,intercom-sheets.com,🧠 Claude"
    },
    {
      "target": "www.intercom-reporting.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,www.intercom-reporting.com,🧠 Claude"
    },
    {
      "target": "fonts.intercomcdn.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        23
      ]
    },
    {
      "target": "intercom.help",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,intercom.help,🧠 Claude"
    },
    {
      "target": "downloads.intercomcdn.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        23
      ]
    },
    {
      "target": "downloads.intercomcdn.eu",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,downloads.intercomcdn.eu,🧠 Claude"
    },
    {
      "target": "downloads.au.intercomcdn.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        23
      ]
    },
    {
      "target": "static.intercomassets.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,static.intercomassets.com,🧠 Claude"
    },
    {
      "target": "gifs.intercomcdn.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        23
      ]
    },
    {
      "target": "video-messages.intercomcdn.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        23
      ]
    },
    {
      "target": "messenger-apps.intercom.io",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        22
      ]
    },
    {
      "target": "messenger-apps.eu.intercom.io",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        22
      ]
    },
    {
      "target": "messenger-apps.au.intercom.io",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        22
      ]
    },
    {
      "target": "*.intercom-attachments.eu",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [],
      "rule": "DOMAIN-REGEX,^[a-z0-9-]+\\.intercom\\-attachments\\.eu$,🧠 Claude"
    },
    {
      "target": "*.au.intercom-attachments.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [],
      "rule": "DOMAIN-REGEX,^[a-z0-9-]+\\.au\\.intercom\\-attachments\\.com$,🧠 Claude"
    },
    {
      "target": "static.intercomassets.eu",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,static.intercomassets.eu,🧠 Claude"
    },
    {
      "target": "static.au.intercomassets.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,static.au.intercomassets.com,🧠 Claude"
    },
    {
      "target": "app.intercom.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,app.intercom.com,🧠 Claude"
    },
    {
      "target": "app.eu.intercom.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,app.eu.intercom.com,🧠 Claude"
    },
    {
      "target": "app.au.intercom.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,app.au.intercom.com,🧠 Claude"
    },
    {
      "target": "*.intercom-attachments-1.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [],
      "rule": "DOMAIN-REGEX,^[a-z0-9-]+\\.intercom\\-attachments\\-1\\.com$,🧠 Claude"
    },
    {
      "target": "*.intercom-attachments-2.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [],
      "rule": "DOMAIN-REGEX,^[a-z0-9-]+\\.intercom\\-attachments\\-2\\.com$,🧠 Claude"
    },
    {
      "target": "*.intercom-attachments-3.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [],
      "rule": "DOMAIN-REGEX,^[a-z0-9-]+\\.intercom\\-attachments\\-3\\.com$,🧠 Claude"
    },
    {
      "target": "*.intercom-attachments-4.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [],
      "rule": "DOMAIN-REGEX,^[a-z0-9-]+\\.intercom\\-attachments\\-4\\.com$,🧠 Claude"
    },
    {
      "target": "*.intercom-attachments-5.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [],
      "rule": "DOMAIN-REGEX,^[a-z0-9-]+\\.intercom\\-attachments\\-5\\.com$,🧠 Claude"
    },
    {
      "target": "*.intercom-attachments-6.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [],
      "rule": "DOMAIN-REGEX,^[a-z0-9-]+\\.intercom\\-attachments\\-6\\.com$,🧠 Claude"
    },
    {
      "target": "*.intercom-attachments-7.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [],
      "rule": "DOMAIN-REGEX,^[a-z0-9-]+\\.intercom\\-attachments\\-7\\.com$,🧠 Claude"
    },
    {
      "target": "*.intercom-attachments-8.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [],
      "rule": "DOMAIN-REGEX,^[a-z0-9-]+\\.intercom\\-attachments\\-8\\.com$,🧠 Claude"
    },
    {
      "target": "*.intercom-attachments-9.com",
      "group": "Intercom",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [],
      "rule": "DOMAIN-REGEX,^[a-z0-9-]+\\.intercom\\-attachments\\-9\\.com$,🧠 Claude"
    },
    {
      "target": "anthropic.com.cdn.cloudflare.net",
      "group": "Cloudflare",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        10
      ]
    },
    {
      "target": "challenges.cloudflare.com",
      "group": "Cloudflare",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        24
      ]
    },
    {
      "target": "www.cloudflare.com",
      "group": "Cloudflare",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        32
      ]
    },
    {
      "target": "*.challenges.cloudflare.com",
      "group": "Cloudflare",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [],
      "rule": "DOMAIN-REGEX,^[a-z0-9-]+\\.challenges\\.cloudflare\\.com$,🧠 Claude"
    },
    {
      "target": "stun.cloudflare.com",
      "group": "Cloudflare",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [
        30
      ]
    },
    {
      "target": "turn.cloudflare.com",
      "group": "Cloudflare",
      "note": "厂商端点，具体调用取决于客户端和账户。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,turn.cloudflare.com,🧠 Claude"
    },
    {
      "target": "stun.l.google.com",
      "group": "STUN",
      "note": "规则研究清单中的目标。",
      "kind": "DOMAIN",
      "covered": [
        25
      ]
    },
    {
      "target": "stun1.l.google.com",
      "group": "STUN",
      "note": "规则研究清单中的目标。",
      "kind": "DOMAIN",
      "covered": [
        26
      ]
    },
    {
      "target": "stun2.l.google.com",
      "group": "STUN",
      "note": "规则研究清单中的目标。",
      "kind": "DOMAIN",
      "covered": [
        27
      ]
    },
    {
      "target": "stun3.l.google.com",
      "group": "STUN",
      "note": "规则研究清单中的目标。",
      "kind": "DOMAIN",
      "covered": [
        28
      ]
    },
    {
      "target": "stun4.l.google.com",
      "group": "STUN",
      "note": "规则研究清单中的目标。",
      "kind": "DOMAIN",
      "covered": [
        29
      ]
    },
    {
      "target": "ip.net.coffee",
      "group": "Unverified IP echo",
      "note": "规则研究清单中的目标。",
      "kind": "DOMAIN",
      "covered": [
        31
      ]
    },
    {
      "target": "claude.ai",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN",
      "covered": [
        2,
        4,
        33
      ]
    },
    {
      "target": "claude.com",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN",
      "covered": [
        3,
        33
      ]
    },
    {
      "target": "a.claude.ai",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN",
      "covered": [
        2,
        4,
        33
      ]
    },
    {
      "target": "sso.claude.com",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN",
      "covered": [
        3,
        33
      ]
    },
    {
      "target": "s-cdn.anthropic.com",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN",
      "covered": [
        2,
        5,
        33
      ]
    },
    {
      "target": "assets.claude.ai",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN",
      "covered": [
        2,
        4,
        33
      ]
    },
    {
      "target": "*.claudeusercontent.com",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [
        6,
        33
      ]
    },
    {
      "target": "*.frame.claudeusercontent.com",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [
        6,
        33
      ]
    },
    {
      "target": "*.claudemcpcontent.com",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [
        9,
        33
      ]
    },
    {
      "target": "*.livepreview.claude.ai",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [
        2,
        4,
        33
      ]
    },
    {
      "target": "*.livepreview.claude.app",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [
        33
      ]
    },
    {
      "target": "claude.app",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN",
      "covered": [
        33
      ]
    },
    {
      "target": "bridge.claudeusercontent.com",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN",
      "covered": [
        6,
        33
      ]
    },
    {
      "target": "mcp-proxy.anthropic.com",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN",
      "covered": [
        2,
        5,
        33
      ]
    },
    {
      "target": "releases.claude.com",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN",
      "covered": [
        3,
        33
      ]
    },
    {
      "target": "code.claude.com",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN",
      "covered": [
        3,
        33
      ]
    },
    {
      "target": "status.claude.com",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN",
      "covered": [
        3,
        33
      ]
    },
    {
      "target": "support.claude.com",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN",
      "covered": [
        3,
        33
      ]
    },
    {
      "target": "trust.anthropic.com",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN",
      "covered": [
        2,
        5,
        33
      ]
    },
    {
      "target": "assets.claude.com",
      "group": "Claude 客户端",
      "note": "网页、桌面或可选客户端功能；按具体产品访问。",
      "kind": "DOMAIN",
      "covered": [
        3,
        33
      ]
    },
    {
      "target": "statsig.anthropic.com",
      "group": "云端沙箱",
      "note": "云端文件创建环境公开列出的主机。",
      "kind": "DOMAIN",
      "covered": [
        2,
        5,
        33
      ]
    },
    {
      "target": "hcaptcha.com",
      "group": "hCaptcha",
      "note": "共享验证服务；API 也用于服务端校验。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,hcaptcha.com,🧠 Claude"
    },
    {
      "target": "*.hcaptcha.com",
      "group": "hCaptcha",
      "note": "共享验证服务；API 也用于服务端校验。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [],
      "rule": "DOMAIN-REGEX,^[a-z0-9-]+\\.hcaptcha\\.com$,🧠 Claude"
    },
    {
      "target": "js.hcaptcha.com",
      "group": "hCaptcha",
      "note": "共享验证服务；API 也用于服务端校验。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,js.hcaptcha.com,🧠 Claude"
    },
    {
      "target": "api.hcaptcha.com",
      "group": "hCaptcha",
      "note": "共享验证服务；API 也用于服务端校验。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,api.hcaptcha.com,🧠 Claude"
    },
    {
      "target": "inquiry.withpersona.com",
      "group": "Persona",
      "note": "托管身份验证，依实际跳转。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,inquiry.withpersona.com,🧠 Claude"
    },
    {
      "target": "cdn.withpersona.com",
      "group": "Persona",
      "note": "托管身份验证，依实际跳转。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,cdn.withpersona.com,🧠 Claude"
    },
    {
      "target": "age.yoti.com",
      "group": "Yoti",
      "note": "按需年龄验证。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,age.yoti.com,🧠 Claude"
    },
    {
      "target": "accounts.google.com",
      "group": "Google 登录",
      "note": "共享身份提供商。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,accounts.google.com,🧠 Claude"
    },
    {
      "target": "appleid.apple.com",
      "group": "Apple 登录",
      "note": "共享身份提供商。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,appleid.apple.com,🧠 Claude"
    },
    {
      "target": "app.link.com",
      "group": "Stripe Link",
      "note": "按需支付流程。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,app.link.com,🧠 Claude"
    },
    {
      "target": "mcp.shop.com",
      "group": "Shop",
      "note": "按需连接器或用户页面。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,mcp.shop.com,🧠 Claude"
    },
    {
      "target": "shop.app",
      "group": "Shop",
      "note": "按需连接器或用户页面。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,shop.app,🧠 Claude"
    },
    {
      "target": "api.parallel.ai",
      "group": "Parallel",
      "note": "供应商公共 API，Claude 搜索在云端执行；家庭客户端直连待证实。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,api.parallel.ai,🧠 Claude"
    },
    {
      "target": "github.com",
      "group": "安装与插件",
      "note": "按安装方式、仓库和插件触发的共享服务。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,github.com,🧠 Claude"
    },
    {
      "target": "raw.githubusercontent.com",
      "group": "安装与插件",
      "note": "按安装方式、仓库和插件触发的共享服务。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,raw.githubusercontent.com,🧠 Claude"
    },
    {
      "target": "registry.npmjs.org",
      "group": "安装与插件",
      "note": "按安装方式、仓库和插件触发的共享服务。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,registry.npmjs.org,🧠 Claude"
    },
    {
      "target": "storage.googleapis.com",
      "group": "安装与插件",
      "note": "按安装方式、仓库和插件触发的共享服务。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,storage.googleapis.com,🧠 Claude"
    },
    {
      "target": "formulae.brew.sh",
      "group": "安装与插件",
      "note": "按安装方式、仓库和插件触发的共享服务。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,formulae.brew.sh,🧠 Claude"
    },
    {
      "target": "*-review.googlesource.com",
      "group": "安装与插件",
      "note": "按安装方式、仓库和插件触发的共享服务。",
      "kind": "DOMAIN-WILDCARD",
      "covered": [],
      "rule": "DOMAIN-REGEX,^[a-z0-9-]+\\-review\\.googlesource\\.com$,🧠 Claude"
    },
    {
      "target": "fonts.googleapis.com",
      "group": "Artifact 资源",
      "note": "Artifact 可选字体和脚本，共享 CDN。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,fonts.googleapis.com,🧠 Claude"
    },
    {
      "target": "fonts.gstatic.com",
      "group": "Artifact 资源",
      "note": "Artifact 可选字体和脚本，共享 CDN。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,fonts.gstatic.com,🧠 Claude"
    },
    {
      "target": "cdnjs.cloudflare.com",
      "group": "Artifact 资源",
      "note": "Artifact 可选字体和脚本，共享 CDN。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,cdnjs.cloudflare.com,🧠 Claude"
    },
    {
      "target": "cdn.jsdelivr.net",
      "group": "Artifact 资源",
      "note": "Artifact 可选字体和脚本，共享 CDN。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,cdn.jsdelivr.net,🧠 Claude"
    },
    {
      "target": "cdn.tailwindcss.com",
      "group": "Artifact 资源",
      "note": "Artifact 可选字体和脚本，共享 CDN。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,cdn.tailwindcss.com,🧠 Claude"
    },
    {
      "target": "code.jquery.com",
      "group": "Artifact 资源",
      "note": "Artifact 可选字体和脚本，共享 CDN。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,code.jquery.com,🧠 Claude"
    },
    {
      "target": "unpkg.com",
      "group": "Artifact 资源",
      "note": "Artifact 可选字体和脚本，共享 CDN。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,unpkg.com,🧠 Claude"
    },
    {
      "target": "aws-external-anthropic.{region}.api.aws",
      "group": "Claude on AWS",
      "note": "按实际使用的 AWS 区域实例化。",
      "kind": "模板",
      "covered": [],
      "rule": "DOMAIN-REGEX,^aws\\-external\\-anthropic\\.[a-z0-9-]+\\.api\\.aws$,🧠 Claude"
    },
    {
      "target": "bedrock-mantle.{region}.api.aws",
      "group": "Bedrock",
      "note": "仅适用于 Bedrock 路径。",
      "kind": "模板",
      "covered": [],
      "rule": "DOMAIN-REGEX,^bedrock\\-mantle\\.[a-z0-9-]+\\.api\\.aws$,🧠 Claude"
    },
    {
      "target": "bedrock-runtime.{region}.amazonaws.com",
      "group": "Bedrock",
      "note": "仅适用于 Bedrock 路径。",
      "kind": "模板",
      "covered": [],
      "rule": "DOMAIN-REGEX,^bedrock\\-runtime\\.[a-z0-9-]+\\.amazonaws\\.com$,🧠 Claude"
    },
    {
      "target": "claude.googleapis.com",
      "group": "Google Cloud",
      "note": "区分 Anthropic 管理入口和 Google 管理入口。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,claude.googleapis.com,🧠 Claude"
    },
    {
      "target": "aiplatform.googleapis.com",
      "group": "Google Cloud",
      "note": "区分 Anthropic 管理入口和 Google 管理入口。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,aiplatform.googleapis.com,🧠 Claude"
    },
    {
      "target": "aiplatform.us.rep.googleapis.com",
      "group": "Google Cloud",
      "note": "区分 Anthropic 管理入口和 Google 管理入口。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,aiplatform.us.rep.googleapis.com,🧠 Claude"
    },
    {
      "target": "aiplatform.eu.rep.googleapis.com",
      "group": "Google Cloud",
      "note": "区分 Anthropic 管理入口和 Google 管理入口。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,aiplatform.eu.rep.googleapis.com,🧠 Claude"
    },
    {
      "target": "{region}-aiplatform.googleapis.com",
      "group": "Google Cloud",
      "note": "区分 Anthropic 管理入口和 Google 管理入口。",
      "kind": "模板",
      "covered": [],
      "rule": "DOMAIN-REGEX,^[a-z0-9-]+\\-aiplatform\\.googleapis\\.com$,🧠 Claude"
    },
    {
      "target": "{resource}.services.ai.azure.com",
      "group": "Microsoft Foundry",
      "note": "具体资源的 /anthropic/ 路径。",
      "kind": "模板",
      "covered": [],
      "pending": true
    },
    {
      "target": "www.youtube.com",
      "group": "Intercom 可选嵌入",
      "note": "第三方视频嵌入，仅在加载对应内容时使用。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,www.youtube.com,🧠 Claude"
    },
    {
      "target": "player.vimeo.com",
      "group": "Intercom 可选嵌入",
      "note": "第三方视频嵌入，仅在加载对应内容时使用。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,player.vimeo.com,🧠 Claude"
    },
    {
      "target": "fast.wistia.net",
      "group": "Intercom 可选嵌入",
      "note": "第三方视频嵌入，仅在加载对应内容时使用。",
      "kind": "DOMAIN",
      "covered": [],
      "rule": "DOMAIN,fast.wistia.net,🧠 Claude"
    },
    {
      "target": "ant.dev",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。",
      "kind": "DOMAIN",
      "covered": [
        33
      ]
    },
    {
      "target": "anthropic.com",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。",
      "kind": "DOMAIN",
      "covered": [
        2,
        5,
        33
      ]
    },
    {
      "target": "anthropic.team",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。",
      "kind": "DOMAIN",
      "covered": [
        33
      ]
    },
    {
      "target": "antspace.dev",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。",
      "kind": "DOMAIN",
      "covered": [
        33
      ]
    },
    {
      "target": "chatbotclaude.com",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。",
      "kind": "DOMAIN",
      "covered": [
        33
      ]
    },
    {
      "target": "clau.de",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。",
      "kind": "DOMAIN",
      "covered": [
        7,
        33
      ]
    },
    {
      "target": "claude.dev",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。",
      "kind": "DOMAIN",
      "covered": [
        33
      ]
    },
    {
      "target": "claude.new",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。",
      "kind": "DOMAIN",
      "covered": [
        33
      ]
    },
    {
      "target": "claude.site",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。",
      "kind": "DOMAIN",
      "covered": [
        33
      ]
    },
    {
      "target": "claudeacademy.com",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。",
      "kind": "DOMAIN",
      "covered": [
        33
      ]
    },
    {
      "target": "claudemcpclient.com",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。",
      "kind": "DOMAIN",
      "covered": [
        8,
        33
      ]
    },
    {
      "target": "claudemcpcontent.com",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。",
      "kind": "DOMAIN",
      "covered": [
        9,
        33
      ]
    },
    {
      "target": "claudepages.dev",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。",
      "kind": "DOMAIN",
      "covered": [
        33
      ]
    },
    {
      "target": "claudestudio.com",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。",
      "kind": "DOMAIN",
      "covered": [
        33
      ]
    },
    {
      "target": "claudeusercontent.com",
      "group": "Anthropic 规则集",
      "note": "GEOSITE 快照中的后缀条目。",
      "kind": "DOMAIN",
      "covered": [
        6,
        33
      ]
    },
    {
      "target": "160.79.104.0/23",
      "group": "Anthropic 入站",
      "kind": "IP-CIDR",
      "covered": [
        34
      ],
      "note": "客户端访问 API／Console 的目的段。",
      "activeExtra": false
    },
    {
      "target": "153.61.224.0/22",
      "group": "Anthropic 入站",
      "kind": "IP-CIDR",
      "covered": [],
      "note": "客户端访问 API／Console 的目的段。",
      "activeExtra": true
    },
    {
      "target": "2607:6bc0::/48",
      "group": "Anthropic 入站",
      "kind": "IP-CIDR6",
      "covered": [
        35
      ],
      "note": "客户端访问 API／Console 的目的段。",
      "activeExtra": false
    },
    {
      "target": "34.120.214.181/32",
      "group": "Statsig 入站",
      "kind": "IP-CIDR",
      "covered": [],
      "note": "厂商共享 API 入口。",
      "activeExtra": false,
      "rule": "IP-CIDR,34.120.214.181/32,🧠 Claude,no-resolve"
    },
    {
      "target": "34.128.128.0/29",
      "group": "Statsig 入站",
      "kind": "IP-CIDR",
      "covered": [],
      "note": "厂商共享 API 入口。",
      "activeExtra": false,
      "rule": "IP-CIDR,34.128.128.0/29,🧠 Claude,no-resolve"
    },
    {
      "target": "34.160.81.0/32",
      "group": "Sentry 事件入口",
      "kind": "IP-CIDR",
      "covered": [],
      "note": "共享组织事件接收端点。",
      "activeExtra": false,
      "rule": "IP-CIDR,34.160.81.0/32,🧠 Claude,no-resolve"
    },
    {
      "target": "34.102.210.18/32",
      "group": "Sentry 事件入口",
      "kind": "IP-CIDR",
      "covered": [],
      "note": "共享组织事件接收端点。",
      "activeExtra": false,
      "rule": "IP-CIDR,34.102.210.18/32,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:5e8a::/64",
      "group": "Sentry 事件入口",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享组织事件接收端点。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:5e8a::/64,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:7edb::/64",
      "group": "Sentry 事件入口",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享组织事件接收端点。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:7edb::/64,🧠 Claude,no-resolve"
    },
    {
      "target": "34.149.66.128/26",
      "group": "Datadog US5 日志",
      "kind": "IP-CIDR",
      "covered": [],
      "note": "共享 US5 日志入口。",
      "activeExtra": false,
      "rule": "IP-CIDR,34.149.66.128/26,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:658::/128",
      "group": "Datadog US5 日志",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享 US5 日志入口。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:658::/128,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:3084::/128",
      "group": "Datadog US5 日志",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享 US5 日志入口。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:3084::/128,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:3ff3::/128",
      "group": "Datadog US5 日志",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享 US5 日志入口。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:3ff3::/128,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:5a37::/128",
      "group": "Datadog US5 日志",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享 US5 日志入口。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:5a37::/128,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:5a5a::/128",
      "group": "Datadog US5 日志",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享 US5 日志入口。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:5a5a::/128,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:635b::/128",
      "group": "Datadog US5 日志",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享 US5 日志入口。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:635b::/128,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:778c::/128",
      "group": "Datadog US5 日志",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享 US5 日志入口。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:778c::/128,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:8a8e::/128",
      "group": "Datadog US5 日志",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享 US5 日志入口。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:8a8e::/128,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:a954::/128",
      "group": "Datadog US5 日志",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享 US5 日志入口。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:a954::/128,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:b7a3::/128",
      "group": "Datadog US5 日志",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享 US5 日志入口。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:b7a3::/128,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:c6b2::/128",
      "group": "Datadog US5 日志",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享 US5 日志入口。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:c6b2::/128,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:c7b8::/128",
      "group": "Datadog US5 日志",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享 US5 日志入口。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:c7b8::/128,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:d24e::/128",
      "group": "Datadog US5 日志",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享 US5 日志入口。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:d24e::/128,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:e402::/128",
      "group": "Datadog US5 日志",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享 US5 日志入口。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:e402::/128,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:e7bf::/128",
      "group": "Datadog US5 日志",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享 US5 日志入口。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:e7bf::/128,🧠 Claude,no-resolve"
    },
    {
      "target": "2600:1901:0:fd32::/128",
      "group": "Datadog US5 日志",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "共享 US5 日志入口。",
      "activeExtra": false,
      "rule": "IP-CIDR6,2600:1901:0:fd32::/128,🧠 Claude,no-resolve"
    },
    {
      "target": "198.41.192.0/19",
      "group": "Cloudflare MCP Tunnel",
      "kind": "IP-CIDR",
      "covered": [],
      "note": "仅适用于连接器到边缘的 TCP / UDP 7844。",
      "activeExtra": false,
      "rule": "AND,((DST-PORT,7844),(IP-CIDR,198.41.192.0/19,no-resolve)),🧠 Claude"
    },
    {
      "target": "2606:4700:a0::/44",
      "group": "Cloudflare MCP Tunnel",
      "kind": "IP-CIDR6",
      "covered": [],
      "note": "仅适用于连接器到边缘的 TCP / UDP 7844。",
      "activeExtra": false,
      "rule": "AND,((DST-PORT,7844),(IP-CIDR6,2606:4700:a0::/44,no-resolve)),🧠 Claude"
    }
  ]
};
