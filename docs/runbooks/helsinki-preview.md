# Operate the Helsinki test reader

The CX33 in Helsinki is the designated synthetic preview host. The owner registered `uptimefinch.com` and authorized the three test hostnames. The synthetic clock uses the fixed instant in the exported fixture. Exclude the sample from real monitors, incident decisions and uptime reporting.

## Test addresses

Create a unique Basic Auth password for username `preview` on each hostname. Store the workstation files under `~/.config/uptimefinch-test/`, with directory mode 0700 and file mode 0600. The external status expectation is 401 before sign-in and the following after sign-in.

| HTTPS host | Operator netrc | Expected after sign-in |
| --- | --- | --- |
| `test-status.uptimefinch.com` | `uptimefinch.netrc` | 200 · UptimeFinch reader |
| `test-management.uptimefinch.com` | `uptimefinch-management.netrc` | 200 · Customer staff sign-in |
| `test-admin.uptimefinch.com` | `uptimefinch-admin.netrc` | 200 · HodeTech workforce sign-in |

The UptimeFinch test reader selects the `relavium-review.localhost` fixture and exposes HTML and `/v1/status`. The [three product portals](../architecture/commercial-portals.md) have separate roles. The existing Relavium hosts retain their separate Caddy configuration and process.

## Prepare the brand cutover

1. Use the pinned, authorized operator connection to `catalog-prod-01`. Record the current Caddy imports, known-good reader revision and receiver configuration. Preserve rollback copies outside any Caddy import glob. Keep live Relavium and Catalog services outside the change.
2. Verify the three explicit Hostinger A records under `uptimefinch.com` point to `2.29.222.99` with a 300-second TTL. Create separate Basic Auth hash files under `/etc/caddy/private/`, readable by Caddy. Keep the cleartext netrc files offline and transfer credentials through the established private channel.
3. Prepare the new private release root `/opt/relavium-previews/uptimefinch`, the [reader unit](../../infra/hetzner/uptimefinch-preview.service) and scoped receiver identity `test-uptimefinch` on TCP 2224 using the operator-controlled receiver procedure. Record the approved external receiver version, digest and rollback test in the change record. The receiver lives outside this repository. Hold dispatch if its installation or rollback behavior is unverified. Install a locally checked baseline with the root-owned `current` pointer and keep the shared Node 22.23.1 runtime. Use `previews.slice` with 512 MiB and one CPU for the reader, within the shared 3 GiB and two CPU limit.
4. Start the reader on loopback port 18792 and check it with `Host: relavium-review.localhost`. The commercial installer in the [portal runbook](helsinki-commercial.md) enables the three dedicated Caddy hosts after the loopback checks, validates the full configuration and verifies a TLS authentication challenge for each hostname.
5. Run the external readback below. If it fails, restore or withdraw the UptimeFinch snippet and validate the full Caddy configuration before reloading it. Production hosts require separate activation.

## Publish to Helsinki test

[Helsinki test · UptimeFinch reader](../../.github/workflows/helsinki-test.yml) publishes only on maintainer dispatch from the current `development` HEAD. The workflow file must also be present on the default branch, `Master`. Land it there through normal review before the first dispatch. Pull requests validate and package without deployment credentials. Update the `helsinki-test` environment for the renamed receiver using its existing `TEST_DEPLOY_HOST`, `TEST_KNOWN_HOSTS` and `TEST_DEPLOY_KEY` settings. [GitHub dispatch requirements](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)

Install the reviewed Caddy snippet before dispatch. Check for `X-UptimeFinch-Proxy: loopback-v1` on the reader's 401. Caddy replaces `X-Real-IP` with the network peer. Only the synthetic reader accepts the receiver's direct loopback request without this header, in a single rate bucket. A trusted-proxy writer rejects missing client metadata. The host-owned `/opt/relavium-previews` and Caddy import paths remain shared infrastructure names. Do not rename sibling services during a product upgrade.

As `cemililik`, start the [Actions workflow](https://github.com/HodeTech/UptimeFinch/actions/workflows/helsinki-test.yml) on `development` or use the CLI.

```sh
gh workflow run helsinki-test.yml --repo HodeTech/UptimeFinch --ref development
gh run list --repo HodeTech/UptimeFinch --workflow helsinki-test.yml --event workflow_dispatch --limit 3
```

The workflow verifies the exact branch head and bundle digest, checks HTTPS authentication, transfers the bundle to the restricted receiver, and repeats anonymous HTTPS checks. The receiver restarts only `uptimefinch-preview.service`. Keep operator credentials and Basic Auth passwords out of Actions. The artifact expires after seven days. The reader package has the synthetic snapshot, bindings, bulletin and clock.

## Rehearse the package locally

```sh
npm ci --ignore-scripts
npm run qualify:local
out=$(mktemp -d)
bash infra/hetzner/package-preview.sh "$out/test.tar"
tar -tf "$out/test.tar"
bash infra/hetzner/check-reader.sh "$out/test.tar"
```

## Verify after a change

Run [the HTTPS checks](../../infra/hetzner/check-preview.sh) from the operator workstation. The default mode is `commercial`. Use `reader-only` solely with an explicit protected 503 placeholder on both staff hosts. Set `UPTIMEFINCH_PREVIEW_CREDENTIALS` for a different protected directory, including an existing `~/.config/relavium-test` after checking its three host entries, or `UPTIMEFINCH_PREVIEW_NETRC` for a different UptimeFinch reader file.

```sh
sh infra/hetzner/check-preview.sh commercial
```

Verify the Turkish and English reader, history, a component, bulletin and JSON. The reader must deny staff, subscribe and observation routes. A successful authorized read contains `X-UptimeFinch-Preview: synthetic` with no-store. Verify neighboring live sites after changes to the shared Caddy configuration.

**Recovery.** If a receiver publishes before a network failure, inspect `ci/active` and `ci/previous`. Reverse a completed publication only after confirming the previous release.

```sh
cd /opt/relavium-previews/uptimefinch
readlink ci/active
readlink ci/previous
sudo -u test-uptimefinch /usr/bin/python3 -I /usr/local/libexec/test-deploy/receive.py rollback
```

Recheck the UptimeFinch reader and neighboring services. Keep `current -> ci/active` and the root-owned `baseline` link intact.

## Latest hosted test

**Verified 2026-12-20.** [PR #1](https://github.com/HodeTech/UptimeFinch/pull/1) merged. [Dispatch 50635533632](https://github.com/HodeTech/UptimeFinch/actions/runs/50635533632) and the operator portal installation activated `ec6216f`. The [release record](../reviews/helsinki-uat-2026-12-20.md) lists artifact checksums, the receiver version, prior release, rollback scope and HTTPS results. Start the [owner acceptance checklist](helsinki-uat.md).

The previous `da476e3` deployment used a shared SQLite access arrangement. Keep its matching recovery set intact until the rollback window closes. The [private placement channel](../decisions/10-private-placement-channel.md) now separates portal stores. Do not switch a portal executable alone across that migration.

For each subsequent candidate, record the full revision, digests, receiver version, authoritative DNS answers and protected TLS challenges. Repeat reader checks, both MFA flows, independent approval, scoped customer login and placement after restart. Verify denial of self-approval, wrong-origin writes and cross-portal sessions in the scoped acceptance environment. Record rollback and neighboring service readback without copying private values.
