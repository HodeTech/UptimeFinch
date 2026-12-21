#!/bin/bash
set -euo pipefail
[[ ${SSH_ORIGINAL_COMMAND:-} =~ ^(publish|confirm)\ [0-9a-f]{40}\ [0-9a-f]{64}$ ]] || exit 64
{ printf '%s\n' "$SSH_ORIGINAL_COMMAND"; cat; } | sudo -n /usr/local/sbin/uf-activate
