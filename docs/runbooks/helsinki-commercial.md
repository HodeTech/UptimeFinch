# Operate the Helsinki commercial test portals

Use synthetic organizations, actors, addresses and observations on the commercial test portals. Complete the reader and hostname preparation in the [Helsinki runbook](helsinki-preview.md#prepare-the-brand-cutover) before installing the portals. The reader has its own release and service.

## Entry points and checks

| Portal | HTTPS address | Runtime |
| --- | --- | --- |
| Customer management | `https://test-management.uptimefinch.com/staff/login` | `uptimefinch-test-management.service` on loopback port 18790 |
| HodeTech back office | `https://test-admin.uptimefinch.com/staff/login` | `uptimefinch-test-workforce.service` on loopback port 18791 |

Each host requires its own Basic Auth password before showing the application sign-in page. Staff sign-in then requires the portal's synthetic account, password and authenticator. The application cookie is secure and host-only. Caddy removes proxy authorization before forwarding and preserves application cookies. The writer, workforce state and reader use separate datastores or release roots. Management owns customer stores. Workforce owns its identity and setup registry and uses a [restricted placement socket](../decisions/10-private-placement-channel.md). [Portal boundaries](../architecture/commercial-portals.md)

## Package and install

Use a clean, reviewed `development` revision and build on the workstation. This package contains executable bundles and synthetic manifests. Its five executable bundles cover the two portals, enrollment, plan fixtures and private signal rehearsal. Keep customer state, mail sink, identity databases and credentials outside the artifact.

```sh
npm ci --ignore-scripts
npm run qualify:local
out=$(mktemp -d)
bash infra/hetzner/package-commercial-test.sh "$out"
```

Record the full commit and verify the package checksums against the trusted workstation copy before executing any staged code. Confirm backup space for both stores, the release trees and a failed candidate. Copy the checked package to a private staging directory over the pinned operator connection. On `catalog-prod-01`, invoke `bash install-commercial-test.sh` from that staged package as the authorized operator. It checks the bundled hashes, provisions loopback-only services in `previews.slice`, initializes six synthetic capacity slots and creates two workforce administrators and one custodian. Caddy keeps the existing authentication requirements and proxies the two test names only after application startup checks pass. The installer validates the full Caddy configuration and tests the 401 challenges over TLS. Keep the test machine's existing Node path and shared resource limits in place.

## Install and upgrade controls

The dedicated service accounts are `uptimefinch-test-management` and `uptimefinch-test-workforce`. Each unit runs with a dedicated group and `UMask=0077`. On an upgraded host the legacy login group may remain. Verify the systemd `Group=` setting, file modes and effective separation under both UIDs. Their separate trees are `/var/lib/uptimefinch-helsinki` and `/var/lib/uptimefinch-helsinki-workforce`, with directories 0700 and private files 0600. The shared `uptimefinch-placement` group can traverse `/run/uptimefinch-placement` (2710, management-owned) and connect to `place.sock` (0660). Test both denied cross-store reads under the service UIDs and successful private placement.

1. Pause manual jobs. Record the current release link, active and enabled units, Caddy import and private data inventory. Plan a maintenance window for both portals. Keep the independent reader running.
2. Run the installer as above. It takes an exclusive lock, writes the maintenance marker, stops active portals and creates an offline root-only rollback point under `/var/lib/uptimefinch-before-*`. The rollback point includes both data trees, both unit files, the environment directory, tmpfiles setting, Caddy snippet and prior release link. Protect it like the live databases. Retain only through acceptance and the approved rollback window.
3. The installer reconstructs both environment files under `/etc/uptimefinch-helsinki` with current origins and ports. Upgrades preserve the distinct management and platform keys, drop obsolete variables and remove any customer settings from workforce. Missing registries or invalid key material block upgrade. Customer placement and store integrity checks run offline before switching `current`. Existing workforce enrollment and administrator quorum are checked without reissuing or requiring old handoff files.
4. First installation creates workforce credentials and separate custody files. Deliver each to the named holder using the approved private channel. Remove staged plaintext after acknowledged handoff. Never copy credentials to the repo, package or CI.
5. The installer verifies the units and atomically changes the release link. It checks both sign-in pages, socket access, full Caddy configuration and the protected TLS endpoints before leaving maintenance. A repeated install uses identical bytes for the same revision. A different release needs a new clean commit.

**Key rotation.** Preserve matched keys and encrypted stores as a set. If prior sharing makes key rotation necessary, isolate the old preview, stop both services, seal the rollback set and use a fresh, explicitly disposable test installation with new independent keys. Re-enroll synthetic users, repeat approvals and discard old sessions, links and fixtures. Do not overwrite a key in a populated installation. A data-preserving rotation needs a separately verified re-encryption and restore procedure.

After activation check both unauthenticated and authenticated HTTPS requests. Each sign-in must return 401 without the host password and 200 with it. Keep app sign-in, exact-origin writes and MFA checks separate. Rehearse with two different workforce users and one customer enrolled in the synthetic organization. Record the candidate revision and results before handing over the URLs. [Local release procedure](release.md)

## Rehearse adding a customer

1. Sign in to the HodeTech back office as the requester. Save a stable request reference and one validated local manifest.
2. A second workforce administrator signs in and approves the same request with a fresh authenticator code. The back office reserves an isolated environment and shows **Private workspace ready**.
3. The authorized server operator issues the new organization's first customer accounts through `enrollment.mjs customer ORGANIZATION`, with the management service environment and Unix identity. Apply the [local runbook](local-commercial.md) for private evidence, simulated billing and appearance. Deliver custody files through the established private channel.

The test endpoints exercise private customer placement. Verified customer custom domains, real DNS/TLS ownership proofs, live product data, real delivery and collecting payments follow the separate production release process.

## Reverse an activation

On failure the installer stops any candidate it tried to start, moves failed paths under the protected backup, restores the previous trees and release link, reloads units and checks previously active logins. On a fresh failure it removes the staged activation from service. Immutable release directories and service accounts can remain for inspection. Verify the two prior units' enabled state, validate the full Caddy file, check the reader and repeat the [HTTPS checks](helsinki-preview.md#verify-after-a-change). Confirm the maintenance marker has cleared.

If stopping writers or restoring files fails, keep the portals offline. Record the recovery directory, prevent concurrent installation and verify both units are stopped. Recover the matched files listed above from the same rollback point, including environment keys, modes and the previous symlink. Reload systemd, restore prior enabled and active states from `enabled` and `active`, then check each previous loopback login. Validate and reload Caddy before lifting `/run/uptimefinch-commercial-maintenance`. Recheck the protected endpoints. If any write occurred after acceptance, reconcile it separately before restoring older state. Never switch the executable alone across a database migration.

[Helsinki deployment evidence](../reviews/helsinki-uat-2026-12-20.md) · [Owner UAT](helsinki-uat.md) · [Remaining production checks](../reviews/pr-1-remediation.md#outstanding-acceptance)
