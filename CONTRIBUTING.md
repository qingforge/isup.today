# Contributing to isup.today

Thanks for helping. Issues and discussion are welcome in **English or Chinese** (欢迎用中文提 issue); code, comments
and commit messages are in English.

## What to send, and how

| Change | How |
|---|---|
| Data fixes (a wrong IP range, status source, service host or label) | Pull request |
| Translations (`public/i18n/`) | Pull request |
| Bug fixes | Pull request, ideally with a test that fails before the fix |
| New services | [New service issue](https://github.com/qingforge/isup.today/issues/new?template=new-service.yml) first |
| UI changes and new features | Open an issue first, so we agree on the approach before you build it |

Wrong location for an IP address? Use the "Wrong location? Report it" form on the site's IP page rather than posting
the address in a public issue.

## Local setup

Requires Node.js 22+.

```sh
npm ci
npm run db:migrate:local
npm run dev                 # http://localhost:8787
```

Before you push:

```sh
npm run check               # lint, asset checks, unit tests
npm run test:e2e            # Playwright against wrangler dev (Chromium)
```

If you change `pipeline/` (the IP database builder, Rust), also run `cargo test` in `pipeline/`.

Steps that are easy to miss:

- After any change under `public/`, run `npm run check:assets -- --fix`. It updates the service worker's cache name, the
  `modulepreload` tags and `public/section-modules.js`; `npm run check` fails until you do.
- Code only one group of pages needs is loaded with that group (`sectionsOf` in `public/routes.js`, `public/sections.js`),
  not from `index.html`.
- Every string goes into all three of `public/i18n/en.json`, `zh.json` and `es.json` with the same keys. If you cannot
  translate, copy the English and say so in the PR.
- A new page needs both `public/routes.js` (client) and `worker/pages.mjs` (server, sitemap).
- If the IP database format changes, regenerate `test/fixtures/ipdb-mini.bin` and its expectations with
  `cargo run --manifest-path pipeline/Cargo.toml -- fixture test/fixtures`.
- Self-hosting is covered in [docs/self-hosting.md](docs/self-hosting.md).

## What reviews check

These come from [AGENTS.md](AGENTS.md). No linter can enforce them, so reviewers do:

- **Subrequest budget.** Workers Free allows 50 subrequests per invocation, D1 and Cache API calls included. A new
  fan-out (cron work, a loop of fetches) needs a stated budget and a unit test that counts its calls, like
  `test/unit/cron-budget.test.mjs`.
- **No data the site does not have.** No sample, placeholder or guessed values. A feature without a real source stays
  hidden or says there is no data.
- **Claim only what the evidence shows, and where it was seen.** A failed probe is "unreachable from <place>". Answers
  that are all HTTP 403 are a likely regional refusal, not a block.
- **Visitors' addresses stay in their browser.** The server does not log or store addresses it is asked about. The one
  exception is the explicit location measurement, which says it keeps the address for 90 days.
- **Colour means status.** The per-section navigation colours are the owner's choice; do not change them.
- **Migrations are append-only.** Never edit a shipped file in `migrations/`; add the next numbered one.

Files under `migrations/`, `public/data/`, `.github/`, `wrangler.jsonc` and `AGENTS.md` need a review from the
maintainer (see `.github/CODEOWNERS`).

## Sign your commits (DCO)

Contributions are accepted under the [Developer Certificate of Origin](https://developercertificate.org/). Sign off
each commit to certify that you wrote it or otherwise have the right to submit it under the project's license
(AGPL-3.0-only):

```sh
git commit -s
```

This adds a `Signed-off-by: Your Name <you@example.com>` line. A check on every pull request looks for it. To sign off
commits you already made:

```sh
git rebase --signoff origin/main
```

## Security

Do not open public issues for vulnerabilities. See [SECURITY.md](SECURITY.md).

## Conduct

This project follows the [Code of Conduct](CODE_OF_CONDUCT.md).
