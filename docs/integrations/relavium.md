# Relavium Portal handoff · v0.2

**Proposed · 2026-12-19 · For Portal and StatusTide leads.** What can proceed independently? Reserve a bounded gateway check and an asynchronous, content-free export. Keep all product decisions local to Portal. See [contract v1 draft](../reference/contracts.md) for the wire agreement.

## Copy into a planning discussion

Portal can continue with a simulator and local counters. Agree the readiness predicate, UTC minute buckets, one outcome per physical route attempt, opaque route mapping revision, separate service identity per environment and maximum export lag. Publish nothing from a request handler. A dropped export must leave dispatch, settlement, checkout, sign-in and account-free bring-your-own-key (BYOK) use unchanged. StatusTide owns external checks, evaluation and page delivery. The designated Relavium communications owner alone authorizes incident text and subscriber notices. No dependency on a running StatusTide instance for development.

**Now** review the v1 fixture and proposed work below. **Later** provision scoped identities, verify the public family list and configure the independent address. **Before pilot** compare both ends at the same revisions, approve the measurement method, rehearse site and login loss, prove isolation and record an outside read. A link on Portal may be static. Never gate a product action on status.

## What the sources establish

The [2026-12-20 hosting review](../reviews/relavium-hosting.md) confirmed that the website and Catalog share one Helsinki origin. Track their outcomes separately. A common interruption does not establish Portal or gateway impact. The maintenance checks leave the website marker and the five-target pilot scope unchanged.

Checked the uncommitted `relavium-portal` planning tree on 2026-12-19. Initial SHA-256 prefixes for `product-decisions.md`, `docs/roadmap/tracking.md` and `docs/reference/operations.md` were `c05debade27a`, `faa49af281d0` and `c3bbd92a35ce`. Recheck before agreement. No endpoints or entitlements are evidenced.

- Decisions 73–76 set the internal monthly gateway target and separate provider attribution, optional individually quoted enterprise terms and future validation. The [calculation proposal](../reference/measurement.md) preserves these boundaries. Decision 88 leaves the cleared catalog variable.
- The domain proposal, `docs/pilot-launch-review.md` section 4 and `docs/architecture/operations.md` separate application and streaming ingress and require an outside path. This assignment selects StatusTide for `status.relavium.ai`. No delegation is assumed.
- `docs/architecture/request-lifecycle.md` and `docs/reference/inference.md` keep possible execution pending for reconciliation. A failed stream can still incur cost. StatusTide never dispatches, reconciles or authorizes fallback.
- Relavium `8803e991712e`, `docs/roadmap/phases/phase-5-managed-inference.md` R5-08 to R5-10 and R5-13 keep agents, tools, files, history and checkpoints local. Only a selected Managed request, potentially with context, travels via the gateway. Use the Phase 5 `.ai` proposal over legacy `.com` glossary examples, subject to R5-01 review.

## Cross-team map

**Material change since v0.1.** On the 2026-12-19 reread, Portal recorded the product choice in ADR-0006, added `docs/reference/statustide.md` and assigned checks in `docs/roadmap/handoffs.md` and `verification.md` supplement H. Rechecked SHA-256 prefixes in the order above are `b2f48ad4393e`, `6fd7f592a989` and `36bec9ea40fb`. Profile prefix `7954ae210e6d`. The profile cites v0.1. This v0.2 preserves the family fixture and adds the following coordination. Review both revisions together.

Pilot tasks remain Planned. P10-07 is Later. The right column describes evidence to agree under existing tasks, with no new Portal IDs or changes to prerequisites. Portal retains its own P00-07 entry decision.

| Portal plan and verified scope | Requested owner output |
| --- | --- |
| P01-03 consumer agreements | Exchange v1 examples including unsupported revisions, withdrawn mappings and gaps. |
| P01-05 environments, certificates, external status, provider simulator | Infrastructure owner reserves approved public targets, isolation, independent DNS and a reversal plan. |
| P01-06 availability, queue, first token, redaction, bounded probes, alerts and audit | Platform owner reviews a local-only readiness snapshot and asynchronous v1 export. Test a hung dependency and a full buffer. |
| P02 accounts and P03 publication | Distinguish a working login view from device approval and a reachable catalog from fresh inventory. Withdraw retired mappings. |
| P05-01 pools, P05-02 queue, P05-03 streams, P05-04 media | Gateway owner classifies upstream refusal, admission delay, final frame and job outcomes with no content. |
| P05-05 fallback, P05-06 cost reconciliation, P05-07 staged run | Keep attempt and logical totals distinct. Confirm ambiguous interruption cannot cause redispatch. Return redacted staging comparisons only. |
| P06 checkout and P07 lifecycle | Rehearse delayed payment, renewal and restored access with manual status only. |
| P08-01/02 dashboard and usage, P08-03 staff views, P08-04 support, P08-05 language and privacy, P08-06 plans | Check static links on sign-in, dashboard and support, separate staff authority and English/Turkish copy including scoped opt-out. No implicit publisher role. |
| P10-02 capacity, pricing, approved method, overlap test | Replay [vectors](../reference/examples.md) at 50, 150 and 300 streams and with one gateway absent. Benchmark export overhead and reconcile the external allowance separately. |
| P10-03 restore, operators, external status during loss | Simulate losing the site and Portal identity together. Record probe events, external publish and read times, delayed mail and recovery. |
| P10-04 full candidate | Match both actual revisions, names, active map and H1–H7 evidence. A simulator cannot replace this comparison. |
| P10-06 public opening after P10-05 | Verify independent status per `docs/runbooks/release.md`, coverage, release IDs and BYOK. Portal decides release. Keep its other purchase and candidate checks intact. |
| P10-07 first operating period | Reconcile actual gaps, false alarms, delivery lag and cost allocation. |

**Joint gates.** H1 attribution, H2 streams and families, H3 ingestion and H4 load belong to P10-02. H5 combined loss and H6 reverse outage belong to P10-03. H7 covers the integrated public experience at P10-04. Return a verdict per case, environment, fixture, map, method and candidate version. Mark missing results blocked at the consuming milestone, escalate to both owners and hold the affected release. P10-06 uses independent public and fallback reads with no test notice. See [traceability](../roadmap/verification.md).

**Proposed Portal coordination still open.** Confirm a separate website marker with the site owner. The cost baseline uses five automatic targets. Add the website as a sixth if approved or show it as manual. Align the profile's API history expectation with v1's current-state summary and linked HTML history. If machine-readable history is required, negotiate an additive bounded reader before P10-04. Get approval before displaying numeric public performance or percentages. Until then use state, scope and time only.

Use Portal's `docs/runbooks/incident-response.md` and `recovery.md` for mitigation, writer safety and financial verification. Status publication cannot resume service. A failed StatusTide readiness review goes to both owners for a launch decision, never into an inline runtime check.

## Example configuration and responsibilities

One production page with Relavium branding. Order the impact notice, current checks, family details, next maintenance, history and subscription controls. Staging uses simulated routes and a separate private audience.

| Group → public components | Signal producer and calculation | Boundary |
| --- | --- | --- |
| Access → Website, Portal, Sign-in, Account API, Model catalog | Website manual pending approval. Outside runners check Portal marker, login entry, API readiness and catalog marker | Label entry reachability narrowly. Portal operators validate actual account actions separately. |
| Commerce → Billing | Portal counts eligible checkout outcomes privately and reports confirmed disruption | Manual status with timestamp until an approved aggregate exists. No live payment probe. |
| Managed → Gateway, Streaming, Media jobs | Outside runners check bounded gateway readiness. Gateway emits aggregate completion and interruptions per operation class | Only cleared media such as image generation if qualified. Acceptance of a job is insufficient. |
| Families → Family A, Family B | Portal maps private deployments to opaque route keys and approved public labels. StatusTide evaluates each route, then rolls up | Fictional labels. No upstream pool, pricing, region contract or credentials on the page. |

Portal computes queue and performance distributions and partitions terminal outcomes. Its exporter submits buckets including explicit zeros. StatusTide computes time, coverage and request ratios, retains private route indicators and automatically renders scoped observations. A product operator owns the map, a responder investigates, and an independently authenticated publisher approves narrative and corrections. A Family A subscription includes explicit Family A impact, including a gateway incident whose reviewed audience names that family. Family B alone receives none of A's isolated updates.

## Fixture and failure timeline

Use a synthetic production-shaped dataset in isolation. Set an active map with one route per family, two independent successful gateway observations every minute and a healthy baseline. At 10:00 and 10:01 UTC each Family A bucket has 20 upstream failures from 20 eligible attempts. B completes 20 of 20 each minute. At the second finalized bucket A is unavailable, Gateway and B operational. The responder opens one investigation. A publisher may say “Family A requests are failing. Other families remain available.” Three consecutive clean buckets from 10:02 through 10:04 allow recovery and a separate resolution. No provider is named.

Producer acceptance requires one interrupted stream after first output to contribute one failure and no completion, even on reconnect. A duplicate acknowledgement cannot trigger a new attempt. Consumer acceptance requires the same export twice to count once, a conflicting duplicate to fail and a missing bucket to lose coverage. Reject a staging key on production and unmapped revisions. Compare exact expected states with the contract fixtures.

If Portal goes dark, independent checks continue, silent series become unknown and operators can publish. If StatusTide fails, drop expired telemetry after bounded local buffering and retain Portal's own measurements. Use the [independent bulletin](../runbooks/continuity.md). Do not backfill silence with success.

## Onboard after authorization

1. Assign the above roles and two independent recovery custodians. Submit a separate [manifest](../reference/onboarding-manifest.md) for each intended environment. Start from the [local example](../../fixtures/onboarding/relavium.json) and obtain approval for the actual hosts, release map and public labels.
2. Run the fixture against a local sink and an isolated consumer separately. Exchange revision and redacted counts, then test end to end. Keep the sink as the parallel fallback.
3. Verify fallback discovery, opt-out, translation, loss and withdrawal drills. Obtain both owners' release records. Follow [shared onboarding](onboarding.md) for changes or retirement.

## Synthetic reference handoff · 2026-12-19

The local producer uses `review-map-one` and `review-portal-one`. It exposes fictional Family A and Family B labels, four qualified Managed aggregate series, and five simulated two-region readiness targets. Website and Billing remain manual. Unsupported media is excluded. The health adapter reads a precomputed admission snapshot and returns unready at fifteen seconds without refresh. The asynchronous buffer is independent of dispatch and retries with the same event identity.

This review reread the uncommitted Portal planning files `docs/reference/statustide.md`, `docs/decisions/0006-statustide.md`, `docs/roadmap/handoffs.md` and `docs/roadmap/verification.md`. SHA-256 prefixes are `7954ae210e6d`, `41a99af5078b`, `e1411910c3ce` and `ace0ea898bef` respectively. The checkout supplied no committed candidate. Use the [local evidence register](../roadmap/implementation-evidence.md) for command results.

At the paired review, confirm the actual approved offer map, readiness refresh ownership, withdrawn keys, safe media and the current API plus HTML history boundary. Compare the same isolated fixture, including interrupted output, against one pinned candidate per producer and consumer. Pause a mismatched exporter with no effects on product traffic, BYOK or settlement. The StatusTide simulator does not establish actual Portal behavior.
