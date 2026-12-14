# isup.today

A Cloudflare Worker (`worker/`) serving a no-build ES-module site (`public/`), with D1 (`migrations/`). `npm run check`
(lint, asset integrity, unit tests) is the gate, and its messages say how to fix what they report. `npm run test:e2e`
drives the real site in Chromium.

What no check can decide for you:

- Workers Free limits are the design budget: 50 subrequests per invocation, D1 and Cache API calls included. Give any
  new fan-out a budget and a unit test that counts its fetches, as the cron tests do.
- Never show data the site does not have. A feature without a real source stays hidden or says there is no data; no
  samples or placeholders.
- Claim only what the evidence shows, and say where it was observed from: a failed probe is "unreachable from <place>",
  answers that are all HTTP 403 are a likely regional refusal, not a block.
- Addresses a visitor checks stay in their browser unless they share them; the server neither logs nor stores addresses
  it is asked about. The one exception is a location measurement the visitor starts (`POST /api/ip/{ip}/verify`): the
  page says next to the button that the address, its network and the result are kept for 90 days, and nothing else may
  be stored without the same notice and a retention limit.
- The per-section navigation colours are the owner's choice; everywhere else colour means status.
- A shipped migration is never edited; add the next numbered one.
