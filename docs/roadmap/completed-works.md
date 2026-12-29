# Completed work

[Current plan](current.md) · [Open acceptance](current.md#acceptance-register) · [Feature inventory](../reviews/product-capabilities-tr.md)

**Through 28 December 2026, Istanbul.** This is the completion record. Each section identifies the environment and evidence. Local implementation, a private deployment and an accepted commercial release are separate outcomes. For future entries add the date, phase task ID, result, revision, two reviews, verification scope and link to the evidence. Record the implementation once even if several acceptance decisions use it.

## PR 9 · Phase 06 follow-up and HodeConnect · 28 December 2026, Istanbul

**Complete and merged.** [PR 9](../evidence/pr-9-remediation.md#merge-and-verification) brought `development` at `4a7012a` into Master at `9b3ad52` with an identical tree. The following items complete the local work recorded below. [External acceptance](phase06-continuity-and-production-acceptance.md) remains at 0/11.

- [x] Local follow-up supporting F06-01 to F06-05 and F06-11 · Merge the [capacity, monitoring and application changes](../evidence/phase06-execution.md#changes-and-independent-review). Preserve existing orders and the held shared profile.
- [x] F06-02 · Complete [M4f and REST v2 compatibility](../evidence/hodeconnect-m4f.md#reviewed-product-contract) after two reviews and fixes at `bbb3541` and `28e7d22`. Recheck the pinned contract and repeat the synthetic pairing on the merge with HodeConnect `5380b20`. Live dispatch remains held.
- [x] F06-06 · Merge [reader, reservation, recovery and audit controls](../evidence/security-maintenance.md) at `e912106` and `8fbf73e`. Resolve all findings on the PR at `d2eb9a8` and `4a7012a`. Track the Master inventory, coverage import and owner UAT under [P1-UAT](current.md#acceptance-register).

## F06-06 · Local security maintenance · 27 December 2026 UTC

- [x] Qualify the dedicated metrics account, signed inventory v6 and scoped platform v26 audit records in isolation. Serve external styles, verify registry signatures and pin the Promtool archive independently. [Evidence and remaining gates](../evidence/security-maintenance.md#second-rehearsal) · [ADR-25](../decisions/25-audit-and-backup-trust.md).

## HodeConnect REST v2 · 27 December 2026, Istanbul

- [x] Replace the retired transport, add four scoped profiles and 13 bilingual transactional messages. Two independent review rounds, a paired synthetic exercise and [local evidence](../evidence/hodeconnect.md) · `ae1f18f` → `d2c7f81` → `5865133` → `49ecb69` → `db7e233`. Private qualification, subscriber sending and hosted rollout remain open.

## Phase 06 follow-up · 26 December 2026, Istanbul

[Local execution and acceptance record](../evidence/phase06-execution.md) from the development phase before PR 9. A subsequent read-only inspection started exploratory sampling. Both qualified host windows remain open. The 11 external outcomes remain open.

- [x] Add continuous capacity sampling, host and source alarms and bilingual diagnostics with two review rounds · `a3a40be` → `b3783f1` → `01ab6c9` / `c825311`.
- [x] Check prerequisites and plan availability, preserve existing orders and unsaved input, and exercise compiled holds in two review rounds · `48d66e2` → `318ceab` → `77bf2d9` / `b82c6da`.

## PR 8 · Phase 06 preparation, monitoring and applications · 25 December 2026, Istanbul

**Complete and merged.** [PR 8](../evidence/pr-8-remediation.md#merge-and-verification) merged `71cf3f5` into Master at `abb25c7`. The [two deliveries and four independent reviews](../evidence/phase06-preparation.md#scope-and-reviews) started from `fdedd86` on 24 December in Istanbul.

- [x] Prepare a clean, held shared CX33 profile, portals and recovery under [ADR-20](../decisions/20-shared-cx33-preparation.md) · `74f8554` → `546c6b0` → `9bf38fd`.
- [x] Add independent bulletin, load and acceptance checks · `93ba9e4` → `8b34dac` → `adc4c42`.
- [x] Connect [service monitoring](../evidence/service-monitoring.md) to service setup, status history and [website, team and platform workspaces](../reviews/portal-experience.md).
- [x] Add [first-month coupons and manual transfer approval](../reference/contracts.md#application-checkout-v1), [eleven workforce destinations](../reviews/portal-experience.md#application-checkout-and-workforce-menus) and [v20 recovery checks](../runbooks/cx33-production.md#application-checkout-rehearsal).

[F06-01 through F06-11](../evidence/phase06-preparation.md#remaining-decisions) require their own hosted evidence and owner decisions. No deployment, customer onboarding, bank transaction or provider activation occurred.

## Phase 05 · 23 December 2026

**Complete and merged · F05-01 through F05-05.** [PR 7](../evidence/phase05-commerce.md#merge-and-verification) merged `c815ffb` into Master at `f2869b2`. [ADR-19](../decisions/19-zero-charge-agreements.md) and the [owner decision](../reviews/owner.md#phase-05-without-payment) exclude checkout, collection and payment providers.

| Tasks | Verified outcome | Implementation and two review fixes |
| --- | --- | --- |
| F05-01–02 | Versioned offers, separate funding per platform and private coupons for free Scale access | `3e619e8` → `1847e8c` → `a2fd742` |
| F05-03–05 | Synthetic reconciliation, scoped customer and finance views, usage, cost and recovery | `15e768f` → `9da6c7a` → `d831d26` |

[Initial verification](../evidence/phase05-commerce.md#verification-and-limits) used `e0a9f34`. [PR corrections](../evidence/pr-7-remediation.md) covered v18 recovery, financial history and website compatibility. The review thread closed and all 752 tests passed. No real grant, deployment or email delivery occurred. [F06-01](phase06-continuity-and-production-acceptance.md#f06-01--choose-the-runtime-from-measurements) was next at handoff.

## Phase 04 · 23 December 2026

**Complete and merged · F04-01 through F04-08.** [PR 6](../evidence/phase04-operations.md#merge-and-verification) merged `d6776c3` into Master at `e1bb87d`. [Evidence and limits](../evidence/phase04-operations.md) · [ADR-18](../decisions/18-customer-operations.md). The checks used synthetic issuers, customers and staff. Earlier pilot records referenced `87787ee`. See the [placement follow-up](../evidence/phase06-execution.md#external-evidence-and-next-actions).

| Tasks | Verified outcome | Implementation and two review fixes |
| --- | --- | --- |
| F04-01–04 | Realm-bound accounts, assisted and self-service applications, private placement, team grants and ownership transfer | `4fd60d8` → `6f64599` → `877999f` |
| F04-05–08 | Separate Scale staff and reader SAML, deadlines, cases, history, exports and fenced retirement | `f968613` → `2208c50` → `f8a3b24` |

All 14 review threads closed. The [review fixes](../evidence/pr-6-remediation.md) and final [merge checks](../evidence/phase04-operations.md#merge-and-verification) cover interrupted activation, withdrawal, scoped queues and the legacy upgrade path. All 713 tests passed. [F05-01](phase05-billing-and-commercial-operations.md#f05-01--approve-and-version-the-catalog) was the next planned task at handoff. R15 and hosted acceptance remain open. The [email hold](../integrations/hodeconnect.md) continues.

## Phase 03 · 22 December 2026

**Complete and merged · F03-01 through F03-05.** [PR 5](../evidence/phase03-publishing.md#merge-and-verification) merged `fdf1a3f` into Master at `31ce2da`. [Scope, reviews, observed checks and reversal](../evidence/phase03-publishing.md) · [ADR-17](../decisions/17-branding-and-editorial.md).

| Tasks | Observed outcome | Implementation and review fixes |
| --- | --- | --- |
| F03-01, F03-02 | Owners can preview, apply and reverse scoped branding. Language changes require reviewed copy and preserve the subscriber's choice. | `aa84971` → `7c17677` → `ac3084f` |
| F03-03, F03-04, F03-05 | Visitors can follow one report across updates. Operators can review multilingual templates and publish scheduled work through a late restart. | `a437593` → `baf1bdc` → `adb5fab` |

All 10 PR threads closed. The final review verified text normalization, independent publication on Team and Scale, autosave retries and subscription recovery guidance. The merge passed 599 local tests and 125 accessibility scans. Customer dispatch, hosted qualification and activation remain held. [F04-01](phase04-customer-and-support-operations.md#f04-01--separate-customer-and-workforce-identity) was the next planned task at handoff.

## Phase 02 · 22 December 2026

**Complete and merged · F02-01 through F02-06.** [PR 4](../evidence/pr-4-remediation.md#merge-and-verification) merged `bdd9319` into Master at `3352ff8`. [Two review rounds per delivery](../evidence/phase02-monitoring.md#scope-and-reviews) · [ADR-16](../decisions/16-monitoring-and-reader.md) · [Reader contract](../reference/public-updates.md). The table identifies the original reviewed deliveries.

| Task | Result | Original delivery review |
| --- | --- | --- |
| F02-01 | Scoped registration, diagnostics and approved minute cutover | `c7652a3` |
| F02-02 | Two synthetic regional paths, authenticated intake, replay and isolation | `c7652a3` |
| F02-03 | Both M1 editions and 43,200-minute UTC comparison | `c7652a3` |
| F02-04 | Private investigations, duty routing, escalation and recovery | `c7652a3` |
| F02-05 | Independent history, archive, durable correction links and withdrawal | `80de2fa` |
| F02-06 | Current JSON, versioned changes and independent polling | `80de2fa` |

All 21 review threads closed. The final corrections covered renewal across a lapse, removal of stale probes, confirmed translations and language switching. Local checks passed on the merge, including the isolated archive. The [Master build](../evidence/pr-4-remediation.md#merge-and-verification) passed on retry. P1-UAT still requires a successful Master analysis, PR coverage import, triage and owner UAT. [F03-01](phase03-branding-and-publishing.md#f03-01--publish-customer-branding) was the next planned task at the Phase 02 handoff.

## Phase 01 · 21–22 December 2026

**Complete · F01-01 through F01-05.** [Merged on 22 December 2026 UTC](../evidence/pr-3-remediation.md#merge-and-verification) · [Local release evidence](../evidence/phase01-subscriptions.md) · [Five completed items](phase01-subscriptions-and-notifications.md) · [Recovery](../runbooks/delivery.md)

| Step | Implementation → first review → fresh review | Observed outcome |
| --- | --- | --- |
| F01-01 | `2334718` → `767fa41` → `9097cef` | Scoped keys, generation changes, explicit approval, readback and interrupted projection recovery. |
| F01-02–05 | `dee2f3d` → `554a009` → `7d6d024`, fixture corrections and tests through `d15a471` | Five-language enrollment, preferences, independent removal, bounded delivery, feedback, two-person decisions and metering in the package. |

The initial two-tenant run recorded two challenges, two applicable notices and one correction. The final rehearsal also checked a pending verification and post-checkpoint accounting. All transport was intercepted.

### PR 3 review · 22 December 2026 UTC

[PR 3](../evidence/pr-3-remediation.md#merge-and-verification) merged `fa4ffb0` into Master at `d42c9f1`. Two review rounds and the CI follow-ups covered consent continuity, sender accounting, two-person recovery and deletion review, accessible forms and the return to the correct status page with the writer stopped. All 326 application tests and the archive rehearsal passed on Master. The PR quality gate passed. A separate Master analysis hit the organization limit. Production promotion, owner acceptance and real delivery remain pending.

## Packaged pilot and user experience

| Delivered | Result and scope | Evidence |
| --- | --- | --- |
| S5–S6 · 21 Dec | Merged in PR 3. Restored full-scene artwork, finder and comparison, preserved offer across enrollment, improved guide, setup, portal navigation, concurrent reports and accessible history. Approval state follows the current reviewer and revision. | [S5](../evidence/master-release.md#s5--post-merge-experience-review--2026-12-21) through `a3f2283`. [S6](../evidence/master-release.md#s6--pricing-portals-and-service-history--2026-12-21) `c8ba6cf` → `f33d6af` → `cb73af1`. 271 tests, 13 website tests, 42 automated accessibility scans and 156 layout checks locally. |
| PR 2 · 21 Dec | Merged into Master `87787ee`. Deployment requires independent confirmation. | [Review findings, both rounds and boundaries](../evidence/pr-2-remediation.md) · [Delivery record](../evidence/master-release.md) |
| S4 · 21 Dec | Reviewed complete Sonar report, resolved reported quality issues and improved package checks. The recorded quality gate at `d523a5c` applies to that revision. | [S4 assessment](../evidence/master-release.md#s4--full-sonarcloud-review-on-pr-2) |
| S3 | Packaged reader and writer, Caddy and service configuration, controlled Master deployment workflow, diagnostics, alert rules, backup, recovery quarantine and rollback rehearsed locally. | [S3 evidence](../evidence/master-release.md#s3-working-record) |
| S2 | Guided and strict JSON setup, DNS review, two approvals, domain-bound trial, roles, translations, manual announcements, corrections, page options, campaign grants and independent reader process. | [S2 evidence](../evidence/master-release.md#s2-working-record) |
| S1 | Bilingual website, invitation flow, verified customer and staff access, text-only contact, scoped inbox, durable mail and searchable help. | [S1 evidence](../evidence/master-release.md#s1-working-record) |

The [production package](../../scripts/package-release.mjs) omits the following standalone implementations. A page displaying a manual report does not demonstrate live measurements, visitor mail or settlement.

## Engineering deliveries

**21 Dec · local · [review commits](../evidence/production-evidence.md#review-history)**

| Delivery | Completed in isolation |
| --- | --- |
| A1 | Compared local D1 and PostgreSQL fixtures. Tested duplicate activation, competing jobs, trial protection, publication during replay and scoped recovery. |
| A2–A3 | Exercised issuer and subject linking with a local identity adapter, assurance time, role filtering, plan preservation, navigation and invoice paging. |
| A4–A5 | Built isolated staging, supervision, bulletin availability and the ordered offline acceptance register. Tested holds across dependent stages. |
| A3 follow-up | Recovered bilingual application errors, imported dependencies, address conflicts, long labels and resubmission across the mounted portal routes. |

The [results by A-level ID](../evidence/production-evidence.md#deliverables-and-open-work) preserve measurements and limitations. No A1–A5 hosted exit was awarded by these runs.

## Customer journey candidate

**20–21 Dec · local · [case outcomes and review history](../evidence/journey-evidence.md)**

- **P1 · J01–J02.** All plan and language handoffs, return and resume, email code, QR and manual setup, expiry, recovery and session rotation. Generated LCOV and retained the CI artifact.
- **P2 · J03–J05.** Wizard and JSON revisions, private previews, proof and trial matching, preserved drafts, applicant-only correction and resubmission.
- **P3 · J06–J07.** Review queue, rejected stale decisions, interrupted placement, term origin, adjustment bounds and deduplicated reminders.
- **P4 · J08–J10.** Team and custodian grants, two isolated readers, appearance, producer controls, multi-service drafts, publication, corrections, audience rules and delivery rehearsals.
- **P5 · J11–J14.** Portfolio roles, support cases, mock billing and reconciliation, recovery, scoped export, reversible private archive import and retirement.
- **P6–P7 · J15–J16 controls.** Validated the evidence format, ordering, expiry and hold behavior. Exercised both sponsor manifests and simulator. External checks remain in [phase 06](phase06-continuity-and-production-acceptance.md).

## Commercial reference and first private deployment

**20 Dec · [five deliveries with both reviews](../evidence/commercial-implementation.md#local-review-evidence)**

1. Reserved tenant capacity and hostnames and resumed partially completed private placement.
2. Separated customer and workforce processes, sessions, MFA, grants, setup and approval.
3. Exercised two zero-charge Scale agreements, usage limits, Team lifecycle, paid failure and transfer preview locally.
4. Recorded scoped fixture signals without contaminating M1 or affecting another organization.
5. Built bilingual branded groups, subscription pages, links, conflict recovery and narrow no-script views.

PR 1 merged after quality checks. [Helsinki UAT evidence](../reviews/helsinki-uat-2026-12-20.md) records the earlier private reader, customer portal and back office at `ec6216f`. [Journey review](../reviews/customer-journey.md), [portal review](../reviews/portal-experience.md) and [site guide](../../website/README.md) cover subsequent local walkthroughs. The old preview dispatch has been retired.

## Original pilot tasks

**19–20 Dec · all 25 ST tasks implemented locally in eight deliveries.** See [historical dependencies and effort](../evidence/pilot-register.md), [reproducible evidence](../evidence/implementation-evidence.md) and [manifest follow-ups](../evidence/implementation-evidence.md#integration-manifest--2026-12-20). The checks used synthetic accounts, addresses, outcomes and approvals.

| Step | Closed IDs | Delivered result |
| --- | --- | --- |
| 1 · Foundation | ST-00-01, ST-00-02, ST-00-03 | Scope and decision review, hosting comparison design, deterministic M1 and private contract vectors. |
| 2 · Publication | ST-01-01, ST-01-02, ST-01-03, ST-01-04 | Scoped registry, audit and grants, reader, independent staff MFA, publish, conflict and correction workflow. |
| 3 · Observation | ST-02-01, ST-02-02, ST-02-03 | Scoped intake, two observer fixtures, ordered evaluation, explicit gaps, case deduplication and internal release. |
| 4 · Relavium | ST-03-01, ST-03-02, ST-03-03 | Mapped labels, exporter, gateway and family disruption with unaffected controls. |
| 5 · History and consent | ST-04-01, ST-04-02 | Bilingual history, planned maintenance, verified service preferences, withdrawal and deletion. |
| 6 · Operations | ST-04-03, ST-04-04, ST-04-05 | Delivery and feedback sink, host checks, watchdog, separate bulletin, archival and restoration. |
| 7 · Qualification | ST-05-01, ST-05-02, ST-05-03, ST-05-04 | Modeled H1–H7, combined and reverse loss, local accessibility and isolation, synthetic opening and rollback only. |
| 8 · Reuse | ST-06-01, ST-06-02, ST-06-03 | First-period simulation, LearnStack coarse cohort, suppression, onboarding and resumable retirement. |

**Source history.** The pre-consolidation tree is available at `12efe2a:docs/roadmap`. Foundation, pilot and reuse field obligations continue in phases 02 and 06. The old risk register is represented by failure tests and reversal instructions in each phase. The [current register](current.md#acceptance-register) retains the 19 unresolved commercial decisions.
