# PR 2 owner review · 2026-12-21

> Historical record. See [current work](../roadmap/current.md) for the latest scope and remaining decisions. Dates, holds and next steps below refer to the recorded revisions.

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

## First independent review

The implementation commit 5a1404e passed local qualification (253 tests, 13 web checks, 22,920 of 24,766 mapped lines), the two isolated Linux exercises and GitHub Validate and package (50765200570). The hosted Sonar security grade was C. Its GitHub annotations included key file handling, redirects and code clarity. Recheck on the corrected head. Do not transfer the earlier quality result or the historical count of browser views to this revision.

Three independent reviews covered release behavior and copy, private journey and delivery, and host operations and CI. The corrections address a drifting trial timestamp, conflicting pending owners, invalid content and withdrawal, recovery configuration checks, reproducible archives, quota commit order, stable renewal scope, consent and proposal retention, and form context. Added failure cases at commit time, a real no-script pricing handoff and automated axe checks for the release browser. The integrated unit run now has 256 tests.

## Second independent review

Three fresh reviewers inspected d25e321. On this revision GitHub Validate and package passed (50767342469). Local qualification, 256 tests, 13 site checks, 16 axe scans, isolated Linux startup and private journey checks passed. Two production archive builds were byte-identical. LCOV recorded 23,095 of 24,950 mapped lines. SonarCloud required further action. The synthetic journey evidence command exited 2 with all 19 checklist entries held across six stages, with 95 missing stage requirements. These are repeated checks across stages.

The follow-up distinguishes member-only invitations from ownership, fences DNS results against the current proof through concurrent edits, rejects unordered notices and protects localized error drafts. Database startup and recovery compare the physical schema. Recovery checks the original campaign and deadline. The backup success marker uses the checkpoint time. The private rehearsal now performs a gateway POST. The private application preserves approved imports, expires retired checkpoints, retains the withdrawal window, batches receipt reconciliation, blocks partial sponsorship and reconciles interrupted quota commits against the actual lease attempt.

### Operational boundaries to review before opening

| Target | First host | Decision still needed |
| --- | --- | --- |
| Managed identity and workforce WebAuthn | Prequalified email, one-time code, TOTP. Workforce also needs a device certificate and separate reviewers. | Prove non-exportable enrollment, termination and recovery with the operator. Require owner approval of the assurance model. |
| Self-service organization, terms receipt, invitations and recovery | Operator-reviewed lineage and domain enrollment, terms link, existing account membership. No automated recovery. | Record acceptance and recovery under reviewed operator procedures. No public registration. |
| Idle sessions and attempts | 30-minute absolute session lifetime, fresh approval under 10 minutes, seven attempts per challenge, five code deliveries per recipient per 15 minutes. | Confirm the policy and the target idle timeout before broader use. |
| Mail and retention | Up to eight tries within 23 hours, earlier expiry for verification, then operator reconciliation. Event retention 365 days. | Approve retention and verify provider handling on the selected host. |
| Multi-region reader and sustained capacity | Separate process on one host with shared power, disk and network. Synthetic timings do not establish end-to-end objectives. | Require shared-host review, load and continuity evidence before admitting a product. |
| Managed storage and billing | ADR 14 scopes SQLite to the bounded single writer. ADR 13 remains the comparative target. No live collection or automated probes. | Obtain owner disposition, restore evidence and commercial provider approval separately. |

## Verification after the two reviews

At a657c47, 260 unit tests, 13 website checks, 16 browser accessibility scans and all local qualification steps passed. The three plans were exercised in both portal languages. The public browser flow checked five translations. The two onboarding fixtures recorded 22 entries and 22 duplicate receipts with no sends. Mapped lines were 23,278 of 25,117 in 101 source files. Clean builds produced identical 60-file archives on this workstation. The packaged writer, reader, edge, restore, activation and isolated journey checks passed. The six external stages stayed held. The GitHub annotations prompted a final readability change and an explicit assertion that retirement clears the stored credential.

Use the actual [PR checks](https://github.com/HodeTech/UptimeFinch/pull/2/checks) for the last commit. Recheck hosted quality and the separate 19-item evidence checklist before considering release. Build success alone cannot authorize opening.
