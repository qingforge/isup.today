#!/usr/bin/env python3
"""Correlate real HTTPS requests with read-only RouterOS and Mihomo observations."""

import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import http.client
import ipaddress
import json
import os
import re
import socket
import ssl
import time
from urllib.parse import urlencode, urlsplit


TARGETS = (
    "www.google.com", "www.bing.com", "www.baidu.com", "www.tiktok.com",
    "telegram.org", "www.instagram.com", "weixin.qq.com", "github.com",
    "gitee.com", "www.amazon.com", "www.taobao.com", "www.alipay.com",
)
CONTROLS = ("isup.today", "x.com", "registry.npmjs.org")
FIELDS = (
    "src-address,src-port,dst-address,dst-port,reply-src-address,reply-src-port,"
    "reply-dst-address,reply-dst-port,connection-mark,protocol,seen-reply,srcnat,dstnat"
)
MANAGEMENT_NETWORKS = tuple(map(ipaddress.ip_network, (
    "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "127.0.0.0/8", "fc00::/7", "::1/128",
)))
TLS = ssl.create_default_context()


def management(name, authorization, allow_http):
    url = os.environ.get(name)
    if not url:
        return None
    parsed = urlsplit(url)
    try:
        address = ipaddress.ip_address(parsed.hostname)
    except ValueError:
        raise ValueError(f"{name} must use a private or loopback IP") from None
    if not any(address in network for network in MANAGEMENT_NETWORKS):
        raise ValueError(f"{name} must use a private or loopback IP")
    if parsed.scheme != "https" and not (parsed.scheme == "http" and allow_http):
        raise ValueError(f"{name} requires HTTPS or explicit --allow-private-http")
    if parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in ("", "/"):
        raise ValueError(f"{name} must contain only scheme, private IP, and optional port")
    if not authorization:
        raise ValueError(f"{name} requires its authorization environment variable")
    return parsed, authorization


def read_management(endpoint, path, params=None):
    parsed, auth = endpoint
    connection_type = (http.client.HTTPSConnection if parsed.scheme == "https"
                       else http.client.HTTPConnection)
    connection = connection_type(parsed.hostname, parsed.port, timeout=4)
    try:
        if params:
            path += "?" + urlencode(params)
        connection.request("GET", path, headers={"Authorization": auth})
        response = connection.getresponse()
        if response.status != 200:
            raise ValueError(f"management HTTP {response.status}")
        return json.loads(response.read(8 * 1024 * 1024))
    finally:
        connection.close()


def endpoint_pair(row, name):
    raw = row.get(f"{name}-address", "")
    port = row.get(f"{name}-port")
    if not port and ":" in raw:
        raw, port = raw.rsplit(":", 1)
    return raw.strip("[]"), int(port or 0)


def gateway_match(router, source, destination, port_only=False):
    params = {".proplist": FIELDS, "protocol": "tcp", "src-port": source[1]}
    if not port_only:
        params["src-address"] = source[0]
    rows = read_management(router, "/rest/ip/firewall/connection", params)
    matches = [row for row in rows
               if endpoint_pair(row, "src") == source and endpoint_pair(row, "dst") == destination]
    return matches[0] if len(matches) == 1 else None


def mihomo_match(proxy, host, source):
    if proxy is None:
        return False
    tracks = read_management(proxy, "/connections")
    for track in tracks.get("connections") or []:
        meta = track.get("metadata") or {}
        if (meta.get("sourceIP") == source[0] and str(meta.get("sourcePort")) == str(source[1])
                and (meta.get("host") or meta.get("sniffHost") or "").lower() == host
                and str(meta.get("destinationPort")) == "443" and meta.get("network") == "tcp"):
            return True
    return False


def public_ip(value):
    try:
        result = ipaddress.ip_address(value)
        return str(result) if result.is_global and not result.is_multicast else None
    except ValueError:
        return None


def gateway_source(row, destination, proxy_observed):
    if proxy_observed or row and "proxy" in (row.get("connection-mark") or "").lower():
        return "proxy-exit-unobserved", None
    if not row:
        return "flow-unmatched", None
    if not public_ip(destination[0]) or endpoint_pair(row, "reply-src") != destination or row.get("dstnat") == "true":
        return "destination-translated", None
    candidate = public_ip(endpoint_pair(row, "reply-dst")[0])
    if not candidate:
        return "gateway-source-nonpublic", None
    if row.get("seen-reply") != "true" or row.get("srcnat") != "true":
        return "gateway-source-unconfirmed", None
    return "gateway-snat", candidate


def reflected_ip(response, host):
    if response.status != 200:
        return None
    body = response.read(8193).decode("utf-8", "replace")
    if len(body) > 8192 or not re.search(rf"(?m)^h={re.escape(host)}\r?$", body):
        return None
    match = re.search(r"(?m)^ip=([^\r\n]+)", body)
    return public_ip(match[1]) if match else None


def inspect(host, router, proxy):
    result = {"host": host}
    gateway = None
    proxy_observed = False
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as tcp:
        tcp.settimeout(7)
        tcp.connect((host, 443))
        source, destination = tcp.getsockname(), tcp.getpeername()

        def sample_gateway(port_only=False):
            try:
                return gateway_match(router, source, destination, port_only)
            except (OSError, ValueError, http.client.HTTPException):
                result["gatewayReadFailed"] = True
                return None

        with TLS.wrap_socket(tcp, server_hostname=host) as transport:
            # Sample while TLS is open. A server can close immediately after returning a response.
            gateway = sample_gateway()
            try:
                proxy_observed = mihomo_match(proxy, host, source)
            except (OSError, ValueError, http.client.HTTPException):
                result["proxyReadFailed"] = True
            path = "/cdn-cgi/trace" if host in CONTROLS else "/"
            transport.sendall(f"GET {path} HTTP/1.1\r\nHost: {host}\r\n"
                              "User-Agent: isup.today local gateway probe\r\nConnection: keep-alive\r\n\r\n".encode())
            with http.client.HTTPResponse(transport) as response:
                response.begin()
                result["http"] = response.status
                state, observed = gateway_source(gateway, destination, proxy_observed)
                if not result.get("proxyReadFailed"):
                    for port_only in (True, False, True):
                        if state not in ("flow-unmatched", "gateway-source-unconfirmed"):
                            break
                        time.sleep(0.25)
                        newer = sample_gateway(port_only)
                        if newer:
                            state, observed = gateway_source(newer, destination, proxy_observed)
                result["gatewayEvidence"] = state
                # Management access failure invalidates any conclusion that depended on excluding the proxy.
                if result.get("proxyReadFailed"):
                    observed = None
                    result["gatewayEvidence"] = "proxy-observation-unavailable"
                if host in CONTROLS:
                    remote = reflected_ip(response, host)
                    if remote:
                        result["matchesGateway"] = remote == observed if observed else None
                        return result, "remote-reflection", remote
                return result, result["gatewayEvidence"] if observed else None, observed


def run_target(host, router, proxy):
    try:
        return inspect(host, router, proxy)
    except (OSError, ValueError, http.client.HTTPException) as error:
        return {"host": host, "requestError": type(error).__name__}, None, None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--allow-private-http", action="store_true",
                        help="Allow the configured private management interfaces to use HTTP.")
    parser.add_argument("--include-public-ip", action="store_true", help="Include observed public IPs in local stdout.")
    parser.add_argument("--rounds", type=int, choices=(1, 2, 3), default=1,
                        help="Repeat the fixed set of probes. Group numbers are shared across rounds.")
    args = parser.parse_args()
    router_auth = os.environ.get("ISUP_ROUTEROS_AUTH", "")
    proxy_auth = os.environ.get("ISUP_MIHOMO_SECRET", "")
    try:
        router = management("ISUP_ROUTEROS_URL", "Basic " + base64.b64encode(router_auth.encode()).decode()
                            if router_auth else "", args.allow_private_http)
        proxy = management("ISUP_MIHOMO_URL", "Bearer " + proxy_auth if proxy_auth else "", args.allow_private_http)
        if not router:
            raise ValueError("ISUP_ROUTEROS_URL is required")
    except ValueError as error:
        parser.error(str(error))
    groups = {}
    with ThreadPoolExecutor(max_workers=2) as pool:
        for round_number in range(1, args.rounds + 1):
            for result, method, ip in pool.map(lambda host: run_target(host, router, proxy), TARGETS + CONTROLS):
                result["round"] = round_number
                if ip:
                    result["source"] = method
                    # Report the evidence type independently. A gateway source is not a remote reflection.
                    result["group"] = groups.setdefault(ip, len(groups) + 1)
                    if args.include_public_ip:
                        result["publicIp"] = ip
                print(json.dumps(result), flush=True)


if __name__ == "__main__":
    main()
