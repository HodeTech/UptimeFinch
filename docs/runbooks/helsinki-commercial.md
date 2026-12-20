# Operate the Helsinki commercial test portals

Use synthetic organizations, actors, addresses and observations on the commercial test portals. Complete the reader and hostname preparation in the [Helsinki runbook](helsinki-preview.md#prepare-the-brand-cutover) before installing the portals. The reader has its own release and service.

## Entry points and checks

| Portal | HTTPS address | Runtime |
| --- | --- | --- |
| Customer management | `https://test-management.uptimefinch.com/staff/login` | `uptimefinch-test-management.service` on loopback port 18790 |
| HodeTech back office | `https://test-admin.uptimefinch.com/staff/login` | `uptimefinch-test-workforce.service` on loopback port 18791 |

Each host requires its own Basic Auth password before showing the application sign-in page. Staff sign-in then requires the portal's synthetic account, password and authenticator. The application cookie is secure and host-only. Caddy removes proxy authorization before forwarding and preserves application cookies. The writer, workforce state and reader use separate datastores or release roots. The test writer and workforce share the approved placement registry and private environment directories. The workforce identity registry is private to its own Unix account. [Portal boundaries](../architecture/commercial-portals.md)

## Package and install

Use a clean, reviewed `development` revision and build on the workstation. This package contains executable bundles and synthetic manifests. Its five executable bundles cover the two portals, enrollment, plan fixtures and private signal rehearsal. Keep customer state, mail sink, identity databases and credentials outside the artifact.

```sh
npm ci
npm run check
out=$(mktemp -d)
bash infra/hetzner/package-commercial-test.sh "$out"
```

Copy the checked package to a private staging directory over the pinned operator connection. On `catalog-prod-01`, invoke `bash install-commercial-test.sh` from that staged package as the authorized operator. It checks the bundled hashes, provisions loopback-only services in `previews.slice`, initializes six synthetic capacity slots and creates two workforce administrators and one custodian. Caddy keeps the existing authentication requirements and proxies the two test names only after application startup checks pass. The installer validates the full Caddy configuration and tests the 401 challenges over TLS. Keep the test machine's existing Node path and shared resource limits in place.

The shared registry and environment SQLite databases are created group-writable under the two service identities' dedicated Unix group. Both hosted environment files set `UPTIMEFINCH_SHARED_STORE_GROUP_WRITE=1` and the units use `UMask=0007`. The workforce identity database stays in its own 0700 directory. For an earlier synthetic installation with group-read-only SQLite files, stop the two portal units, apply mode 0660 to the shared registry and environment database files and their WAL/SHM sidecars, then restart and repeat the placement rehearsal. Keep the private workforce database and its permissions separate.

After activation check both unauthenticated and authenticated HTTPS requests. Each sign-in must return 401 without the host password and 200 with it. Keep app sign-in, exact-origin writes and MFA checks separate. Rehearse with two different workforce users and one customer enrolled in the synthetic organization. Record the candidate revision and results before handing over the URLs. [Local release procedure](release.md)

## Rehearse adding a customer

1. Sign in to the HodeTech back office as the requester. Save a stable request reference and one validated local manifest.
2. A second workforce administrator signs in and approves the same request with a fresh authenticator code. The back office reserves an isolated environment and shows **Private workspace ready**.
3. The authorized server operator issues the new organization's first customer accounts through `enrollment.mjs customer ORGANIZATION`, with the management service environment and Unix identity. Apply the [local runbook](local-commercial.md) for private evidence, simulated billing and appearance. Deliver custody files through the established private channel.

The test endpoints exercise private customer placement. Verified customer custom domains, real DNS/TLS ownership proofs, live product data, real delivery and collecting payments follow the separate production release process.

## Reverse an activation

If an earlier protected configuration exists, use the preserved `/etc/uptimefinch-helsinki/caddy-reader-only.caddy` copy. On a first activation, move only `/etc/caddy/relavium-sites/uptimefinch-test.caddy` outside the Caddy import directory to withdraw the three hostnames. Validate the complete Caddy configuration and reload it. Stop the two synthetic portal units if their loopback routes should be withdrawn. Preserve fixture state and credentials for recovery.
