# Phase 04 · Customer and support operations

**23 December 2026 UTC · Complete and merged into Master at `e1bb87d`.** [Eight engineering outcomes](../roadmap/phase04-customer-and-support-operations.md) · [ADR-18](../decisions/18-customer-operations.md) · [Next phase](../roadmap/phase05-billing-and-commercial-operations.md). Synthetic data and isolated services only.

## Merge and verification

[PR 6](https://github.com/HodeTech/UptimeFinch/pull/6) merged `development` at `d6776c3` into [Master at `e1bb87d`](https://github.com/HodeTech/UptimeFinch/commit/e1bb87d9387fba872472815326f886d6407e9514) at 11:05:44 UTC on 23 December 2026 (14:05:44 in Istanbul). Both commits have Git tree `971edeb480489d6421473c51ab9bbf5bc51cdda9`. All 14 review threads were resolved. This closes F04-01 through F04-08.

| Revision and check | Observed result |
| --- | --- |
| `d6776c3` · [PR validation](https://github.com/HodeTech/UptimeFinch/actions/runs/51302126798) | Validation and packaging passed. The [LCOV artifact](https://github.com/HodeTech/UptimeFinch/actions/runs/51302126798/artifacts/17648523153) matched its recorded digest. The full suite covered 52,361 of 54,886 mapped lines (95.40%) across 239 files. |
| `d6776c3` · [PR analysis](https://github.com/HodeTech/UptimeFinch/runs/158480998481) | The SonarCloud quality gate passed with 135 new issues and zero security hotspots. The optional LCOV import was skipped. SonarCloud reported 0% coverage on new code. |
| `e1bb87d` · [Master validation](https://github.com/HodeTech/UptimeFinch/actions/runs/51316670713) | All 713 tests, 18 static pages and 125 automated accessibility scans passed. The [release archive](https://github.com/HodeTech/UptimeFinch/actions/runs/51316670713/artifacts/17655968153) matched its recorded digest. Its 14,336,000-byte `production.tar` identified the merge revision and matched the [platform v14 and journal v4 fingerprints](../runbooks/cx33-production.md#fingerprints-for-isolated-comparison). Deployment was skipped. |
| `e1bb87d` · [Master analysis](https://github.com/HodeTech/UptimeFinch/runs/158532251667) | GitHub marked this check cancelled. SonarCloud reported a failed analysis. |
| Local verification | Type checking, lint and coverage passed on the PR head with 713 tests and none skipped. On the merge, `npm run check:release` and `npm run check:customer` passed, including narrow screens, keyboard submission and forms without JavaScript. |

After the [review follow-up](pr-6-remediation.md), `9882683` isolated rollback repairs, preserved private content on failed holds, quarantined withdrawn bindings, applied assignment eligibility before queue pagination and respected the publication pause. `d6776c3` documented the [verified upgrade path for older stores](../runbooks/cx33-production.md#existing-stores-before-helper-installation) before installing the snapshot helper.

At the Phase 04 merge, [P1-UAT](../roadmap/current.md#acceptance-register) remained blocked pending successful Master analysis, verified PR coverage import, triage of the reported issues and owner UAT. See [PR 7 checks](phase05-commerce.md#merge-and-verification) for the next revision. The last recorded private installation remains `87787ee`. Keep activation on hold until the release owner verifies the [required evidence](verification.md) and approves the [upgrade and recovery plan](../runbooks/cx33-production.md#customer-operations-rehearsal).

## Scope and reviews

Identity, Product, Operations and Privacy share this change. The starting tree was `0abb8dd`. Three independent reviews of earlier decisions, implementation and [ADR-18](../decisions/18-customer-operations.md) preceded code. They identified the need to separate account migration from enrollment, pool seats across verified products, retain the original beneficiary on transfer and isolate retirement and audience records. The decision was recorded in `b0f487c`. Each delivery had two rounds of three independent reviewers. Each second round used fresh reviewers.

| Delivery | Commit | Verified findings and actions |
| --- | --- | --- |
| Identity through team access | `4fd60d8` | F04-01–04. Extend the release writer. Keep journey fixtures out of release entry points. |
| First review | `6f64599` | Deduplicate decisions, recheck live reviewer sessions and proof, restart expired recovery, protect grants during transfer and exercise the packaged synthetic inbox. Correct the default keyboard submitter. |
| Second review | `877999f` | Require separate replacement factors and reviewed OIDC for linked workforce recovery. Preserve labels and authority across conflicts. Recheck domain custody on transfer and allow legitimate products with different current owners in one pool. |
| Private access through closure | `f968613` | F04-05–08. Separate private reader, term review, customer cases, import, export and durable retirement. |
| First review | `2208c50` | Add dedicated Scale staff federation, count unopened reservations, respect signed authentication time, witness placement before readiness and recheck grace after proof. Keep hidden translation edits, scope case topics and split large exports. |
| Second review | `f8a3b24` | Preserve active private bindings on ordinary owner sign-out, handle the sign-in form under the same-origin policy and reject incompatible staff grants. Preserve session expiry, shorten download windows, split long transcripts, isolate shared accounts on retirement and fence changed authority before commit. A discount cannot renew expired host proof. |

## What the checks demonstrate

| Outcome | Exercise and result |
| --- | --- |
| F04-01 | [Accounts](../../tests/release-accounts.test.ts) and [federation](../../tests/release-accounts-federation.test.ts) use separate OIDC clients, synthetic signed assertions, authenticators and WebAuthn. Shared email does not link accounts. Session expiry, suspension, device replacement and issuer failure deny stale actions. |
| F04-02 | [Website and opening](../../tests/release-opening.test.ts) exercise three offers in EN/TR. [Applications](../../tests/release-admissions.test.ts) compare guided and uploaded candidates, preserve 240-character labels and test 65,536 and 65,537 bytes. Invalid input cannot overwrite an approved revision. |
| F04-03 | A five-day review ending with private readiness on 10 January 2027 at 09:00 UTC gives a maximum of 25 January at 09:00 UTC. A failed witness leaves no usable workspace. Retrying the same witnessed placement after an interrupted writer commit preserves T. A separate owner opening is required. |
| F04-04 | [Team checks](../../tests/release-team.test.ts) cover last-seat contention, overlapping duties, approval expiry, revocation, published work and transfer. The legacy grant migration preserves the original owner and trial ceiling. |
| F04-05 | [Two synthetic organizations](../../tests/release-restricted.test.ts) use signed SAML responses and assertions. Viewer removal denies the page, attachment and download. Replacing a certificate requires renewed review. Staff sign-in has no dependency on private content. No public proxy was added. |
| F04-06 | [Portfolio checks](../../tests/release-portfolio.test.ts) shorten and restore a term under independent approval. At expiry, above the original maximum or with a stale vote the write fails. A read-only ledger rolls back the decision. A lost local commit after a successful fence holds the writer. [Late renewals](../../tests/release-workspace.test.ts) retain the gap in measurement. |
| F04-07 | [Support checks](../../tests/release-support.test.ts) distinguish anonymous inquiry proof from verified ownership, expire assignments and reject stale replies. Internal notes are absent from totals and transcript files. A 501-message transcript yields two separate grants. The calendar is provisional. |
| F04-08 | [Migration checks](../../tests/release-migration.test.ts) reverse unchanged entries once and preserve later edits, including private translations. Recorded history changes neither notifications nor measured minutes. Separate files cover 129 records with equal timestamps. Customer closure survives an interrupted purge and an older checkpoint without restoring the host or a trial. |

## Observed checks

The [PR 6 follow-up](pr-6-remediation.md) records subsequent corrections and checks. The following results were observed on the pre-PR implementation `f8a3b24` using Node 22.23.1 and local synthetic fixtures.

- `npm run check` passed type checking, lint and 696 tests. `npm run coverage` passed all 696 again with 51,602 of 54,106 mapped lines (95.37%) and 239 LCOV files. This is whole-project local coverage. PR analysis measures new code separately.
- `npm run check:ui`, website build and 15 website tests, `npm run check:release` and `npm run check:customer` passed. The release run included 18 static pages and 125 accessibility scans. Customer checks included 320px layouts at 100% and 200% text, keyboard submission, English automated accessibility checks and Turkish script-free use.
- A support list of 2,500 overdue synthetic cases returned 25 rows. Across 20 local reads p95 was 1.31 ms in the test run and 2.14 ms under coverage. In a separate first-review comparison a 2,500-report export went from a single 7,987,785-byte file to a first 64-row file of 204,831 bytes. The initial request took 54 ms and 4 ms respectively in that sample. These measurements are local observations.
- `npm run build:production` built 70 files. `bash infra/release/verify.sh` passed the isolated Docker rehearsal, including startup refusal, independent reading and removal, checkpoint quarantine, compatible recovery and the opt-in inbox. The harness observed no provider call for the synthetic applicant. The education rehearsal and both onboarding fixtures passed with 22 stored observations, 22 duplicate receipts and zero sends in the onboarding run.
- During the second review, `npm audit --audit-level=high` reported zero findings at `2208c50`. `npm run qualify:local` and `npm run compare:local` passed there. The comparison held runtime selection. The lockfile did not change afterward.

## PR 6 compatibility checks

**23 December 2026, Istanbul.** The application writer and portal keep the same private form fields, placement receipt and UTC millisecond clock. The [customer operations contract](../reference/contracts.md#customer-operations) changes no public v1 payload, measurement map or Portal export. Eight of 71 focused tests failed against `340bd0b` with the updated assertions. All 71 passed with the fixes.

| Synthetic case | Before | After |
| --- | --- | --- |
| [Import](../../tests/release-admissions.test.ts) and [opening](../../tests/release-opening.test.ts) | A label containing `API--b` failed with boundary `b`. An active probe on another page could overlap the requested host. | Preserve the label. Check the host at admission and again after ownership proof. Expired targets release the name. |
| Interrupted private placement | A retry after one day and one minute returned 409 despite independent consumption. | The same approver signs in again and completes the exact placement once. A changed receipt or failed ownership proof still blocks it. Without prior consumption, renew expired approval through review. |
| [Trial correction](../../tests/release-portfolio.test.ts) and [case review](../../tests/release-cases.test.ts) | A failed write could leave a withdrawn page off the queue. An invalid vote blocked replacement. | Rebuild from current authority after rollback. Replace an invalid vote with a first vote. |
| [Support](../../tests/release-support.test.ts) and [custody](../../tests/release-team.test.ts) conflicts | Edits were lost. | Preserve the submitted text for manual review. Private notes remain hidden. |

At the intermediate PR 6 revision `5a4b6c8`, 698 tests passed. [PR 6 CI](https://github.com/HodeTech/UptimeFinch/actions/runs/51191750034) and SonarCloud passed for that revision.

## Unverified and reversal

Keep [the owner’s mail hold](../integrations/hodeconnect.md), pilot invitations and existing account mail settings. No external issuer, provider, live DNS, live observation, real person, sibling project, receipt of funds or deployment was used. Synthetic cases cannot close hosted J01–J12 or J14. A named identity administrator, two authorized enterprise participants and Privacy must still review the use case, metadata, certificate lifecycle, independent access and revocation for R15. Global IdP logout, real staff devices, accessibility participants, staffing, holidays and commercial response terms remain unverified.

Follow [the storage rehearsal](../runbooks/cx33-production.md#customer-operations-rehearsal) for a compatible checkpoint. Preserve withdrawal, suppression, trial and retirement evidence. Hold a failed integration, revoke its authority and check an unaffected tenant and the retired host before resumption. At handoff, [catalog versioning](../roadmap/phase05-billing-and-commercial-operations.md#f05-01--approve-and-version-the-catalog) was next. No payment, sponsor or public-opening decision follows from these tests.
