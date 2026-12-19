# ADR-03 · Approve communications separately

**Proposed · 2026-12-19 · Communications owner.** Should a measurement send mail? Use a separate approved event and a durable per-recipient ledger.

**Context.** A one-minute failure may be real but local. An operator might correct scope after subscribers already received an update. The [source review](../research/source.md) shows why monitor retry and subscriber delivery require separate evidence.

**Choice.** Keep [cases and reports](../reference/states.md) distinct. Commit intent, confirm public projection, then queue [delivery](../reference/delivery.md). Recheck suppression immediately before dispatch. Reconcile uncertain submissions.

**Alternatives and consequences.** Automated supplier reposts risk disclosure. Fully manual mail loses deduplication and consent evidence. The chosen approach requires an accountable publisher and a delay-tolerant outbox. A provider timeout can leave an unresolved receipt.

**Validate.** ST-01-04 and ST-04-03 must prove conflicting edits, corrections, revocation and crash recovery. Reopen if operators cannot meet the communication window or provider feedback is inadequate.
