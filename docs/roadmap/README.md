# UptimeFinch roadmap

**2026-12-20 · PR #1 merged and Helsinki test deployment complete.** The [verified release](../reviews/helsinki-uat-2026-12-20.md) runs `ec6216f` on all three test services. Start [user acceptance testing](../runbooks/helsinki-uat.md) with synthetic accounts. Production and paid release decisions remain open.

## Current delivery checklist

- [x] Complete all [25 local pilot tasks](tasks.md) in eight steps and the [five commercial implementation steps](commercial-implementation.md#local-review-evidence).
- [x] Merge [PR #1](https://github.com/HodeTech/UptimeFinch/pull/1) into `Master` after CI and SonarCloud passed. The tested head and merge have identical trees.
- [x] Upgrade the Helsinki reader, customer management and HodeTech back office. Verify protected HTTPS, mobile and desktop reading, MFA, existing workspace state and customer access.
- [ ] Owner UAT. Review both languages, new workspace approval, first customer enrollment and incident preview. Record findings and retest any corrections.
- [ ] Engineering follow-up. Import the Node coverage report into SonarCloud and triage the 258 remaining [quality findings](../reviews/helsinki-uat-2026-12-20.md#release-identity) by risk and frequency. Keep security and reliability gates in force.
- [ ] Platform qualification. Close [Phase 1](commercial-readiness.md#phase-1--shared-platform-foundation) with runtime comparison, isolation under load, independent fallback and measured recovery. Complete [Phase 2](commercial-readiness.md#phase-2--customer-and-back-office-setup) onboarding and usability checks alongside it.
- [ ] Qualify the sponsored Relavium and LearnStack production pilots, then the first paid Team pilot. See [commercial release criteria](commercial-readiness.md#delivery-phases).

## What is done

| Work | Status | Evidence |
| --- | --- | --- |
| Public status, staff MFA and incident publishing, M1 monitoring, consent and mail sink, local host, backup and retirement controls | **Implemented and tested locally** across ST-00-01 through ST-06-03. | [Pilot task register](tasks.md) · [Eight delivery steps](implementation-plan.md#delivery-steps) · [Test evidence](implementation-evidence.md) |
| Relavium and LearnStack onboarding, public history strips and bilingual browsing, subscription and staff flows | **Implemented and tested with fixtures.** Both products can use the same local reader. The [release record](../reviews/helsinki-uat-2026-12-20.md) separates the local suite from hosted checks. | [Recent local evidence](implementation-evidence.md#interface-and-onboarding-follow-ups--2026-12-20) |
| Shared placement and private setup | **Implemented and tested locally.** Interrupted placement resumes on the same store and binding. The independent reader remains available to a neighboring organization. | [Placement evidence](commercial-implementation.md#local-review-evidence) · [Tenant provisioning](../architecture/tenant-provisioning.md) |
| Customer portal, HodeTech back office and public appearance | **Deployed to private test.** [Helsinki checks](../reviews/helsinki-uat-2026-12-20.md#after-activation) covered MFA and scoped views. Local tests cover independent setup approval, scoped manifest drafts, first private fixture receipts, branded EN/TR service groups and notice links. | [Rehearsal guide](../runbooks/local-commercial.md) · [Portal boundaries](../architecture/commercial-portals.md) |
| Sponsorship, capacity and paid lifecycle | **Implemented as a local fixture.** Zero-charge Scale agreements, quota checks, Team billing reconciliation, public export and import preview. | [Commercial test evidence](commercial-implementation.md#local-review-evidence) · [Rehearsal guide](../runbooks/local-commercial.md#rehearse-sponsorship-and-billing-state) |
| Bilingual marketing website | **Built and checked locally.** Home, rationale, pricing, FAQ, contact and brand pages in two languages. The public marketing domain is outside the three test services. | [Website preview](../../website/README.md) |

## What still needs production evidence

| Release scope | Pending work | Track it here |
| --- | --- | --- |
| Relavium public pilot | Approved hosted placement, DNS/TLS for `status.relavium.ai`, independent reader and bulletin, paired Portal results, qualified delivery and named release authority. | [R01–R12 and Portal H cases](verification.md) · [Commercial Phase 3](commercial-readiness.md#phase-3--sponsored-production-pilots) |
| LearnStack live adoption | Paired classroom and privacy evidence, authorized signals and operators, and independent restore and retirement checks. | [R13 and education scope](verification.md) · [Commercial Phase 3](commercial-readiness.md#phase-3--sponsored-production-pilots) |
| Customer and HodeTech portals and paid service | Hosted role-separated portals, real subscriber lifecycle, metering, sponsorship, billing, support and offboarding. | [Commercial Phases 1–4](commercial-readiness.md#delivery-phases) |

## Commercial phases

Use the [commercial checklist](commercial-readiness.md#delivery-phases) to track release acceptance. Local work is recorded by phase. Hosted exit criteria remain open.

| Where | Focus | Design references |
| --- | --- | --- |
| [1 · Shared platform foundation](commercial-readiness.md#phase-1--shared-platform-foundation) | Tenant provisioning and isolation, production runtime, public reader, recovery and failure testing. | [Provisioning](../architecture/tenant-provisioning.md) · [Platform assurance](../architecture/commercial-assurance.md) |
| [2 · Customer and back-office setup](commercial-readiness.md#phase-2--customer-and-back-office-setup) | Separate portals, guided integration, branding, publishing and accessibility. | [Portal design](../architecture/commercial-portals.md) · [Experience specification](../product/commercial-experience.md) |
| [3 · Sponsored production pilots](commercial-readiness.md#phase-3--sponsored-production-pilots) | Relavium first, LearnStack second, with independently metered Scale sponsorships. | [Relavium walkthrough](../runbooks/commercial-onboarding.md#relavium-example) · [Pilot gates](verification.md) |
| [4 · Paid pilot and wider release](commercial-readiness.md#phase-4--paid-pilot-and-wider-release) | Billing, migration, offboarding, paid Team pilot and demand-led competitive features. | [Offer and pricing](../product/commercialization.md) · [Competitive priorities](../reviews/commercial-quality.md#competitive-priorities) |

## File guide

| Question | File |
| --- | --- |
| How do I test this release and report a finding? | [Helsinki UAT](../runbooks/helsinki-uat.md) · [Deployment evidence](../reviews/helsinki-uat-2026-12-20.md) |
| What commercial work is planned and how is it accepted? | [commercial-readiness.md](commercial-readiness.md) |
| What changed in the five commercial implementation steps and how can I run it? | [commercial-implementation.md](commercial-implementation.md) · [local commercial runbook](../runbooks/local-commercial.md) |
| What did the original tasks cover and what was observed locally? | [tasks.md](tasks.md) · [implementation-evidence.md](implementation-evidence.md) |
| Which checks block a hosted pilot or live adoption? | [verification.md](verification.md) · [risks.md](risks.md) |
| How was the original reference planned and delivered? | [implementation-plan.md](implementation-plan.md) · [foundation.md](foundation.md) · [pilot.md](pilot.md) · [reuse.md](reuse.md) |

The original tracks use pilot phases **00–06** and local implementation steps **1–8**. The commercial checklist uses commercial phases **1–4**. Five local engineering steps ran across those phases according to dependency and review scope.

## Original pilot estimates

These are original planning baselines for pilot scope. For prospective commercial effort use [commercial estimates](commercial-readiness.md#effort-and-decisions).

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
