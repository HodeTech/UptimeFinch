# UptimeFinch · Current work

**21 December 2026 · Next action [F01-01](phase01-subscriptions-and-notifications.md#f01-01--freeze-the-release-baseline-and-page-identity).** Freeze the candidate, identify stable publication and service IDs and begin the packaged subscription journey. This is a planning update. No new phase has been implemented or accepted.

[Completed work](completed-works.md) · [Deferred findings](deffered-tasks.md) · [Feature inventory in Turkish](../reviews/product-capabilities-tr.md) · [Verification cases](../evidence/verification.md) · [Release procedure](../runbooks/release.md)

## Where we stand

| Scope | Last recorded state | Pending action |
| --- | --- | --- |
| Private CX33 | Master `87787ee` after PR 2. Invitation-only pilot with manual updates. | Keep isolated pending a newly approved build. No public DNS change, live delivery or paid activation follows from this plan. |
| Development | S5/S6 reviewed locally through `cb73af1`, documentation at `12efe2a`. | New PR, hosted checks, coverage import, owner review and UAT of the exact candidate. |
| Earlier implementations | Local monitoring, subscriber delivery, portfolio and payment scenarios have [separate evidence](completed-works.md). | Integrate and prove the behavior in the [actual package](../../scripts/package-release.mjs). A simulator or a former deployment cannot close a hosted requirement. |
| Commercial acceptance | 19 open decisions across six evidence stages. | Keep subscription mail, paid access and customer opening under their own approvals. |

## Delivery phases

Each of the 40 work items has a completion test in its phase file. Review related changes together. Track commercial acceptance separately in the [register](#acceptance-register) below.

| Phase | Priority | Lead | Done | Status and next result |
| --- | --- | --- | ---: | --- |
| [01 · Subscriptions and notifications](phase01-subscriptions-and-notifications.md) | Critical | Messaging | 0/5 | **Next.** Verified preferences, withdrawal and delivery reconciliation. |
| [02 · Monitoring, history and API](phase02-monitoring-history-and-api.md) | Critical | Reliability | 0/6 | Planned. Two observers, incident alerts, archive, public JSON and revision feed. |
| [03 · Branding and publishing](phase03-branding-and-publishing.md) | High | Product | 0/5 | Planned. Logos, themes, templates, publication approval and timed maintenance. |
| [04 · Customer and support operations](phase04-customer-and-support-operations.md) | High | Identity and operations | 0/8 | Planned. Signup, activation, invitations, SSO, private pages, licenses, support and exit. |
| [05 · Billing and commercial operations](phase05-billing-and-commercial-operations.md) | Critical | Finance | 0/5 | Planned. Catalog, sponsor and payment lifecycle with controlled transport. Seller and processor inputs pending. |
| [06 · Continuity and production acceptance](phase06-continuity-and-production-acceptance.md) | Critical | Release owner | 0/11 | Planned. Start comparisons early. External acceptance held pending evidence and authority. |

**Parallel work.** Begin [F04-01](phase04-customer-and-support-operations.md#f04-01--separate-customer-and-workforce-identity) issuer and recovery analysis, [F05-01](phase05-billing-and-commercial-operations.md#f05-01--approve-and-version-the-catalog) offer decisions, [F05-03](phase05-billing-and-commercial-operations.md#f05-03--implement-checkout-and-event-reconciliation) provider discovery and [F06-01](phase06-continuity-and-production-acceptance.md#f06-01--choose-the-runtime-from-measurements)–[F06-05](phase06-continuity-and-production-acceptance.md#f06-05--prove-diagnostics-backup-load-and-recovery) infrastructure preparation with phase 01. Follow stable contracts for independent work. Preserve the approved pilot while runtime selection is open. Re-estimate after comparison and UAT. [Older effort estimates](../evidence/pilot-register.md#original-pilot-estimates) describe a smaller scope.

**Order of external evidence.** Hosted candidate → Relavium and first period → LearnStack and first period → provider sandbox → paid Team → wider availability. Engineering phase 05 does not wait for sandbox or settlement. [F06-09](phase06-continuity-and-production-acceptance.md#f06-09--provider-sandbox-and-external-reconciliation) owns that decision after J15. A failed check holds only the affected work and its dependents. The [offline register](../../src/journey/qualification.ts) preserves the original stage order and [runbook](../runbooks/journey.md#quality-and-release-evidence).

## Offer boundaries

Proposed capacities from [offers](../../website/offers.mjs) and [domain plans](../../src/domain/plans.ts). Amounts are monthly USD estimates before tax. Pilot limits apply per platform domain with one address per page. [F05-01](phase05-billing-and-commercial-operations.md#f05-01--approve-and-version-the-catalog) must resolve the [broader organization proposal](../product/commercialization.md) before contracting.

| Capacity | Launch | Team | Scale | Current package |
| --- | ---: | ---: | ---: | --- |
| Price | $19 | $59 | $199+ | Estimate only |
| Pages and verified addresses | 1 | 3 | 10 | Enforced |
| Seats including owner | 3 | 10 | 25 | Enforced for existing accounts |
| Services per page | 15 | 35 | 50 | Enforced |
| Visitor languages | 5 | 5 | 5 | EN, TR, DE, FR, ES |
| One trial per customer and platform | 15 days | 15 days | 15 days | First page approval today. Usable readiness in [F04-03](phase04-customer-and-support-operations.md#f04-03--review-prove-ownership-and-activate-exactly-once). |
| Verified subscriptions | 250 | 2,000 | 10,000 | Target in 01 |
| Accepted subscriber emails per month | 1,500 | 10,000 | 60,000 | Target in 01 |
| HTTPS targets / aggregate series | 3 / 5 | 8 / 15 | 25 / 40 | Target in 02 |
| Daily measurements / editorial archive | 90 / 90 days | 90 / up to 365 days | 90 / up to 365 days | Target in 02 |

Keep proposed rows out of the hosted feature promises until verified. The existing activity strip shows manual reports. R14 feed, R15 private audiences and advanced branding now have explicit engineering work. Other expansion decisions have an owner at [F06-11](phase06-continuity-and-production-acceptance.md#f06-11--approve-each-offer-and-decide-extensions).

## Acceptance register

Carry each ID forward unchanged. The last column gives the implementation input and the lead for the final decision. Use Open, In progress, Blocked or Accepted. For a block, name the missing input and next check. Link the dated release record on acceptance. The [J, R and H matrix](../evidence/verification.md) and [offline checklist](../../src/journey/qualification.ts) define the underlying observations.

| ID | Status / record | Required evidence | Responsible work and lead |
| --- | --- | --- | --- |
| P1-UAT | Open | Owner walkthrough, remote LCOV import and complete maintenance triage | [F01-01](phase01-subscriptions-and-notifications.md#f01-01--freeze-the-release-baseline-and-page-identity) · Product |
| P1-HOST | Open | Comparable hosted runtime results, identity recovery and J01–J02 | [F06-01](phase06-continuity-and-production-acceptance.md#f06-01--choose-the-runtime-from-measurements) with [F04-01](phase04-customer-and-support-operations.md#f04-01--separate-customer-and-workforce-identity) · Platform |
| P2-PROOF | Open | Ownership, transfer, minimization and J03–J05 | [F04-03](phase04-customer-and-support-operations.md#f04-03--review-prove-ownership-and-activate-exactly-once) · Privacy |
| P3-TRANSPORT | Open | Authenticated handoff, isolated workers and outside observers | [F02-02](phase02-monitoring-history-and-api.md#f02-02--operate-two-independent-observers-and-authenticated-intake) with [F04-03](phase04-customer-and-support-operations.md#f04-03--review-prove-ownership-and-activate-exactly-once) · Integration |
| P3-REVIEW | Open | Participant remediation and activation J06–J07 | [F04-03](phase04-customer-and-support-operations.md#f04-03--review-prove-ownership-and-activate-exactly-once) · Operations |
| P4-CONTROL | Open | Real domain custody, privileged recovery, grants and J08–J09 | [F06-03](phase06-continuity-and-production-acceptance.md#f06-03--deliver-independent-public-reads) with [F04-04](phase04-customer-and-support-operations.md#f04-04--manage-invitations-and-roles) · Identity |
| P4-INCIDENT | Open | Multi-service maintenance, publication and confirmed preference delivery J10 | [F03-05](phase03-branding-and-publishing.md#f03-05--schedule-maintenance) with [F01-05](phase01-subscriptions-and-notifications.md#f01-05--provider-feedback-quotas-and-reconciliation) · Communications |
| P4-USABILITY | Open | Hosted EN/TR participants, degraded paths and assistive technology | [F06-06](phase06-continuity-and-production-acceptance.md#f06-06--hosted-qualification) · Design |
| P5-OPS | Open | Authorized portfolios, support and provider-independent J11–J13 | [F04-07](phase04-customer-and-support-operations.md#f04-07--resolve-support-cases-across-both-portals) with [F05-04](phase05-billing-and-commercial-operations.md#f05-04--deliver-customer-and-finance-screens) · Operations |
| P5-FINANCE | Open | External invoice documents, settlement and reconciliation | [F06-09](phase06-continuity-and-production-acceptance.md#f06-09--provider-sandbox-and-external-reconciliation) · Finance |
| P5-EXIT | Open | Assisted migration, ownership recovery, consent transfer and exit J14 | [F04-08](phase04-customer-and-support-operations.md#f04-08--migrate-export-and-leave-safely) · Privacy |
| P6-RUNTIME | Open | Staging impact, reversal, assurance, isolation, cost and R02/R11/R12 | [F06-02](phase06-continuity-and-production-acceptance.md#f06-02--integrate-the-chosen-store-deployment-and-recovery-boundaries) with [F06-05](phase06-continuity-and-production-acceptance.md#f06-05--prove-diagnostics-backup-load-and-recovery) · Platform |
| P6-CONTINUITY | Open | Independent reader, bulletin, duty coverage and R01/R03–R07/R09/R10 | [F06-04](phase06-continuity-and-production-acceptance.md#f06-04--publish-an-independent-backup-status-page) with [F06-06](phase06-continuity-and-production-acceptance.md#f06-06--hosted-qualification) · Reliability |
| P6-PRIVACY | Open | Processor approval, separate sender decisions and R08 | [F06-06](phase06-continuity-and-production-acceptance.md#f06-06--hosted-qualification) with [F01-05](phase01-subscriptions-and-notifications.md#f01-05--provider-feedback-quotas-and-reconciliation) · Privacy |
| P6-RELAVIUM | Open | Funded Scale, actual paired revisions, H1–H7, opening and first period | [F06-07](phase06-continuity-and-production-acceptance.md#f06-07--relavium-first) · Relavium owner |
| P6-LEARNSTACK | Open | Separate funding, approved cohort, R13, opening, first period and J15 | [F06-08](phase06-continuity-and-production-acceptance.md#f06-08--learnstack-second) · LearnStack owner |
| P7-PROVIDER | Open | Seller and provider contract, authoritative sandbox lifecycle and rollback | [F06-09](phase06-continuity-and-production-acceptance.md#f06-09--provider-sandbox-and-external-reconciliation) · Finance |
| P7-TEAM | Open | Paid authority, J16 and actual economics | [F06-10](phase06-continuity-and-production-acceptance.md#f06-10--limited-paid-team-pilot) · Release owner |
| P7-ROLLOUT | Open | Per-offer qualification, terms, support, signup and trial readbacks | [F06-11](phase06-continuity-and-production-acceptance.md#f06-11--approve-each-offer-and-decide-extensions) · Product |

## Implementation and review

1. Select the earliest ready unchecked item in a phase. Record owner, starting revision, date, state and the next verifiable action here when execution begins. Group related rows in a reversible delivery. Split when rollback or external authority differs. Use [owner decisions](../reviews/owner.md) and [standards](../standards/README.md).
2. On `development` review relevant contracts first. For a changed accepted decision write and review a successor ADR. Keep domain operations separate from storage and HTML, share typed server-rendered components, document versioned HTTP behavior and justify new dependencies against cost, maintenance, performance and recovery.
3. Exercise success, denial, concurrent change, retry, rollback and an unaffected tenant. Check scoped roles, field visibility, redaction, query counts and [performance budgets](../architecture/operations.md#production-performance-budgets). Cover desktop, mobile, EN/TR portals, enabled visitor locales, keyboard, zoom, slow and no-script paths, validation and preserved input. Use synthetic data until the specific real effect is approved.
4. Run `npm run check`, `npm run coverage`, `npm run check:ui` and `npm run check:release` as applicable. For website work run `node website/build.mjs` and `node --test website/check.mjs`. Verify the clean release with `npm run build:production` and `bash infra/release/verify.sh`. Record skipped checks and reasons. Commit the change, run an independent review, verify and commit fixes, then repeat with fresh reviewers. Validate the corrected revision before moving on.
5. Check the phase row only for its stated outcome. Add a dated summary in [completed work](completed-works.md) and link the redacted [change record](../templates/change.md) under `docs/evidence/`. Keep hosted acceptance open until a [release record](../templates/release.md) identifies the revision, environment, scope, owner, independent reviewer, observations, expiry and reversal. Update the status and next action here in the same change. Route new out-of-phase findings to [deferred tasks](deffered-tasks.md).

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
