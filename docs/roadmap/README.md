# UptimeFinch roadmap

**2026-12-21 · CX33 release candidate.** Use the [current implementation and independent review log](master-release.md), [production runbook](../runbooks/cx33-production.md) and [monthly costs](../research/cx33-production.md). The new release uses one SQLite writer and an independent public reader. [A1–A5 engineering work](production-evidence.md) and wider deployment decisions remain separately tracked.

**Product scope.** The [Turkish feature report](../reviews/product-capabilities-tr.md) maps every row of the original pricing comparison to the current package and identifies the unshipped commercial features. The [post-merge experience review](master-release.md#s6--pricing-portals-and-service-history--2026-12-21) covers the development changes since PR 2.

**Next work.** PR 2 merged into Master at `87787ee`. The later interface changes remain on development. Review them in a new PR and verify the exact merged revision before updating private UAT. Before public opening, prepare verified staff and mail, prove recovery and alerting, approve the Master deployment and complete the Relavium walkthrough with real DNS ownership.

**Historical baseline.** [PR #1 hosted checks](../reviews/helsinki-uat-2026-12-20.md) covered a different installation. The old dispatch workflow has been retired.

## Current delivery checklist

- [x] Complete all [25 local pilot tasks](tasks.md) in eight steps and the [five commercial implementation steps](commercial-implementation.md#local-review-evidence).
- [x] Merge [PR #1](https://github.com/HodeTech/UptimeFinch/pull/1) into `Master` after CI and SonarCloud passed. The tested head and merge have identical trees.
- [x] Upgrade the Helsinki reader, customer management and HodeTech back office. Verify protected HTTPS, mobile and desktop reading, MFA, existing workspace state and customer access.
- [x] Review the end-to-end journey and update [the local website walkthrough](../reviews/customer-journey.md). The dynamic candidate is separate from this deployment.
- [x] Build and review the [local P1–P5 journey and P6–P7 rehearsal controls](journey-evidence.md). Use [the local runbook](../runbooks/journey.md) for the new flow.
- [x] Review and refine [website and portal usability, branding and responsive layouts](../reviews/portal-experience.md) on `development`. Local verification covers the new customer and staff screens.
- [x] Merge [PR #2](https://github.com/HodeTech/UptimeFinch/pull/2) and record the first private CX33 installation separately from public acceptance.
- [x] Review the post-merge pricing page, customer and admin portals and reader twice on development. See [S5 and S6](master-release.md#s5--post-merge-experience-review--2026-12-21).
- [x] Complete four [local engineering deliveries](production-evidence.md#review-history) with two review rounds each. The phase table below tracks the remaining production work.

The active checklist has **19 open rows**. Two remain in P1, one in P2, two in P3, three each in P4 and P5, five in P6 and three in P7. Each row groups related acceptance work. A check mark scoped to a fixture does not close hosted acceptance.

**Open acceptance work.** Record [owner acceptance on the new build](../runbooks/cx33-production.md), check the PR coverage import, and complete the remaining hosted and commercial evidence. [P1–P7](commercial-readiness.md#delivery-phases) tracks the broader requirements and external dependencies.

## Production engineering phases

Use [the phase plan](production-architecture.md) to decide what to implement next and [the traceability table](production-architecture.md#commercial-traceability) to see which P1–P7 items it supports. Count commercial outcomes once. The original pilot estimates below cover earlier work.

| Phase | Next result | Status |
| --- | --- | --- |
| [A1 · Foundation](production-architecture.md#a1-foundation) | Repeat the local comparison on hosted services. Select the adapter and prove migration. | In progress |
| [A2 · Identity and security](production-architecture.md#a2-identity-and-security) | Qualify the linked identity adapter with real providers, recovery and privacy owners. | In progress |
| [A3 · Application and experience](production-architecture.md#a3-application-and-experience) | Extend portal regression coverage and run hosted customer and workforce tasks with participants. | In progress |
| [A4 · Production infrastructure](production-architecture.md#a4-production-infrastructure) | Measure staging impact before admission. Prove independent delivery and restore. | In progress |
| [A5 · Commercial qualification](production-architecture.md#a5-commercial-qualification) | Obtain hosted evidence, then qualify sponsors and paid offers in sequence. | Blocked · release owner |

## Commercial phases

| In order | What a customer or operator can accomplish | Current state |
| --- | --- | --- |
| [P1 · Website and verified accounts](commercial-readiness.md#p1--website-and-verified-accounts) | Select Launch, Team or Scale and verify email and authenticator on management. | Signup and MFA run locally. Owner UAT and remote quality evidence open. |
| [P2 · Guided setup and eligibility](commercial-readiness.md#p2--guided-setup-and-eligibility) | Submit a wizard or JSON application and qualify for one 15-day trial per customer and platform. | Local wizard and import. Real control evidence pending. |
| [P3 · Review and activation](commercial-readiness.md#p3--review-and-activation) | Correct an application, review evidence and approve a private workspace with a single start time. | Local dual review and private activation. Hosted transport pending. |
| [P4 · Customer operations](commercial-readiness.md#p4--customer-operations) | Manage team, pages, integrations, multilingual incidents, consent and delivery by role. | Dynamic local workspaces and reader. Hosted acceptance open. |
| [P5 · Customer portfolio and billing operations](commercial-readiness.md#p5--customer-portfolio-and-billing-operations) | Manage trials, licenses, support, statements, transactions, import and exit. | Local portfolio, support and simulator. External reconciliation open. |
| [P6 · Hosted qualification and sponsored pilots](commercial-readiness.md#p6--hosted-qualification-and-sponsored-pilots) | Prove service continuity, then open Relavium and LearnStack in order under separate sponsorships. | Local evidence register. Hosted acceptance and both pilots pending. |
| [P7 · Payment provider and paid release](commercial-readiness.md#p7--payment-provider-and-paid-release) | Reconcile a real provider, run a paid Team pilot and assess wider rollout. | Simulated handoff. Provider details and paid authority pending. |

[Interactive Turkish prototype](../product/portal-preview.html) · [Customer journey](../product/customer-journey.md) · [Admin and management screens](../product/portal-workspaces.md) · [Trial eligibility](../decisions/11-customer-applications-and-trials.md) · [Payment handoff](../product/billing-lifecycle.md#provider-handoff) · [Acceptance scenarios](verification.md#commercial-journey-cases)

## What is done

| Work | Status | Evidence |
| --- | --- | --- |
| Public status, staff MFA and incident publishing, M1 monitoring, consent and mail sink, local host, backup and retirement controls | **Implemented and tested locally** across ST-00-01 through ST-06-03. | [Pilot task register](tasks.md) · [Eight delivery steps](implementation-plan.md#delivery-steps) · [Test evidence](implementation-evidence.md) |
| Relavium and LearnStack onboarding, public history strips and bilingual browsing, subscription and staff flows | **Implemented and tested with fixtures.** Both products can use the same local reader. The [release record](../reviews/helsinki-uat-2026-12-20.md) separates the local suite from hosted checks. | [Recent local evidence](implementation-evidence.md#interface-and-onboarding-follow-ups--2026-12-20) |
| Shared placement and private setup | **Implemented and tested locally.** Interrupted placement resumes on the same store and binding. The independent reader remains available to a neighboring organization. | [Placement evidence](commercial-implementation.md#local-review-evidence) · [Tenant provisioning](../architecture/tenant-provisioning.md) |
| Customer portal, HodeTech back office and public appearance | **Deployed to private test.** [Helsinki checks](../reviews/helsinki-uat-2026-12-20.md#after-activation) covered MFA and scoped views. Local tests cover independent setup approval, scoped manifest drafts, first private fixture receipts, branded EN/TR service groups and notice links. | [Rehearsal guide](../runbooks/local-commercial.md) · [Portal boundaries](../architecture/commercial-portals.md) |
| Sponsorship, capacity and paid lifecycle | **Implemented as a local fixture.** Zero-charge Scale agreements, quota checks, Team billing reconciliation, public export and import preview. | [Commercial test evidence](commercial-implementation.md#local-review-evidence) · [Rehearsal guide](../runbooks/local-commercial.md#rehearse-sponsorship-and-billing-state) |
| Bilingual marketing website | **Built and checked locally.** Home, rationale, pricing, FAQ, contact and brand pages and plan-specific setup previews in two languages. The public marketing domain is outside the three test services. | [Website preview](../../website/README.md) |

## File guide

| Question | File |
| --- | --- |
| How do I test this release and report a finding? | [Helsinki UAT](../runbooks/helsinki-uat.md) · [Deployment evidence](../reviews/helsinki-uat-2026-12-20.md) |
| How can I run the signup and workspace changes and see the review record? | [Local journey runbook](../runbooks/journey.md) · [Candidate evidence](journey-evidence.md) |
| What has been implemented for A1–A5 and how can it be checked? | [Progress by ID](production-evidence.md#deliverables-and-open-work) · [Comparison](../runbooks/production-comparison.md) · [Staging](../runbooks/shared-journey.md) |
| Why these technology choices and what would change them? | [ADR-13](../decisions/13-production-runtime.md) · [Target design](../architecture/production.md) · [Measurement plan](../architecture/operations.md#production-performance-budgets) |
| What commercial work is planned and how is it accepted? | [commercial-readiness.md](commercial-readiness.md) |
| What changed in the five commercial implementation steps and how can I run it? | [commercial-implementation.md](commercial-implementation.md) · [local commercial runbook](../runbooks/local-commercial.md) |
| What did the original tasks cover and what was observed locally? | [tasks.md](tasks.md) · [implementation-evidence.md](implementation-evidence.md) |
| Which checks block a hosted pilot or live adoption? | [verification.md](verification.md) · [risks.md](risks.md) |
| How was the original reference planned and delivered? | [implementation-plan.md](implementation-plan.md) · [foundation.md](foundation.md) · [pilot.md](pilot.md) · [reuse.md](reuse.md) |

The original tracks use pilot phases **00–06** and local implementation steps **1–8**. The seven active phases P1–P7 absorb unfinished work from the previous four commercial phases. The [mapping](commercial-readiness.md#work-packages) preserves traceability.

## Original pilot estimates

These are original planning baselines for pilot scope. The [commercial estimates](commercial-readiness.md#effort-and-decisions) also predate the expanded journey.

### Outcome sequence

| Phase plan | What becomes demonstrable | Person-days |
| --- | --- | ---: |
| [00](foundation.md#validate) | Explicit method, scope and validation conditions | 7–12 |
| [01](foundation.md#publish) | Independent private page, then first authorized manual update | 15–23 |
| [02](foundation.md#observe) | One complete external observation loop and internal release | 12–19 |
| [03](pilot.md#integrate) | First staged Relavium integration | 10–17 |
| [04](pilot.md#prepare) | Accessible page, delivery, domain, archive and fallback | 20–32 |
| [05](pilot.md#qualify) | Controlled pilot evidence, then separately approved opening | 12–20 |
| [06](reuse.md) | Education onboarding and retirement after first-period review | 9–16 |

Phase numbering groups outcomes. Phase 04 can overlap 02 and 03. Read [verification](verification.md) for evidence and [risks](risks.md) for stopping conditions.

### Staffing assumptions and arithmetic

Two experienced generalists, each delivering four focused person-days per week. One leads platform and reliability, the other product and integration. Specialist privacy, localization, security, operations and owner decisions must be available. Role work is included in estimates as equivalent team effort. External legal services, Portal and LearnStack engineering, calendar waiting for vendors and training new staff are excluded. No staffing commitment. Use the [cost model](../research/cost.md) separately from labor. Multiply days by an approved blended day rate for a labor budget.

- Shared foundation through 02 plus 04 is 54–86 days. Relavium adapter 10–17. Joint qualification through ST-05-03 adds 10–17 days, including 4–7 for load and loss exercises, 3–5 for review and 3–5 for release evidence and operator documentation. Opening adds 2–3. Total 76–123 through opening. Second onboarding adds 9–16, cumulative 85–139.
- Reserve 20% beyond row estimates for integration rework and failed rehearsals. Through readiness 74–120 × 1.2 = 88.8–144 person-days. At eight per week plan **12–18 weeks** rounding endpoints up. Opening adds a separately scheduled release window. With one generalist at four days per week, readiness alone becomes roughly 23–36 weeks, still needing independent reviewers.
- For the earliest page the dependency chain takes 10–16 focused days. At four days/week per serial owner plus contingency allow **3–5 weeks**. First manual publication takes 15–23 serial days, **5–7 weeks**. Through the first reliable observation and internal release budget 34–54 total and 19–30 serial days, **6–9 weeks**. Prioritize these over optional parallel work.
- Education onboarding is serial at first. 9–16 × 1.2 / 4 gives **3–5 additional weeks** after first-period evidence and classroom availability. No promised date if a producer is missing.

### Critical path

With unlimited role availability, one longest chain is ST-00-02 → ST-01-01 → ST-02-01 → ST-02-02 → ST-03-02 → ST-03-03 → ST-05-01 → ST-05-03 → ST-05-04. It takes 32–52 focused days before contingency. That is a lower bound. The two-person capacity estimate above governs the plan. Run bilingual page work, consent, host proof, archive validation and producer fixtures alongside where dependencies permit.

Start domain, recovery custody, issuer and email eligibility review at validation. Missing approvals, a delayed Portal candidate, unavailable qualified routes or lack of an independent publisher can dominate elapsed time. Record blocked evidence without substituting a demo. Never assume simultaneous launches.
