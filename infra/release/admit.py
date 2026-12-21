#!/usr/bin/python3
"""Print the exact Caddy site block for operator-approved customer domains."""
import json
import re
import sys

if len(sys.argv) != 1:
    raise SystemExit("Supply the approved host list on standard input")
raw = sys.stdin.buffer.read(131073)
if len(raw) > 131072:
    raise ValueError("Host list exceeds 128 KiB")
hosts = json.loads(raw.decode("utf-8"))
if not isinstance(hosts, list) or len(hosts) > 500 or len(set(hosts)) != len(hosts):
    raise ValueError("Invalid host list")
for host in hosts:
    if not (isinstance(host, str) and len(host) <= 238 and
            re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}(?:[a-z]{2,63}|xn--[a-z0-9-]{1,58}[a-z0-9])", host)
            and not host.endswith(".uptimefinch.com")):
        raise ValueError("Use an approved lowercase customer hostname only")
if hosts:
    print(", ".join(sorted(hosts)) + " {\n\timport uf_status\n}")
