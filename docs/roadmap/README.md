# Delivery plan and effort

**For the owner and incoming lead.** Where do we resume? The planning package is written for review, and the 2026-12-19 [owner delegation](../reviews/owner.md#implementation-dispositions--2026-12-19) authorizes local reference implementation for ST-00-01 through ST-06-03. Follow the [implementation plan](implementation-plan.md) and [evidence register](implementation-evidence.md); external production gates remain blocked. The [register](tasks.md) alone owns task state. Completed planning documentation and limitations are in [review](../reviews/review.md).

The [commercial readiness roadmap](commercial-readiness.md) proposes the work from the current reference to a paid release. It tracks separate commercial gates and leaves pilot task state in the existing register.

## Outcome sequence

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

## Staffing assumptions and arithmetic

Two experienced generalists, each delivering four focused person-days per week. One leads platform and reliability, the other product and integration. Specialist privacy, localization, security, operations and owner decisions must be available. Role work is included in estimates as equivalent team effort. External legal services, Portal and LearnStack engineering, calendar waiting for vendors and training new staff are excluded. No staffing commitment. Use the [cost model](../research/cost.md) separately from labor. Multiply days by an approved blended day rate for a labor budget.

- Shared foundation through 02 plus 04 is 54–86 days. Relavium adapter 10–17. Joint qualification through ST-05-03 adds 10–17 days, including 4–7 for load and loss exercises, 3–5 for review and 3–5 for release evidence and operator documentation. Opening adds 2–3. Total 76–123 through opening. Second onboarding adds 9–16, cumulative 85–139.
- Reserve 20% beyond row estimates for integration rework and failed rehearsals. Through readiness 74–120 × 1.2 = 88.8–144 person-days. At eight per week plan **12–18 weeks** rounding endpoints up. Opening adds a separately scheduled release window. With one generalist at four days per week, readiness alone becomes roughly 23–36 weeks, still needing independent reviewers.
- For the earliest page the dependency chain takes 10–16 focused days. At four days/week per serial owner plus contingency allow **3–5 weeks**. First manual publication takes 15–23 serial days, **5–7 weeks**. Through the first reliable observation and internal release budget 34–54 total and 19–30 serial days, **6–9 weeks**. Prioritize these over optional parallel work.
- Education onboarding is serial at first. 9–16 × 1.2 / 4 gives **3–5 additional weeks** after first-period evidence and classroom availability. No promised date if a producer is missing.

## Critical path

With unlimited role availability, one longest chain is ST-00-02 → ST-01-01 → ST-02-01 → ST-02-02 → ST-03-02 → ST-03-03 → ST-05-01 → ST-05-03 → ST-05-04. It takes 32–52 focused days before contingency. That is a lower bound. The two-person capacity estimate above governs the plan. Run bilingual page work, consent, host proof, archive validation and producer fixtures alongside where dependencies permit.

Start domain, recovery custody, issuer and email eligibility review at validation. Missing approvals, a delayed Portal candidate, unavailable qualified routes or lack of an independent publisher can dominate elapsed time. Record blocked evidence without substituting a demo. Never assume simultaneous launches.
