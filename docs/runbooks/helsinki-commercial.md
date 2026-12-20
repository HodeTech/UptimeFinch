# Operate the Helsinki commercial test portals

Run the management and HodeTech back-office interfaces on the existing Helsinki test server. Use synthetic organizations, actors, addresses and observations. The [status reader](helsinki-preview.md) has a separate release and its own service. This runbook covers the protected portal installation and the test-domain cutover.

## Entry points and checks

| Portal | HTTPS address | Runtime |
| --- | --- | --- |
| Customer management | `https://test-management.statustide.relavium.ai/staff/login` | `statustide-test-management.service` on loopback port 18790 |
| HodeTech back office | `https://test-admin.statustide.relavium.ai/staff/login` | `statustide-test-workforce.service` on loopback port 18791 |

The existing Basic Auth password is host-specific and opens the application sign-in page. Staff sign-in then requires the portal's synthetic account, password and authenticator. The application cookie is secure and host-only. Caddy removes proxy authorization before forwarding and preserves application cookies. The writer, workforce state and existing reader use separate datastores or release roots. The test writer and workforce share the approved placement registry and private environment directories. The workforce identity registry is private to its own Unix account. [Portal boundaries](../architecture/commercial-portals.md)

## Package and install

Use a clean, reviewed `development` revision and build on the workstation. This package contains executable bundles and synthetic manifests. Its five executable bundles cover the two portals, enrollment, plan fixtures and private signal rehearsal. Keep customer state, mail sink, identity databases and credentials outside the artifact.

```sh
npm ci
npm run check
out=$(mktemp -d)
bash infra/hetzner/package-commercial-test.sh "$out"
```

Copy the checked package to a private staging directory over the pinned operator connection. On `catalog-prod-01`, invoke `bash install-commercial-test.sh` from that staged package as the authorized operator. It checks the bundled hashes, provisions loopback-only services in `previews.slice`, initializes six synthetic capacity slots and creates two workforce administrators and one custodian. Caddy keeps the existing authentication requirements and proxies the two test names only after application startup checks pass. The installer validates the full Caddy configuration and tests the 401 challenges over TLS. Keep the test machine's existing Node path and shared resource limits in place.

After activation check both unauthenticated and authenticated HTTPS requests. Each sign-in must return 401 without the host password and 200 with it. Keep app sign-in, exact-origin writes and MFA checks separate. Rehearse with two different workforce users and one customer enrolled in the synthetic organization. Record the candidate revision and results before handing over the URLs. [Local release procedure](release.md)

## Rehearse adding a customer

1. Sign in to the HodeTech back office as the requester. Save a stable request reference and one validated local manifest.
2. A second workforce administrator signs in and approves the same request with a fresh authenticator code. The back office reserves an isolated environment and shows **Private workspace ready**.
3. The authorized server operator issues the new organization's first customer accounts through `enrollment.mjs customer ORGANIZATION`, with the management service environment and Unix identity. Apply the [local runbook](local-commercial.md) for private evidence, simulated billing and appearance. Deliver custody files through the established private channel.

The test endpoints exercise private customer placement. Verified customer custom domains, real DNS/TLS ownership proofs, live product data, real delivery and collecting payments follow the separate production release process.

## Reverse an activation

Use the preserved `/etc/statustide-helsinki/caddy-reader-only.caddy` copy to restore the test-host responses. Validate the complete Caddy configuration and reload it. Stop the two synthetic portal units if their loopback routes should be withdrawn. Keep the separate reader running. Preserve the fixture state and credentials for recovery. For a different build, review the private registry and schema compatibility before changing the release pointer.
