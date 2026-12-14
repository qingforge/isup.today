# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub:
**[Report a vulnerability](https://github.com/qingforge/isup.today/security/advisories/new)** (Security tab, "Report a
vulnerability"). Do not open a public issue, pull request or discussion for a security problem.

Include what you found, how to reproduce it, and what an attacker could do with it. This is a one-maintainer project; we aim to
acknowledge reports within a week. Please give us a reasonable time to fix the issue before you disclose it.

## Scope

Only the code in this repository and the deployment at https://isup.today are in scope. Areas we especially care
about:

- **Alert secrets and destinations:** encrypted webhook URLs, email and Telegram bindings, push subscriptions, and the
  keys that protect them (`ALERT_STORAGE_KEY`).
- **Outbound requests the Worker makes for visitors:** the port scanner's target allowlist (`PORT_SCAN_TARGETS`),
  geofeed and RDAP fetches, and anything that could turn the Worker into an open proxy or SSRF vector.
- **Rate limits** on write, probe and lookup endpoints.
- **Stored data:** shared results (`SHARE_RESULTS`), location measurements (`geo_checks`, kept for 90 days), location
  feedback, votes and service suggestions. Anything that stores or leaks a visitor's address beyond what the site
  discloses is a vulnerability.
- **The IP database bucket:** it must stay private (see [docs/self-hosting.md](docs/self-hosting.md)).

Out of scope: rate-limit or quota exhaustion of third-party services, findings that need a compromised device, and
reports produced only by automated scanners with no demonstrated impact.
