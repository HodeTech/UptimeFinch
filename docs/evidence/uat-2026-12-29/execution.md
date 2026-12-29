# Run evidence and recovery record

[Scope and method](plan.md) · [Test names](checks.md) · [Results by case](results.md) · 29 December 2026 UTC. Lead execution on macOS, local Node 22.23.1, npm 10.9.8, existing dependencies and local Docker 29.8.2. The development source was `5db667a1bf1dfe2d1416eed8a862237b97dc0895`. The clean copies and ignored experiment directory were separate from installed state. Browser supplements used the same source and disposable sessions. The commands below ran against synthetic inputs. Elapsed wall seconds are rounded by the runner. Do not add concurrent timings.

## Run ledger

**Base and release** — Use [the execution manifest](plan.md#execution-manifest) with this ledger. The package verification scripts intentionally exercise failures as well as successful startup. Local simulated activation and readback affect only the disposable process. No live capability, account, DNS record, subscription, customer channel or bank instruction was enabled.

| Start UTC | Command | Seconds | Exit | Assessment |
| --- | --- | ---: | ---: | --- |
| 11:14:58 | `node scripts/check-registry.mjs` | 0 | 0 | Pass |
| 11:14:58 | `node website/build.mjs` | 0 | 0 | Pass |
| 11:14:58 | `node --test website/check.mjs` | 1 | 0 | Pass |
| 11:14:58 | `npm run check` | 66 | 0 | Pass |
| 11:14:59 | `npm run build:applications` | 0 | 0 | Pass |
| 11:14:59 | `node website/build.mjs --journey` | 1 | 0 | Pass |
| 11:15:00 | `npm run mail:templates` | 1 | 0 | Pass |
| 11:15:01 | `npm run onboarding:check -- --rehearse fixtures/onboarding/relavium.json fixtures/onboarding/learnstack.json` | 2 | 0 | Pass |
| 11:15:03 | `npm run onboarding:check -- --rehearse artifacts/relavium.json artifacts/learnstack.json` | 3 | 0 | Pass |
| 11:15:06 | `npm run rehearse:observe` | 2 | 0 | Pass |
| 11:15:08 | `npm run rehearse:education` | 8 | 0 | Pass |
| 11:15:16 | `npm run journey:evidence -- --summary` | 1 | 2 | Correct hold, no external evidence supplied |
| 11:15:17 | `npm run check:ui` | 50 | 0 | Pass |
| 11:16:04 | `npm run test:month` | 209 | 0 | Pass |
| 11:16:08 | `npm run check:customer` | 71 | 0 | Pass |
| 11:17:19 | `npm run check:release` | 92 | 0 | Pass |
| 11:19:11 | `npm run compare:local` | 35 | 1 | Stopped during local PostgreSQL connection |
| 11:19:33 | `npm run coverage` | 75 | 0 | Pass |
| 11:19:47 | `npm run bench:continuity` | 20 | 0 | Pass |
| 11:20:07 | `npm run bench:archive` | 189 | 0 | Pass |
| 11:20:22 | `npm run compare:local` | 21 | 0 | Pass on repeat |
| 11:20:48 | `npm run build:production` | 1 | 0 | Pass |
| 11:20:49 | `bash infra/release/verify.sh` | 47 | 126 | Stopped at fixture read permission |
| 11:21:30 | `npm run check:hodeconnect -- ../HodeConnect` | 74 | 0 | Pass |
| 11:21:36 | `npm run check:shared` | 19 | 0 | Pass |
| 11:21:55 | `npm run qualify:local` | 91 | 0 | Pass |
| 11:22:04 | `bash infra/release/verify.sh` | 82 | 0 | Pass on repeat |

### What passed and what was repeated

- The registry script checked 205 locked entries. TypeScript, Oxlint and all 970 tests passed with zero failed, skipped, cancelled or pending. The same ordered test names passed under coverage. Mapped application coverage was 67,398/70,310 lines = 95.86% across 302 LCOV files. This measures the reported files in the local run. Master coverage ingestion, prior branch findings and owner sign-off remain independent.
- The [website](website.md) added 19 automated tests. The reference UI exercised keyboard navigation, maintenance forms, local enrollment and 12 plan × language × width combinations for signup, recovery, submission and correction. The [customer browser script](../../../scripts/check-customer.ts) passed three journeys, including the eight intake combinations. The [release script](../../../scripts/check-release.ts) checked 18 invitation documents at 320 and 1280 with 100% and 200% text, held destinations and 193 automated accessibility scans across the suite. More browser evidence appears in [management](customer.md), [workforce](workforce.md) and [visitor](reader.md). A green runner alone did not decide those outcomes.
- The first runtime comparison lost its local PostgreSQL connection on initialization. The same unmodified command completed on a new disposable database. No unique underlying cause was established. Treat the initial failure as a run limitation and repeat if it recurs.
- The first pilot verification failed when the isolated test user could not read a checkpoint script. The private clone had created source files with mode 0600 rather than the checkout's 0644. After comparing file bytes, the lead matched the original modes of the 33 release test inputs in the isolated copy only. The identical pilot archive passed the full repeat. The installed environment was untouched.
- No provider credentials, real delivery, public site state or hosted activation were used. Runtime comparisons and timing samples overlapped other local work. Do not project timings onto the proposed shared placement.

## Onboarding, measurement and incident controls

The [two pinned manifests](../../../fixtures/onboarding) were checked in one review organization and again after assigning separate synthetic organization IDs. The Relavium review environment used `review-map-one`, eleven components and a status alias. The LearnStack review used `classroom-fixture-one`, eight components and the same alias under a different host. Both runs stored 22 observations for two pages, recognized 22 duplicate receipts and emitted zero sends. The four education and retirement tests passed. Public host generations and real product versions were never assigned. No core adaptation was required. Paired owner evidence and the education cohort decision remain open.

**Measurement comparison.** Use [M1](../../reference/measurement.md), [reference vectors](../../reference/examples.md) and [the full-month SQLite test](../../../tests/release-metrics-month.ts). All minute sets below are UTC offsets from 1 November 2026 00:00. The independent calculation used integer sets, union and decimal half-up rounding. E = 30 × 24 × 60. K = E − unknown. Availability = (K − down) / K. Coverage = K / E. Lower and upper full-window bounds use (K − down) / E and (E − down) / E. The main dependency failed in [600, 610). The two additional local failures were [660, 700) and [605, 645). Their five-minute intersection with the gateway in the latter case counts once.

| Case | Down | Unknown | Known | Independent availability | Release result |
| --- | ---: | ---: | ---: | ---: | --- |
| Entry | 10 | 0 | 43,200 | 99.977% | Matched |
| Separate supplier interval | 50 | 0 | 43,200 | 99.884% | Matched |
| Overlapping interval | 45 | 0 | 43,200 | 99.896% | Matched |
| Gap, as observed | 10 | 51 | 43,149 | 99.977% | Original gap count matched. Percentage here independently calculated |
| Gap, revised | 10 | 50 | 43,150 | 99.977% | Matched |

One accepted correction at the 24-hour boundary removed one unknown minute. Revised coverage was 99.884% and the interval was 99.861%–99.977%. The 99.9% comparison remains indeterminate. No publication event was written. The [intake and evaluation](checks.md) fixtures cover inclusive cutoff, rejected stale revisions, low sample size and late evidence separately. A complete zero bucket does not certify success.

**Incident rehearsal.** The observation script produced degraded, degraded, unknown, degraded, degraded, operational with one impact and one runner case and zero visitor notices. The [workforce investigation](workforce.md) added claim, linked coverage, private actions, recovery only after three clean readings and recurrence review. The [separate publication drill](website.md) used a declared search delay, safe guidance, a next update at +30 minutes, two browser actors, two affected services, an unaffected page and one eligible Turkish test envelope. The manual report remained separate from measured state. The [fallback drill](reader.md) used signed local copies, overdue, correction, expiry, return and withdrawal branches. No real response-time commitment was tested.

## Load, independence and storage

| Local workload | Measurements | Control and interpretation |
| --- | --- | --- |
| H1–H7 simulator | 50, 150 and 300 terminal outcomes each acknowledged four aggregate receipts. 360 paced reads had p95 0.824 ms. 1,200 queued reads completed in 243.67 ms. | Seven local results passed. Each joint result stayed unverified. OS cache uncontrolled. |
| Combined and reverse loss | 1 December 2026 10:03:01 UTC simulated identity and product loss, independent publication and separate fallback read. The reverse test returned readiness 200 and four queued items expired without sending. | Same-clock simulated transitions cannot measure human response time. Both synthetic vantages agreed. Failure of one vantage reversed opening. Actual BYOK and checkout independence require a paired product. |
| [Continuity benchmark](../../../tests/continuity-benchmark.mjs) | 1,100 successful intake calls = 110 stored + 990 duplicates. 20/20 publication, portal and write samples each. Respective p95 107.567, 1.855 and 32.119 ms. | One checkpoint 195.738 ms, local restore and verification 154.816 ms. No queued tail. No independent backup service. |
| Reader under load | 1,200/1,200 steady reads over 10 seconds, p95 7.252 ms. Burst 600/600 over 630.689 ms, p95 166.816 ms. | Includes response body in process. The 0.5-second scheduled burst drained in 0.631 seconds. This does not establish sustained 1,200/s, regional TTFB or hosted headroom. |
| [Archive reassignment](../../../tests/release-archive-benchmark.mjs) | 10,000 prior incidents across 50 services. Median of 30 reads before and after rebind 4.730 and 0.208 ms. | 30 items before, zero inherited on the new binding. |

**Database comparison** — Workload SHA-256 `cb4cb6f45b50b03f04726d6c270c15bf36e15a59ff59e7df270446fcda744a16`. Each path executed 50 steady, 160 replay and 20 neighbor operations and restored 161 records. Values are local p95 in milliseconds from the successful repeat including client overhead.

| Engine | Steady | Replay | Neighbor |
| --- | ---: | ---: | ---: |
| SQLite | 0.305 | 20.882 | 0.334 |
| D1 emulation | 15.173 | 188.234 | 188.393 |
| PostgreSQL 18.6 | 7.729 | 59.548 | 8.095 |

Six targets × two regions + ten series = 22/minute = 31,680/day = 950,400/30 days. One extra two-region target adds 86,400 events over the same month. The original smaller pilot model returned USD 13.23 edge and 26.23 portable, and this comparison returned 13.02 and 26.02 under different inputs excluding delivery and archive. These planning outputs cannot verify the shared zero-incremental-spend requirement. Missing evidence includes the uninterrupted baseline, matched co-tenancy window, actual invoice, two-network reads, 10× saturation over five minutes, 20 simultaneous regional starts, physical device metrics and external recovery time. See [budgets](../../architecture/operations.md#production-performance-budgets).

## Packaged release and reversal

| Profile | Package files | SHA-256 of tested tar |
| --- | ---: | --- |
| Pilot | 64 | `3f9c8db86a639fb6b236af28a20627073e5d5f5c6d56129e23935d8fec833861` |
| Held shared | 59 | `00db200f7b6f6259a5922d67b628321ebc05fbfa2a30f761c6e99009f8eb93cf` |

The [offline verifier](../../../infra/release/verify.sh) exercised the installer, identity separation, synthetic TLS edge, multilingual forms, two-publisher review, separate timeline and late maintenance. The three packaged tenants produced nine receipts, three private duty alerts and three current readbacks with isolated feed revisions. Two TLS tenants exercised enrollment, correction and removal. The anonymous reader and withdrawal continued with the writer stopped. Quarantine, interrupted recovery, inventory checks, restoration of deletion and suppression, required reproof, separate resume, missing-state refusal, schema rollback and incompatible journal refusal passed. The held shared fixture refused nonempty initialization and preserved its hold. The service manager, approvals and outside reads here are simulated. Read [reader compatibility](website.md) before any rollout or rollback.

## Transactional mail

[Reviewed pin](../hodeconnect-m4f.md) — UptimeFinch `5db667a` paired offline with the exact HodeConnect commit `5380b20ad756aad5bf9e99445b99a0d989e9ae8f`, tree `4e6b76311e6babcd0f3c9439ff00136411653380`. The committed REST v2 product digest matched `910e986c465db221a78cb42680043b0cac8d5ab6aaabe4d472336a6b06013488`. Only the pinned snapshot was read from the local sibling. The [existing harness](../../../scripts/check-hodeconnect.mjs) used a disposable local archive, offline build, local PostgreSQL, synthetic profiles, loopback and the sink. No sibling checkout was changed.

- Generated 26 direct previews and 25 isolated subscriber samples. Workforce sign-in and 30 paired language samples passed, comprising 6 accounts, 6 alerts, 2 billing and 16 operations. These sets overlap and are not counted as unique messages.
- Shared sender, independent scopes, loss, replay, pause, quotas, cancellation, contradictory feedback, retention and one-click withdrawal checks passed. [Team invitation copy](workforce.md) remains a separate issue. There was no live notice, cutover, qualification of a real provider, actual signed-header inspection at a receiving system or verification of hosted quotas.

## Follow-up controls after the first review

Four additional targeted checks ran in disposable stores after the cross-surface review. Their results are separate from the 970-test baseline.

- **F05-01** — Extend [the two-page Team journey](../../../tests/journey-operations.test.ts) with nine distinct responder reservations alternating between the pages of one owner. Both pages reported ten seats and both refused an eleventh person. Three pages fit and the fourth lacked acceptance evidence even though the earlier quote covered two. The public finder and the server decision ran separately. No stale browser cache was installed.
- **D14, F05-03** — In the reference billing journey accept one quote, hold unknown merchant, mismatched customer and off-by-one amount, then deliver settlement before the next customer read. Only the matching transaction moved the trial to a covered period. Cancel renewal. An identical callback returned the original result, a fresh event for the same transaction returned duplicate and changed content on the original ID was held. One invoice remained, ending at its original deadline. This is the reference simulator. The packaged release offers agreement and ledger simulation without a provider checkout return page.
- **D15, F05-05** — Extend [the release ledger recovery test](../../../tests/release-commerce.test.ts) with replay of all four original movements on the recovered snapshot. Capture 5,900, refund 1,000, fee 200 and deposit 4,600 all returned duplicate. Reconciliation applied zero, four movements remained and the difference stayed 100. Recording the missing deposit added the fifth movement. A final reconciliation applied zero with no outstanding difference.
- **O04** — Use the [independent bulletin fixture](../../../tests/continuity-bulletin.test.ts) alongside a Team release projection. Withhold the primary file. Home, history and current JSON returned 503. Publish the signed bulletin at simulated +1 minute, correct at +2, then restore the primary projection. Two rounds with fresh local readers returned 200 for EN and TR home, history and current JSON. Both fallback languages still showed the correction. Return based on the earlier revision was refused. Only the current correction could be followed by return and withdrawal, ending in 410. This is local readback on one machine. It cannot prove outside recovery or that separate people hold custody.

**O06** — Static inspection of the [production workflow](../../../.github/workflows/production.yml) confirmed manual dispatch, approved SHA equality, the initiating and triggering actor checks, repository and Master restrictions, explicit deployment switch, build and month prerequisites and the production environment. No workflow was dispatched.

**O07** — The [continuity test](../../../tests/continuity-benchmark.mjs) used two tenants, each with three targets in two regions and five traffic series. That is 22 readings in each of five compressed minutes, submitted newest slot first. The 110 unique receipts and 990 duplicates above belong to this exact mix. Hosted wall-clock throughput remains unmeasured.

### Restored timeline · V05 and F02-05

A fifth follow-up used the [Team timeline](../../../tests/release-timeline.test.ts) with two hosts and the independent subscriber journal. Publish 15 revisions six seconds apart. Read the latest and earlier parts in all five languages. All ten links initially returned 200 with the correct end of the series. Checkpoint, withdraw, reconcile the earlier database twice with the surviving journal, mark both pages for regeneration and project into a new empty directory. After withdrawal and again after restore all five ordinary report links returned 404. Five obsolete part selectors returned 400. No removed text was present. Rebuilt home, history, status JSON and updates returned 200 without the withdrawn material. The neighboring page returned 200. Archive validation passed.

The first harness expected 404 for obsolete part selectors. The [query contract](../../../src/release/reader-data/history-query.ts) checks part validity before serving a detail. A second attempt used the wrong neighbor alias and correctly got 404. A fresh repeat with the actual bound alias and separate refusal expectations passed. The 95 measured / 100 editorial day control uses test 706.

### Minute order comparison · M06 and F02-03

At 11:35:46 UTC, the lead started a second full November test in a new store. The baseline [month fixture](../../../tests/release-metrics-month.ts) uses eight-minute batches in chronological order with the events in each batch reversed. The disposable repeat changed only the input order within each batch to the original event order, with identical timestamps and original assertions. All 43,200 minutes and the corrected gap passed again. Exit 0 at 11:37:25, 99.39 seconds. The two runs validate the same fixed month. Their durations are not a controlled performance comparison.
