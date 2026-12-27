# ADR-15 · Publication receipts and subscriber authority

**Proposed · 2026-12-21 UTC · Messaging and Privacy.** Local scope under [ADR-14](14-cx33-release.md). [Phase 01](../roadmap/phase01-subscriptions-and-notifications.md) · [Delivery rules](../reference/delivery.md) · [Retention](../architecture/data.md#retention-proposal)

## Decision

The sole writer owns the page, consent and outbox transactions. Each active claim gets a non-reusable binding. Distinguish an explicit service rename from retirement and creation. Map legacy names once within their page, reject ambiguity and keep historical mail disabled. The public snapshot gains a page alias and binding. A separate HTTPS origin owns enrollment. A visitor needs neither a portal session nor JavaScript.

Allocate publication order at approval. Persist the exact candidate before replacing the file. Validate the representation with the reader's rules and compare the switched bytes before committing the receipt, visible sequence and eligible revisions together. A pending switch fences activation and dispatch. On interruption finish that exact switch or withdraw it on loss of authority. Refreshes and translations have no independent audience.

Store encrypted destinations separately from per-page keyed lookups. A verification consumes one current challenge and records the visible boundary. Each enrollment has an opaque generation. A consent revision can only reduce outstanding work. A broader request requires new proof. A delayed cursor must reproduce publication-time membership, including original scope for a correction or resolution, then intersect current permission. Use one email intent per revision and generation. Only the current authorized publisher can opt in. No monitoring, replay or translation action opts in.

Keep removals, deletion receipts and sending-identity suppression in a restricted journal outside the platform restore set. A small independent endpoint can append revocations while the writer is stopped. Serialize its decision with the last check before handoff. Acknowledgement requires durable storage. A database restore cannot reinstate contact authority. Unavailable or mismatched journal evidence holds new effects. Host loss still requires independent custody and recovery verification in phase 06.

Reserve platform capacity and commit the attempt before I/O. A lost reply occupies capacity and blocks automatic repetition. Reconcile by correlated, authenticated evidence or require two fresh independent administrators for permanent cancellation and a separate decision to resume. Subscriber transport, controls and credentials are separate from account access. Only intercepted synthetic transport is in scope. Provider traffic, personal data and production use remain held.

## Alternatives and review

A timestamp cannot order two actions at the same instant. A label cannot distinguish a replacement. A writer-only removal queue fails during a restore. A separate journal adds a failure mode and requires reconciliation across stores. Commit the restrictive decision first, tolerate repeated application and never assume an atomic commit across WAL databases. Keep public reads independent throughout. Reassess physical isolation, durable off-host copies, queue latency and paid providers at the [hosted gates](../roadmap/current.md#acceptance-register).

Reviewed against ADR-03, ADR-04, ADR-13, ADR-14, the draft v1 and the continuity and delivery runbooks. This extends the packaged manual surface only. No v1, M1, BYOK or Portal producer change. Install the compatible reader and recovery tools first. Stop sending and enrollment on discrepancy. Preserve revocation and deletion, recheck receipts in quarantine and use a compatible corrective writer after new writes. An older checkpoint alone cannot restore authority.

## Review outcome · 21 December 2026

[Two implementation steps and four review rounds](../evidence/phase01-subscriptions.md) support the local design. The subscriber protocol is internal v1. The platform migrates through v4 and v5. A separate journal v1 is required. Hosted acceptance remains proposed.

A journal commit precedes activation. Compare the writer's journal marker, latest recorded witness, revocation cursor, handoff token and pinned sending identity. A missed handoff across a restore blocks ordinary resumption. Keep a restricted connection between an accepted report and an active generation beyond short-lived transport metadata. Require uninterrupted matching permission from the original publication. Expire that connection on withdrawal. This allows a long incident to close without keeping the message body or reusing revoked consent.

Adjustments require separate evidence and a new two-person decision. A late acceptance still counts once. The permanent cancellation continues to prohibit a repeat. These controls add a second durable store, per-attempt writes and reconciliation work. [Recovery](../runbooks/delivery.md#packaged-recovery) preserves independent removal while any ambiguity is investigated.

## PR 3 review · 22 December 2026, Istanbul

[Remediation evidence](../evidence/pr-3-remediation.md) updates this proposed local design. Platform migration v6 separates proof freshness from a change of authority. An invisible revision gets a durable superseded decision. The reader retains public availability and hides the enrollment link when the optional readiness signal expires. A separate withdrawal origin process accepts removal first, with the writer as a connection fallback.

Journal v2 keeps the suppression namespace independent of subsequent sender changes. Preserve the original namespace during a v5 upgrade. Record the handoff chain and opaque target before transport, then record definitive outcomes. Reconcile missing units and post-checkpoint changes to reservations against independent evidence under a sender pause. Bind two decisions to the exact proposal, require a new checkpoint on sender change and resume separately. A rollback must preserve compatible journal custody. Reject a release with an incompatible withdrawal fallback before switching services.

Privacy review requires an exact domain grant, original receipt scope, two staff, one named purpose and matching evidence. Global suppression retention uses a separate duty. Neither action reconstructs a destination. Review boundaries and failure cases are in the [runbook](../runbooks/delivery.md#sender-and-checkpoint-decisions). The hosted email hold and hosted gates remain in force.
