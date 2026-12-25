# UptimeFinch · Current work

**25 December 2026, Istanbul · Master `abb25c7`.** [PR 8](../evidence/pr-8-remediation.md#merge-and-verification) merged Phase 06 local preparation, service monitoring, application checkout and portal improvements. **In progress · [F06-01](phase06-continuity-and-production-acceptance.md#f06-01--choose-the-runtime-from-measurements).** The [26 December follow-up](../evidence/phase06-execution.md) passed isolated checks on `development`. Read-only access to the confirmed shared CX33 timed out. Platform needs a reachable approved route to start the 72-hour baseline within the zero incremental spend limit.

[End-to-end phase review](../evidence/phase-model-review.md) · [Completed work](completed-works.md) · [Deferred findings](deferred-tasks.md) · [Feature inventory in Turkish](../reviews/product-capabilities-tr.md) · [Verification cases](../evidence/verification.md) · [Release procedure](../runbooks/release.md)

**Phase 01 · Complete and merged.** [Subscriptions and notifications](../evidence/pr-3-remediation.md#merge-and-verification) passed isolated checks. Real delivery awaits HodeMail.

**Phase 02 · Complete and merged.** The [monitoring and history package](../evidence/phase02-monitoring.md#scope-and-reviews) still needs live observation, named consumer acceptance and separate approval for public uptime percentages.

**Application checkout · 25 December 2026, Istanbul · merged in PR 8.** [Transfer approval and workforce navigation](../reviews/portal-experience.md#application-checkout-and-workforce-menus) follow [ADR-22](../decisions/22-application-transfers.md). Applications remain available in the customer operations build. The held shared profile and delivery decisions are unchanged. Real bank instructions, operational reconciliation, provider selection and hosted opening remain unverified.

**Service monitoring follow-up · 25 December 2026, Istanbul · merged in PR 8.** [Regional collectors and the per-service dashboard](../evidence/service-monitoring.md) extend Phase 02. The [portal follow-up](../evidence/service-monitoring.md#portal-follow-up) connects private setup requests with owner edits, operator review and data arrival status on schema v19. The [site and portal review](../reviews/portal-experience.md#monitoring-and-access--25-december-2026) covers discovery, plan limits and connection guidance. No live targets, sibling emitters, real customer data or public disclosure were activated. [Shared CX33](../decisions/20-shared-cx33-preparation.md) remains held. Independent networks, verified product instrumentation and operator acceptance remain open.

**Phase 03 · Complete and merged.** [Two deliveries and four reviews](../evidence/phase03-publishing.md) cover branding, language changes, report timelines, approval and scheduled maintenance. All 10 PR threads closed. The PR passed validation and its quality gate. Qualify the [journal transition](../runbooks/cx33-production.md#appearance-and-publishing-compatibility) before considering a hosted rollout.

**Phase 04 · Complete and merged.** [Two deliveries and four review rounds](../evidence/phase04-operations.md#scope-and-reviews) covered F04-01 through F04-08. All 14 PR threads closed. [Identity and support](../decisions/18-customer-operations.md) were exercised with synthetic participants. Hosted identity, R15, participant acceptance and the [recovery rehearsal](../runbooks/cx33-production.md#customer-operations-rehearsal) on the intended installation remain open.

**Phase 05 · Complete and merged.** [Two deliveries and four reviews](../evidence/phase05-commerce.md#scope-and-reviews) covered F05-01 through F05-05 under the [no-payment decision](../decisions/19-zero-charge-agreements.md). Each separately funded Scale platform needs its own private code. Settlement used synthetic records. [PR corrections](../evidence/pr-7-remediation.md) covered commercial recovery, financial history and website compatibility. Real grants for Relavium and LearnStack remain at F06-07 and F06-08.

**Phase 06 · Local preparation complete and merged.** [Two deliveries and four independent reviews](../evidence/phase06-preparation.md) prepared the [held shared CX33 profile](../runbooks/shared-cx33.md), independent publication and acceptance checks under [ADR-20](../decisions/20-shared-cx33-preparation.md). Do not initialize over the private pilot.

**26 December 2026, Istanbul · Development candidate `b82c6da`.** [Two deliveries and four review rounds](../evidence/phase06-execution.md#changes-and-independent-review) added capacity sampling, host and monitoring alarms, ordered evidence checks and per-plan intake controls. All hosted actions remain on hold. No production state or service revision was observed.

**Phase 06 · 0/11 external outcomes accepted.** [Evidence and dispositions](../evidence/phase06-execution.md#external-evidence-and-next-actions)

| Task | Owner | State | Next verification |
| --- | --- | --- | --- |
| F06-01 | Platform | Blocked on read-only access | Confirm the installed state. Compare hosted runtimes, region and measured headroom. Verify pilot isolation, independent restore capacity, costs and duty coverage. |
| F06-02 | Release | Awaiting hosted evidence | Verify existing state and isolated rollback, then two 72-hour host windows. Mail migration paused. |
| F06-03 | Reliability | Awaiting hosted evidence | Obtain [two-network evidence](../runbooks/independent-bulletin.md#binding-worksheet). |
| F06-04 | Incident lead | Awaiting hosted evidence | Prove independent custody, correction and return in a timed drill. |
| F06-05 | Operations | Awaiting hosted evidence | Verify alerts, off-site restore, saturation and neighbor impact. |
| F06-06 | Release and privacy | Blocked | Verify coverage import, triage findings and complete owner UAT, sender, security, privacy and participant checks. |
| F06-07 | Relavium sponsor | Planned | Obtain paired revisions, sponsorship and opening approval. |
| F06-08 | LearnStack sponsor | Planned | Confirm first sponsor period and school scope. |
| F06-09 | Finance | Blocked | Provider sandbox and external reconciliation await separate authority after the sponsor stages. |
| F06-10 | Finance | Blocked | Require separate paid pilot approval after settlement evidence. |
| F06-11 | Product | Planned | Preserve per-offer holds and verify scope before any extension. |

**22 December · Messaging and Identity · Email work paused.** The [owner decision](../reviews/owner.md#email-delivery--22-december-2026) selects HodeMail. Keep the existing Resend paths unchanged until migration. Resume under F06-02 when the owner reopens the work and the [contract gaps](../integrations/hodemail.md) have a reviewed disposition. F06-06 owns separate sender qualification. Independent engineering can proceed.

## Where we stand

| Scope | Last recorded state | Pending action |
| --- | --- | --- |
| Private CX33 | Master `87787ee` after PR 2. Invitation-only pilot with manual updates. | Keep isolated pending a newly approved build. No public DNS change, live delivery or paid activation follows from this plan. |
| Master | The PR head `71cf3f5` and merge `abb25c7` share a tree. [Validation, packaging, monthly monitoring history and both SonarCloud gates](../evidence/pr-8-remediation.md#merge-and-verification) passed. Deployment was skipped. | Qualify the [platform v20 and journal v4 transition](../runbooks/cx33-production.md#existing-stores-before-helper-installation) and [order recovery](../runbooks/cx33-production.md#application-checkout-rehearsal) before activation. |
| Shared CX33 | The [held profile](../runbooks/shared-cx33.md) passed isolated checks on the merge. | F06-01 needs host evidence. Preserve the private pilot, email hold and separate opening authority. |
| Commercial acceptance | 19 outstanding decisions. 14 open, 2 in progress and 3 blocked. | P1-UAT needs verified PR coverage import, triage and owner UAT. P4-INCIDENT and P6-PRIVACY need sender evidence. Keep paid access and customer opening under separate approvals. |

## Delivery phases

**29 of 40 roadmap outcomes complete (72.5%).** Phases 01–05 are merged. The 11 Phase 06 rows measure external acceptance. Its [completed engineering work](completed-works.md) is recorded separately. Track commercial acceptance separately in the [register](#acceptance-register) below.

| Phase | Priority | Lead | Done | Status and next result |
| --- | --- | --- | ---: | --- |
| [01 · Subscriptions and notifications](phase01-subscriptions-and-notifications.md) | Critical | Messaging | 5/5 | [Complete and merged](../evidence/pr-3-remediation.md#merge-and-verification). Real dispatch held. |
| [02 · Monitoring, history and API](phase02-monitoring-history-and-api.md) | Critical | Reliability | 6/6 | [Complete and merged](../evidence/pr-4-remediation.md#merge-and-verification). Hosted observation and named consumer acceptance remain open. |
| [03 · Branding and publishing](phase03-branding-and-publishing.md) | High | Product | 5/5 | [Complete and merged](../evidence/phase03-publishing.md#merge-and-verification). Hosted migration and participant testing remain open. |
| [04 · Customer and support operations](phase04-customer-and-support-operations.md) | High | Identity and operations | 8/8 | [Complete and merged](../evidence/phase04-operations.md#merge-and-verification). Public entry, hosted identity, R15 and live operations remain held. |
| [05 · Billing and commercial operations](phase05-billing-and-commercial-operations.md) | Critical | Finance | 5/5 | [Complete and merged](../evidence/phase05-commerce.md#merge-and-verification). F05-03 covers simulation only. [ADR-22](../decisions/22-application-transfers.md) subsequently added application checkout and manual transfer approval. Provider integration and hosted grants remain open. |
| [06 · Continuity and production acceptance](phase06-continuity-and-production-acceptance.md) | Critical | Release owner | 0/11 | [Local preparation merged](../evidence/pr-8-remediation.md#merge-and-verification). External acceptance held pending evidence and authority. |

**Parallel work.** [Local discovery and dependencies](../evidence/phase01-subscriptions.md#parallel-discovery) cover [F04-01](phase04-customer-and-support-operations.md#f04-01--separate-customer-and-workforce-identity) issuer and recovery analysis, [F05-01](phase05-billing-and-commercial-operations.md#f05-01--approve-and-version-the-catalog) offer decisions, early provider questions for [F05-03](phase05-billing-and-commercial-operations.md#f05-03--reconcile-synthetic-events) and [F06-01](phase06-continuity-and-production-acceptance.md#f06-01--choose-the-runtime-from-measurements)–[F06-05](phase06-continuity-and-production-acceptance.md#f06-05--prove-diagnostics-backup-load-and-recovery) infrastructure preparation. Follow stable contracts for independent work. Preserve the approved pilot while runtime selection is open. Re-estimate after comparison and UAT. [Older effort estimates](../evidence/pilot-register.md#original-pilot-estimates) describe a smaller scope.

**Order of external evidence.** Hosted candidate → Relavium and first period → LearnStack and first period → provider sandbox → paid Team → wider availability. Engineering phase 05 does not wait for sandbox or settlement. [F06-09](phase06-continuity-and-production-acceptance.md#f06-09--provider-sandbox-and-external-reconciliation) owns that decision after J15. A failed observation holds the affected decision and dependent stages. Within the hosted stage the register also holds later requirement groups behind the first incomplete group. Independent engineering may continue. The [offline register](../../src/journey/qualification.ts) preserves the original stage order and [runbook](../runbooks/journey.md#quality-and-release-evidence).

### Engineering tasks

Each link opens the first task in its phase. Use the specific task heading for evidence and decisions.

[F01-01](phase01-subscriptions-and-notifications.md#f01-01--freeze-the-release-baseline-and-page-identity) · [F02-01](phase02-monitoring-history-and-api.md#f02-01--register-and-approve-sources) · [F03-01](phase03-branding-and-publishing.md#f03-01--publish-customer-branding) · [F04-01](phase04-customer-and-support-operations.md#f04-01--separate-customer-and-workforce-identity) · [F05-01](phase05-billing-and-commercial-operations.md#f05-01--approve-and-version-the-catalog) · [F06-01](phase06-continuity-and-production-acceptance.md#f06-01--choose-the-runtime-from-measurements)

## Offer boundaries

Proposed capacities from [offers](../../website/offers.mjs) and [domain plans](../../src/domain/plans.ts). Amounts are monthly USD estimates before tax. Pilot limits apply per platform domain with one address per page. [F05-01](phase05-billing-and-commercial-operations.md#f05-01--approve-and-version-the-catalog) keeps each domain separately funded and shares capacity only within a verified pool under [ADR-19](../decisions/19-zero-charge-agreements.md).

| Capacity | Launch | Team | Scale | Current package |
| --- | ---: | ---: | ---: | --- |
| Price | $19 | $59 | $199+ | Estimate only |
| Pages and verified addresses | 1 | 3 | 10 | Enforced |
| Seats including owner | 3 | 10 | 25 | Pilot per domain. New admissions count members and pending recipients once across the verified organization pool. |
| Services per page | 15 | 35 | 50 | Enforced |
| Visitor languages | 5 | 5 | 5 | EN, TR, DE, FR, ES |
| One trial per customer and platform | 15 days | 15 days | 15 days | Pilot starts at first page approval. [New admissions](phase04-customer-and-support-operations.md#f04-03--review-prove-ownership-and-activate-exactly-once) start at usable private readiness. |
| Verified subscriptions | 250 | 2,000 | 10,000 | Enforced in controlled qualification |
| Accepted subscriber emails per month | 1,500 | 10,000 | 60,000 | Enforced in controlled qualification |
| HTTPS targets (explicit public HTTP exception) / aggregate series | 3 / 5 | 8 / 15 | 25 / 40 | Enforced in local registration |
| Daily measurements / editorial archive | 90 / 90 days | 90 / up to 365 days | 90 / up to 365 days | 90 days default. [Reviewed extensions](../reference/public-updates.md#expiry-and-retry) tested locally |

| Proposed capability after qualification | Launch | Team | Scale | Gate |
| --- | --- | --- | --- | --- |
| Verified email, history, maintenance, current JSON and independent bulletin | Included | Included | Included | 01–03 and 06. V1 JSON has a narrower locale contract than HTML. |
| Branding | Logo and palette | Shared theme and badge controls | Page variants | F03-01 |
| Publishing | Authorized direct publish | Templates and approvals | Team plus scoped evidence export | F03-04 and F04-08 |
| Feed and reporting | Basic publication outcome | Feed, usage and delivery reports | Team plus approved export | F02-06 and R14 |
| SAML and restricted reader | No | No | Subject to R15, one private page within the ten | F04-05 |
| Support | Published business hours | Prioritized, guided onboarding | Negotiated commitments | F04-07 and F06-11 |

Use the [commercial proposal](../product/commercialization.md) for packaging and the five-language requirement above for visitor pages. The [versioned catalog](../../src/domain/catalog.json) lists five visitor languages. The portals support English and Turkish. A contract with fewer enabled visitor languages still requires complete copy for every enabled language. Keep proposed rows out of the hosted feature promises until verified. The package separates manual reports from measured history. [R14](../evidence/verification.md#expanded-scope) still needs an external polling client. The [branding controls](../evidence/phase03-publishing.md#what-changed-for-operators-and-visitors) are in Master. F04-05 engineering is complete and merged. [Synthetic restricted-reader checks](../evidence/phase04-operations.md#what-the-checks-demonstrate) passed. Hosted qualification remains open under R15. Other expansion decisions have an owner at [F06-11](phase06-continuity-and-production-acceptance.md#f06-11--approve-each-offer-and-decide-extensions).

## Acceptance register

Carry each ID forward unchanged. The last column gives the implementation input and the lead for the final decision. Use Open, In progress, Blocked or Accepted. For a block, name the missing input and next check. Link the dated release record on acceptance. The [J, R and H matrix](../evidence/verification.md) and [offline checklist](../../src/journey/qualification.ts) define the underlying observations.

| ID | Status / record | Required evidence | Responsible work and lead |
| --- | --- | --- | --- |
| P1-UAT | Blocked | [PR 8 and Master analysis](../evidence/pr-8-remediation.md#merge-and-verification) passed. Confirm [PR coverage import](../runbooks/journey.md#quality-and-release-evidence), triage current findings including carryovers from [PR 7](../evidence/phase05-commerce.md#merge-and-verification) and [PR 6](../evidence/phase04-operations.md#merge-and-verification), and record owner UAT on the intended release. | [F01-01](phase01-subscriptions-and-notifications.md#f01-01--freeze-the-release-baseline-and-page-identity) · Product with the GitHub and SonarCloud administrators |
| P1-HOST | Open | Comparable hosted runtime results, identity recovery and J01–J02 | [F06-01](phase06-continuity-and-production-acceptance.md#f06-01--choose-the-runtime-from-measurements) with [F04-01](phase04-customer-and-support-operations.md#f04-01--separate-customer-and-workforce-identity) · Platform |
| P2-PROOF | Open | Ownership, transfer, minimization and J03–J05 | [F04-03](phase04-customer-and-support-operations.md#f04-03--review-prove-ownership-and-activate-exactly-once) · Privacy |
| P3-TRANSPORT | Open | Authenticated handoff, isolated workers and outside observers | [F02-02](phase02-monitoring-history-and-api.md#f02-02--operate-two-independent-observers-and-authenticated-intake) with [F04-03](phase04-customer-and-support-operations.md#f04-03--review-prove-ownership-and-activate-exactly-once) · Integration |
| P3-REVIEW | Open | Participant remediation and activation J06–J07 | [F04-03](phase04-customer-and-support-operations.md#f04-03--review-prove-ownership-and-activate-exactly-once) · Operations |
| P4-CONTROL | Open | Real domain custody, privileged recovery, grants and J08–J09 | [F06-03](phase06-continuity-and-production-acceptance.md#f06-03--deliver-independent-public-reads) with [F04-04](phase04-customer-and-support-operations.md#f04-04--manage-invitations-and-roles) · Identity |
| P4-INCIDENT | Blocked | [HodeMail subscriber delivery](../integrations/hodemail.md#qualification-and-reversal) pending. Repeat J10 with multi-service maintenance, publication and confirmed preferences. | [F03-05](phase03-branding-and-publishing.md#f03-05--schedule-maintenance) with [F01-05](phase01-subscriptions-and-notifications.md#f01-05--provider-feedback-quotas-and-reconciliation) · Communications |
| P4-USABILITY | Open | Hosted EN/TR participants, degraded paths and assistive technology | [F06-06](phase06-continuity-and-production-acceptance.md#f06-06--hosted-qualification) · Design |
| P5-OPS | Open | Authorized portfolios, support and provider-independent J11–J13 | [F04-07](phase04-customer-and-support-operations.md#f04-07--resolve-support-cases-across-both-portals) with [F05-04](phase05-billing-and-commercial-operations.md#f05-04--deliver-customer-and-finance-screens) · Operations |
| P5-FINANCE | Open | External invoice documents, settlement and reconciliation | [F06-09](phase06-continuity-and-production-acceptance.md#f06-09--provider-sandbox-and-external-reconciliation) · Finance |
| P5-EXIT | Open | Assisted migration, ownership recovery, consent transfer and exit J14 | [F04-08](phase04-customer-and-support-operations.md#f04-08--migrate-export-and-leave-safely) · Privacy |
| P6-RUNTIME | In progress | Staging impact, reversal, assurance, isolation, cost and R02/R11/R12 | [F06-02](phase06-continuity-and-production-acceptance.md#f06-02--integrate-the-chosen-store-deployment-and-recovery-boundaries) with [F06-05](phase06-continuity-and-production-acceptance.md#f06-05--prove-diagnostics-backup-load-and-recovery) · Platform |
| P6-CONTINUITY | In progress | Independent reader, bulletin, duty coverage and R01/R03–R07/R09/R10 | [F06-04](phase06-continuity-and-production-acceptance.md#f06-04--publish-an-independent-backup-status-page) with [F06-06](phase06-continuity-and-production-acceptance.md#f06-06--hosted-qualification) · Reliability |
| P6-PRIVACY | Blocked | [HodeMail sender evidence](../integrations/hodemail.md#qualification-and-reversal) pending. Review processor approval, both senders and R08. | [F06-06](phase06-continuity-and-production-acceptance.md#f06-06--hosted-qualification) with [F01-05](phase01-subscriptions-and-notifications.md#f01-05--provider-feedback-quotas-and-reconciliation) · Privacy |
| P6-RELAVIUM | Open | Funded Scale, actual paired revisions, H1–H7, opening and first period | [F06-07](phase06-continuity-and-production-acceptance.md#f06-07--relavium-first) · Relavium owner |
| P6-LEARNSTACK | Open | Separate funding, approved cohort, R13, opening, first period and J15 | [F06-08](phase06-continuity-and-production-acceptance.md#f06-08--learnstack-second) · LearnStack owner |
| P7-PROVIDER | Open | Seller and provider contract, authoritative sandbox lifecycle and rollback | [F06-09](phase06-continuity-and-production-acceptance.md#f06-09--provider-sandbox-and-external-reconciliation) · Finance |
| P7-TEAM | Open | Paid authority, J16 and actual economics | [F06-10](phase06-continuity-and-production-acceptance.md#f06-10--limited-paid-team-pilot) · Release owner |
| P7-ROLLOUT | Open | Per-offer qualification, terms, support, signup and trial readbacks | [F06-11](phase06-continuity-and-production-acceptance.md#f06-11--approve-each-offer-and-decide-extensions) · Product |

## Technical conventions

### How to start a work item

Each phase distinguishes the installed release, reference implementations and proposed changes. Names in a proposed record describe data that must survive a retry or restore. They do not assert an existing route, table or vendor. Check the linked sources at the chosen SHA. Resolve an incompatible accepted contract through a reviewed decision and versioned migration before activation.

- **Integration inputs** name the minimum outputs for the full verification case. Design, local fixtures and supplier discovery can run earlier. F01-01 established the pilot baseline for F04-01 and F06-01. Follow the linked IDs to the exact prerequisite task. A dependency on an interface does not require its public launch.
- **Regression starting point** links to the closest existing tests. Run a focused file with `node --disable-warning=ExperimentalWarning --import tsx --test tests/release-workspace.test.ts`, substituting the linked path. Add a failing test for the new operation, a packaged integration test and a negative case for another scope. A reference test alone cannot demonstrate the new behavior.
- **Verification case** supplies a reproducible example. Exercise it with fixed clocks and synthetic actors. Record the input revision, observable result, persisted changes, number of external effects and post-recovery state. Apply the [common checks](#implementation-and-review) and phase exit criteria to the integrated result. Each checkbox describes one outcome. An external observation remains open in the [register](#acceptance-register) until separately verified.
- **Progress** uses the phase table above and one line per active or blocked task here. Include ID, owner, state, starting SHA, missing input, next test, date and evidence link. When the task meets its checkbox, move its result to completed work and update the phase count. A hosted decision can still be open after the engineering task closes.

### Shared operation rules

| Boundary | Required implementation and review |
| --- | --- |
| Identity | Resolve authenticated principal, grant version, environment, organization, stable platform and page on the server. Narrow further by resource. Scope foreign keys, uniqueness, lookups, audit and jobs accordingly. Page and service identities survive renames. Host binding generation fences proofs, cache keys and publication. Never transfer authority by matching labels, addresses or aliases. |
| Commands | Bind operation ID to actor, scope, action and normalized content. Recheck current authority before looking up a receipt. An identical retry returns that receipt. Reject different content under the same key. Compare expected revision on a new command. Commit state, immutable decision, receipt and pending effect together. A denied or conflicting attempt leaves business state unchanged. |
| Effects | Claim by tenant, deadline and lease generation. Check current rights, state, scope and cancellation again. Perform network I/O outside the write transaction. Record a correlated result under the same lease or reconcile a late receipt. Hold ambiguous handoffs. Distinguish accepted work, externally confirmed outcome and independent readback in the UI and diagnostics. |
| Values | Use an injected UTC clock, integer milliseconds internally and whole-second UTC `Z` timestamps where [v1](../reference/contracts.md#common-rules) requires them. Use inclusive start and exclusive end for service intervals. M1 cutoffs follow their explicit inclusive rules. Represent money in integer minor units with currency and approved rounding. Never sum currencies implicitly. |
| Forms and APIs | Validate size, content type, origin, field set, structure and semantic scope on the server. Bind browser writes to session or action proof with request-forgery protection. Redirect successful forms to a safe receipt. Preserve safe input and focus the error summary on failure. Keep credentials and sensitive submissions out of URLs and logs. Use the [v1 error contract](../reference/contracts.md#failure-and-evolution) for v1 clients. Make retries explicit for 409/412 conflicts and 429/503 delays. |
| Reads | Authorize before filters, counts and pagination. Use stable indexed ordering with an ID tiebreaker and bounded pages. Check current visibility, scope and generation on resume and download. Test empty, end, stale cursor, concurrent changes and inaccessible rows. Public projections contain only reviewed fields. Minimize audit data and apply the [retention rules](../architecture/data.md#retention-proposal). |

### Migration and rollback sequence

1. Record the deployed fingerprint and reproducible counts by scope. The [migration list](../../src/release/core.ts) includes [v6 subscriptions](../../src/release/subscribers/schema.ts), v7 monitoring, [v8 public history](../../src/release/reader-data/archive-schema.ts) and v9 [monitoring](../../src/release/monitoring/review-schema.ts) and [publication continuity](../../src/release/reader-data/review-schema.ts). [Appearance and publishing](../architecture/data.md#release-store--phase-03) add v10 through v12 in Master `31ce2da`. [Customer operations](../architecture/data.md#release-store--phase-04) add v13 and v14 in Master `e1bb87d`. [Commercial records](../architecture/data.md#commercial-records) add v15 through v18 in Master `f2869b2`. Master `abb25c7` adds [v19 monitoring requests](../../src/release/monitoring/request-schema.ts) and [v20 application orders](../../src/release/admissions/payment-schema.ts). Keep a verified pre-upgrade checkpoint and matching tools. Reconcile orders, settlement, coupons and entitlements before reopening after recovery. Complete the [pre-v12 transition](../runbooks/cx33-production.md#existing-stores-before-helper-installation) before replacing the snapshot helper on older installations. The independent [withdrawal journal](../../src/release/subscribers/journal.ts) advances from v3 to v4 with a separate compatibility check. Append migrations. Preserve historical names, SQL and order. Document new indexes, expected cardinality, data owner and retention. Rehearse empty, populated and interrupted upgrades.
2. Change [restore validation](../../src/release/validate.ts), [archive](../../infra/release/archive.py), [snapshot](../../infra/release/snapshot.py) and [recovery](../../infra/release/recover.py) checks with the new schema and file inventory. Test supported older snapshots in isolation. Reject unknown versions and unverified mappings. Stop on unmatched counts, conflicts or unresolved ownership.
3. Prepare compatible readers and validators first. Backfill in resumable batches with effects disabled. Compare projected and stored results for two tenants. Enable one reviewed scope, check actual readback and recovery, then widen deliberately. The [package](../../scripts/package-release.mjs) builds writer, reader, independent withdrawal process and offline validator separately. Preserve the journal independently of platform checkpoints. The build isolates the entry points and excludes tests, fixtures, scripts and `src/journey` dependencies.
4. On mismatch stop the affected commands and workers. Before the first new write use only a build compatible with the actual schema. Afterwards prefer a compatible corrective build. Restore in quarantine if needed and reconcile later writes, withdrawals, revocations and external receipts before resumption. Record the last safe generation and independent release decision.

## Implementation and review

1. Select the earliest ready unchecked item in a phase. Record owner, starting revision, date, state and the next verifiable action here when execution begins. Group related rows in a reversible delivery. Split when rollback or external authority differs. Use [owner decisions](../reviews/owner.md) and [standards](../standards/README.md).
2. On `development` review relevant contracts first. For a changed accepted decision write and review a successor ADR. Keep domain operations separate from storage and HTML, share typed server-rendered components, document versioned HTTP behavior and justify new dependencies against cost, maintenance, performance and recovery.
3. Exercise success, denial, concurrent change, retry, rollback and an unaffected tenant. Check scoped roles, field visibility, redaction, query counts and [performance budgets](../architecture/operations.md#production-performance-budgets). Cover desktop, mobile, EN/TR portals, enabled visitor locales, keyboard, zoom, slow and no-script paths, validation and preserved input. Use synthetic data until the specific real effect is approved.
4. Run `npm run check`, `npm run coverage`, `npm run check:ui`, `npm run check:customer`, `npm run test:month` and `npm run check:release` as applicable. For website work run `node website/build.mjs` and `node --test website/check.mjs`. Verify the clean release with `npm run build:production` and `bash infra/release/verify.sh`. Record skipped checks and reasons. Commit the change, run an independent review, verify and commit fixes, then repeat with fresh reviewers. Validate the corrected revision before moving on.
5. Check the phase row only for its stated outcome. Add a dated summary in [completed work](completed-works.md) and link the redacted [change record](../templates/change.md) under `docs/evidence/`. Keep hosted acceptance open until a [release record](../templates/release.md) identifies the revision, environment, scope, owner, independent reviewer, observations, expiry and reversal. Record R14–R16 separately in the [expanded scope](../evidence/verification.md#expanded-scope) decisions. The offline checklist covers R01–R13. Update the status and next action here in the same change. Route new out-of-phase findings to [deferred tasks](deferred-tasks.md).

## Traceability

- The original 25 ST rows, five commercial deliveries, local P1–P7 and A1–A5 implementations and S1–S6 are indexed in [completed work](completed-works.md). Their recorded scopes remain unchanged.
- The [engineering evidence](../evidence/production-evidence.md#deliverables-and-open-work) contains the local result for each work item. The table below assigns the remaining work.

| Engineering IDs | Primary delivery responsibility |
| --- | --- |
| A1.1, A1.2, A1.3, A1.4 | Comparison [F06-01](phase06-continuity-and-production-acceptance.md#f06-01--choose-the-runtime-from-measurements), store and transition [F06-02](phase06-continuity-and-production-acceptance.md#f06-02--integrate-the-chosen-store-deployment-and-recovery-boundaries), activation [F04-03](phase04-customer-and-support-operations.md#f04-03--review-prove-ownership-and-activate-exactly-once) and effect recovery [F01-04](phase01-subscriptions-and-notifications.md#f01-04--freeze-the-audience-and-run-the-delivery-worker). |
| A2.1, A2.2, A2.3 | Identity [F04-01](phase04-customer-and-support-operations.md#f04-01--separate-customer-and-workforce-identity), grants [F04-04](phase04-customer-and-support-operations.md#f04-04--manage-invitations-and-roles), service authority [F02-02](phase02-monitoring-history-and-api.md#f02-02--operate-two-independent-observers-and-authenticated-intake) and assurance [F06-06](phase06-continuity-and-production-acceptance.md#f06-06--hosted-qualification). |
| A3.1, A3.2, A3.3 | Shared experience [F03-02](phase03-branding-and-publishing.md#f03-02--improve-the-visitor-journey-and-language-controls), applications [F04-02](phase04-customer-and-support-operations.md#f04-02--enable-self-registration-and-admin-assisted-onboarding), review [F04-03](phase04-customer-and-support-operations.md#f04-03--review-prove-ownership-and-activate-exactly-once), workspaces [F04-06](phase04-customer-and-support-operations.md#f04-06--operate-the-customer-portfolio) through [F04-08](phase04-customer-and-support-operations.md#f04-08--migrate-export-and-leave-safely) and billing [F05-04](phase05-billing-and-commercial-operations.md#f05-04--deliver-customer-and-finance-screens). |
| A4.1, A4.2, A4.3, A4.4 | Hosting [F06-02](phase06-continuity-and-production-acceptance.md#f06-02--integrate-the-chosen-store-deployment-and-recovery-boundaries), live sources [F02-02](phase02-monitoring-history-and-api.md#f02-02--operate-two-independent-observers-and-authenticated-intake), independent reads [F06-03](phase06-continuity-and-production-acceptance.md#f06-03--deliver-independent-public-reads), mail [F01-05](phase01-subscriptions-and-notifications.md#f01-05--provider-feedback-quotas-and-reconciliation) and recovery [F06-05](phase06-continuity-and-production-acceptance.md#f06-05--prove-diagnostics-backup-load-and-recovery). |
| A5.1, A5.2, A5.3, A5.4 | Hosted review [F06-06](phase06-continuity-and-production-acceptance.md#f06-06--hosted-qualification), sponsors [F06-07](phase06-continuity-and-production-acceptance.md#f06-07--relavium-first) and [F06-08](phase06-continuity-and-production-acceptance.md#f06-08--learnstack-second), sandbox [F06-09](phase06-continuity-and-production-acceptance.md#f06-09--provider-sandbox-and-external-reconciliation), paid pilot [F06-10](phase06-continuity-and-production-acceptance.md#f06-10--limited-paid-team-pilot) and wider decisions [F06-11](phase06-continuity-and-production-acceptance.md#f06-11--approve-each-offer-and-decide-extensions). |

The [verification matrix](../evidence/verification.md) retains the original pilot cases. Fields, priority and reversal belong with the affected phase. A blocker belongs on its existing row with its owner, missing input and retest. Only a new finding outside the plan goes in the deferred register.
