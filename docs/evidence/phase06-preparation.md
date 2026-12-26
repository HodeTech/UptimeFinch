# Phase 06 · Shared production preparation

**Merged into Master at `abb25c7` · 25 December 2026, Istanbul.** See [PR 8 verification](pr-8-remediation.md#merge-and-verification) for final test counts and release holds. The results below remain scoped to the original revisions.

**23 December 2026 UTC · 24 December in Istanbul.** [Owner scope](../reviews/owner.md#shared-cx33-preparation) · [ADR-20](../decisions/20-shared-cx33-preparation.md) · [Phase 06](../roadmap/phase06-continuity-and-production-acceptance.md). Local work on `development` from `fdedd86`. No hosted change, purchase, customer data, route, payment, live monitoring or email. These checks preceded PR 8.

## Scope and reviews

The document review covered the owner decisions, acceptance matrix, phase dependencies, ADR-13/14 and customer, messaging and commercial decisions, runtime, product handoffs, continuity, comparison and CX33 runbooks. Independent scope, portal and ADR reviews established the empty placement, email boundary, independent custody, capacity checks and pre-opening versus post-opening evidence. ADR-20 `335bf3a` keeps the pilot separate. The review found that historical purchase estimates and staging allowances do not authorize this placement.

| Delivery | Implementation | First independent review and correction | Fresh independent review and correction |
| --- | --- | --- | --- |
| Held CX33 profile, portals and recovery | `74f8554` | `546c6b0` · Select the matching archive before enrollment, restore mobile controls, remove remaining example copy, isolate ledger, validate approved routes, classify planned holds and measure the 200 ms boundary | `9bf38fd` · Preserve holds on confirm, refuse partial state, pin the proxy include, decline misleading subscriber flows, remove an ambiguous validation test and check enlarged portal text |
| Independent bulletin, load and evidence | `93ba9e4` | `8b34dac` · Fence restores with an independent receipt, verify live revisions and evaluated slots, separate expiry from purge checks, and put R12 last in hosted collection | `adc4c42` · Replay an exact multi-revision chain against retained receipts, permit a fresh incident after expiry, check actual page IDs and require 503 for expired or corrupt projections |

This historical preparation used platform v18 and withdrawal journal v4. [PR 8 follow-up](pr-8-remediation.md) adds platform v19 and v20 and host inventory v5. The hashes below describe the original exercise only. Host inventory v4 excludes the global proxy and includes the service slice. Preserve the v3 verification procedure in isolation. The shared authority, package and configuration must match. No pilot-to-shared in-place conversion. Restore order and alarm assignments are in the [placement procedure](../runbooks/shared-cx33.md). Return to the prior compatible release under hold. A disputed authority or incomplete reconciliation blocks writes. No change to the public API or M1 measurement rules.

## Observed results

Clean local engineering revision `adc4c42478ab71218553b7ee8d5ffb7fdf53e750`, Node 22.23.1. These digests describe this build only. A merged candidate needs a fresh seal and all applicable gates.

| Local artifact | SHA-256 |
| --- | --- |
| `shared.tar` | `9c705de960076267f4869acca178fd3676c2c2aa76c504cd9e31af8e75bc869a` |
| `production.tar`, separate invitation pilot | `8f4bf2e6173b9a60baa8e5e599b833124ac8cf7afa1c25a11f007695df2656ff` |
| `emergency.mjs`, independent tool | `5234f3d8d1b12b8c6e606ff9bbae071bc37ee892c8add01d505ff5b6662bbda0` |

- `npm run check` and `npm run coverage` each passed 760 tests. Local mapping covered 55,743 of 58,350 lines in 251 files. This reports local instrumentation only. Website checks passed 17 tests at that revision and 18 in the [PR 8 verification](pr-8-remediation.md). `check:release` passed 153 automated accessibility scans using local Chromium via Brave, EN/TR screens, 320 and 1280 px, 200% text, menus, FAQ and the pilot journey. Additional `check:ui` and `check:customer` checks covered narrow, keyboard and no-script flows. All exercises used disposable inputs.
- `npm run check:shared` and `npm run build:production` plus `bash infra/release/verify.sh` passed. Network-isolated archive checks covered fresh databases, operator holds, profile mismatches, unavailable ledger, no active intake forms, independent reader and removal, pilot TLS, snapshots, quarantine, retry and rollback with simulated service controls. Actionlint, ShellCheck, Ubuntu 24.04 systemd unit verification with substituted executable paths and Prometheus rule validation passed. Eleven rules parsed. No alarm delivery or production activation was exercised.
- `npm run build:emergency` and the [isolated CLI test](../../tests/continuity-cli.test.ts) covered two signatures, origin denial, a GET request and HTTP 405 for POST on the private socket, restart and missing receipts. [Lifecycle tests](../../tests/continuity-bulletin.test.ts) covered exact replacement, rejection, expiry, withdrawal, return, stale copies and recovery across multiple revisions.
- Local qualification, paired onboarding and education rehearsals passed. The two-sponsor fixture returned 22 stored receipts, 22 duplicates and zero sends. Two synthetic observer lanes each overlapped 20 starts and all 40 observations drained. The generated templates have 12 readback rows and 95 acceptance observations. Empty acceptance input gave exit 2 with 19 held decisions. R14–R16 remain separate.

A post-documentation run at `475bee5` exposed one test startup race. The socket path appeared before the emergency reader accepted connections. The CLI test now waits for a real HTTP response on both launches and fails immediately on unexpected errors. Ten consecutive focused runs passed. Production code was unchanged. An additional isolated Prometheus exercise distinguished a deliberate shared hold from an unexpected pilot pause and checked the backup and verification alarm boundaries.

### Workload

Six probes in two regions plus ten streams give 22 observations per minute, 31,680 per day and 950,400 per 30 days. [Matched workload](../../scripts/comparison/workload.ts) SHA-256 `cb4cb6f45b50b03f04726d6c270c15bf36e15a59ff59e7df270446fcda744a16`. One local run of `npm run compare:local` under concurrent local validation. Values in milliseconds, nearest rank. All three recovered 161 editions.

| Local candidate | First second-scope write | 50 steady p50 / p95 / p99 | 160 batched p50 / p95 / p99 | 20 neighbor p50 / p95 / p99 | Logical recovery |
| --- | ---: | --- | --- | --- | ---: |
| SQLite WAL | 0.17 | 0.15 / 3.31 / 7.78 | 3.99 / 40.47 / 49.90 | 0.63 / 8.23 / 11.84 | 4.33 |
| D1 emulator | 5.80 | 7.64 / 12.05 / 14.11 | 39.49 / 72.82 / 77.27 | 41.13 / 68.18 / 76.95 | 509.33 |
| PostgreSQL container | 11.45 | 11.44 / 24.32 / 39.37 | 19.89 / 122.66 / 160.33 | 11.55 / 77.49 / 103.47 | 117.89 |

The comparison uses different transports, a synchronous SQLite adapter with separate files and local caches. It cannot settle single-file contention, hosted placement or a permanent runtime choice. Keep the bounded SQLite writer and ADR-13 proposed. The [earlier sponsorship model](phase05-commerce.md#planning-amounts) estimated $48.18 per platform including support and reserve. New spending authorized here is zero. Measured host allocation, off-site capacity, standby, labor, recovery and monthly cost per actual customer are unknown. Do not count existing infrastructure as a free service.

[Release workload](../../tests/continuity-benchmark.mjs) SHA-256 `d7929a1051b8a47f084c5e93d96c41a4df169c99e98abda641afaa78999a21d6`. `npm run bench:continuity` used one file-backed platform with two hosts. Five closed minutes arrived newest first and each unique observation had nine retries. Compressed event time cannot demonstrate five wall-clock minutes at ten times unique throughput. All ten page slots and both watermarks advanced with zero pending dirty slots.

| Operation | Successful / attempted | p50 / p95 / p99 ms |
| --- | ---: | --- |
| Intake including 110 stored and 990 duplicates | 1,100 / 1,100 | 4.39 / 10.62 / 15.31 |
| Authenticated portal read | 20 / 20 | 0.27 / 0.38 / 0.76 |
| Authenticated write | 20 / 20 | 0.62 / 1.28 / 1.66 |
| Edit through changed reader content | 20 / 20 | 11.53 / 19.10 / 33.08 |
| 120 reads/s for 10 seconds | 1,200 / 1,200 | 2.12 / 6.48 / 11.62 |
| 1,200 reads/s for half a second | 600 / 600 | 0.92 / 1.82 / 2.37 |

First request on a new reader took 16.03 ms. OS caches were uncontrolled. The mixed HTML and JSON run measures scheduled time through in-process body completion. It excludes public TLS and outside TTFB. Peak RSS was 192,320 KiB. Process block I/O counters reported zero, which gives no disk latency evidence. A local checkpoint took 7.45 ms. Restore to a separate directory and verification took 53.36 ms alongside a version change, with an unchanged neighbor digest. This covers a synthetic platform copy only. Off-site core recovery time and multi-store reconciliation remain unverified.

## Support and navigation follow-up

**24 December 2026 UTC · 25 December in Istanbul.** The shared website and held sign-in pages explain how to get help without collecting requests. The independent reader links to the localized support page. In the signed-in customer portal the guide links to cases for members and applications for applicants. First-time authors can start a case directly. Case lists show the subject only to the author. Staff still need an active assignment for the thread. Older and latest message links count only shared entries.

Local verification used disposable accounts. The browser exercise covered opening, claiming, a private note, both sides replying, resolving, reopening, filtering and downloading a one-use transcript. The private note was absent from the customer view and download. [Support tests](../../tests/release-support.test.ts) also cover 26 and 501 shared messages, conflicting drafts and expired authority. The [release browser check](../../scripts/check-release.ts) exercises both languages, keyboard access, mobile navigation and the public help topics. The mobile portal retains plain links without JavaScript.

No schema, permission, delivery or hosting change. For rollback, restore the previous matched application and website package under the same access hold. The artifact hashes above belong to the earlier revision. Hosted usability and opening decisions remain outstanding.

## Remaining decisions

| Scope | Disposition and next evidence |
| --- | --- |
| F06-01 / F06-02 | Local comparison, packaging and reversal checks ready. Host owner must identify the existing installation, prove capacity and approve an isolated transition. No replacement of the last recorded pilot. |
| F06-03 / F06-04 | Local readback and independent publication tools ready. Require two outside networks, renewed proof and transfer, independent custody and the 15-minute loss and return drill. |
| F06-05 | Require outside heartbeat, responder acknowledgement, sustained saturation, one-hour verified checkpoint age and four-hour recovery. Confirm independent deletion and current roles before resuming. |
| F06-06 | No hosted candidate acceptance. PR 8 and Master quality gates passed. Require release-specific coverage import and triage, owner UAT, HodeConnect decision, privacy, two real participant groups, field performance and reviewer sign-off. |
| F06-07 / F06-08 | Relavium first, LearnStack second. No real coupons, users or DNS. Require separate sponsorship, paired producer revisions, school approval where applicable, readback and observation periods. |
| F06-09 / F06-10 | [Application checkout](../decisions/22-application-transfers.md) supports manual transfer review. Provider integration, real settlement and a paid pilot still require separate authority. |
| F06-11 | Launch, Team and Scale each remain closed. Pricing is informational. Hold R14 feed promotion and R15 enterprise promises. Decline R16 charts for this release pending a named buyer, sampling evidence, privacy, maintenance and cost review. Apply the same disposition to chat, webhooks, embeds, reporting, SCIM, private runners, RUM, on-call orchestration, reseller branding and account or school dashboards. |

The [release record](../templates/release.md) requires named owners, independent verification, approved effects, expiry and a reversal for each gate. No synthetic result satisfies an external decision.
