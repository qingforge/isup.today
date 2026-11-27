#!/usr/bin/env bash
# Downloads the sources of the daily light build into an empty directory given as $1.
# Downloads are data only: nothing in the directory is executed.
set -euo pipefail
dir=${1:?usage: fetch-light.sh DIR}
mkdir -p "$dir"

fetch() {
  local name=$1 url=$2
  curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 \
    --retry 4 --retry-delay 5 --retry-all-errors --max-time 300 --max-filesize 209715200 \
    --user-agent 'isup.today ipdb builder (+https://isup.today/about)' \
    --output "$dir/$name" "$url"
  echo "fetched $name ($(wc -c <"$dir/$name") bytes)"
}

fetch iana-ipv4-special-registry.csv https://www.iana.org/assignments/iana-ipv4-special-registry/iana-ipv4-special-registry-1.csv
fetch iana-ipv6-special-registry.csv https://www.iana.org/assignments/iana-ipv6-special-registry/iana-ipv6-special-registry-1.csv
fetch delegated-afrinic-extended-latest https://ftp.afrinic.net/pub/stats/afrinic/delegated-afrinic-extended-latest
fetch delegated-apnic-extended-latest https://ftp.apnic.net/stats/apnic/delegated-apnic-extended-latest
fetch delegated-arin-extended-latest https://ftp.arin.net/pub/stats/arin/delegated-arin-extended-latest
fetch delegated-lacnic-extended-latest https://ftp.lacnic.net/pub/stats/lacnic/delegated-lacnic-extended-latest
fetch delegated-ripencc-extended-latest https://ftp.ripe.net/pub/stats/ripencc/delegated-ripencc-extended-latest
fetch aws-ip-ranges.json https://ip-ranges.amazonaws.com/ip-ranges.json
fetch gcp-cloud.json https://www.gstatic.com/ipranges/cloud.json
fetch oracle-public-ip-ranges.json https://docs.oracle.com/en-us/iaas/tools/public_ip_ranges.json
fetch cloudflare-ips-v4.txt https://www.cloudflare.com/ips-v4
fetch cloudflare-ips-v6.txt https://www.cloudflare.com/ips-v6
fetch fastly-public-ip-list.json https://api.fastly.com/public-ip-list
