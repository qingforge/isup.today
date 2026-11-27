#!/usr/bin/env bash
# Downloads the sources of the daily build into an empty directory given as $1.
# Downloads are data only: nothing in the directory is executed.
set -euo pipefail
dir=${1:?usage: fetch-light.sh DIR}
mkdir -p "$dir"

# fetch NAME URL [FALLBACK_URL...]: tries each URL in turn. Some registries refuse TLS from cloud CI ranges
# (ftp.afrinic.net resets GitHub-hosted runners), so registry files fall back to RIPE NCC's mirror of all RIR stats.
fetch() {
  local name=$1; shift
  local url
  for url in "$@"; do
    if curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 \
      --retry 2 --retry-delay 5 --retry-all-errors --connect-timeout 20 --max-time 900 --max-filesize 1073741824 \
      --user-agent 'isup.today ipdb builder (+https://isup.today/about)' \
      "${extra_headers[@]}" --output "$dir/$name" "$url"; then
      local host=${url#https://}
      echo "fetched $name from ${host%%/*} ($(wc -c <"$dir/$name") bytes)"
      return 0
    fi
    echo "could not fetch $name from $url" >&2
  done
  return 1
}

extra_headers=()
# Optional sources only add names; a failure is logged and the build goes on without them.
optional() { fetch "$@" || { rm -f "$dir/$1"; echo "optional source $1 skipped" >&2; }; }

# The newest RouteViews route-views2 RIB of this month (or of last month, early on the 1st).
routeviews_rib() {
  local month listing
  for month in "$(date -u +%Y.%m)" "$(date -u -d '-1 month' +%Y.%m)"; do
    listing=$(curl --fail --silent --proto '=https' --max-time 60 "https://archive.routeviews.org/bgpdata/$month/RIBS/" || true)
    file=$(grep -o 'rib\.[0-9]\{8\}\.[0-9]\{4\}\.bz2' <<<"$listing" | sort -u | tail -1 || true)
    if [ -n "$file" ]; then echo "https://archive.routeviews.org/bgpdata/$month/RIBS/$file"; return 0; fi
  done
  return 1
}

mirror=https://ftp.ripe.net/pub/stats
fetch iana-ipv4-special-registry.csv https://www.iana.org/assignments/iana-ipv4-special-registry/iana-ipv4-special-registry-1.csv
fetch iana-ipv6-special-registry.csv https://www.iana.org/assignments/iana-ipv6-special-registry/iana-ipv6-special-registry-1.csv
fetch delegated-afrinic-extended-latest https://ftp.afrinic.net/pub/stats/afrinic/delegated-afrinic-extended-latest \
  $mirror/afrinic/delegated-afrinic-extended-latest
fetch delegated-apnic-extended-latest https://ftp.apnic.net/stats/apnic/delegated-apnic-extended-latest \
  $mirror/apnic/delegated-apnic-extended-latest
fetch delegated-arin-extended-latest https://ftp.arin.net/pub/stats/arin/delegated-arin-extended-latest \
  $mirror/arin/delegated-arin-extended-latest
fetch delegated-lacnic-extended-latest https://ftp.lacnic.net/pub/stats/lacnic/delegated-lacnic-extended-latest \
  $mirror/lacnic/delegated-lacnic-extended-latest
fetch delegated-ripencc-extended-latest https://ftp.ripe.net/pub/stats/ripencc/delegated-ripencc-extended-latest
fetch aws-ip-ranges.json https://ip-ranges.amazonaws.com/ip-ranges.json
fetch gcp-cloud.json https://www.gstatic.com/ipranges/cloud.json
fetch oracle-public-ip-ranges.json https://docs.oracle.com/en-us/iaas/tools/public_ip_ranges.json
fetch cloudflare-ips-v4.txt https://www.cloudflare.com/ips-v4
fetch cloudflare-ips-v6.txt https://www.cloudflare.com/ips-v6
fetch fastly-public-ip-list.json https://api.fastly.com/public-ip-list

# Routing: two full-table collectors (RIPE RIS rrc00 and RouteViews route-views2; RIS rrc01 if RouteViews is down)
# and the RPKI validated ROA payloads published by the rpki-client project.
mkdir -p "$dir/rib"
fetch rib/rrc00.bview.gz https://data.ris.ripe.net/rrc00/latest-bview.gz
if rv=$(routeviews_rib) && fetch rib/route-views2.rib.bz2 "$rv"; then :; else
  fetch rib/rrc01.bview.gz https://data.ris.ripe.net/rrc01/latest-bview.gz
fi
fetch vrps.json https://console.rpki-client.org/vrps.json

# ASN names: registry aut-num and organisation objects, and PeeringDB network names.
optional ripe.db.aut-num.gz https://ftp.ripe.net/ripe/dbase/split/ripe.db.aut-num.gz
optional ripe.db.organisation.gz https://ftp.ripe.net/ripe/dbase/split/ripe.db.organisation.gz
optional apnic.db.aut-num.gz https://ftp.apnic.net/apnic/whois/apnic.db.aut-num.gz
optional apnic.db.organisation.gz https://ftp.apnic.net/apnic/whois/apnic.db.organisation.gz
optional afrinic.db.gz https://ftp.afrinic.net/pub/dbase/afrinic.db.gz
if [ -n "${PEERINGDB_API_KEY:-}" ]; then extra_headers=(--header "Authorization: Api-Key $PEERINGDB_API_KEY"); fi
optional peeringdb-net.json 'https://www.peeringdb.com/api/net?fields=asn,name,info_type'
extra_headers=()
