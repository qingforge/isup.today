# Self-hosting (without the IP database)

This guide runs your own copy of isup.today on a Cloudflare account. It covers the Worker, the site, cloud status,
alerts and the network tools. It does **not** give you the site's IP database: that has to be built by you (see
[The IP database](#the-ip-database)), and everything that depends on it stays empty until you do.

Questions are welcome in English or Chinese in [GitHub issues](https://github.com/qingforge/isup.today/issues).

## 1. Create the Cloudflare resources

Names below match `wrangler.jsonc`. If you change a name, change it there too.

| Resource | Binding | Command | Needed for |
|---|---|---|---|
| D1 database | `OBSERVATIONS` | `npx wrangler d1 create isup-observations` | Cloud status history, alerts, votes, suggestions, region probes. Required |
| KV namespace | `SHARE_RESULTS` | `npx wrangler kv namespace create SHARE_RESULTS` | Shared result links. Required |
| Queue | `ALERT_QUEUE` | `npx wrangler queues create isup-alert-deliveries` | Alert delivery. Required by the config, even with alerts off |
| Durable Object | `VANTAGE` | Created by `wrangler deploy` (SQLite class `VantageProbe`) | Multi-region probe experiment |
| R2 bucket | `IPDB` | `npx wrangler r2 bucket create isup-ipdb` | The IP database. Optional: create it empty, or delete the `r2_buckets` entry |
| Rate limits | `PROBE_CREATE` … `IP_BULK` | None: declared in `wrangler.jsonc` | Abuse limits on write and probe endpoints |

The Worker has four cron triggers (`* * * * *`, `*/2`, `*/15`, `7-59/15`). Cron triggers count against a per-account
limit (five on Workers Free), so check that your account has four free before you deploy.

Every scheduled run is sized to the Workers Free limit of 50 subrequests (D1 and Cache API calls included). The tests in
`test/unit/cron-budget.test.mjs` count them; keep them passing if you change a cron.

## 2. Apply the migrations

Migrations live in `migrations/` and are applied in numeric order. Wrangler records which ones have run, so the same
command is safe to repeat:

```sh
npx wrangler d1 migrations apply OBSERVATIONS --remote
```

Never edit a migration that has been applied anywhere; add the next numbered file instead. Locally, use
`npm run db:migrate:local`.

## 3. Configure

### Variables

Set these in `wrangler.jsonc` under `vars` (or let the Deploy workflow set them, see below).

| Variable | Default | Purpose |
|---|---|---|
| `SITE_ORIGIN` | `https://isup.today` | Your public origin. Used for canonical and sitemap URLs, links in alerts, and the cache keys the crons fill. Must be `https://` |
| `PORT_SCAN_TARGETS` | `isup.today` | Comma-separated hostnames or public IPs the port scanner accepts. Set it to hosts you are allowed to scan, usually only your own |
| `IPDB_REPO` | `qingforge/isup.today` | Repository whose `ipdb.yml` the Worker dispatches when the IP database is stale |

### Secrets

Set with `npx wrangler secret put NAME`. Locally, put them in an uncommitted `.dev.vars` file.

| Secret | Purpose |
|---|---|
| `FEEDBACK_SALT` | Salt for the hashed reporter id on IP-location feedback. Set a long random value (`openssl rand -hex 32`); without it a public default is used and the hashes can be reversed by guessing addresses |
| `OBSERVE_TOKEN` | Globalping token. Enables continuous independent observations and doubles the region-probe rate |
| `GLOBALPING_TOKEN` | Globalping token for the IP location measurement (`/api/ip/{ip}/verify`) |
| `GITHUB_DISPATCH_TOKEN` | Fine-grained token with Actions read and write on `IPDB_REPO`, used to start an IP database build |
| `IPDB_ORIGIN`, `IPDB_ORIGIN_KEY` | Optional tiered origin in front of the R2 bucket (see `worker/ipdb.mjs`) |
| `ALERT_*` | Alert channels. See [Alerts configuration](../README.md#-alerts-configuration) |

Alerts and observations are off unless their secrets are set. With both on, the Worker refreshes the most expensive
cloud providers from the `*/15` cron instead of the `*/2` one, so they can show as stale for a few minutes; that is
expected.

## 4. Deploy

**From your machine:** set the D1 database id and KV namespace id in `wrangler.jsonc`, then run `npm run deploy`. It
runs `npm run check` first.

**From GitHub Actions (`deploy.yml`):** in a fork, the deploy job is skipped until you opt in, so pushing to a fork only
runs CI. To deploy from your fork:

1. Add the repository secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_ID` and
   `CLOUDFLARE_KV_ID`.
2. Add the repository variables `DEPLOY_ENABLED` = `true` and `SITE_ORIGIN` = your origin.
3. Run the Deploy workflow manually with **Apply D1 migrations** checked the first time, and again whenever a new
   migration lands.

The workflow writes `SITE_ORIGIN`, `IPDB_REPO` (your repository) and `PORT_SCAN_TARGETS` (the host of `SITE_ORIGIN`)
into the deployed config, then smoke-tests `SITE_ORIGIN`.

## The IP database

The IP tool (`/api/ip`, `/api/prefix`, `/api/asn`, bulk lookups and location measurement) reads a binary database from
the private R2 bucket. It is built daily by `.github/workflows/ipdb.yml` from `pipeline/`.

- **It is not distributed.** It contains bulk RIR whois data, which RIPE NCC's terms do not allow redistributing. No
  build is published in this repository or on any public URL, and you must not publish yours either.
- **Keep the bucket private:** no `r2.dev` access and no public custom domain. `IPDB_ORIGIN` is only for a domain that
  checks `IPDB_ORIGIN_KEY`.
- **Building your own:** `ipdb.yml` uploads only when `DEPLOY_ENABLED` is `true` (or in the upstream repository). It
  needs the secrets it names (R2 keys, a Cloudflare token for the D1 sync, and optional enrichment tokens), and you are
  responsible for accepting each data source's terms. The format is documented in `pipeline/src/format.rs`.

### What stays empty without it

| Feature | Without the IP database |
|---|---|
| IP tool details from the site's database (`/api/ip`, `/api/prefix`, `/api/asn`, bulk) | Answers `ipdbUnavailable` (HTTP 503); the page says so |
| Location measurement (`/api/ip/{ip}/verify`) | Still measures, but has no database location to compare the result with |
| Location feedback | Stored in D1, but only a database build reads it |
| RIPEstat, reverse DNS, geofeed and network type hints | Work: they are fetched live |
| Egress checks, leak tests, speed test, cloud status, alerts | Work: they do not use the database |

The site never fills a missing source with sample data; a feature without its data says so.
