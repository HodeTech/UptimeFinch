#!/usr/bin/env bash
set -euo pipefail
umask 077
stage=${1:?Provide an empty artifact directory}
test -d "$stage"
test -z "$(ls -A "$stage")"
build() {
  node_modules/.bin/esbuild "$1" --bundle --format=esm --platform=node --target=node22 --outfile="$stage/$2.mjs"
  node --check "$stage/$2.mjs"
}
build src/server.ts management
build src/platform-server.ts workforce
build scripts/commercial-enrollment.ts enrollment
build scripts/commercial-billing.ts billing
build scripts/commercial-signals.ts signals
install -m 0600 infra/hetzner/uptimefinch-test-{management,workforce}.service infra/hetzner/uptimefinch-test.caddy "$stage/"
install -m 0700 infra/hetzner/install-commercial-test.sh "$stage/"
install -m 0600 fixtures/onboarding/{relavium,learnstack}.json "$stage/"
git rev-parse HEAD > "$stage/revision"
(cd "$stage" && shasum -a 256 ./*.mjs ./*.service ./*.caddy ./*.json ./*.sh revision > SHA256SUMS)
