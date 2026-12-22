# Documentation review · 2026-12-19

**For the owner and next engineer.** Is the package ready for design review? Yes. Is the service qualified? No. This is a review of written material and synthetic examples only. Begin with the [owner decisions](owner.md), [Portal handoff](../integrations/relavium.md) and [gates](../evidence/verification.md).

## Review scope

Checked the repository inventory, local source revisions, authority boundaries, evidence labels, market and vendor citations, numerical examples, architecture, workflow guidance, delivery estimates and reader paths. The newcomer path runs from the root overview to the decision brief and register. The outage path goes directly to [continuity](../runbooks/continuity.md) and [communication](../runbooks/incident.md) without requiring the research report.

The initial UptimeFinch checkout had no commits or authored files and a configured HodeTech/UptimeFinch origin. No fetch or remote write was needed. Inspected Portal's uncommitted planning files before and after its parallel update. The handoff records both sets of source fingerprints. Relavium advanced from `8803e991712e` to `eed055cb832f` during review. The Phase 5 plan, glossary and agent guidance compared unchanged at those revisions. LearnStack remained at `730ee8a8e0d7`. No sibling edits were made here.

## Corrections made

| Finding | Disposition |
| --- | --- |
| The early Portal map predated ADR-0006 and new joint checks. | Revised the [brief to v0.2](../integrations/relavium.md) and reconciled P01 through P10 and supplement H. Portal still cites the earlier input. Require a paired revision check before acceptance. |
| A cached public response could outlive a component's last valid observation. | Bound [v1 expiry](../reference/contracts.md#public-read) to the earliest evidence transition, including a concrete 10:05:04 UTC example. Recompute on read. A fresh edit cannot imply a fresh signal. |
| A correction declaring a bucket incomplete could leave an older complete revision counted. | [M1](../reference/measurement.md) selects the newest valid revision, including gaps. Added delayed recovery to the [examples](../reference/examples.md). |
| A provider status search result was an unstable history URL. Generic plan cards obscured component and region constraints. | Replaced the link with two incident permalinks and added [contract checks](../research/market.md#contract-checks-that-affect-the-short-list) for OpenStatus, Instatus, UptimeRobot and Statuspage. |
| Preference links on a reassigned hostname risk sending old tokens to a new owner. | [Subscription links](../reference/delivery.md) use a controlled service host and scoped generation. Preserve removal after retirement. |
| A public readback cannot be evidence before activation. | Split the R12 decision from post-activation verification. Both remain required to declare opening complete. |

## Tabletop walkthroughs

These are **expected** results from tracing the written rules. No fault injection, product request or subscriber message occurred.

| Scenario | Visitor and subscriber | Responder, publisher and product behavior |
| --- | --- | --- |
| Full Hetzner outage | Independent readings fail. The first failed pair warns, second confirms. Dependent routes inherit the outage. Silent unrelated series show unknown. Approved scope controls notices. | Staff use independent access, identify site impact, publish and read from outside. Product recovery stays with Portal. No alarm authorizes a charge. |
| Portal sign-in unavailable | Login entry may appear reachable. A separate approved notice explains failed account access. Status remains accessible. | Responder compares controlled device evidence. Publisher needs no Portal role. A direct-key client remains independent. |
| Single upstream failure | Family A fails, B and gateway remain operational. Only the reviewed A or page audience gets a notice. | Correlate counts, retain private supplier details and compare gateway and route unions. Supplier bulletin alone cannot publish. |
| Interrupted stream | Partial output contributes a failure, visible impact follows qualifying buckets. No instruction to retry a paid request. | Portal maintains pending financial evidence. Lookup does not redispatch. UptimeFinch records the aggregate once. |
| Collection lost | No green default. Show age, gaps and last approved update. | Check both runner and exporter evidence, open coverage case and maintain communication independently. |
| Recovery arrives late | The page remains uncertain or recovering until fresh confirmation. History can change with an annotation. | Recalculate the permitted edition, never replay resolution or restart an old case automatically. |
| Duplicate alert and worker retry | One case per symptom and one matching ledger intent. No second send on ambiguous receipt. | Check uniqueness, lease fence and provider evidence. Keep uncertainty visible internally if submission cannot be proved. |
| Domain change | Disputed or old hosts deny access. A working fallback remains discoverable from prior communications. | Custodian revokes old binding and cache generation, waits, reproves control and checks two sites. No transferred consent. |
| Opt-out during retry | A later attempt stops. Previously submitted mail may still arrive. | Worker rechecks current consent and suppression, cancels the old generation and records why. |
| Partial classroom outage | Joining in one safe cohort fails while enrollment and content work. Only relevant subscribers receive updates. | Education staff verify join completion separately from token issue. Suppress small cohorts at source. No school name, student or private room is needed. |
| Status control, queue or mail failure | Dated snapshot, explicit unknown on expiry and independent bulletin. Delivery may lag. | Freeze unsafe effects, use preassigned emergency access, reconcile observations, revocations and receipts before resuming. Product work continues. |

## Isolation review

Trace an identical page alias, component key and email in two synthetic products. Independent bindings, scoped storage, approved page keys and grants prevent one product from writing another's report **by design**. A queue worker must load the intended page and consent generation, never derive scope from an email or payload field. A cache miss cannot default to another product. Shared impairment requires separate evidence and authorization per product. Global safety suppression can prevent sending but cannot transfer a subscription or reveal another membership.

Repeat the test with a retired host, attempted foreign export, removed staff member, restored stale subscription and swapped job. Expected results are denial, an audit record and zero foreign effects. The [education guide](../integrations/learnstack.md) stands alone using the shared event unit and permission model. No model-specific core branch is needed in the design. Actual guarantees require ST-05-02 and ST-06-03.

## Static checks and limits

- Checked local Markdown destinations, heading fragments, reachability from the root, table column counts, fences, prohibited local paths, file scope and untracked inventory. Parsed four fenced JSON examples. Syntax-checked all six Mermaid blocks with the existing Mermaid 11.16.0 parser. Visual rendering in GitHub was not checked.
- Checked five Markdown workflow files with the existing skill validator. Reviewed their normal and stop paths against the examples above. No operational automation ran.
- Checked 25 unique planned tasks, dependency closure and cycle freedom, effort sums, critical path, 13 required outcomes and three deferred rows. Matched cited Portal and client task IDs against the Portal register. Recomputed selection scores, downtime and percentages, inference volume and all three modeled monthly totals.
- Reviewed dated public pages and pinned source files for supporting claims. Public documentation and list prices can change. No authenticated entitlements, paid quotas, legal terms, zone ownership or live API behavior were verified. OpenRouter exposed a script shell and interactive browser access was unavailable. Some plan icons and subscriber ceilings remain unverified. This was not an exhaustive remote URL availability test.
- No runtime, integration, load, accessibility, restoration or security tests ran. The repository contains planning Markdown only. No operational integration, paid call, message, deployment, staging or commit was performed.

## Residual findings

| Severity and impact | Accountable role | Evidence or decision needed |
| --- | --- | --- |
| Critical before launch · shared failure could silence both channels | Platform and communications leads | D03 and D08. Independent publisher, alternate, DNS, backup address, simultaneous loss and readback evidence. |
| Critical before real data · isolation and consent remain unproved | Privacy and security leads | D07. Processor and geographic review, current suppression after restore, paired negative results and erasure evidence. |
| High · readiness proxy may miss a broken admission path | Gateway and reliability leads | D04–D06. Joint predicate, labels, low-traffic thresholds, website coverage, history interface and H1–H4. |
| High · estimates rely on capacity and staffing | Owner and release lead | D01–D02. Validate host sizes, quotas, transfer charges, actual cost, external waits and people. No contract or date commitment. |
| Medium · optional reuse or expansion could change obligations | Maintainer and education owner | D09–D10. Exact dependency rights, cohort safety, classroom readiness and any commercial approval. |

Next review [ST-00-01](../evidence/pilot-register.md#validate) under new authorization. Keep all implementation evidence separate from this review.
