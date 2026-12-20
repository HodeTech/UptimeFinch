# Operate the Helsinki test reader

The CX33 in Helsinki has a password-protected synthetic reader from the earlier release. Its [installation record](https://github.com/HodeTech/UptimeFinch/blob/b242762c8a927f445de009b872fe8584a114aff7/docs/runbooks/helsinki-preview.md) contains the verified addresses, asset revision and recovery procedure for that installation. The UptimeFinch DNS, credentials and server configuration below await activation. The synthetic clock remains frozen at 2026-12-19 14:10 UTC. Exclude the sample from real monitors, incident decisions and uptime reporting.

## Test addresses

Create a unique Basic Auth password for username `preview` on each hostname. Store the workstation files under `~/.config/relavium-test/`, with directory mode 0700 and file mode 0600. The external status expectation is 401 before sign-in and the following after sign-in.

| HTTPS host | Operator netrc | Expected after sign-in |
| --- | --- | --- |
| `test-status.uptimefinch.relavium.ai` | `uptimefinch.netrc` | 200 · UptimeFinch reader |
| `test-status.relavium.ai` | `status.netrc` | 200 · Relavium reader |
| `test-management.uptimefinch.relavium.ai` | `uptimefinch-management.netrc` | 503 while reserved or 200 with customer staff sign-in after portal activation |
| `test-admin.uptimefinch.relavium.ai` | `uptimefinch-admin.netrc` | 503 while reserved or 200 with HodeTech workforce sign-in after portal activation |

The two readers select the same `relavium-review.localhost` fixture. The [three product portals](../architecture/commercial-portals.md) have separate roles. Both reader addresses expose HTML and `/v1/status`. [Relavium Admin](https://test-admin.relavium.ai/) is a separate product.

## Prepare the brand cutover

1. Use the pinned, authorized operator connection to `catalog-prod-01`. Record the current Caddy imports, known-good reader revision and receiver configuration. Preserve rollback copies outside any Caddy import glob. Keep live Relavium and Catalog services outside the change.
2. Provision explicit A records for the three UptimeFinch test names under `relavium.ai` at the current server IP. Keep the existing Relavium reader record. Use distinct TLS hostnames and Basic Auth files under `/etc/caddy/private/`, readable by Caddy. Copy the Relavium reader's existing credentials during route replacement and distribute the new brand's credentials through the established private channel.
3. Prepare the new private release root `/opt/relavium-previews/uptimefinch`, the [reader unit](../../infra/hetzner/uptimefinch-preview.service) and scoped receiver identity `test-uptimefinch` on TCP 2224 using the [existing receiver procedure](../../../relavium-portal/infra/hetzner/test-deploy/README.md). Install a locally checked baseline with the root-owned `current` pointer and keep the shared Node 22.23.1 runtime. Use `previews.slice` with 512 MiB and one CPU for the reader, within the shared 3 GiB and two CPU limit.
4. Stage `/etc/caddy/relavium-sites/uptimefinch-test.caddy` using the [tracked configuration](../../infra/hetzner/uptimefinch-test.caddy). Until [commercial activation](helsinki-commercial.md), replace both management and admin `reverse_proxy` handlers with `respond "Service not deployed yet" 503` while retaining Basic Auth and response headers. Switch the Relavium reader route once in the same validated Caddy config. Stop the previous reader before starting the new unit because both use loopback port 18787. Validate the full Caddy configuration, test the loopback reader with `Host: relavium-review.localhost` and then reload Caddy.
5. Run the external readback below. If it fails, restore the previous Caddy config and reader unit. Retire former product hosts only after the new hosts pass readback. Production addresses under the proposed `uptimefinch.com` domain require verified control and separate activation.

## Publish to Helsinki test

[Helsinki test · UptimeFinch reader](../../.github/workflows/helsinki-test.yml) publishes only on maintainer dispatch from the current `development` HEAD. The workflow file must also be present on the default branch, `Master`. Land it there through normal review before the first dispatch. Pull requests validate and package without deployment credentials. Update the `helsinki-test` environment for the renamed receiver using its existing `TEST_DEPLOY_HOST`, `TEST_KNOWN_HOSTS` and `TEST_DEPLOY_KEY` settings. [GitHub dispatch requirements](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)

As `cemililik`, start the [Actions workflow](https://github.com/HodeTech/UptimeFinch/actions/workflows/helsinki-test.yml) on `development` or use the CLI.

```sh
gh workflow run helsinki-test.yml --repo HodeTech/UptimeFinch --ref development
gh run list --repo HodeTech/UptimeFinch --workflow helsinki-test.yml --event workflow_dispatch --limit 3
```

The workflow verifies the exact branch head and bundle digest, checks HTTPS authentication, transfers the bundle to the restricted receiver, and repeats anonymous HTTPS checks. The receiver restarts only `uptimefinch-preview.service`. Keep operator credentials and Basic Auth passwords out of Actions. The artifact expires after seven days. The reader package has the synthetic snapshot, bindings, bulletin and clock.

## Rehearse the package locally

```sh
npm ci
npm run check
out=$(mktemp -d)
bash infra/hetzner/package-preview.sh "$out/test.tar"
tar -tf "$out/test.tar"
```

## Verify after a change

Run [the HTTPS checks](../../infra/hetzner/check-preview.sh) from the operator workstation. Set `RELAVIUM_PREVIEW_CREDENTIALS` for a different protected directory or `UPTIMEFINCH_PREVIEW_NETRC` for a different UptimeFinch reader file.

```sh
sh infra/hetzner/check-preview.sh
sh infra/hetzner/check-preview.sh commercial
```

Use the first command with authenticated 503 reservations and the second after both portals are active. Verify the Turkish and English reader, history, a component, bulletin and JSON. The reader must deny staff, subscribe and observation routes. A successful authorized read contains `X-UptimeFinch-Preview: synthetic` with no-store. Verify neighboring live sites after changes to the shared Caddy configuration.

**Recovery.** If a receiver publishes before a network failure, inspect `ci/active` and `ci/previous`. Reverse a completed publication only after confirming the previous release.

```sh
cd /opt/relavium-previews/uptimefinch
readlink ci/active
readlink ci/previous
sudo -u test-uptimefinch /usr/bin/python3 -I /usr/local/libexec/test-deploy/receive.py rollback
```

Recheck both reader URLs and neighboring services. Keep `current -> ci/active` and the root-owned `baseline` link intact.
