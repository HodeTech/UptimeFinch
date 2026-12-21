#!/usr/bin/python3
"""Print the exact Caddy site block for operator-approved customer domains."""
import json
import pathlib
import re
import sys

hosts = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
if not isinstance(hosts, list) or len(hosts) > 500 or len(set(hosts)) != len(hosts):
    raise ValueError("Invalid host list")
for host in hosts:
    if not (isinstance(host, str) and len(host) <= 238 and
            re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}(?:[a-z]{2,63}|xn--[a-z0-9-]{1,58}[a-z0-9])", host)
            and not host.endswith(".uptimefinch.com")):
        raise ValueError("Use an approved lowercase customer hostname only")
if hosts:
    print(", ".join(sorted(hosts)) + " {\n\timport uf_status\n}")
