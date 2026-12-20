#!/usr/bin/env bash
# Run from a tested checkout. Export only the read-only fixture into a fresh tree.
set -euo pipefail
umask 077
revision=$(git rev-parse --verify HEAD)
require_clean() {
  local changes current
  changes=$(git status --porcelain --untracked-files=all)
  current=$(git rev-parse --verify HEAD)
  [[ -z "$changes" && "$current" == "$revision" ]] || { echo 'Package a clean committed revision only.' >&2; exit 1; }
}
require_clean
archive=${1:?Provide a new .tar path}
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
source_dir=$PWD
loader=$(node -p 'require("node:url").pathToFileURL(require.resolve("tsx")).href')
(
  cd "$stage"
  node --disable-warning=ExperimentalWarning --import "$loader" "$source_dir/scripts/check-ui.ts" --export-reader
)
node_modules/.bin/esbuild scripts/preview-reader.ts --bundle --format=esm --platform=node \
  --target=node22 --outfile="$stage/reader.mjs"
node --check "$stage/reader.mjs"
require_clean
python3 -B - "$stage" "$archive" <<'PY'
import json
from pathlib import Path
import re
import sys
import tarfile

stage = Path(sys.argv[1])
allowed = re.compile(
    r"reader\.mjs|fixture/(?:clock|(?:bulletins|public-bindings)/"
    r"(?:relavium|learnstack)-(?:review|bulletin)\.localhost\.json|"
    r"snapshots/(?:relavium|learnstack)-review/page-[0-9a-f-]{36}/"
    r"(?:current|revision-\d+-[0-9a-f]{64})\.json)"
)
members = {}
for path in sorted(stage.rglob("*")):
    name = path.relative_to(stage).as_posix()
    if path.is_symlink():
        raise SystemExit("Symlink in reader export")
    if path.is_dir():
        continue
    if not allowed.fullmatch(name) or not path.is_file() or not path.stat().st_size:
        raise SystemExit("Unexpected reader export")
    if name.endswith(".json"):
        json.loads(path.read_bytes())
    members[name] = path
required = {"reader.mjs", "fixture/clock", "fixture/public-bindings/relavium-review.localhost.json",
            "fixture/bulletins/relavium-bulletin.localhost.json"}
if not required <= members.keys() or not any(name.startswith("fixture/snapshots/relavium-review/")
                                           and name.endswith("/current.json") for name in members):
    raise SystemExit("Missing Relavium sample")
with tarfile.open(sys.argv[2], mode="x:", format=tarfile.PAX_FORMAT) as bundle:
    for name, path in members.items():
        bundle.add(path, arcname=name, recursive=False)
print(f"Packaged {len(members)} reader files")
PY
