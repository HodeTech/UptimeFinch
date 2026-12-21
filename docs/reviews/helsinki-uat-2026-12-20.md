# Helsinki UAT release · 2026-12-20

**Ready for private user acceptance testing.** The owner merged [PR #1](https://github.com/HodeTech/UptimeFinch/pull/1) at 13:59 UTC and requested deployment to the password-protected Helsinki test environment. The three application services now run the approved PR head. The [UAT checklist](../runbooks/helsinki-uat.md) is open for the owner. Public launch, live integrations, commercial activation and real delivery remain outside this release.

## Release identity

| Item | Verified evidence |
| --- | --- |
| PR head and deployed revision | `ec6216f86c8967ffd20a67713a6cdf91bdecf7c0` on `development` |
| Merge on `Master` | `c869d30a746dbf0f6bc3ea968eba810be0652d1b`. Both Git trees were `5bd6e513b91de26270a6bf8c45423671b4debdf7`. |
| [PR validation](https://github.com/HodeTech/UptimeFinch/actions/runs/50634109943) | Chrome, Node qualification, website checks, packaging, static checks and isolated Linux installation passed. |
| [SonarCloud check](https://github.com/HodeTech/UptimeFinch/runs/156239707014) | Quality Gate passed. Zero open security or reliability findings and zero hotspots. 258 other findings remained. Sonar reported 0% coverage because this analysis had no test coverage report. No gate settings or scope exclusions changed. |
| [Reader deployment](https://github.com/HodeTech/UptimeFinch/actions/runs/50635533632) | Maintainer dispatch on `development`. SHA-256 of `test-50635533632-1/test.tar` was `b355d545289a6c8961ae9403e2e7b740b54b1aa04ccadbc58600b33d5f520c78`. All ten active files matched the downloaded archive. |
| Portal release | [Installer](../../infra/hetzner/install-commercial-test.sh) ran over the pinned operator channel. The archive SHA-256 was `5993edb8189a8f08029095eccc7c7f8df3471c5149b8fcaaa93a131dd1404ce2`. The SHA-256 of its `SHA256SUMS` was `13404419e74419e0e6d6560b710932eab6814165ecc7551b829a5da3f6e2efea`. All twelve entries passed. Installed bundles, manifests, units and Caddy snippet matched staging. |
| Operator-owned receiver | The installed `receive.py` was pinned by SHA-256 `77defa0998590aeec4d7385737b1af67e40e4fe2241c5002be326a1a8abbb283`. Readiness passed before and after deployment. |

## Before activation

- `npm run qualify:local` on Node 22.23.1 passed type checking, lint, 160 tests and seven local H scenarios. Local opening and rollback ran with sends held. Education passed four tests. Both synthetic manifests produced 22 receipts, 22 duplicate acknowledgements and zero sends. The standalone [website](../../website/README.md) passed seven tests.
- Brave passed 15 browser views at 320 and 1280 CSS pixels, including keyboard and form journeys. A seven-second delayed start also passed. A disposable Debian rehearsal upgraded the historical `da476e3` code to this candidate. Its two service users, SQLite migrations, permissions, socket and private placement ran with simulated systemd and TLS.
- Both authoritative DNS servers returned the designated Helsinki IPv4 address and a 300-second TTL for all three names. The deployed reader and both portals initially pointed to `da476e3f81f53fd06873182784b9d4487ef42b50`. Both registries passed SQLite checks. The installer stopped the writers and retained the offline, root-only recovery set before migration.

## After activation

| Surface | Result observed on the Helsinki host or over HTTPS |
| --- | --- |
| Host | All three units were enabled and running with zero automatic restarts at readback. Each registry passed SQLite quick and foreign key checks. The existing workspace, setup request, enrollment batches and account counts survived. Each service user was denied read access to the other registry. The placement socket had mode 0660, stores 0700 and registry files 0600. |
| Edge | Three valid HTTPS challenges returned 401 without the respective preview password. HSTS was present. The reader advertised the new proxy marker. The approved [external checks](../../infra/hetzner/check-preview.sh) passed. Neighboring website, Catalog and two protected test routes kept their pre-change response codes. |
| Reader | Authorized Turkish and English pages, history, component detail, bulletin and JSON returned 200. Staff, subscription and intake routes returned 404. Brave with JavaScript disabled verified five routes at 320 and 1280 CSS pixels with no horizontal overflow and 30 or 90 visible history cells respectively. |
| Portals | Two synthetic workforce accounts and the existing customer test account completed sign-in, MFA and sign-out in separate browser contexts. The workforce queue read the existing ready placement through the private channel. Integration setup, appearance, transfer and plan opened in customer management. No additional hosted customer was created during the checks. |

The temporary source-specific SSH rule was removed after verification. Private recovery material stays under operator custody. The [website build](../../website/README.md) remains a separate local preview. A portal edit cannot update the fixed reader fixture.

## Acceptance and recovery

The operator exercised the installed receiver's pointer switch, failure restoration and reverse switch using disposable paths and simulated health callbacks. The portal installer also passed its isolated rollback exercise. The hosted services stayed on the candidate. No live rollback or destructive restore was performed.

If a reader breaks, use the [reader rollback](../runbooks/helsinki-preview.md#verify-after-a-change). For portal failure, pause both writers, reconcile any UAT writes and recover the matched stores, environments, units, proxy and prior release from the [portal recovery set](../runbooks/helsinki-commercial.md#reverse-an-activation). Match the prior release link and the protected `installation-ec6216f.log` inside the recovery set before restoring. Repeat the HTTPS and neighboring service checks before resuming.

The owner still needs to review the experience and a new two-person setup. Wrong-origin, exchanged-session and self-approval denials were exercised in the [automated portal suite](../../tests/commercial-portals.test.ts). Hosted independent approval, broader access checks, real restore, load isolation and paired partner evidence remain open in the [commercial checklist](../roadmap/commercial-readiness.md#delivery-phases) and [verification matrix](../roadmap/verification.md).
