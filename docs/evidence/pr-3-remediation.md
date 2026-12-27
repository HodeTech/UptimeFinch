# PR 3 · Subscription review follow-up

**22 December 2026 UTC · Merged into Master.** [Phase 01 baseline](phase01-subscriptions.md) · [ADR-15](../decisions/15-subscriber-delivery.md) · [Operating procedure](../runbooks/delivery.md#packaged-recovery)

## Merge and verification

[PR 3](https://github.com/HodeTech/UptimeFinch/pull/3) merged `development` at `fa4ffb0` into `Master` at [`d42c9f1`](https://github.com/HodeTech/UptimeFinch/commit/d42c9f13a4778aab2114a045c901a0490750bb7d) on 22 December 2026 at 00:46:40 UTC. Both revisions have Git tree `200a164503179e4e8c0c1c2a8fe6394a0f410eda`. This completes [S5 and S6](master-release.md#s5--post-merge-experience-review--2026-12-21), [F01-01 through F01-05](../roadmap/phase01-subscriptions-and-notifications.md) and the review corrections below.

| Check | Observed result |
| --- | --- |
| [PR validation](https://github.com/HodeTech/UptimeFinch/actions/runs/50936123919) | Passed. The archived `typescript-coverage` report contains 27,660 covered lines out of 29,525 mapped lines across 113 loaded TypeScript files (93.68%). SonarCloud import was skipped. |
| [PR quality gate](https://github.com/HodeTech/UptimeFinch/runs/157241130645) | Passed on `fa4ffb0` after the retry change and final simplification. Security, reliability and maintainability were A. The [PR analysis](https://sonarcloud.io/dashboard?id=HodeTech_StatusTide&pullRequest=3) reported no bugs, vulnerabilities or hotspots, 77 code smells and 1.1% duplication. |
| [Master validation](https://github.com/HodeTech/UptimeFinch/actions/runs/50938316778) | Passed on `d42c9f1`. All 326 application tests, 15 site tests, EN/TR journeys, 72 accessibility scans, Linux unit checks and the isolated 65-file archive rehearsal passed. The workflow saved `release-50938316778-1` and skipped deployment. |
| [Master analysis](https://github.com/HodeTech/UptimeFinch/runs/157249492307) | GitHub marked the check cancelled. The SonarCloud task failed at 00:49:58 UTC because the analysis of 49,904 lines plus existing organizational usage of 7,484 would exceed the 50,000-line limit. The [Master dashboard](https://sonarcloud.io/dashboard?id=HodeTech_StatusTide&branch=Master) still showed `87787ee` at review time. |

**Release decision.** Keep the private installation at its last recorded revision `87787ee`. The release owner retains authority over promotion. No host was inspected or changed. The package rehearsal used synthetic recipients and intercepted transport. The [hosted email hold](../integrations/hodeconnect.md), sender qualification and independent recovery requirements still apply.

### Remaining P1-UAT evidence

1. The organization administrator resolves analysis capacity. Verify a successful Master analysis against the intended merge SHA.
2. The [workflow](../../.github/workflows/production.yml) can import LCOV only on an eligible same-repository PR from `development` with CI analysis enabled. Follow the [coverage procedure](../runbooks/journey.md#quality-and-release-evidence) and match the imported report to the exact PR revision. Repeating a Master build alone skips this step.
3. Reconcile the [historical findings](journey-evidence.md) with the current report and record a disposition for the 77 PR findings. Product owns the EN/TR walkthrough, physical QR scan, two-person approval, tenant denial and incident preview. Track these in the [acceptance register](../roadmap/current.md#acceptance-register).

## Review history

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

The review also covered invisible revisions, inherited labels, browser contexts, retention clocks, authenticated feedback during holds, scoped review queues, asset revalidation, calendar accessibility and localized error recovery. Existing service claims remain manual and invitation-only. The HodeMail handoff was paused at the time of review. See the [later local HodeConnect work](../integrations/hodeconnect.md).

## Pre-merge rehearsal results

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
