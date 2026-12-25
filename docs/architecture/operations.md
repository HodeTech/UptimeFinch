# Operating envelope

**For the future service owner.** What will prove readiness? Demonstrate publication and recovery under isolated loss, then monitor the same signals in service. All targets below are validation hypotheses, independent of Relavium's objective. Next [failure procedures](../runbooks/continuity.md).

## Service hypotheses

| Indicator | Proposed test and response |
| --- | --- |
| Reader reachability | Over a calendar month count successful 200 responses with correct page identity / scheduled external reads. Trial ≥99.9%, missing reads counted as unverified and separately disclosed. Measure fallback separately. No contractual target. |
| Observation freshness | At least 99% of expected slots visible by start + 210 seconds in a day. Measure receipt, cutoff, worker lag and outside read separately. Repeated cutoff misses trigger coverage response. |
| Publication | Test 95th percentile ≤60 seconds from approved commit to fresh read in both regions, over at least 20 rehearsals. Include failures as misses, never censor. Emergency bulletin visible within 15 minutes of an assigned publisher declaring failover. |
| Recovery | Hypothesize ≤60 minutes of private data loss based on independently verified off-site checkpoint age and ≤4 hours to verified core restoration from loss. Hold mail until current suppressions, privileges and delivery receipts agree, even beyond this window. |
| Messaging | With confirmed quotas, 95% of eligible pilot intents submitted within five minutes of projection. Track refusals, queue age, ambiguous sends, bounces and opt-out races separately. |

Use UTC clocks. For percentiles apply M1 nearest rank. At small counts show individual times. Hypotheses presuppose assigned coverage. If staffing gaps remain, disclose operating hours and hold the public pilot pending an acceptable escalation plan.

## Production performance budgets

**Proposed · 2026-12-21.** Use these additional targets for the [A1 comparison and A4 qualification](../roadmap/current.md#traceability). They apply to the intended production paths. Contractual commitments require a separate review. Preserve the service hypotheses above.

| Surface | Budget | Measurement |
| --- | --- | --- |
| Public reader | Time to first byte p95 < 200 ms | The 200 ms internal histogram alarm is an early operational signal. Measure external latency separately. External HTTPS request start to first response byte for a correct, current representation. Separate regions, warm and cold connections and CDN hits and misses. |
| Portal reads | p95 < 250 ms | Ingress to complete response for ordinary list and detail calls, by endpoint, with representative authorized data and bounded pages. Measure customer and workforce paths separately. |
| Portal writes | p95 < 500 ms | Ingress to durable receipt for ordinary commands. Show queue completion, provider latency, exports and end-to-end publication separately. |
| Website and portals | Mobile and desktop p75 LCP ≤ 2.5 s, INP ≤ 200 ms and CLS ≤ 0.1 | Follow the [experience measures](../product/commercial-experience.md#quality-measures-and-release-evidence) for eligible samples. Include the public reader where applicable. Keep lab results separate from field samples. Report missing interactions as unmeasured. |

LCP measures when the largest visible content appears, INP measures responsiveness to interaction and CLS measures layout shifts. [Web Vitals guidance](https://web.dev/articles/vitals) checked 2026-12-21. Record the transfer budget for the 50-component reader and the separately measured optional assets. Retain the [usability and accessibility criteria](../product/commercial-experience.md#quality-measures-and-release-evidence).

### Comparison method

The [two-sponsor workload](../research/commercial-costs.md#pooled-workload) assumes six targets at two locations and ten aggregate streams every minute. This yields `6 × 2 + 10 = 22` expected observations per minute, 31,680 per day, 950,400 per 30 days and 11,563,200 per 365 days. The annual figure uses 365 days directly. These are logical observations before retries, storage overhead, rollups or retention. Model 200,000 public reads per 30 days separately from the incident peaks below.

1. Freeze build, schema, dataset, retention, regions, runtime size, pool and worker limits, feature flags and test duration before comparing candidates. Record which provider services and caches are included. Measure both sponsors plus the [larger commercial scenarios](../research/commercial-costs.md#pooled-workload).
2. Run steady load, the burst cases below, cold start, customer A replay during customer B publication, backup, DNS or issuer loss and scoped recovery. Capture attempted and completed counts, timeout and error rates, p50, p95, p99, scheduling delay, recovery time and resource peaks per scenario. Preserve failed and incorrect responses as misses. Report overload behavior separately. A fast incorrect response always fails correctness.
3. Compare quota headroom, data location, private host and provider costs, backup and standby, domain and sender charges, support, on-call time and cost per tenant. Show both allocated and incremental staging cost. Keep the original pilot allowance and commercial budget separate. Averages cannot override [isolation or continuity holds](commercial-assurance.md#hold-criteria).
4. Record the build, per-region sample sizes, limiting resource, corrective action and retest in a [release record](../templates/release.md). A small or missing sample remains unverified. The [local reader measurements](../evidence/journey-evidence.md#verification-on-the-local-machine) exclude external network and hosting effects.

## Capacity and alarms

Plan to the [cost workloads](../research/cost.md). Qualify a 10× normal intake burst for five minutes, complete reordering of a closed slot, 20 concurrent probe starts per runner and at least 120 public requests/s sustained during a simulated wave with short 1,200/s bursts. These are external trial loads. The local reference measured paced and queued in-process reads, durable intake receipts and modeled costs. See [local evidence](../evidence/implementation-evidence.md#step-7--qualification-accessibility-and-opening). Capture tail latency, queue depths, database busy time, memory, location misses and cost deltas. Include cold caches.

- Duty responder watches outside failures, probe skew and missing slots. Trigger on a single missed runner or a stale page. Verify using a second vantage. Clear on three fresh cycles. A missing watchdog heartbeat goes to an independent staff route.
- Platform operator watches oldest unprocessed cursor, failed projection and recovery checkpoint age. At a minute of cursor lag or checkpoint older than an hour, isolate the failed job, protect live evidence and defer noncritical history. Retry bounded batches by fence. A stale snapshot takes precedence over a green dashboard.
- Delivery operator watches dead letters, feedback gaps, uncertain submissions, rising complaints and oldest due age over five minutes. Pause sending on suppression uncertainty. Prioritize opt-out writes and incident publication over fan-out. Record recovery checks.
- Administrator reviews storage and cost weekly, access monthly and before changes. At 70% of hard capacity test compaction and partitioning. Bound per-scope ingestion, preserve interactive writes and return explicit overload for unsaved events. Never sample away failures.

## Backups and releases

For the shared deployment use the [half-hourly SQLite checkpoint and independent verification](../runbooks/shared-cx33.md#interruptions-and-recovery). Keep private inventories scoped to UptimeFinch and preserve independent authority through restores. No continuous point-in-time recovery claim follows.

For a future segmented archive, create encrypted consistent logical checkpoints daily with a source revision and checksum, plus hourly ordered change segments to a different provider and separate account from bulletin publishing. Include configuration, audit, consent generations, removals, delivery receipts, evidence and watermarks. Retain independent deletion and revocation evidence. Never back up plaintext tokens. Keep a recovery key and dependency inventory outside both primary services. Validate export consistency under concurrent writes. If exports stall writes, capture a revisioned application journal with bounded reads. Local point-in-time restoration complements the external copy.

Rehearse monthly isolated restoration, after storage changes and before opening. Record actual lag, missing interval, cost, permissions and message reconciliation. Test rollback of readers, evaluator and producers separately. Use an old-compatible read window before retiring fields. Follow [release review](../runbooks/release.md).
