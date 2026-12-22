# PR 3 · Subscription review follow-up

**21–22 December 2026 UTC, 22 December in Istanbul · Synthetic validation.** [Phase 01 baseline](phase01-subscriptions.md) · [ADR-15](../decisions/15-subscriber-delivery.md) · [Operating procedure](../runbooks/delivery.md#packaged-recovery)

The attached review compared Master `87787ee` with development `5d8b645`. Initial changes at `7ce4c65` were followed by two independent rounds of three reviewers each. The first round led to `a1640fe` and the second to `b487b83`. The original phase evidence records the earlier candidate. The [hosted package check](https://github.com/HodeTech/UptimeFinch/actions/runs/50929682169) passed for `849b0ed` and skipped the LCOV import. Its separate SonarCloud check failed. The CI follow-up at `b26e11e` constrained the return link, isolated the test files and made the existing sort order explicit. Two pairs of independent reviewers examined that follow-up. The second pair identified a remaining dependency on the stopped writer. The fix at `764195c` routes the return through the reader and follows the actual form, receipt and link in the TLS fixture. This review covers one integrated remediation step.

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

## Observed results

- At `764195c`, Node 22.23.1 passed type checking, lint and all 325 tests, including 42 subscriber scenarios. The migration fixture at `0ca35a1` opened a populated v1 withdrawal journal, applied a pending deletion to one tenant, preserved the other tenant and suppression, then reopened and replayed without a duplicate.
- `npm run coverage` reported 27,658 of 29,524 mapped lines in 113 loaded TypeScript files. The gateway is included. The writer, withdrawal process, validator, browser JavaScript and other entry points outside the report require separate checks. This measure excludes branch and function coverage.
- `npm run check:release` exercised the 18 generated HTML pages at 320 and 1280 CSS pixels with 100% and 200% text, and reported 72 passing accessibility scans. The review described 21 pages. The [check](../../scripts/check-release.ts) discovers the actual build output. All 15 website tests passed. `npm run check:ui` passed the English and Turkish journeys for all three plans at both widths. ShellCheck passed for the release and Hetzner scripts.
- The 65-file archive built at `764195c` passed [packaged verification](../../infra/release/verify.sh). The TLS rehearsal intercepted six synthetic acceptances across two tenants. It stopped the writer, checked withdrawal and reading, rejected a previously valid confirmation after restoring the approved copy and reconciled an additional post-checkpoint unit. It exercised separate dual approval for resumption, late complaint matching, Caddy log redaction with a positive control and activation rollback.
- An intermediate run reported a contrast violation on the team contact submit button. Forty isolated repeats did not reproduce it. The browser check now waits for fonts, short transitions and a painted frame and records diagnostic detail on failure. No accessibility rule was disabled.
- The [earlier timing observations](phase01-subscriptions.md) were informal. The checks above do not reproduce them or establish a hosted latency budget.

## Retry timing review · 22 December 2026 UTC

The [PR 3 quality gate](https://sonarcloud.io/dashboard?id=HodeTech_StatusTide&pullRequest=3) at `bfc6cc3` failed only the new-code security rating. SonarCloud reported one S2245 finding in the [delivery ledger](../../src/release/subscribers/ledger.ts). The value staggered retries after temporary delivery failures. It had no role in generating a proof or granting access.

At `5716d86` the worker uses Node's `randomInt` for a whole-millisecond delay from zero through 20% of the scheduled interval. The [retry contract](../reference/delivery.md#delivery-ledger) and expiry rules are unchanged. The [worker test](../../tests/release-subscriptions.test.ts) exercises all four intervals and a longer gateway delay. Type checking, lint, 326 tests and the isolated 65-file package rehearsal passed. LCOV counted 27,665 of 29,531 mapped lines across 113 loaded TypeScript files. Two independent review rounds found no further changes. Refer to the checks on the current PR revision for the hosted result.

## Compatibility and rollback

Platform v6 uses schema fingerprint `9798e1bd5d6a9fca17adaf32861132b11b2ddda813a317a873a772391e90847a`. Independent journal v2 uses `8e22fa54aa342c793f5281172ec8f7dbab724167c6c909b5a59815d8ebe20f9a`. Both fingerprints describe migration lists. Neither identifies an archive.

Keep the current journal independently of platform checkpoints. Follow the [host runbook](../runbooks/cx33-production.md) for controlled cutover and rollback. The host inventory is now v2. Use the matching tools for earlier backups. Automatic activation refuses an incompatible prior withdrawal service before switching. A successful isolated migration does not authorize an in-place upgrade. After a schema change keep writes held and use a compatible corrective release. The release owner and Privacy must review continuity before any hosted enrollment.

## Evidence boundaries

Local tests use synthetic destinations and intercepted transport. The Linux fixtures isolate network access and use a local certificate authority, distinct process identities and simulated service management. They do not establish live systemd isolation, independent off-host custody, hosted performance, provider acceptance, remote coverage ingestion, owner UAT or production readiness. No external provider, release or sibling project was changed.
