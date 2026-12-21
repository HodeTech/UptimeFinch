#!/usr/bin/env bash
set -euo pipefail
umask 077
out=${1:?Provide an empty staging directory}
[[ -d "$out" && ! -L "$out" && -z "$(ls -A "$out")" ]]
revision=$(git rev-parse --verify HEAD)
clean() {
  local state head
  state=$(git status --porcelain --untracked-files=all)
  head=$(git rev-parse --verify HEAD)
  [[ -z "$state" && "$revision" == "$head" ]] || { echo 'Use a clean committed candidate.' >&2; exit 1; }
}
clean
node --import tsx --input-type=module -e '
  import { portalFiles } from "./src/web/portal-assets.ts";
  process.stdout.write(JSON.stringify(portalFiles()));
' > "$out/portal-assets.json"
for entry in journey journey-bulletin staging-capacity; do
  node_modules/.bin/esbuild "scripts/$entry.ts" --bundle --define:import.meta.packagedPortal=true --define:import.meta.privateJourney=true \
    --format=esm --platform=node --target=node22 --outfile="$out/$entry.mjs"
  node --check "$out/$entry.mjs"
done
install -m 0600 infra/hetzner/uptimefinch-journey{,-bulletin}.service "$out/"
clean
printf '%s\n' "$revision" > "$out/revision"
(cd "$out" && shasum -a 256 ./*.mjs ./*.service portal-assets.json revision > SHA256SUMS)
chmod 0644 "$out/"*
