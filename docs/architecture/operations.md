# Operating envelope

**For the future service owner.** What will prove readiness? Demonstrate publication and recovery under isolated loss, then monitor the same signals in service. All targets below are validation hypotheses, independent of Relavium's objective. Next [failure procedures](../runbooks/continuity.md).

## Service hypotheses

| Indicator | Proposed test and response |
| --- | --- |
| Reader reachability | Over a calendar month count successful 200 responses with correct page identity / scheduled external reads. Trial ≥99.9%, missing reads counted as unverified and separately disclosed. Measure fallback separately. No contractual target. |
| Observation freshness | At least 99% of expected slots visible by start + 210 seconds in a day. Measure receipt, cutoff, worker lag and outside read separately. Repeated cutoff misses trigger coverage response. |
| Publication | Test 95th percentile ≤60 seconds from approved commit to fresh read in both regions, over at least 20 rehearsals. Include failures as misses, never censor. Emergency bulletin visible within 15 minutes of an assigned publisher declaring failover. |
| Recovery | Hypothesize ≤60 minutes of private data loss from hourly off-site checkpoint age and ≤4 hours to verified core restoration from loss. Hold mail until current suppressions, privileges and delivery receipts agree, even beyond this window. |
| Messaging | With confirmed quotas, 95% of eligible pilot intents submitted within five minutes of projection. Track refusals, queue age, ambiguous sends, bounces and opt-out races separately. |

Use UTC clocks. For percentiles apply M1 nearest rank. At small counts show individual times. Hypotheses presuppose assigned coverage. If staffing gaps remain, disclose operating hours and hold the public pilot pending an acceptable escalation plan.

## Capacity and alarms

Plan to the [cost workloads](../research/cost.md). Qualify a 10× normal intake burst for five minutes, complete reordering of a closed slot, 20 concurrent probe starts per runner and at least 120 public requests/s sustained during a simulated wave with short 1,200/s bursts. These are external trial loads. The local reference measured paced and queued in-process reads, durable intake receipts and modeled costs. See [local evidence](../roadmap/implementation-evidence.md#step-7--qualification-accessibility-and-opening). Capture tail latency, queue depths, database busy time, memory, location misses and cost deltas. Include cold caches.

- Duty responder watches outside failures, probe skew and missing slots. Trigger on a single missed runner or a stale page. Verify using a second vantage. Clear on three fresh cycles. A missing watchdog heartbeat goes to an independent staff route.
- Platform operator watches oldest unprocessed cursor, failed projection and recovery checkpoint age. At a minute of cursor lag or checkpoint older than an hour, isolate the failed job, protect live evidence and defer noncritical history. Retry bounded batches by fence. A stale snapshot takes precedence over a green dashboard.
- Delivery operator watches dead letters, feedback gaps, uncertain submissions, rising complaints and oldest due age over five minutes. Pause sending on suppression uncertainty. Prioritize opt-out writes and incident publication over fan-out. Record recovery checks.
- Administrator reviews storage and cost weekly, access monthly and before changes. At 70% of hard capacity test compaction and partitioning. Bound per-scope ingestion, preserve interactive writes and return explicit overload for unsaved events. Never sample away failures.

## Backups and releases

Create encrypted consistent logical checkpoints daily with a source revision and checksum, plus hourly ordered change segments to a different provider and separate account from bulletin publishing. Include configuration, audit, consent generations, removals, delivery receipts, evidence and watermarks. Retain independent deletion and revocation evidence. Never back up plaintext tokens. Keep a recovery key and dependency inventory outside both primary services. Validate export consistency under concurrent writes. If exports stall writes, capture a revisioned application journal with bounded reads. Local point-in-time restoration complements the external copy.

Rehearse monthly isolated restoration, after storage changes and before opening. Record actual lag, missing interval, cost, permissions and message reconciliation. Test rollback of readers, evaluator and producers separately. Use an old-compatible read window before retiring fields. Follow [release review](../runbooks/release.md).
