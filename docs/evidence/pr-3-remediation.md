# PR 3 · Subscription review follow-up

**22 December 2026, Istanbul · Local only.** [Phase 01 baseline](phase01-subscriptions.md) · [ADR-15](../decisions/15-subscriber-delivery.md) · [Operating procedure](../runbooks/delivery.md#packaged-recovery)

The attached review compared Master `87787ee` with development `5d8b645`. Initial changes at `7ce4c65` were followed by two independent rounds of three reviewers each. The first round led to `a1640fe` and the second to `b487b83`. The original phase evidence records the earlier candidate. This review covers one integrated remediation step.

| Report | Decision and regression evidence |
| --- | --- |
| H-1 | Preserve the binding through negative DNS responses and long gaps. Recheck authority on access. Retire consent after a true claim change. [Continuity tests](../../tests/release-subscriptions.test.ts) cover a 32-day gap and replacement proof. |
| H-2, H-3 | Pin the suppression namespace, account for post-checkpoint results, match late complaints and require independent approval before a separate resume. [Accounting](../../src/release/subscribers/recovery.ts) runs on an isolated approved copy through the authenticated staff interface. No direct database edit is part of the operator procedure. |
| H-4 | Stop and reset all units before rollback. Check journal compatibility before switching. [Activation fixture](../../infra/release/check-activation.sh) covers no prior installation, incompatible withdrawal, compatible fallback and a prior release without withdrawal. |
| H-5, H-6 | Scan every HTML file emitted by the release build. The observed inventory is 18 pages. Keep failed edits editable and compare old and current content before applying a new revision. Require new service selection and fresh notification consent after a conflict. [Browser checks](../../scripts/check-release.ts) and [workspace tests](../../tests/release-workspace.test.ts). |
| H-7, H-8 | Share availability across enrollment, publisher controls, projection and worker. Preserve reductions on sender holds. Separate domain-scoped deletion approvals from global suppression retention. [Access boundaries](../reference/access.md#packaged-subscriber-reviews). |
| H-9, H-10 | Exercise the Unix socket and invalid responses, settings and identity constraints in [transport tests](../../tests/release-gateway.test.ts). Writer and validator reject qualification outside a disposable environment. |
| H-11 | [Recovery fixture](../../infra/release/check-recovery.sh) and [approved runtime](../../infra/release/check-restored.mjs) cover malformed state, independent withdrawal, lost authority, usage recovery, scoped deletion and late complaint matching. |

The review also covered invisible revisions, inherited labels, browser contexts, retention clocks, authenticated feedback during holds, scoped review queues, asset revalidation, calendar accessibility and localized error recovery. Existing service claims remain manual and invitation-only. The HodeMail handoff remains paused.

## Evidence boundaries

Local tests use synthetic destinations and intercepted transport. The Linux fixtures isolate network access and use a local certificate authority, distinct process identities and simulated service management. They do not establish live systemd isolation, independent off-host custody, hosted performance, provider acceptance, remote coverage ingestion, owner UAT or production readiness. No external provider, release or sibling project was changed.
