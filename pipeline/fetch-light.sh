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

# Geolocation databases are large and change slowly, so each is downloaded once a month. $GEO_CACHE keeps the copies
# between runs (.github/workflows/ipdb.yml), each with the month it was downloaded in. While a download fails, the build
# uses the copy it has and the next run asks again.
cache_dir=${GEO_CACHE:-}
cache_dir=${cache_dir/#\~/$HOME}
month=$(date -u +%Y-%m)
last_month=$(date -u -d "$month-01 -1 month" +%Y-%m)
# cached NAME COMMAND...: fails only when the download does and there is no copy.
cached() {
  local name=$1 copy=$cache_dir/$1 from; shift
  if [ -z "$cache_dir" ]; then "$@"; return; fi
  from=$(cat "$copy.month" 2>/dev/null || true)
  if [ -s "$copy" ] && [ "$from" = "$month" ]; then
    echo "cached $name"
  elif "$@"; then
    mkdir -p "$cache_dir" && cp "$dir/$name" "$copy.new" && mv "$copy.new" "$copy" && echo "$month" > "$copy.month"
    return
  elif [ -s "$copy" ]; then
    echo "::warning::$name could not be downloaded; this build uses the copy from ${from:-an earlier month}"
  else
    return 1
  fi
  cp "$copy" "$dir/$name"
}
# with_token VARIABLE NAME COMMAND...: a database whose token is not set (forks) is left out. Where it is set, a build
# without the database would place many addresses worse, so it stops here and the published version stays.
with_token() {
  local variable=$1 name=$2; shift
  if [ -z "${!variable:-}" ]; then echo "optional source $name skipped ($variable not set)" >&2; return; fi
  cached "$@" || { echo "::error::$name could not be downloaded, and there is no earlier copy to build with" >&2; exit 1; }
}

dbip() { fetch dbip-city-lite.csv.gz "https://download.db-ip.com/free/dbip-city-lite-$1.csv.gz"; }
# On the 1st this month's file may not be out yet.
cached dbip-city-lite.csv.gz dbip "$month" || dbip "$last_month"

ip2location() {
  # No slash before the "?": the service answers 404 to "/download/?".
  fetch ip2location.zip "https://www.ip2location.com/download?token=${IP2LOCATION_TOKEN}&file=DB11LITECSVIPV6" || return 1
  # The service answers errors as a short text body; only a real archive with the CSV is accepted.
  unzip -p "$dir/ip2location.zip" '*.CSV' > "$dir/ip2location-lite-db11.csv" 2>/dev/null && [ -s "$dir/ip2location-lite-db11.csv" ] \
    || { echo "IP2Location download is not a database archive: $(head -c 120 "$dir/ip2location.zip")" >&2; rm -f "$dir/ip2location-lite-db11.csv"; return 1; }
  rm -f "$dir/ip2location.zip"
}
with_token IP2LOCATION_TOKEN ip2location-lite-db11.csv ip2location

ipinfo() {
  fetch ipinfo-lite.csv.gz "https://ipinfo.io/data/ipinfo_lite.csv.gz?token=${IPINFO_TOKEN}" || return 1
  gzip -t "$dir/ipinfo-lite.csv.gz" 2>/dev/null || { echo "IPinfo download is not gzip" >&2; rm -f "$dir/ipinfo-lite.csv.gz"; return 1; }
}
with_token IPINFO_TOKEN ipinfo-lite.csv.gz ipinfo

# Operator geofeeds (RFC 8805), published by the networks themselves.
optional geofeed-starlink.csv https://geoip.starlinkisp.net/feed.csv
optional geofeed-digitalocean.csv https://digitalocean.com/geo/google.csv
optional geofeed-linode.csv https://geoip.linode.com/
optional geofeed-apple-private-relay.csv https://mask-api.icloud.com/egress-ip-ranges.csv

# Ground truth for the quality report: connected RIPE Atlas probes with their stated positions.
atlas() {
  local url="https://atlas.ripe.net/api/v2/probes/?status=1&page_size=500&fields=id,address_v4,address_v6,country_code,geometry,is_anchor"
  : > "$dir/atlas-probes.jsonl"
  while [ -n "$url" ] && [ "$url" != "null" ]; do
    curl --fail --silent --show-error --proto '=https' --max-time 120 --retry 2 -o "$dir/atlas-page.json" "$url" || return 1
    jq -c '.results[]' "$dir/atlas-page.json" >> "$dir/atlas-probes.jsonl"
    url=$(jq -r '.next' "$dir/atlas-page.json")
  done
  rm -f "$dir/atlas-page.json"
  echo "fetched atlas-probes.jsonl ($(wc -l <"$dir/atlas-probes.jsonl") probes)"
}
atlas || { rm -f "$dir/atlas-probes.jsonl"; echo "optional source atlas-probes.jsonl skipped" >&2; }

# Names for every ASN (RIPE NCC's list covers all registries) and Azure's regional ranges, whose download URL
# changes weekly and is read from Microsoft's download page.
optional asn-names.txt https://ftp.ripe.net/ripe/asnames/asn.txt
azure_url=$(curl --fail --silent --proto '=https' --max-time 60 --location 'https://www.microsoft.com/en-us/download/details.aspx?id=56519' \
  | grep -o 'https://download\.microsoft\.com/download/[A-Za-z0-9/._-]*ServiceTags_Public_[0-9]*\.json' | head -1 || true)
if [ -n "$azure_url" ]; then optional azure-service-tags.json "$azure_url"; else echo "optional source azure-service-tags.json skipped (no link)" >&2; fi

# Whois dumps: geofeed references (RFC 9092) and Chinese carrier netnames (pipeline: ipdb discover).
optional ripe.db.inetnum.gz https://ftp.ripe.net/ripe/dbase/split/ripe.db.inetnum.gz
optional ripe.db.inet6num.gz https://ftp.ripe.net/ripe/dbase/split/ripe.db.inet6num.gz
optional apnic.db.inetnum.gz https://ftp.apnic.net/apnic/whois/apnic.db.inetnum.gz
optional apnic.db.inet6num.gz https://ftp.apnic.net/apnic/whois/apnic.db.inet6num.gz
