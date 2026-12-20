# Reference implementation plan

**For the implementation and review agents · 2026-12-19.** How do the 25 planned rows become reviewable software without pretending external gates have passed? Build a portable reference service described in [ADR-05](../decisions/05-portable-reference-runtime.md), [ADR-06](../decisions/06-independent-staff-identity.md) and [ADR-07](../decisions/07-public-numeric-approval.md), verify each locally implementable acceptance scenario with deterministic and integration tests, and label every local result separately from live operational evidence. The [task register](tasks.md) remains the authoritative row list and [verification](verification.md) the release matrix.

**Status · 2026-12-20.** All eight local steps are complete. Use the [evidence register](implementation-evidence.md) for results and the [commercial checklist](commercial-readiness.md#delivery-phases) for remaining acceptance. [A1–A5](production-architecture.md) plans the production engineering work separately.

## Scope and authority

- Row scope: ST-00-01 through ST-06-03, grouped into the eight delivery steps below. No row is dropped or silently deferred; local deliverables cover only the locally implementable acceptance scenarios, and external-only evidence is named and kept blocked.
- Data scope: synthetic people, addresses, hosts, observations, incidents and classroom cohorts only. No real subscriber address, real probe, paid inference, live domain proof, production credential or external message.
- Branch policy: all work stays on `development`. Review fixes and implementation commits are committed there; a pull request is opened for owner review at the end.
- Review policy: each step has an implementation commit, an independent multi-lens review round, verified fixes, a second independent multi-lens review round and verified fixes before the next step. Findings without a reproducible impact are recorded as rejected rather than fixed speculatively.

## Documentation review actions · 2026-12-19

| Finding | Action |
| --- | --- |
| Repository authorization and `README` described a planning-only tree. | Recorded the owner delegation in [owner decisions](../reviews/owner.md), updated [agent guidance](../../AGENTS.md), [root overview](../../README.md) and [contributing](../../CONTRIBUTING.md), and added the plan to the [documentation map](../README.md). |
| D01–D10 recommended defaults had no disposition for a build. | Recorded local build dispositions that adapt or defer each recommendation in [owner decisions](../reviews/owner.md#implementation-dispositions--2026-12-19). |
| Edge hosting cannot be executed without provider accounts while M1 and contract rules still need proof. | Added [ADR-05](../decisions/05-portable-reference-runtime.md) for a local synthetic reference runtime with one store per environment and replaceable adapters, distinct from production hosting. |
| Independent staff identity and workload credentials require concrete testable semantics. | Added [ADR-06](../decisions/06-independent-staff-identity.md) covering MFA, secure cookies, grants, fresh verification, one-time dual-control approvals, 2-of-2 recovery, bootstrap, workload tokens and the separate bulletin credential. |
| The first M1 slot fixture cites a prior qualifying bucket that the row does not itself produce. | Clarified the [fixture preamble](../reference/examples.md) so implementations seed that earlier bucket explicitly. |
| Public numeric claims needed a concrete gate aligned with D04/D05. | Added [ADR-07](../decisions/07-public-numeric-approval.md): versioned per-page approval, dual-controlled admin command, default off, HTML-only percentages at `N ≥ 20`, JSON unchanged. |
| Delivery, privacy and release rules assume external provider behavior that is unavailable locally. | Define adapter contracts and local sinks; mark provider, identity, domain, privacy and opening gates unverified until external evidence exists. |
| Evidence and dependency manifests had no named home. | Created the [implementation evidence register](implementation-evidence.md) and [dependency manifest](../architecture/dependencies.md). |

## Architecture summary

- Pure domain layer: time and RFC 3339 arithmetic, M1 raw classification, dependency propagation, display streaks, group roll-up, history arithmetic, editorial lifecycle and permission checks. No clock, network or database types.
- Application layer: scoped registry, grants and audit, ingestion, evaluation cursor and projection, editorial commands, subscriptions and consent, delivery ledger and suppression, alerts and cases, domain bindings, archive and restore, release evidence.
- Infrastructure adapters: one SQLite transactional store per product environment plus a narrow restricted registry, atomic versioned file snapshot store, encrypted file archive, local mail sink and feedback signer, synthetic DNS resolvers, local independent staff identity, server-rendered HTML and Hono HTTP routes.
- Public reader: sanitized projection only, host-bound cache keys, conditional ETag, expiry enforced on every read, no-script HTML and `/v1/status` JSON.
- Staff surface: independent sign-in, environment/page banner, role-aware navigation, evidence and case views, draft preview by locale and channel, explicit publish approval, conflict reconciliation and separate projection/mail status.
- Operations: seed and synthetic fixtures, LocalRunner and product exporter tools, drills for H1–H7 and combined loss, load and cost probes, release gate assembler, opening readback and rollback, archive verification.

## Delivery steps

| Step | Tasks | Main deliverable | Acceptance focus |
| --- | --- | --- | --- |
| 1 | ST-00-01, ST-00-02, ST-00-03 | Project scaffold, decision records, deterministic M1 engine, vectors and contract fixtures | Month arithmetic, intervals, union, gaps, thresholds, latency, revisions and display recovery |
| 2 | ST-01-01, ST-01-02, ST-01-03, ST-01-04 | Registry, audit, versions, public reader, staff access, editorial publication | Isolation, cold/expired reads, no-script output, MFA and roles, conflicts and corrections |
| 3 | ST-02-01, ST-02-02, ST-02-03 | Scoped ingestion, evaluator and projector, cases, alerts and internal release | Duplicate/conflict/expired evidence, regional fault, late replay, stale projector, dedup cases |
| 4 | ST-03-01, ST-03-02, ST-03-03 | Relavium mapping, staged exporter, readiness target and customer story | Approved labels, stale maps, interruption/silence/retry/full buffer, family-only disruption |
| 5 | ST-04-01, ST-04-02 | Maintenance, history, corrections, bilingual accessible pages, page-specific consent | Overlap, empty history, time zones, EN/TR fallback, verification, withdrawal and deletion |
| 6 | ST-04-03, ST-04-04, ST-04-05 | Delivery ledger and feedback, domain/watchdog/bulletin, archive and restore | Duplicate queue, bounce, opt-out races, uncertain receipts, host proof/rebind, restore gaps |
| 7 | ST-05-01, ST-05-02, ST-05-03, ST-05-04 | H1–H7 drills, load/cost metrics, isolation and accessibility review, candidate release and opening | Combined loss, two-product denial, release hold, separate opening authority and rollback |
| 8 | ST-06-01, ST-06-02, ST-06-03 | First-period review, LearnStack exporter and privacy gate, onboarding and retirement | Classroom cohort, small-cohort suppression, alias isolation, retirement and final documentation |

## Evidence policy

Local test output is recorded as **local synthetic evidence** in the [evidence register](implementation-evidence.md) with the command, revision and observed result. It satisfies only locally implementable software acceptance. External conditions remain **blocked** or **unverified** in the [evidence matrix](verification.md) and any release record until an authorized operator produces them: live hosts, production identity, provider quotas, external probes, real privacy review, real notice delivery, human EN/TR comprehension and screen-reader/keyboard trials, paired Portal/consumer revisions for H1–H7, real classroom cohort and education-operator evidence, and public opening. All eight steps produced local software and fixture evidence. The joint and external acceptance criteria still require separately authorized evidence.
