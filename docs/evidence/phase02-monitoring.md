# Phase 02 · Monitoring, history and public data

**22 December 2026 UTC · Engineering complete and merged into Master at `3352ff8`.** [Phase contract](../roadmap/phase02-monitoring-history-and-api.md) · [Decision and review](../decisions/16-monitoring-and-reader.md) · [Current plan](../roadmap/current.md). Reliability owns M1, Integrations owns observation and reader compatibility, Communications owns public copies. The release owner controls any external transition.

This page records the original two delivery groups through `80de2fa`. The [PR 4 merge record](pr-4-remediation.md#merge-and-verification) supersedes its review status, counts and recovery procedure. Each delivery had two agent reviews. The table links the deliverables by commit, without asserting independent human approval or archived reviewer transcripts.

## Scope and reviews

Baseline `91a680b` followed [PR 3](pr-3-remediation.md#merge-and-verification). The release reader showed manual activity. Earlier standalone M1 and intake behavior provided comparison cases. This delivery uses the release page, binding, immutable service key and writer transaction. The observation envelope, M1 thresholds and current status stay at 1.0. [Update polling](../reference/public-updates.md) has a separate 1.0 contract. The independent subscriber removal service remains necessary even when publishing is stopped.

| Delivery | First review and fixes | Fresh second review and fixes |
| --- | --- | --- |
| F02-01–04 · `c016679` | Writer and measurement review. Isolated machine failures, corrected hardened SQLite recovery and due work, fenced handovers, authority loss, pending approvals, case closure and replay in `ccf30a3`, `1ee221d` and `c389ba2`. | Handover and case review. Preserved independent failure evidence, sealed revisions on rebinding, checked shared dependencies, overdue escalation and bounded revision selection in `c7652a3`. |
| F02-05–06 · `3543b4e` | Publication, history and client review. Protected interrupted publication, revoked entitlements, retained stable references after upgrade and exposed gaps and archive bounds in `fb2c729`. Clarified the admitted-host test in `0935815`. | Public-state and switch review. Fixed credential overlap, manual cutover, incomplete active state, pre-rename failure, dispatch after withdrawal, per-binding state lookup and snapshot polling in `80de2fa`. |

## Observed results

All timestamps, measurements, operators, subscriber destinations and producer credentials were synthetic. No customer requests participated.

| Task | Exercise and observed boundary |
| --- | --- |
| [F02-01](../../tests/release-sources.test.ts) | Guided and JSON preview produced the same reviewed change without a sample, quota reservation or network request. Launch replaced one of three targets at T. Concurrent changes rechecked capacity. Wrong scope, changed proof, expired target proof, stale version, invalid dependency and occupied cutover were rejected. |
| [F02-02](../../tests/release-intake.test.ts) | The disposable mode-0600 socket matched caller-supplied identity and certificate headers to the bearer grant before acknowledging durable receipt. No external certificate exchange was tested. Replays, missing predecessors, revoked authority, invalid scope, saturation and restart were exercised. [Two regional claims](../../tests/release-observer.test.ts) used controlled results. Missed starts and unhealthy clocks leave gaps. The transport performed no external checks. |
| [F02-03](../../tests/release-evaluate.test.ts) | Checked both regional votes, traffic thresholds, dependency propagation, inclusive receipt boundaries and late revision behavior. Original decisions drive cases. Corrected UTC days and months reflect only accepted revisions. See the separate month run below. |
| [F02-04](../../tests/release-cases.test.ts) | Impact, sparse traffic, runner loss and missing coverage stay private. Repeated impact and a separate coverage gap retain distinct case generations. Tested acknowledgement, escalation, clean checks and closure. The later [case tests](../../tests/release-cases.test.ts) cover dependency expiry at closure. No case created a public report or customer email. |
| [F02-05](../../tests/release-history.test.ts) | Projected 95 measured and 100 editorial days. Launch exposed at most 90 of each. Tested service/date filters, timezone, keyboard access and server-rendered detail, late correction at midnight, sparse coverage and plan downgrade. [Interrupted withdrawal and restore](../../tests/release-archive.test.ts) could not restore redacted text. |
| [F02-06](../../tests/release-api.test.ts) | [Reader integration](../../tests/release-projection.test.ts) advanced from 40 through removal 42 without serving correction 41. Rebinding rejected prior cursors and validators. A missing live row for an active service failed screening. The SQLite client completed the 512-report replacement in 27 calls within 20 simulated seconds. |

### Full month

Run `npm run test:month` separately from coverage. The [November 2026 UTC run](../../tests/release-metrics-month.ts) processed 43,200 minutes in reversed batches using a fixed clock. These are internal synthetic calculations. Public numeric approval remains under [ADR-07](../decisions/07-public-numeric-approval.md).

| Scenario | Down minutes | Unknown minutes | Availability on known time |
| --- | ---: | ---: | ---: |
| Entry loss | 10 | 0 | 99.977% |
| Disjoint losses | 50 | 0 | 99.884% |
| Five minutes overlapping | 45 | 0 | 99.896% |
| Entry with gaps, revised | 10 | 50 | 99.977% |

One accepted receipt at the inclusive 24-hour boundary reduced 51 unknown minutes to 50 in the revised edition. Coverage was 99.884% with 43,150 known minutes. The 99.861%–99.977% bounds straddle 99.9%, so the objective is indeterminate. No publication event was created.

### Package and checks

On `80de2fa` the following completed locally.

| Check | Result |
| --- | --- |
| `npm run check` and `npm run coverage` | Type checking and lint passed. 411 tests passed. LCOV mapped 33,729 of 35,671 lines across 150 loaded source files. Unloaded entry points are outside that denominator. The separate month run also passed. |
| `npm run check:release`, `npm run check:ui` | 18 static pages at 100% and 200% text, 320 and 1280 CSS pixels. 92 automated accessibility scans passed. The static layout matrix and selected portal journeys have different coverage. This is not a conformance audit. Checked keyboard access and the portal, history, status and enrollment journeys. |
| `node website/build.mjs` and `node --test website/check.mjs` | 15 tests passed. |
| `npm run rehearse:observe` | Earlier standalone runtime only. One impact case and one runner case, no public notices. |
| `npm run onboarding:check -- --rehearse fixtures/onboarding/relavium.json fixtures/onboarding/learnstack.json` | Two pages, 22 stored receipts, 22 duplicates, zero sends. |
| `npm run build:production` and `bash infra/release/verify.sh` | Clean archive with 65 listed files plus its SHA256SUMS manifest passed isolated boot, TLS routing, reader continuity, subscriptions with intercepted transport, independent removal, interrupted recovery, quarantine, reactivation and schema rejection checks. |

The [packaged exercise](../../scripts/check-monitoring.mjs) seeded synthetic registrations and evaluation positions for Relavium, LearnStack and a generic tenant in an isolated container. It used the packaged sockets with two regional identities and an aggregate per tenant. Nine receipts yielded three private duty alerts, three degraded readbacks and zero automated publications. A separate seeded editorial change per tenant advanced its own feed from zero to one. Cross-host cursor reuse returned 410. No letters were produced. The portal tests exercised source approval separately. This run establishes local isolation and correctness with controlled inputs. Regional independence in hosted infrastructure and external latency remain unverified.

### Additional local checks

- A disposable in-memory SQLite run seeded 10,000 synthetic incidents, each spanning 50 services. Repeat with [`npm run bench:archive`](../../tests/release-archive-benchmark.mjs). Over 30 calls to [messages](../../src/release/publication.ts) per binding, the median was 0.962 ms for 30 current reports and 0.139 ms for an empty replacement binding. The query plan used the binding-specific state and recent-report indexes. This measures one local read operation, excluding fixture creation and network time.
- Parsed the [source draft](../reference/onboarding-manifest.md#existing-page-source-draft) with the release parser and fed the five success responses and one 410 from [polling examples](../reference/public-updates.md) to the standalone client. The [executable fixture](../../tests/release-contract-docs.test.ts) now reads both documents. Both resume paths ended at 42 with no retained report. A 410 cleared the checkpoint.

## Storage, compatibility and reversal

- Platform v7 appends scoped registration ranges, receipts, minute editions, daily sums and investigations to v6. An additional two-region target costs 86,400 initial observations per 30 days. Budget retries separately. Retain raw comparisons for seven days and day aggregates for up to 400 days. Public measurements cover at most 90 UTC days.
- Platform v8 adds binding-specific generation, notice sequence, latest state per service and body-free publication fences. Backfill links from approved publications. A withdrawal remains a barrier to older impact. The reader checks immutable blocks of up to 32 reports before switching. Expose up to 512 reports, with unresolved current impact also available on the page. Editorial visibility defaults to 90 UTC days. A reviewed scoped Team or Scale policy permits 365 in the disposable rehearsal. Compaction after 400 days preserves unresolved impact.
- Platform v9 adds per-sequence publication fences, feed membership and ordering, source versions, rate limits, case decisions and coordination. The prior migration SQL is unchanged.

- Independent journal v3 appends editorial restrictions to subscriber withdrawals. The [upgrade procedure](../runbooks/cx33-production.md) requires a compatible removal service throughout. Reconcile later restrictions before projection. An incompatible prior build cannot be started against the new files. Quarantine any restore, reconcile bindings and authority, rebuild and compare an unaffected page, and use a compatible corrective build after writes.

## External decisions held

The pre-PR exercise was local. [PR 4](pr-4-remediation.md#merge-and-verification) subsequently passed PR validation and SonarCloud analysis. The Master workflow passed on its second attempt. The separate Master SonarCloud check was cancelled. No hosted migration, live probe, paid inference, sibling repository change, real notification or public deployment was part of the exercise. The [hosted email hold](../integrations/hodeconnect.md) remains. No external producer or named customer polling client has qualified this revision. R14 and the [commercial register](../roadmap/current.md#acceptance-register) remain open under their existing gates. No release approval is implied.
