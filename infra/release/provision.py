#!/usr/bin/python3
"""First enrollment. Run on the writer host in an interactive operator session."""
import base64
import getpass
import json
import os
from pathlib import Path
import re
import secrets
import sys
import tempfile
import unicodedata

shared = sys.argv[1:] == ["--shared"]
if os.geteuid() != 0 or not sys.stdin.isatty() or (not shared and len(sys.argv) != 1):
    raise SystemExit("Use an interactive root terminal")
target = Path("/etc/uptimefinch/production.json")
if target.exists():
    raise SystemExit("Private configuration already exists. Preserve the existing data key.")
staff_file = Path("/etc/uptimefinch/staff.json")
if staff_file.is_symlink() or not staff_file.is_file():
    raise ValueError("Expected a regular staff directory file")
metadata = staff_file.stat()
if metadata.st_uid != 0 or metadata.st_mode & 0o077 or metadata.st_size > 131072:
    raise ValueError("Expected a private, root-owned staff directory up to 128 KiB")
directory = json.loads(staff_file.read_text(encoding="utf-8"))
roles = {"admin", "sales", "support", "integrations", "review", "promotions", "revokePromotions", "finance", "operations", "privacy", "suppression"}
roles |= {"terms", "custody"}
if not isinstance(directory, list) or not 1 <= len(directory) <= 100:
    raise ValueError("Supply a staff array")
seen = set()
identities = set()
certificates = set()
assigned = set()
def valid_staff(person):
    if not isinstance(person, dict) or set(person) - {"alertLocale", "privacyDomains", "financeDomains", "supportDomains", "reviewDomains", "monitorDomains"} != {"email", "name", "roles", "identity", "certificate"}:
        return False
    if (not isinstance(person["identity"], str) or not re.fullmatch(r"[a-z0-9_-]{3,64}", person["identity"])
            or not isinstance(person["certificate"], str) or not re.fullmatch(r"[a-f0-9]{64}", person["certificate"])
            or person["identity"] in identities or person["certificate"] in certificates):
        return False
    if isinstance(person["roles"], list) and "finance" in person["roles"]:
        domains = person.get("financeDomains")
        if (not isinstance(domains, list) or not 1 <= len(domains) <= 500
                or any(not isinstance(x, str) or len(x)>238 or not re.fullmatch(
                        r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", x)
                       for x in domains) or len(set(domains)) != len(domains)):
            return False
    elif "financeDomains" in person:
        return False
    if isinstance(person["roles"], list) and "privacy" in person["roles"]:
        domains = person.get("privacyDomains")
        if ("operations" not in person["roles"] or not isinstance(domains, list) or not domains
                or any(not isinstance(x, str) or not re.fullmatch(r"[a-z0-9.-]{3,238}", x) for x in domains)):
            return False
    elif "privacyDomains" in person:
        return False
    for role in ("support", "review", "monitor"):
        field = role + "Domains"
        if field in person:
            domains = person[field]
            if (not isinstance(person["roles"], list) or not set(person["roles"]).intersection(
                    {"operations", "review"} if role == "monitor" else {role}) or
                    not isinstance(domains, list) or len(domains) > 500 or
                    any(not isinstance(x, str) or not re.fullmatch(r"[a-z0-9.-]{3,238}", x) for x in domains)
                    or len(set(domains)) != len(domains)):
                return False
    if "alertLocale" in person and (person["alertLocale"] not in ("en", "tr")
            or "operations" not in person["roles"] or not person.get("monitorDomains")):
        return False
    email = person["email"]
    name = person["name"]
    if not isinstance(email, str) or not isinstance(name, str):
        return False
    person["name"] = name = unicodedata.normalize("NFC", name.strip())
    return (len(email) <= 254 and ".." not in email and ".@" not in email and
            re.fullmatch(r"[a-z0-9_+%-][a-z0-9._+%-]{0,63}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", email)
            and 1 <= len(name.encode("utf-16-le")) // 2 <= 80 and
            all(unicodedata.category(ch) not in {"Cc", "Cf", "Cs"} and ch != "\ufffd" for ch in name))

for person in directory:
    if (not valid_staff(person) or "+" in person["email"] or person["email"] in seen or not isinstance(person["roles"], list)
            or not person["roles"] or not all(isinstance(role, str) and role in roles for role in person["roles"])
            or len(set(person["roles"])) != len(person["roles"])):
        raise ValueError("Invalid staff entry")
    identities.add(person["identity"])
    certificates.add(person["certificate"])
    seen.add(person["email"])
    assigned.update(person["roles"])
    person["factor"] = base64.b32encode(secrets.token_bytes(20)).decode()
if sum("review" in person["roles"] for person in directory) < 2:
    raise ValueError("Two independent reviewers required")
if "promotions" in assigned and "revokePromotions" not in assigned:
    raise ValueError("Campaign revocation duty required")
if not shared and "admin" not in assigned:
    raise ValueError("An explicit transfer administrator is required for new customer domains")
if roles - {"admin", "terms", "custody", "revokePromotions", "finance", "promotions", "privacy", "suppression"} - assigned:
    raise ValueError("Missing mandatory duties")
settings = {"secret": secrets.token_urlsafe(32), "from": "notifications@uptimefinch.com", "staff": directory}
if shared:
    settings.update(profile="shared-cx33", operations=True)
else:
    key = getpass.getpass("Resend sending key: ")
    if not re.fullmatch(r"re_[A-Za-z0-9_-]{20,200}", key):
        raise ValueError("Invalid sending key")
    settings["mailKey"] = key
payload = json.dumps(settings, ensure_ascii=False, indent=2).encode("utf-8")
if len(payload) > 131072:
    raise ValueError("Production configuration exceeds 128 KiB")
os.umask(0o077)
# Publish the complete file without replacing a concurrent enrollment.
with tempfile.TemporaryDirectory(dir=target.parent) as work:
    pending = Path(work) / target.name
    with pending.open("xb") as out:
        out.write(payload)
        out.flush()
        os.fsync(out.fileno())
    os.link(pending, target)
    pending.unlink()
directory = os.open(target.parent, os.O_DIRECTORY)
try:
    os.fsync(directory)
finally:
    os.close(directory)
print("Provisioned. Escrow the configuration and distribute individual factors privately.")
