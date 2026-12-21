#!/usr/bin/env bash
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
stage=${1:?Provide an empty artifact directory}
[[ -d "$stage" ]]
[[ -z "$(ls -A "$stage")" ]]
node --import tsx --input-type=module -e '
  import { portalFiles } from "./src/web/portal-assets.ts";
  process.stdout.write(JSON.stringify(portalFiles()));
' > "$stage/portal-assets.json"
build() {
  local entry=$1 output=$2
  node_modules/.bin/esbuild "$entry" --bundle --define:import.meta.packagedPortal=true --format=esm --platform=node --target=node22 --outfile="$stage/$output.mjs"
  node --check "$stage/$output.mjs"
}
build src/server.ts management
build src/platform-server.ts workforce
build scripts/commercial-enrollment.ts enrollment
build scripts/commercial-billing.ts billing
build scripts/commercial-signals.ts signals
install -m 0600 infra/hetzner/uptimefinch-test-{management,workforce}.service infra/hetzner/uptimefinch-test.caddy "$stage/"
install -m 0700 infra/hetzner/install-commercial-test.sh "$stage/"
install -m 0600 fixtures/onboarding/{relavium,learnstack}.json "$stage/"
require_clean
printf '%s\n' "$revision" > "$stage/revision"
(cd "$stage" && shasum -a 256 ./*.mjs ./*.service ./*.caddy ./*.json ./*.sh revision > SHA256SUMS)
