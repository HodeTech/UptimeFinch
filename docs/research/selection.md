# Build and reuse decision

**For the owner.** Which capabilities justify engineering time? Keep HodeTech's interpretation, evidence, editorial approvals and public projection together. Integrate commodity delivery and outside checks. Use portable hosting if the edge design fails testing. Compare [market](market.md), [source audit](source.md), [cost](cost.md) and [technology](../architecture/technology.md), all reviewed 2026-12-19.

## Comparable designs

All three target the same two-region evidence, traffic rules, two languages, independent login and fallback, public page, component email and review trail. HodeTech owns UptimeFinch in all cases. A plan without raw time and scope evidence cannot replace M1.

| Design | Useful practice | Limitation and reversal test |
| --- | --- | --- |
| A · Workers, D1, R2, Queues, two small independent runners | Separate read artifact survives writer outage. Metered serving fits projected traffic. | Single database serialization and common edge control. Reject on stale publication, restore or location-policy failure. |
| B · Independent Linux deployment, PostgreSQL, static web host, same runners | Familiar database transactions, inspectable jobs and movable backups. | Patching, scaling and standby response stay with the team. Prefer with existing database coverage, mandatory placement or heavy writes. |
| C · HodeTech edge core with OpenStatus Cloud as regional source | Outsource fleet operations, retain page and evaluation. Keep Gatus as a self-operated probe substitute. | Starter costs more than both runners. Require supported per-location raw events including gaps and publication-independent access. Without that, use for staff corroboration only. |

## Weighted comparison

Recommendation scores 1 (poor) to 5 (strong), **judgment**, not benchmark results. Scope and attribution 30%, independent continuity 25%, small-team operations 20%, pilot infrastructure 15%, portability 10%. High weights protect the owner's two hardest constraints. Hard gates are uncoupled product traffic, independent communication, authorized scope and reproducible evidence, regardless of score. Managed generic pages and upstream consoles below are component screens, not ownership alternatives.

| Candidate | Scope | Continuity | Operations | Cost | Portability | Weighted / 5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 5 | 4 | 4 | 5 | 3 | 4.35 |
| B | 5 | 4 | 2 | 3 | 5 | 3.85 |
| C conditional | 4 | 4 | 5 | 2 | 3 | 3.80 |
| A with private Gatus runners | 4 | 4 | 3 | 5 | 4 | 3.95 |
| Uptime Kuma as console | 2 | 3 | 3 | 4 | 4 | 2.95 |
| Instatus Pro as communication layer | 2 | 4 | 5 | 3 | 2 | 3.25 |

Multiply each column by its fraction and sum. Scores assume tested fallback and viable service access for A–C. A one-point loss in both scope and operations costs 0.50, erasing A's advantage over B. With an existing staffed PostgreSQL service B could gain two operations points and two cost points, reaching 4.55. At a $50 pilot ceiling and verified full-fidelity export, C at cost 5 and scope 5 reaches 4.55 and can free a maintainer. With nobody available for host maintenance favor that verified managed path. A hosted editor such as Instatus can accelerate manual communication, but require verified export, data control and independent rights before integrating.

Excluded from full designs are repository scheduling (timing), stale or restrictive source options, incident orchestration suites requiring a second observation system and generic page plans without verified raw evidence. An unknown feature is a qualification risk, not a demonstrated absence.

## Disposition by capability

| Action | Scope and owner |
| --- | --- |
| Build | Product graph, redaction and mappings, M1 evaluator, correction trail, editorial access checks, bilingual public HTML and JSON, consent, outbox, audience and tenant audit. HodeTech owns behavior and fixtures. |
| Reuse | Maintained HTTP, identity and provider clients after version, license and runtime checks. Use a static renderer and platform primitives. Avoid forks. |
| Integrate | Two operator-managed runners, existing independent staff identity, managed storage and queues, [HodeConnect feedback after the hold](../integrations/hodeconnect.md), Grafana self-checks and manual AWS bulletin. Test supported contracts and replacement paths. |
| Defer | Gatus substitution until timing fidelity proven, hosted monitor ingestion until export qualified, public feeds until demand, paid model calls until capped, external SaaS until operational and legal review. |
