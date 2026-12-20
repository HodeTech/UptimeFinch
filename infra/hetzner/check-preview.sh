#!/bin/sh
# Run on the operator workstation. Do not enable shell tracing or follow redirects.
set -eu
umask 077
dir=${RELAVIUM_PREVIEW_CREDENTIALS:-"$HOME/.config/relavium-test"}
base=https://test-status.statustide.relavium.ai
login=${STATUSTIDE_PREVIEW_NETRC:-"$dir/statustide.netrc"}
test -r "$login" || { echo 'Missing private preview login' >&2; exit 1; }
tmp=$(mktemp -d)
trap 'rm -f "$tmp/body" "$tmp/headers"; rmdir "$tmp"' EXIT
check() {
  expected=$1
  path=$2
  shift 2
  result=$(curl -q -sS --max-time 15 -D "$tmp/headers" -o "$tmp/body" -w '%{http_code}' "$@" "$base$path")
  test "$result" = "$expected" || { echo "$path expected $expected, received $result" >&2; exit 1; }
  grep -iq '^x-robots-tag: .*noindex' "$tmp/headers"
  grep -iq '^cache-control: .*no-store' "$tmp/headers"
  if test "$result" = 200; then
    grep -iq '^x-statustide-preview: synthetic' "$tmp/headers"
    if test "$path" = /v1/status; then
      grep -q '"components":' "$tmp/body"
    else
      grep -q 'TEST ·' "$tmp/body"
    fi
  fi
  if test "$result" = 503; then grep -q 'Service not deployed yet' "$tmp/body"; fi
  echo "$base $result $path"
}
check 401 /
check 401 /v1/status
for path in '/?lang=tr' '/?lang=en' /history /components/family-a /bulletin /v1/status; do
  check 200 "$path" --netrc-file "$login"
done
for path in /staff/login /subscribe /v1/observations; do
  check 404 "$path" --netrc-file "$login"
done
# Send no credentials to the retired URL. Verify the destination and query.
legacy=$(curl -q -sS --max-time 15 -o /dev/null -w '%{http_code} %{redirect_url}' 'https://statustide.relavium.ai/history?lang=tr')
test "$legacy" = "302 $base/history?lang=tr"
echo "$legacy"

# Same synthetic Relavium fixture with separate authentication.
base=https://test-status.relavium.ai
check 401 /
check 200 '/?lang=tr' --netrc-file "$dir/status.netrc"
check 200 /v1/status --netrc-file "$dir/status.netrc"
check 404 /staff/login --netrc-file "$dir/status.netrc"

for app in management admin; do
  base="https://test-$app.statustide.relavium.ai"
  check 401 /
  check 503 / --netrc-file "$dir/statustide-$app.netrc"
  check 503 /staff/login --netrc-file "$dir/statustide-$app.netrc"
done
