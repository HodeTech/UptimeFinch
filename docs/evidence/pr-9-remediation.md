# PR 9 · Review findings and verification

**27 December 2026 UTC · Development · In review.** [Current plan](../roadmap/current.md) · [Delivery handoff](../integrations/hodeconnect.md) · [Earlier evidence](hodeconnect.md) · [ADR-23](../decisions/23-hodeconnect.md)

Three owner-supplied reports and seven open review threads were checked against `d180c58`. The initial GitHub validation and month jobs passed. SonarCloud reported a failed gate with C security and D reliability. The paired checker now uses a fixed sibling checkout, absolute executable paths and a pinned, locally cached PostgreSQL image with reduced capabilities. The preview tool orders entries explicitly. Verify checks against the current PR head before accepting the change.

## Decisions and fixes

| Findings | Reproduction and disposition |
| --- | --- |
| UF-01, Y2, O3 | A throttled status right could delay cancellation. The [worker](../../src/release/hodeconnect/worker.ts) now isolates status, cancellation, event and write backoff. A definitive late cancellation polls at bounded intervals. Conflicting references quarantine one job. A pending cancel still blocks resumption |
| UF-02, Y1, O1–O2, G-H1–H3 | A cursor reset could leave a cancelled body and stale leases. [Recovery](../../infra/release/recover.py) erases transient state. A cancellation barrier clears sealed fields and fences stale replies. Approval of the platform copy retains the operator hold. Explicit recovery reads reconcile receipts and events before separate approval. Both restore paths deliberately reset the revision floor |
| UF-03, O5, I-H1–H2, A-M1 | The 32-day service horizon can precede local cleanup. A late terminal miss needs individual evidence. Younger misses, unresolved keys, unmatched events and policy drift cannot be cleared by a blanket resume. The [offline reviewer](../../scripts/reconcile-hodeconnect.mjs) defaults to a disposable dry run. A signed decision binds the file, job, epoch and feed version. A commit produces a new copy and never reissues mail |
| O4, O6, B-H1–H2 | A new scope must not duplicate an existing business action. Preserve uniqueness and hold the new feed on collision. The store already rejects a changed secret before opening. Added a regression test. Preserve independent stops across restore, merge signed records, apply complaints and suppressions across transactional profiles and keep bounces scoped |
| O7, I-H3–H4, A-M2 | Drain checks grant lifetime and raises a warning. The [transport](../../src/release/hodeconnect/client.ts) enforces private routing, file identity, trust, grant and capability constraints. Development requires a profile slug. Private app names follow assigned scope. Preserve exact sender case per the pinned v2 contract. Refuse non-test recipients before issuing proof. Record cumulative counts and opaque review references |
| B-M2–M4, C, O14 | Verify cached cancellations against the eventual receipt. Roll back business and intent records together. Validate template edition, preview bytes, substitutions and subjects. No operational mail before staff enrollment. Repeating an invitation can recover a missed first handoff without a duplicate. Panel reminders run independently. A five-second minimum send window prevents an obsolete notification |
| O8–O9, D, G | [Evidence](../../src/journey/qualification.ts) separates observations from inherited holds. [Sampling](../../src/journey/capacity.ts) bounds interval and cumulative drift, reports failures and breaks sustained CPU streaks on invalid intervals. Monitoring matches registration at the measured minute. Rule tests exercise missing telemetry, clocks, backup, storage and severity |
| O10–O13, E, F | Apply the same plan list to preview, public site, sign-in, invitation, portal and contact. Preserve unsaved fields and validated manifest metadata on full hold. A rejected upload identifies the plan field and keeps the preview available. Verify translated recovery, keyboard focus, responsive pricing, FAQ and inquiry status |
| O15, H | Restore the original HodeMail decision date and record the later product name. Separate read-only access and exploratory data from host acceptance. Keep engineering, subscriber requirements and hosted permissions distinct. Use English for canonical handoff and evidence |

## Observed locally

- `847f605` passed production and shared archive verification, including the packaged v2 writer with missing grants, sealed pending intent, invalid ciphertext rejection, populated quarantine, rollback and held activation. `65d7331` tightened staff eligibility and added validated manifest recovery.
- Node 22.23.1 on `65d7331` passed typecheck, lint and 897 tests. The separate coverage run executed 64,337 of 67,282 mapped lines (95.62%). Browser scripts are exercised by browser checks outside the Node LCOV report.
- The paired synthetic run against the pinned HodeConnect revision passed 30 bilingual samples and a workforce sign-in. All 26 direct templates and the preview index passed automated accessibility and overflow checks at 320 and 1024 pixels. Subscriber samples remained isolated.
- The application and website checks exercised eight combinations in English and Turkish. Default release checks included 18 static pages at 100% and 200% text, 175 accessibility scans and 19 website tests. A separate full-pause fixture verified Caddy and application behavior with networking disabled.
- The 43,200-minute history exercise passed. Local Prometheus 3.0.1 verified 20 rule entries and the rule fixtures. Actionlint and ShellCheck passed.

## Outstanding external evidence

No live mail, provider credentials, customer data, new host sampling, spending, deployment or public opening. [Shared maintenance](../runbooks/shared-cx33.md) intentionally has no sending adapter. Separate hosted approval is still needed for private DNS, mutual TLS, real credential rollover, sender qualification, independent alarms and real mail clients. The [subscriber requirements](../integrations/hodeconnect.md#workflows-and-content) remain unmet. Keep F06-01 through F06-11 open until their own evidence is accepted.
