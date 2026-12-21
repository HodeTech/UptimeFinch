# Customer journey evidence

> Historical record. See [current work](../roadmap/current.md) for the latest scope and remaining decisions. Dates, holds and next steps below refer to the recorded revisions.

**Local candidate · 2026-12-20 · development · code revision `2e25548`.** Use [the phase checklist](../roadmap/current.md#acceptance-register) for remaining actions, [the runbook](../runbooks/journey.md) to reproduce and [the matrix](verification.md#commercial-journey-cases) for the complete acceptance conditions. The last recorded Helsinki deployment remains [`ec6216f`](../reviews/helsinki-uat-2026-12-20.md). It has operator-created accounts and a fixed reader. No new build was deployed.

## What was exercised

| Cases | Evidence on the local candidate | Boundary |
| --- | --- | --- |
| J01–J02 | Each plan and language reaches a fixed signup destination. Verify an account message, authenticator enrollment, applicant recovery, expiry and rotated sessions. Held delivery and interrupted setup have retry tests. | Disposable addresses, local sink and TOTP. No real identity or account mail provider. No elevated self-service reset. |
| J03–J05 | Guided edits and scoped JSON, invalid input without overwriting drafts, reviewed revisions, delayed tasks, alias and consumption checks, correction, resubmission and inbox rebuild. | Product control and continuity come from synthetic custodian records. Unknown continuity remains on hold. |
| J06–J07 | Two workforce decisions, revoked grant, stale and missing evidence, exhausted placement, retry and activation failure. A single 360-hour window at private readiness. Bounded dual-approved corrections and deduplicated reminders with a dispatch check. | No form performs a live service check. No confirmation of a real domain or out-of-region observation. |
| J08–J09 | Pending and active seat limits, witness revalidation, role selection and private source controls. Two pages display independent approved labels and titles through different local bindings. Locale survives isolated checkpoint restore. Delayed first publication is held after expiry. | Real custom domains, private runner custody and hosted isolation still need qualification. Presentation edits leave identity, targets and topology frozen. |
| J10 | Multi-service bilingual incident, correction, approval conflicts, private draft recovery across MFA, plan-specific reusable text, current revision recovery checks and separate sender authority. | Local dynamic reader and test delivery. Existing service tests cover scheduling, consent and suppression. Full participant and real-delivery acceptance is open. |
| J11–J12 | Permission-filtered direct routes, financial cases, assignment expiry, private notes, public revision tracking, reopening and queues. | Local workforce roles and test assignments. No automatic support access to customer accounts. |
| J13 | One quote scope for shared capacity, duplicate events, grace and void, cancellation races, refund, usage window, held settlement after an incompatible downgrade and zero-charge sponsorship. | Simulator only. Provider checkout, retry policy, tax, accounting documents and actual deposits are unverified. |
| J14 | Single-use reviewed export, reversible private archive import, deletion review after closure, withdrawal bulletin, readback and consumed history after retirement. | Imported history stays in a scoped archive with provenance. No merge into measured service health, no contact import and no subscription by inference. |
| J15–J16 | Offline evidence ordering, identity of the code revision, expiry, failed and missing results and downstream holds. | Hosted J15 and paid J16 remain open. A report cannot authorize opening, mail or collection. |

Automated fixtures live in [onboarding tests](../../tests/journey.test.ts), [operations tests](../../tests/journey-operations.test.ts) and [evidence tests](../../tests/journey-qualification.test.ts). The local test service credentials and mailbox are never part of a report or release package.

## Implementation and review record

| Delivery | Initial commit | Independent round one | Fresh independent round two |
| --- | --- | --- | --- |
| P1–P3 | `89a3d73` | `f4327fa` fixed interrupted enrollment, trial custody divergence and delayed decisions. | `9f7f217` rebuilt missing work and rechecked frozen placement before approval. |
| P4–P5 and P6–P7 rehearsal controls | `299d061` | `aa68a81` fixed authority, reminder, quota, export and restore cases. | `3662a71` fixed stale invitations, long edits, shared checkout, closure, uncertain send cleanup and interrupted publication receipts. |
| P4 follow-up · J10 | `37966bf` | `cdba4c0` preserved in-flight single-service decisions and long drafts, improved recovery and verified the actual language switch. | `2e25548` applied correction checks before review, localized stages, compared service selections and bounded the report list by timeline page with a saved selection. |

The second round for P4–P7 included two completed reviews and findings from an additional workflow review that stopped early. Each issue carried forward was checked against the implementation. Automated review does not replace independent operational signoff.

## Verification on the local machine

- Node 22.23.1. `npm run check` and the clean revision `npm run qualify:local` passed **191 tests**. Local synthetic opening and rollback succeeded with real sends held. Education rehearsal passed four cases. Both example manifests produced 22 stored receipts and 22 recognized repeats with zero sends.
- At `3662a71` the in-process reader measured **1.25 ms p95** over 360 paced requests at a requested 120/s and completed a separate 1,200-request burst. OS cache was uncontrolled. The test excludes browser, TLS, network and remote storage. It provides no hosted latency or capacity guarantee.
- `node website/build.mjs` and `node --test website/check.mjs` passed 11 checks for the default 18-page site. `npm run check:ui` checked 30 reference views in Brave. Separate local browser inspections exercised the Turkish plan-to-submission path at 320 px and 26 customer and workforce views at 320 and 1280 px. The signup check ran at `3662a71`. The workspace checks used fixture-backed route responses. The checks covered overflow, skip link focus and automated accessibility findings. They were ad hoc inspections. No representative user or screen-reader study was conducted.
- `actionlint`, isolated portal installation, private placement, upgrade, forced rollback and fixed reader package checks passed. The Helsinki package still excludes the journey candidate. The deployment workflow was not dispatched.
- `npm run coverage` passed the 191 tests and wrote `artifacts/coverage/lcov.info` with 81 mapped TypeScript files. The standalone server entry points were outside that report. Coverage output is local evidence. No new remote gate result was observed.

## Remaining engineering and acceptance

1. Select the hosted runtime with operations and an approved cost limit. Implement separate deployed customer and workforce services with authenticated messages, bounded retries and independent identity recovery. Arrange separate account and subscriber mail processing and verified ownership. Keep the existing UAT deployment available for comparison.
2. Integrate isolated observation workers, domain custody, certificate lifecycle, measured sources, privileged recovery and a dynamic reader. Confirm customer and operator tasks on that environment with representative participants. Recheck portfolio volumes, field permissions, exports, assistance and queue behavior. Qualify controlled migration into active history and independent subscriber consent transfer before offering either.
3. Capture the two product integrations in order under separate approvals. Confirm privacy, operational coverage, outside observations, restoration, actual costs and sender results for each. Obtain the seller and provider inputs for sandbox implementation. The simulator and local agreement do not supply a provider or a tax decision.

The controlling dependencies, assigned roles and exit conditions are in the [19 outstanding checklist rows](../roadmap/current.md#acceptance-register). The [offline register](../../src/journey/qualification.ts) only checks the order and completeness of submitted evidence.

## Runtime comparison and quality follow-up

**2026-12-21 follow-up.** The [local database comparison](production-evidence.md#local-comparison) and [operational checks](production-evidence.md#verification-and-hold-decision) extend this record. The hosted cases below remain open.

Use the [portable reference](../decisions/05-portable-reference-runtime.md) to exercise the product locally. Preserve the [hosted comparison](../architecture/commercial-deployment.md) before selecting a production runtime. The current implementation depends on Node files, SQLite transactions, attached custody history and local atomic replacement. Moving this state machine to edge handlers needs a different atomicity and recovery design. Running the Node tests in another JavaScript engine would not demonstrate D1 or managed PostgreSQL semantics.

| Same case to repeat | Local evidence | Hosted evidence needed on both candidates |
| --- | --- | --- |
| Duplicated task, stale approval, one activated lineage | Conditional writes and independent history, interrupted placement retry | Competing workers and lost acknowledgments across transaction and service boundaries |
| Two products, independent reads and publishing | Paired manifests, isolation tests, local reader measurements | Two networks, load on one tenant, origin loss, stale read and bulletin from outside |
| Deletion, backup and tenant restoration | Checkpoint replay, consent fencing, retirement and no repeat trial | Isolated restore with reconciliation against independent custody, deletion and suppression stores |
| Capacity, residency and costs | [Sizing assumptions](../research/commercial-costs.md) only | Provider region, actual plan limits, baseline and peak spend, paid standby and recovery, approved cap and owner |

The [merged baseline](../reviews/helsinki-uat-2026-12-20.md#release-identity) recorded 258 maintenance findings. Only 50 historical annotations were available locally. Triage complex transitions and asynchronous control flow first, then nested conditionals (10) and templates (8), then optional chaining (11). Two complexity and two async annotations in the sample require semantic review. The sample cannot establish the remaining distribution. Obtain a fresh complete private report, prioritize any blocking finding and record closure against a new revision.

For an authorized switch to CI analysis, configure the project and organization variables and the dedicated scanner secret as described in [the runbook](../runbooks/journey.md#quality-and-release-evidence). Preserve the previous successful gate until the new analysis has been verified.

## Expansion decisions

| Requirement | Decision for the pilot | Reopen when |
| --- | --- | --- |
| R14 public feed | Defer feed syndication. The implemented bilingual public timeline, one-use export and correction workflow provide the current evidence. There is no tested feed revision or cache-withdrawal contract. | A buyer identifies a consumer and the feed preserves correction, language and withdrawal behavior across cached copies. |
| R15 restricted audiences and additional destinations | Defer. The pilot reader is public data and the sender is synthetic. A separate private reader and audience revocation model are required. | A named buyer, private audience model, deletion plan and independently tested destination are available. |
| R16 extensions | Defer performance charts, embeds, connectors, expanded branding and advanced Scale options. There is no measured buyer demand or approved marginal cost. Keep unknown periods and bilingual labels visible. | Record the buying decision unlocked, signal quality, integration maintenance owner, privacy cost and a measured support and margin budget for each feature. |

These decisions preserve the [pilot feature order](../roadmap/current.md#acceptance-register). A later buyer request can change the order with evidence.
