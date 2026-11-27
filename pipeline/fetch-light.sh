#!/usr/bin/env bash
# Downloads the sources of the daily light build into an empty directory given as $1.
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
      --retry 2 --retry-delay 5 --retry-all-errors --connect-timeout 20 --max-time 300 --max-filesize 209715200 \
      --user-agent 'isup.today ipdb builder (+https://isup.today/about)' \
      --output "$dir/$name" "$url"; then
      local host=${url#https://}
      echo "fetched $name from ${host%%/*} ($(wc -c <"$dir/$name") bytes)"
      return 0
    fi
    echo "could not fetch $name from $url" >&2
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
