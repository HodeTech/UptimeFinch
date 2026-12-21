# PR 2 owner review · 2026-12-21

**Hold merge and deployment.** Base c869d30, reviewed development fb6b895. Preserve the [original evidence](master-release.md) and repeat checks on the integrated revision. The owner retains release and risk acceptance. No live actions.

## Implementation plan

One integrated change with two fresh independent reviews after commit. Migration, authority, restore verification, signup, review and browser fixtures must agree on a single build.

| Scope | Report | Acceptance |
| --- | --- | --- |
| Offer, identity, trial, review | B01–04, B13, M01–03, M05, M07 | Invitation only, named stable lineage, two fresh approvals and one ownership proof. Separate workforce assurance gate. |
| Persistence, recovery and edge | B06–11, B14, M04, M06, M08–09, M30–32, M35–40 | Atomic initialization, exact schema, operator quarantine, recovery rehearsal, immutable build and bounded reads. |
| Private journey and delivery | B02, B05, B12, M10–29, M33–34, M37 | Separate simulation. Verify transactions and recovery, retirement, delivery, consent, billing and authority. |
| Experience and evidence | M41–43 and hygiene | Inspect both locales, browser and asset checks, align current scope and record remaining gates. |

No changes for the five rejected findings without new evidence. Keep the existing public v1 observation and Portal M1 contracts separate from manual CX33 HTML. Never promote synthetic state. Roll back only to a release with a compatible database and authority. Keep writes held on disagreement.

## Integrated implementation

The website offers a manual pilot by invitation. The operator verifies identity, aliases and conflicts and assigns a durable pair before any account can apply. Keep public signup closed. Active page proofs are shared by owner and approved DNS namespace. Approvals require two separate registered staff identities on the same digest and a sign-in younger than ten minutes. The first host uses a dedicated client certificate tied to the staff member with email and TOTP. Managed WebAuthn remains a separate target. No exception to workforce assurance is assumed.

Fresh SQLite stores install atomically with checksummed migrations and writer authority. A missing checksum on an older unqualified fixture fails closed. Preserve any such data for offline reconciliation. The [runbook](../runbooks/cx33-production.md) covers the private host inventory, isolation, restart, recovery quarantine and release decision. Never use an obsolete backup to infer current trial, ownership, suppression or publishing rights.

The manual HTML reader keeps unknown hosts at 404. Admitted missing, damaged or expired data gives explicit unknown with 503 and no-store. Fresh representations revalidate by host, content, revision, locale and expiry. The per-client, host and global budgets run before file access. No fallback site is advertised. The older v1 reader and its bulletin retain their own contract. No M1 measurement semantics or producer credentials changed.

The private journey retains separate custody. Receipt retries, delivery leases, retention, paid page inheritance, corrections, review queues and fallback URLs have synthetic regression coverage. The consent lookup now folds local-part case while mail preserves spelling. Historical irreversible digests require separate reconciliation. Retention values in the private simulation require privacy approval before use elsewhere.

CI pins offline tool and image inputs and requires a clean tree. Mapped local line coverage has a 90% floor on instrumented source. This is separate from hosted new-code coverage. Automatic Sonar analysis alone does not import LCOV. Preview deployment is retired. No CI step reopens Helsinki access or sends external mail.
