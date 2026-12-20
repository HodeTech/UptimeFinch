# Operate the Helsinki test reader

**Verified on 2026-12-20, Istanbul time.** Open the sample in [Turkish](https://test-status.statustide.relavium.ai/?lang=tr) or [English](https://test-status.statustide.relavium.ai/?lang=en). The example clock is frozen at 2026-12-19 14:10 UTC. The Family A disruption and maintenance are simulated. Exclude these pages from real monitors, incident decisions and uptime reporting.

## Test addresses

Each host has its own password for username `preview`. Find the named file in `~/.config/relavium-test/` on the operator workstation. A 401 before sign-in is expected. A 503 after sign-in marks a reserved hostname with no running application.

| HTTPS host today | File | After sign-in | Intended test host after registration |
| --- | --- | --- | --- |
| [test-status.statustide.relavium.ai](https://test-status.statustide.relavium.ai/) | `statustide.netrc` | 200 · StatusTide reader preview | `test-status.statustide.com` |
| `test-management.statustide.relavium.ai` | `statustide-management.netrc` | 503 · Customer organization management pending | `test-management.statustide.com` |
| `test-admin.statustide.relavium.ai` | `statustide-admin.netrc` | 503 · HodeTech platform back office pending | `test-admin.statustide.com` |
| [test-status.relavium.ai](https://test-status.relavium.ai/) | `status.netrc` | 200 · Relavium customer view of the same sample | Stays with Relavium |

The two reader addresses deliberately select the same `relavium-review.localhost` fixture. This does not exercise tenant provisioning or certificate issuance for real customers. The [three portal roles](../architecture/commercial-portals.md) are distinct. Neither management address proxies to the reader or the local staff workspace. [Relavium Admin](https://test-admin.relavium.ai/) is a separate product. The API for reading the synthetic snapshot is `/v1/status` on each reader.

## Locations and access

| Layer | Configuration |
| --- | --- |
| DNS | Hostinger manages explicit A records under `relavium.ai` for the four names above and the legacy `statustide.relavium.ai`. All target `2.29.222.99` with TTL 300 seconds. No wildcard. The legacy name returns a temporary 302 to the first reader, preserving path and query. |
| HTTPS | On Helsinki CX33 `catalog-prod-01`, system Caddy imports [statustide-test.caddy](../../infra/hetzner/statustide-test.caddy) from `/etc/caddy/relavium-sites/`. Caddy obtains TLS, requires Basic authentication for each test host and forwards only reader requests to `127.0.0.1:18787`. It strips credentials and cookies, sets noindex and disables caching. |
| Custody | Use directory mode 0700 and file mode 0600 locally. For each netrc basename the server stores only the username and bcrypt hash in `/etc/caddy/private/<basename>-test.users` (root:caddy, 0640). Keep both files outside Git. Rotate via `caddy hash-password --algorithm bcrypt` on standard input, replace the protected file and validate before reloading. |
| Runtime | [statustide-preview.service](../../infra/hetzner/statustide-preview.service) runs the [preview reader](../../scripts/preview-reader.ts) as a dynamic user from `/opt/relavium-previews/statustide/current`. Node 22.23.1 lives under `/opt/relavium-previews/node-v22.23.1/bin/`. Limits are 512 MiB and one CPU. The shared `previews.slice` caps test services at 3 GiB and two CPUs. |
| Neighbors | Relavium and Catalog remain live on this machine. See [Relavium test addresses](../../../relavium-portal/docs/runbooks/helsinki-preview.md) for its Portal and Admin HTTPS endpoints and the SSH fallback on ports 18788 and 18789. |

The reader serves current status, history, details, JSON and a sample bulletin in the same process. It has no staff, enrollment, intake or delivery service. The [hosting review](../reviews/relavium-hosting.md) explains why real customer status such as `status.relavium.ai` needs independent hosting.

Use the [commercial test portal runbook](helsinki-commercial.md) for the separately packaged customer management and HodeTech back-office services. Their activation requires a verified operator connection to the test host.

## Move the test domain

The owner has not registered `statustide.com` for this project. After registration and DNS control verification, provision the three new test names with separate credentials, valid TLS and the same access checks. Verify each original application or intentional 503 before changing bookmarks, checks and any allowed origins. Keep the customer test name on `relavium.ai`. Redirect only the old reader to its verified successor. Retire previous management names after clients migrate. Never forward credentials or sessions between domains. Keep the previous configuration for rollback. The production reader, customer CNAME target, management and admin domains require separate activation.

## Publish to Helsinki test

**Manual only.** [Helsinki test · StatusTide reader](../../.github/workflows/helsinki-test.yml) deploys only a maintainer dispatch from the current `development` HEAD. Pull requests run validation and packaging without deployment credentials. A push never publishes a test release.

**First activation.** Publish the reviewed local `development` branch to this private repository when authorized. Include the changes to `scripts/check-ui.ts`, `scripts/preview-reader.ts`, the package manifests and the packaging script. [GitHub dispatch](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow) also requires the workflow file on the default branch, `Master`. Land the workflow there through normal review. Keep the deployment selection on `development`. The GitHub environment and receiver were prepared on 2026-12-20. The initial setup made no push or remote workflow run.

1. Confirm the desired revision on GitHub. As `cemililik`, open [Actions](https://github.com/HodeTech/StatusTide/actions/workflows/helsinki-test.yml), select **Helsinki test · StatusTide reader**, click **Run workflow**, choose **development** and confirm. The same identity is required for reruns.
2. Follow validation, packaging and the `helsinki-test` deployment in that run. For the CLI equivalent, run the following once instead of using the button.

```sh
gh workflow run helsinki-test.yml --repo HodeTech/StatusTide --ref development
gh run list --repo HodeTech/StatusTide --workflow helsinki-test.yml --event workflow_dispatch --limit 3
```

The workflow runs `npm ci` and `npm run check` on Node 22.23.1. The [packager](../../infra/hetzner/package-preview.sh) builds a standalone reader and exports the synthetic snapshot, public bindings, sample bulletin and fixed clock. It rejects links, unrecognized files and databases. The receiver restarts only `statustide-preview.service`. Both test reader names update together. The management and admin hosts keep their authenticated 503 responses. Each requires a separately qualified runtime with its own session scope, health check and rollback before publication. The reader archive must never include staff sessions or stores.

The deployment job downloads the checked archive, verifies SHA-256, rejects stale commits and uses `test-statustide` on TCP 2224. Only the GitHub environment holds `TEST_DEPLOY_KEY`. Its variables are `TEST_DEPLOY_HOST` and `TEST_KNOWN_HOSTS`. Never use operator keys or browser passwords in Actions. The archive expires after seven days. The runner verifies the expected anonymous HTTPS 401. Run `sh infra/hetzner/check-preview.sh` on the operator workstation to confirm authenticated behavior.

**Recovery.** The receiver restores the previous pointer on a failed activation check. A runner network failure after activation can leave the new release active. Inspect `ci/active` and `ci/previous` before deciding. The following commands are for the operator on the VM. Run the last line only to reverse a completed publication with a known previous release.

```sh
cd /opt/relavium-previews/statustide
readlink ci/active
readlink ci/previous
sudo -u test-statustide /usr/bin/python3 -I /usr/local/libexec/test-deploy/receive.py rollback
```

Recheck the test URL and both live sites. Keep `current -> ci/active` and the root-owned `baseline` link intact. Before the first successful test publication, `ci/previous` is absent. Each rollback swaps the active and previous releases.

## Rehearse the package locally

Use Node 22.23.1 in a reviewed checkout. This writes an uncompressed archive outside the checkout and sends nothing to the host.

```sh
npm ci
npm run check
out=$(mktemp -d)
bash infra/hetzner/package-preview.sh "$out/test.tar"
tar -tf "$out/test.tar"
```

The first operator installation used base `b8bb4a8` plus the preview changes, release `20261220-01` and reader SHA-256 `f43f7c2a9edac027633bf5f7b88f50cab506b212fa168d0aeddad78c1fdac512`. Keep the verified Linux Node runtime, unit, shared slice and [restricted receiver](../../../relavium-portal/infra/hetzner/test-deploy/README.md) under operator control. The reader's systemd restrictions apply on restart.

For proxy changes preserve the old snippet outside the import directory. Validate with `caddy validate --config /etc/caddy/Caddyfile` before `systemctl reload caddy`. If access fails, withdraw the affected route and any redirect to it. Withdraw both reader names before stopping the shared process. Preserve the separate management reservations and live sites.

## Verify after a change

Run [the HTTPS checks](../../infra/hetzner/check-preview.sh) from the operator workstation with `sh infra/hetzner/check-preview.sh`. Set `RELAVIUM_PREVIEW_CREDENTIALS` for a different protected directory. `STATUSTIDE_PREVIEW_NETRC` overrides only the StatusTide reader file. Never pass credentials to the legacy redirect.

Expect 401 without credentials, 200 with the test banner on HTML, and `X-StatusTide-Preview: synthetic` on authorized responses. Verify both languages, `/history`, `/components/family-a`, `/bulletin` and JSON. Authenticated requests for `/staff/login`, `/subscribe` and `/v1/observations` must return 404. Check both production sites. The two reader checks passed, including the legacy path and language redirect. Both pending management hosts returned 401 anonymously and 503 after login on `/` and `/staff/login`. No regional failover, live observation, account, payment or notification path was exercised.
