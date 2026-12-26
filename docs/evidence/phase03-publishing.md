# Phase 03 · Branding and publishing review

**22 December 2026 UTC · Complete and merged into Master at `31ce2da`.** Product, Design and Communications. [Five tasks](../roadmap/phase03-branding-and-publishing.md) · [ADR-17](../decisions/17-branding-and-editorial.md) · [Next phase](../roadmap/phase04-customer-and-support-operations.md). Synthetic records and isolated sinks only.

## Merge and verification

[PR 5](https://github.com/HodeTech/UptimeFinch/pull/5) merged `development` at `fdf1a3f` into [Master at `31ce2da`](https://github.com/HodeTech/UptimeFinch/commit/31ce2da55b978cf382e20b137404dd73bf91ae7e) at 21:03:39 UTC on 22 December 2026 (00:03:39 in Istanbul on 23 December). Both commits have Git tree `3c52f1dcaec01aa7fb190cf28b98cb84afa835b5`. This closes F03-01 through F03-05. All 10 review threads were resolved.

| Revision and check | Observed result |
| --- | --- |
| `fdf1a3f` · [PR validation](https://github.com/HodeTech/UptimeFinch/actions/runs/51162977217) | Validation and packaging passed. The [LCOV artifact](https://github.com/HodeTech/UptimeFinch/actions/runs/51162977217/artifacts/17591417474) matched its recorded digest. It covered 41,981 of 44,048 mapped lines (95.31%) across 191 files in the full suite. |
| `fdf1a3f` · [PR analysis](https://github.com/HodeTech/UptimeFinch/runs/158014053030) | SonarCloud passed with zero new issues and zero security hotspots. The optional LCOV import was skipped. SonarCloud reported 0% coverage on new code. |
| `31ce2da` · [Master validation](https://github.com/HodeTech/UptimeFinch/actions/runs/51169300009) | Regression, Linux and package checks passed. [Release artifact `release-51169300009-1`](https://github.com/HodeTech/UptimeFinch/actions/runs/51169300009/artifacts/17594207110) matched the recorded digest and contained a 9,871,360-byte `production.tar`. Deployment was skipped. |
| `31ce2da` · [Master analysis](https://github.com/HodeTech/UptimeFinch/runs/158037612162) | GitHub marked this check cancelled. SonarCloud reported a failed analysis and supplied no cause or annotations in GitHub. |
| `31ce2da` · local merge checks | `npm run check` passed type checking, lint and 599 tests with none skipped. `npm run check:release` passed 18 static pages and 125 automated accessibility scans. |

The [v1 regression](../../tests/release-editorial.test.ts) accepted padded, decomposed text and replayed the normalized form with one publication event. [Team and Scale](../../tests/release-updates.test.ts) hid the publish control from the author and rejected the author’s request with 403 after another publisher approved. The [browser check](../../scripts/check-autosave.ts) caught a forced second save after 409, 412, 401 and a network abort in isolated tests. The [visitor test](../../tests/release-visitor.test.ts) held readiness false across both reads and confirmed that removing enrollment also removes the recovery message.

**[P1-UAT](../roadmap/current.md#acceptance-register) remains blocked.** The SonarCloud administrator should inspect the failed task, verify a successful Master analysis and confirm [coverage import](../runbooks/journey.md#quality-and-release-evidence) on an eligible PR. Product still needs findings triage and owner UAT.

**Disposition.** Keep the private CX33 installation at its last recorded revision `87787ee`. The release owner must qualify the [journal transition](../runbooks/cx33-production.md#appearance-and-publishing-compatibility) and authorize any activation. [F04-01](../roadmap/phase04-customer-and-support-operations.md#f04-01--separate-customer-and-workforce-identity) was the next planned engineering item at that point. [Phase 04 merge results](phase04-operations.md#merge-and-verification) are recorded separately.

## Baseline and scope

At `4aa4bc6` the [PR 4 release](pr-4-remediation.md#merge-and-verification) had public service keys, archive anchors, subscriber consent and a simple manual publisher. The decision review at `9353567` separated page presentation from report approval. The [writer](../../src/release/publication.ts) produces a complete generation for the [reader](../../src/release/public.ts). The reader remains independent of customer applications and the writer database. Observations, M1 arithmetic, the v1 JSON envelopes and the provider hold are unchanged.

| Local delivery | Implementation | First independent review and corrections | Fresh independent review and corrections |
| --- | --- | --- | --- |
| F03-01, F03-02 | `aa84971` | `7c17677` isolated shared rollback, closed legacy setting bypasses and kept prior service and language choices available during a switch | `ac3084f` separated inherited and independent defaults and bound catalog, plan and subscriber choices to the visible page |
| F03-03 through F03-05 | `a437593` | `baf1bdc` checked authority and every timeline file before first visibility, retained interrupted drafts and propagated restrictions to older checkpoints | `adb5fab` froze the reviewed audience and message identity, preserved time precision and recovered the exact visible editions after interruption |

## What changed for operators and visitors

- **F03-01.** [Branding](../../src/release/branding/model.ts) previews a scoped revision and affected pages. One shared palette can cover eligible siblings while each page keeps its own service keys. Only the current claim exposes re-encoded PNG variants. The [codec review](../architecture/dependencies.md) records input size, pixel, concurrency and time bounds. [Raster](../../tests/release-logo.test.ts) and [theme](../../tests/release-brand.test.ts) tests cover malformed input, exact limits, fallback, concurrent changes, replacement, removal, another owner and restoration.
- **F03-02.** [Language review](../../src/release/branding/locale-data.ts) checks service labels, reports, templates and future windows. Publishing a new set invalidates earlier notification approval. A subscriber losing a language must choose again. [Language tests](../../tests/release-locales.test.ts) cover stale copy, readback and removal followed by re-enablement. When all languages change, an earlier visible timeline entry can retain its labeled, approved primary original. The current status and feed never substitute this copy.
- **F03-03.** A [report](../../src/release/editorial/engine.ts) keeps one public anchor across approved revisions and affected-service changes. The [timeline tests](../../tests/release-timeline.test.ts) exercise a branded five-language page, two services, concurrent incidents, independent maintenance, expiry, resolution, reopening, translated synthetic mail, a different tenant and urgent withdrawal. A missing timeline block withheld the receipt. Recovery of a matching installed generation retained even intermediate revisions. The separate [restore rehearsal](../../tests/release-editorial-restore.test.ts) replayed a withdrawal against checkpoints before drafting, during review and after publication.
- **F03-04.** [Templates](../../tests/release-templates.test.ts) copy an immutable localized revision. [Portal](../../tests/release-updates.test.ts) and [command](../../tests/release-editorial.test.ts) checks cover private autosave, manual save, reauthentication, stale comparison, repeated requests, reviewer loss, self-approval, downgrade and a late handoff. A visitor who confirms after publication approval cannot join the already reviewed audience. A scope change does not grant the old audience unrelated progress updates.
- **F03-05.** [Calendar](../../tests/release-calendar.test.ts) and [maintenance](../../tests/release-maintenance.test.ts) checks cover explicit offsets, gaps, folds, replacement, cancellation, overlapping impact, extension, authority loss, duplicate clocks, both restart boundaries and responder verification. The [packaged exercise](../../scripts/check-monitoring.mjs) posted an authorized two-service schedule through two portal accounts. While the writer was down the timeline remained readable. A restart after the end moved directly to verification without an active event.

## Observed checks

The first delivery at `ac3084f` passed 505 tests, 110 automated accessibility scans and packaged verification before the next delivery began. The following checks ran on the combined code at `adb5fab` using Node 22.23.1. This table records the pre-PR baseline. Later [PR 5 checks](#pr-5-review) have separate results.

| Check | Result |
| --- | --- |
| `npm run check` | TypeScript, lint and 568 tests passed. No skipped tests. |
| `npm run coverage` | 40,984 of 43,065 mapped lines across 188 LCOV files. |
| `npm run check:release` | 18 static pages at 320 and 1280 CSS pixels and 100% and 200% text. 125 automated accessibility scans. English and Turkish controls, keyboard navigation, reduced motion, branding at 320 and 1360 pixels, five visitor languages and script-free reads. |
| `npm run check:ui` | Passed the separate portal journeys for Launch, Team and Scale in both portal languages, including narrow layout and recovery. |
| `node website/build.mjs` and `node --test website/check.mjs` | Build succeeded and 15 tests passed. |
| `npm run build:production` and `bash infra/release/verify.sh` | 69 files. The 9,799,680-byte archive passed isolated Docker checks for reader independence, TLS route limits, scoped publishing, synthetic handoffs, recovery, refusal of incompatible journals and paused retry. |
| `npm run bench:archive` | 10,000 previous manual incidents across 50 services. The [benchmark](../../tests/release-archive-benchmark.mjs) sampled 30 lookups per binding. Median 1.175 ms before rebind and 0.219 ms on the new binding. This measures a local database query only. |

The status boundary tests allowed 20 active entries and 1,000 characters, then returned 503 at 21 or 1,001 while HTML remained readable. HTML retained 80 simultaneous entries and 1,500 characters. The next entry or character was rejected. Timeline files carry up to 12 editions and the writer verifies their digests and identity before receipt. A reader request loads only the requested timeline part.

## Disposition and reversal

[Platform v10–v12 and journal v4](../runbooks/cx33-production.md#appearance-and-publishing-compatibility) change the fingerprints. Compare compatible readers and validators first on a quarantined copy. Preserve the separate removal endpoint and all later restrictions. Stop on a mismatched receipt, recipient, scope or file. [Restore a reviewed appearance or replace a held publication](../runbooks/incident.md#reviewed-publishing-in-the-local-package). Never release an uncertain handoff twice. The approved manual route and the independent [continuity procedure](../runbooks/continuity.md) remain available under their respective grants.

**Unverified and held.** No hosted migration, real identities, live probes, external paging, provider calls, customer mail or paid opening. The deployment owner must qualify the journal cutover with uninterrupted removal. Design still needs participant and assistive-technology evidence in P4-USABILITY. Communications needs the [HodeConnect decision](../integrations/hodeconnect.md) reopened and real delivery evidence for P4-INCIDENT. The [acceptance register](../roadmap/current.md#acceptance-register) retains all 19 decisions, including P1-UAT.

## PR 5 review

**22 December 2026 UTC · [PR 5](https://github.com/HodeTech/UptimeFinch/pull/5).** At `0bdcd90`, [GitHub validation](https://github.com/HodeTech/UptimeFinch/actions/runs/51088840838) passed with 571 tests. [SonarCloud](https://github.com/HodeTech/UptimeFinch/runs/157754898902) passed with no new issues. The separate LCOV report covered 41,376 of 43,420 mapped lines across 188 TypeScript files. This measures the full suite. Sonar coverage import was skipped.

The consolidated review covered that revision. The changes through `1ab8307` follow the [review decisions](../decisions/17-branding-and-editorial.md#pr-5-review-decisions). The [previous Master retry](pr-4-remediation.md#merge-and-verification) applies only to `3352ff8`. See [merge and verification](#merge-and-verification) for final results.

| Boundary | Normal case | Failure and reversal |
| --- | --- | --- |
| [Platform v12](../runbooks/cx33-production.md#fingerprints-for-isolated-comparison) and journal v4 | The [populated upgrade](../../tests/release-archive.test.ts) preserves allowed preferences and applies an outstanding v3 restriction twice without duplicating the effect. An old manual report and its journal entry both have a null workflow. | Keep strict identity matching. A conflicting private workflow still stops [restore](../../tests/release-editorial-restore.test.ts). Use compatible copies and replay all restrictions before resuming. |
| [Management commands](../reference/contracts.md#editorial-command) | Launch accepts an explicit page-only submission between save and publish. Existing reviewed commands retain their 8 KiB envelope. | An old writer rejects the additional action. Use the portal for submission. A withdrawn publication receipt keeps the original revision and reports withdrawal on retry. |
| [Reader](../../tests/release-timeline.test.ts) | Current incidents take precedence over a visible resolution. A reader can retry a part pruned during a generation change. | Missing or corrupt data cannot authorize a new projection. Restore the verified root with its matching files. Keep the writer on hold on any discrepancy. |
| [Portal](../../scripts/check-autosave.ts) and [branding](../../tests/release-locales.test.ts) | Preserve edits across language changes. Restore a language revision into a draft. | On conflict pause autosave, retain the operator's copy and compare versions. Never restore subscription consent from presentation history. |

**Post-review checks · `1ab8307` · Node 22.23.1.** The local suite passed type checking, lint and all 599 tests. LCOV mapped 41,964 of 44,031 lines across 191 TypeScript files. The [archive benchmark](../../tests/release-archive-benchmark.mjs) returned median lookup times of 1.371 ms before rebind and 0.133 ms after rebind. The 69-file, 9,871,360-byte package passed the isolated Docker and Caddy rehearsals, including an authenticated logo upload, the paused API response and recovery with a v12 checkpoint. The [browser exercise](../../scripts/check-autosave.ts) covered queued language changes, lost responses and expired sessions. All 125 accessibility scans passed.

[GitHub validation](https://github.com/HodeTech/UptimeFinch/actions/runs/51155013758) uploaded LCOV separately and skipped its optional Sonar import. The [SonarCloud gate](https://github.com/HodeTech/UptimeFinch/runs/157987669081) passed with six maintainability findings. The follow-up separates service priorities and report sections, simplifies portal choices and checks catalog labels before preview.

The [subscription tests](../../tests/release-subscriptions.test.ts) confirm that the legacy publisher includes consent given after allocation but before first visibility. Only reviewed commands apply the additional allocation cutoff. The [viewer and responder rules](../reference/access.md) keep unpublished content restricted. No provider, hosted migration or deployment was exercised.
