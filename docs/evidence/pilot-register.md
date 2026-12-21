# Original pilot task register

**For delivery leads.** All 25 rows below have **completed local implementation** under the 2026-12-19 delegation. This register owns the original pilot IDs and acceptance scope. The [evidence register](implementation-evidence.md) records local results. The [verification matrix](verification.md) tracks pending hosted pilot and adoption evidence. Use the [current register](../roadmap/current.md#acceptance-register) for the next development work.

The dependencies, estimates and parallel-work columns preserve the original plan. The acceptance column describes required outcomes. A real-world acceptance step remains pending until recorded in [verification](verification.md). For example, ST-05-04 completed its synthetic opening and rollback exercise locally. The public pilot opening still requires separate authority and outside readback.

The [completed steps](../roadmap/completed-works.md#original-pilot-tasks) index the eight local deliveries. The following tables preserve original dependencies and person-day estimates for historical comparison.

## Validate

| Pilot task | Outcome and scope | Owner · days | Requires | Parallel | Acceptance and evidence |
| --- | --- | --- | --- | --- | --- |
| ST-00-01 | [Freeze scope, roles and release gates](../reviews/owner.md) | Lead · 2–3 | None | ST-00-02 | Independent authority and budget recorded. Unowned recovery blocks entry. |
| ST-00-02 | [Compare edge and portable qualifications](../architecture/technology.md) | Architect · 3–5 | None | ST-00-01 | Record limits, region and identity inventory, cost and isolation experiment plan. Switch if mandatory placement fails. |
| ST-00-03 | [Agree M1 and private v1 fixtures](../reference/examples.md) | Reliability · 2–4 | ST-00-01 | ST-00-02 | Two independent calculations agree on H1–H3. Resolve omitted samples before freezing. |

## Publish

| Pilot task | Outcome and scope | Owner · days | Requires | Parallel | Acceptance and evidence |
| --- | --- | --- | --- | --- | --- |
| ST-01-01 | [Separate scopes, registry, audit and version guards](../architecture/data.md) | Platform · 4–6 | ST-00-01, ST-00-02 | ST-00-03 | Two stores and duplicate aliases stay separate. Deny stale grants. Capture denial and concurrent-write records. |
| ST-01-02 | [Serve an isolated branded snapshot and current read](../reference/contracts.md) | Web · 3–5 | ST-01-01 | ST-01-03 | Capture cold reads, no-script expiry, missing object and wrong host. Roll back on unsafe cache. |
| ST-01-03 | [Enable independent staff roles and recovery access](../reference/access.md) | Security · 4–6 | ST-01-01 | ST-01-02 | Record second factor, revocation, wrong-role denial and Portal-free login. Disable grants on mismatch. |
| ST-01-04 | [Publish and correct manual reports](../reference/states.md) | Web · 4–6 | ST-01-02, ST-01-03 | ST-02-01 | Show outside read during simulated sign-in loss, losing editor conflict and immutable timeline. Freeze publication on drift. |

## Observe

| Pilot task | Outcome and scope | Owner · days | Requires | Parallel | Acceptance and evidence |
| --- | --- | --- | --- | --- | --- |
| ST-02-01 | [Accept scoped observations and runner registrations](../reference/contracts.md) | Platform · 4–6 | ST-00-03, ST-01-01 | ST-01-04 | Return durable receipts, duplicate and conflict results, deny bad target and expired grants. Disable writer on leakage. |
| ST-02-02 | [Evaluate two runners, coverage and ordered snapshots](../reference/measurement.md) | Reliability · 5–8 | ST-02-01, ST-01-02 | ST-03-01 | One staged target fails regionally and recovers. Compare M1 history after late replay and crash. Stop stale projector. |
| ST-02-03 | [Route staff alerts and review internal release](../runbooks/incident.md) | Reliability · 3–5 | ST-02-02, ST-01-04 | ST-04-01 | Record one deduplicated case, lag alarm, no public send and recovery during a missing slot. Hold on false green. |

## Integrate

| Pilot task | Outcome and scope | Owner · days | Requires | Parallel | Acceptance and evidence |
| --- | --- | --- | --- | --- | --- |
| ST-03-01 | [Map approved Relavium labels and fixture markers](../integrations/relavium.md) | Integration · 3–5 | ST-00-03, ST-01-01 | ST-02-02 | Compare eligible families, supported media and retired keys against local producer. Reject stale maps. |
| ST-03-02 | [Connect a staged Relavium exporter and readiness targets](../integrations/relavium.md) | Integration · 4–7 | ST-03-01, ST-02-02 | ST-02-03 | Match both ends on interruption, silence, zero, retry and full buffer. Cut exporter to sink on coupling. |
| ST-03-03 | [Verify the Relavium customer story](../reference/examples.md) | Product · 3–5 | ST-03-02, ST-02-03 | ST-04-02 | Record family-only disruption, independent catalog, billing, media and BYOK results. Redact or withdraw unsafe labels. |

## Prepare

| Pilot task | Outcome and scope | Owner · days | Requires | Parallel | Acceptance and evidence |
| --- | --- | --- | --- | --- | --- |
| ST-04-01 | [Add maintenance, history, corrections and bilingual views](../product/experience.md) | Web · 4–7 | ST-01-04 | ST-02-03 | Capture overlapping disruption, unknown history and translation fallback. Roll back unsafe public copy. |
| ST-04-02 | [Verify page-specific consent, preference and deletion](../reference/delivery.md) | Privacy · 4–6 | ST-01-03, ST-01-02 | ST-03-02 | Verify one destination, rotate challenge, withdraw, purge and reject cross-page proof. Disable enrollment on doubt. |
| ST-04-03 | [Deliver scoped updates with feedback reconciliation](../runbooks/delivery.md) | Messaging · 5–8 | ST-04-02, ST-01-04 | ST-04-04 | Capture duplicate queue, bounce, partial handoff and opt-out races through sink. Pause on uncertain receipt. |
| ST-04-04 | [Qualify domain, outside watchdog and separate bulletin](../integrations/onboarding.md) | Platform · 4–6 | ST-01-04, ST-00-02 | ST-04-03 | Record DNS and certificate proof, publisher loss, two external reads and safe rebinding. Withdraw disputed host. |
| ST-04-05 | [Archive and restore consent and history](../runbooks/continuity.md) | Platform · 3–5 | ST-02-02, ST-04-02 | ST-03-03 | Restore isolated checkpoint and revocations, compare missing interval. Hold sends on mismatch. |

## Qualify

| Pilot task | Outcome and scope | Owner · days | Requires | Parallel | Acceptance and evidence |
| --- | --- | --- | --- | --- | --- |
| ST-05-01 | [Rehearse H1–H6 and operational limits](../runbooks/continuity.md) | Reliability · 4–7 | ST-03-03, ST-04-03, ST-04-04, ST-04-05 | ST-05-02 | Attach P10-02 load and cost then P10-03 combined and reverse loss timelines. Hold for missing external evidence. |
| ST-05-02 | [Review isolation, both languages and accessibility](../standards/README.md) | Review · 3–5 | ST-03-03, ST-04-01, ST-04-03, ST-04-04, ST-04-05 | ST-05-01 | Return keyboard, screen reader, five-person language trials, export and two-product denial results. Fix unsafe journeys. |
| ST-05-03 | [Assemble candidate, H7 and release decision](../runbooks/release.md) | Release · 3–5 | ST-05-01, ST-05-02 | Training | Compare P10-04 revisions, duty plan, tested rollback and approval record. Hold without mandatory evidence. |
| ST-05-04 | [Open only under separate authority and inspect](../runbooks/release.md) | Release · 2–3 | ST-05-03 | Portal opening | Record P10-06 main and fallback reads, send state and withdrawal decision. Roll back unsafe publication. |

## Repeat

| Pilot task | Outcome and scope | Owner · days | Requires | Parallel | Acceptance and evidence |
| --- | --- | --- | --- | --- | --- |
| ST-06-01 | [Review first period and education scope](../integrations/learnstack.md) | Product · 2–4 | ST-05-04 | Pilot review | Attach P10-07 costs, coverage, disclosure and classroom readiness decisions. Defer absent sources. |
| ST-06-02 | [Register education cohort and exporter](../integrations/learnstack.md) | Integration · 4–7 | ST-06-01 | Translation review | Match join and playback evidence with school suppression. Disconnect adapter on private labels. |
| ST-06-03 | [Prove repeatable onboarding and retirement](../integrations/onboarding.md) | Review · 3–5 | ST-06-02 | Operations review | Capture partial outage, cross-product denials, old-host retirement and a core-change inventory. Hold new audience on leakage. |

## Original pilot estimates

These are original planning baselines for pilot scope. The subsequent commercial estimate below also predates the expanded journey.

### Outcome sequence

| Phase plan | What becomes demonstrable | Person-days |
| --- | --- | ---: |
| [00](#validate) | Explicit method, scope and validation conditions | 7–12 |
| [01](#publish) | Independent private page, then first authorized manual update | 15–23 |
| [02](#observe) | One complete external observation loop and internal release | 12–19 |
| [03](#integrate) | First staged Relavium integration | 10–17 |
| [04](#prepare) | Accessible page, delivery, domain, archive and fallback | 20–32 |
| [05](#qualify) | Controlled pilot evidence, then separately approved opening | 12–20 |
| [06](#repeat) | Education onboarding and retirement after first-period review | 9–16 |

Phase numbering groups outcomes. Phase 04 can overlap 02 and 03. Read [verification](verification.md) for evidence and [current stop conditions](../roadmap/current.md#implementation-and-review) for stopping conditions.

### Staffing assumptions and arithmetic

Two experienced generalists, each delivering four focused person-days per week. One leads platform and reliability, the other product and integration. Specialist privacy, localization, security, operations and owner decisions must be available. Role work is included in estimates as equivalent team effort. External legal services, Portal and LearnStack engineering, calendar waiting for vendors and training new staff are excluded. No staffing commitment. Use the [cost model](../research/cost.md) separately from labor. Multiply days by an approved blended day rate for a labor budget.

- Shared foundation through 02 plus 04 is 54–86 days. Relavium adapter 10–17. Joint qualification through ST-05-03 adds 10–17 days, including 4–7 for load and loss exercises, 3–5 for review and 3–5 for release evidence and operator documentation. Opening adds 2–3. Total 76–123 through opening. Second onboarding adds 9–16, cumulative 85–139.
- Reserve 20% beyond row estimates for integration rework and failed rehearsals. Through readiness 74–120 × 1.2 = 88.8–144 person-days. At eight per week plan **12–18 weeks** rounding endpoints up. Opening adds a separately scheduled release window. With one generalist at four days per week, readiness alone becomes roughly 23–36 weeks, still needing independent reviewers.
- For the earliest page the dependency chain takes 10–16 focused days. At four days/week per serial owner plus contingency allow **3–5 weeks**. First manual publication takes 15–23 serial days, **5–7 weeks**. Through the first reliable observation and internal release budget 34–54 total and 19–30 serial days, **6–9 weeks**. Prioritize these over optional parallel work.
- Education onboarding is serial at first. 9–16 × 1.2 / 4 gives **3–5 additional weeks** after first-period evidence and classroom availability. No promised date if a producer is missing.

### Critical path

With unlimited role availability, one longest chain is ST-00-02 → ST-01-01 → ST-02-01 → ST-02-02 → ST-03-02 → ST-03-03 → ST-05-01 → ST-05-03 → ST-05-04. It takes 32–52 focused days before contingency. That is a lower bound. The two-person capacity estimate above governs the plan. Run bilingual page work, consent, host proof, archive validation and producer fixtures alongside where dependencies permit.

Start domain, recovery custody, issuer and email eligibility review at validation. Missing approvals, a delayed Portal candidate, unavailable qualified routes or lack of an independent publisher can dominate elapsed time. Record blocked evidence without substituting a demo. Never assume simultaneous launches.

### Superseded commercial estimate

**Historical four-phase estimate.** The figures below predate self-registration, verified platform matching, the application queue, full portfolio and support screens and the payment ledger. Use F01-01 for the next estimate.

Original uncommitted planning range in person-days — production foundation 18–30, tenant setup 12–20, delivery/privacy 10–18, plans/billing 12–20, internal qualification 12–22, external design partners 6–12, sales/review 4–8. Total **74–130**, or **89–156** with a rounded 20% reserve. At eight focused person-days per week across two generalists this is **12–20 weeks of effort capacity**, before procurement, customer feedback, approval waits or the operating-period observation window. No headcount, budget or calendar launch date is committed. Advanced Scale qualification requires its own estimate.

## Onboarding rehearsal

Use the signed-off pilot period and matched revisions before considering expansion. A local replay of seven eligible Join A minutes covered six, with one unknown from privacy withholding. The observation replay sent zero notices. A separate approved local notice reached the single matching Join A subscriber. The pilot planning figures were $13.23/month for edge and $26.23/month for the portable design. Provider error rate, false alarms, opt-out delay and recipient frequency still need pilot observations.

| Input to expansion decision | Evidence still required |
| --- | --- |
| Coverage and false alarms | Relavium and UptimeFinch compare the same periods and mappings. Account for missing slots, confirmed customer impact and responder review of false alarms. |
| Cost and delivery | Operations reconcile actual invoices, opt-out delay, provider failures and notices per recipient before setting expanded quotas. |
| Incident quality | Release and privacy owners review real published wording, revisions, fallback discovery and disclosure. |
| Education readiness | LearnStack confirms live classroom and playback capabilities, coarse cohort consent, approved scope, operator access and an independent withdrawal exercise. |

The comparison records expansion as held pending those inputs. Reviewers can reproduce its local evidence with `npm run rehearse:education`. The local retirement path adds a shared registry fence, authority revocation, bulletin closure and resumable cleanup. It leaves M1 and both v1 wire contracts unchanged.
