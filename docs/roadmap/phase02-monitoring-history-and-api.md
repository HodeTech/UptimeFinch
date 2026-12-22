# 02 · Monitoring, uptime, archive and public data

[Current plan](current.md) · Critical · Reliability and integrations · [Next phase](phase03-branding-and-publishing.md)

**Outcome.** Operators see a reproducible signal, a distinct investigation and the limits of the evidence. Visitors can distinguish a measured disruption, a manual announcement and a gap. A public client can read the same approved state and track corrections.

**Complete · 6/6 · 22 December 2026 UTC · `development` at `80de2fa`.** [Reviews and verification](../evidence/phase02-monitoring.md) · [ADR-16](../decisions/16-monitoring-and-reader.md) · [Polling contract](../reference/public-updates.md). All six outcomes passed with synthetic inputs. External producer qualification, live observers, R14 and sender activation remain separate decisions.

Use [F01-01](phase01-subscriptions-and-notifications.md#f01-01--freeze-the-release-baseline-and-page-identity) identifiers and [F01-04](phase01-subscriptions-and-notifications.md#f01-04--freeze-the-audience-and-run-the-delivery-worker) delivery rules. Work on source contracts and deterministic evaluation can start in parallel. The [M1 implementation](../../src/domain/m1), [intake](../../src/services/intake.ts), [evaluator](../../src/services/evaluator.ts) and [history](../../src/services/history.ts) are reference behavior. At the starting revision `91a680b`, the manual activity strip supplied no measured minutes.

## Engineering contract

Use the [shared conventions](current.md#technical-conventions), [slot engine](../../src/domain/m1/slot.ts), [expiry functions](../../src/domain/m1/expiry.ts), [map validation](../../src/integrations/onboarding.ts) and [ingest reference](../../src/web/ingest.ts). Integrate via a separately authorized ingestion surface. The public proxy strips credentials and the baseline portal writer recognizes only registered portal hosts. Register the machine origin, authenticate the peer and producer, retain the public header stripping and never route observations through the visitor application.

| Scope | Store and lookup | Commit rule |
| --- | --- | --- |
| Registration | Source, revision, service ID, map, region, permitted producer, effective minute range. Index by scope, series, region and start. | No overlapping writers within a slot. Require historical map match and current authority. |
| Intake | Unique producer event ID within scope and unique series, region, slot, revision within scope. Save normalized digest, durable receipt time and eligibility reason. | Commit event, replay receipt and pending evaluation pointer together. Return the original receipt only after current authorization. |
| Evaluation | One cursor per scope and partition. Raw minute key includes scope, service, UTC start, method and edition. Store display latch and evidence timestamp independently. | A lease fence and expected mapping guard cursor, aggregates, case intent and snapshot request. Keep late revisions off the live alert path. |
| Reader | Immutable generation contains sanitized state, evidence deadlines and references to paged day, report and feed projections. | Switch a generation only when all named objects validate. Keep private details in the writer. |

### Minute classification and alerts

For two external votes use pass/pass = operational, fail/fail = down, fail/pass or fail/missing = degraded, pass/missing or missing/missing = unknown. One missing runner slot alerts its operator independently of the public state. For complete traffic buckets use N eligible attempts and F failures. Below 20 attempts return unknown. At or above 20, evaluate `5F ≥ 4N` first for down, then `20F ≥ N` for degraded, otherwise operational. An incomplete bucket cannot establish health. Apply the approved [dependency graph and display](../reference/measurement.md) after raw classification.

At t+120s seal the original decision for live actions. A later accepted replacement up to and including t+24h changes only the revised edition. Retain the original comparison point and the replacement chain. Keep per-attempt success and time availability separate. For a zero denominator show the corresponding missing-data state. Never average daily percentages to obtain the month.

## Observation sources

### F02-01 · Register and approve sources

- [x] A reviewed, authorized source can be enabled without executing the submitted configuration during import.

**Integration inputs** [F01-01](phase01-subscriptions-and-notifications.md#f01-01--freeze-the-release-baseline-and-page-identity) · **Regression starting point** [onboarding](../../tests/onboarding.test.ts) · [contracts](../../tests/contracts.test.ts)

Use an authenticated source draft with `pageId, serviceId, expectedVersion, source, effectiveFrom`. A preview returns normalized scope, private diff, quota delta and blocking field paths. Submit schedules a separate approved diagnostic. Persist its reference, target revision, expected marker and expiry. Activation compares these values again at the next aligned minute. Manual pages remain operable before full manifest support in F04-02.

Extend the wizard and [v1 manifest](../reference/onboarding-manifest.md) through one validator. Keep manual services valid. Map each monitored service to an approved bounded HTTPS check or aggregate series with tenant, target owner, region pair, expected result, dependency set, method version and activation minute. Show an example, quota impact, redacted diff, evidence age and a separate test result in both portals. Recheck ownership, policy and current grant before apply. No outbound requests during form submission, preview or JSON import.

Enforce the [target and series limits](current.md#offer-boundaries) under concurrent registration. Use scoped credentials with explicit rotation, overlap boundary, revocation and drift detection. Keep validation jobs separate from measured samples. Reject invalid dependencies, duplicate keys, unapproved targets, stale approval, expired proof and out-of-scope endpoints. A dry run must leave public status, counters and alerts unchanged.

**Verification case.** At Launch capacity replace one of three targets at minute T. The old producer is valid before T only. Two parallel additions cannot exceed three. A target edit clears previous proof and produces no public vote.

### F02-02 · Operate two independent observers and authenticated intake

- [x] Both observer paths produce durable scoped evidence and loss on one path stays visible.

**Integration inputs** [F02-01](#f02-01--register-and-approve-sources) · **Regression starting point** [contracts](../../tests/contracts.test.ts) · [m1-slot](../../tests/m1-slot.test.ts) · [relavium](../../tests/relavium.test.ts)

Use `POST /v1/observations` with one validated event up to 8 KiB and matching idempotency key. Return 202 stored, 200 duplicate, 409 conflict or missing predecessor, 422 invalid or expired. Apply the [v1 limits](../reference/contracts.md#failure-and-evolution) of 120 per producer and scope per rolling minute, with bursts of 60 over ten seconds. Reserve capacity for live slots. Buffer at most 1,800 events for at most 15 minutes. Retry the same event on transient transport failures using the specified backoff. Schedule exactly one start per approved region in [t,t+10s] with 8s total timeout. Failed runner self-test, skew beyond 5s and missed start give missing evidence. Never run catch-up requests.

Run checks only for verified destinations in isolated workers with bounded time, response size, concurrency and network policy. Apply destination restrictions at dispatch, refuse redirects outside policy and stop on changed authority. Record heartbeat, clock health, region, expected and actual start, result and reason for a missing vote. Keep paid inference disabled. Use [private observation submission](../reference/contracts.md#private-observation-submission) for scoped, authenticated aggregate and probe receipts.

Deduplicate by source, slot and revision. Acknowledge after durability. Bound queues and retries per tenant. Prove zero versus silence, stale credentials, conflict, full buffer, out-of-order replacement, missing region, abrupt restart and handover between sources. Losing the consumer cannot delay a product request or break account-free BYOK. Verify a second tenant can still publish during replay.

**Verification case.** Repeat the exact probe from the [wire examples](../reference/contracts.md#private-observation-submission), then change its body under the same ID and withdraw its grant. Expect stored, duplicate, conflict and finally a denial. Check response codes, stored rows, cursor and audit.

## Evaluation and response

### F02-03 · Integrate M1 and reproduce the month

- [x] Independent recomputation matches the recorded month, including gaps and late evidence.

**Integration inputs** [F02-02](#f02-02--operate-two-independent-observers-and-authenticated-intake) · **Regression starting point** [m1-classification](../../tests/m1-classification.test.ts) · [m1-metrics](../../tests/m1-metrics.test.ts) · [m1-examples](../../tests/m1-examples.test.ts) · [m1-graph-display](../../tests/m1-graph-display.test.ts)

Select the highest eligible revision at each inclusive cutoff. Apply graph inheritance before live confirmation. Retain separate direct and inherited timestamps. The first raw down displays degraded, the second consecutive down confirms down. Unknown interrupts streaks. Roll up displayed children once. Keep the raw minute counts independent of the display latch. Compare exact fractions before formatting to three decimal places, half up. Track E expected, D down, G degraded, H healthy, U unknown and K = E − U. Coverage = 100K/E. Availability = 100(K − D)/K. E=0 means outside the period. K=0 with E>0 means unknown availability.

Pin mapping, source and method per UTC minute. Implement the [measurement rules](../reference/measurement.md) for two votes, traffic sample thresholds, dependency propagation, display latches, the 120-second admission cutoff and 24-hour revision window. Persist the evaluation cursor and result atomically. Keep observed and revised editions, counts, gaps, union of overlapping failures and coverage. Apply the same rules to scheduled maintenance. Preserve late corrections without replaying public messages.

Recompute [worked vectors](../reference/examples.md) independently through day and month boundaries. Two failed locations produce raw down, a pass plus a missing vote gives unknown, and recovery requires three clean minutes. A failing family with a healthy gateway must leave unrelated families unchanged. Verify low volume, empty sets, saturation, dependency overlap and an interrupted replay. Keep public percentages off pending the [numeric approval](../decisions/07-public-numeric-approval.md) and required coverage.

**Verification case.** Replay the table below using both event order and reversed receipt order with fixed receipt timestamps. At N=20, one failure degrades and 16 failures give raw down. A complete zero bucket proves collection only. At t+120s include the receipt. Compare an independent run with receipt at t+121s. That evidence affects revised history only. Reject unseen revisions after t+24h.

### F02-04 · Detect automatically and notify the right people

- [x] One symptom produces one staff case and no unapproved visitor communication.

**Integration inputs** [F02-03](#f02-03--integrate-m1-and-reproduce-the-month) · **Regression starting point** [publication](../../tests/publication.test.ts) · [editorial-review](../../tests/editorial-review.test.ts)

Enforce one active case per product, environment, series, public scope and symptom class. Persist case generation, first and last evidence IDs, owner, state, escalation deadline and alert receipts. Alert on first impairment, a coverage case after two unknown slots and private triage on sparse failure. Deduplicate internal alerts across retries. Keep acknowledgement and escalation assigned to the staffed responder channel.

Apply the [incident and case rules](../reference/states.md). Open one internal investigation per symptom, route deduplicated alerts to the staffed escalation channel and distinguish lost coverage from a detected incident. Show evidence, owner, impact, next check, acknowledgement, escalation, recovery progress and false-alert review. Repeated evidence updates the same case. Record notification lag and unacknowledged alerts.

Offer a prefilled private draft with affected services. Require the publication and audience decisions in phase 03 before visitor mail. Automatic detection alerts responders immediately. A sample alone cannot publish, notify subscribers or resolve an incident. Test alert delivery failure, isolated regional impairment, unknown streak, recovery, recurrence and a corrected historical sample.

**Verification case.** Process down, down, unknown, unknown and three clean slots. Expect one impact case and one distinct coverage case, each with its original generation. Clean evidence enables review. It never resolves a report or sends visitor mail automatically.

## Visitor history and integrations

### F02-05 · Build history and incident archive

- [x] The archive distinguishes measured, manual and missing periods at every plan boundary.

**Integration inputs** [F02-03](#f02-03--integrate-m1-and-reproduce-the-month) · **Regression starting point** [m1-performance-expiry](../../tests/m1-performance-expiry.test.ts) · [publication](../../tests/publication.test.ts)

Use an index on scope, service, UTC day, method and edition. Compact finalized raw rows after the approved replay window. Read a bounded day aggregate and a keyset-paged editorial timeline, ordered by published instant and stable ID. Preserve the proposed 400-day internal retention separately from public visibility. Keep the 90-day public default. Extending Team or Scale to 365 editorial days requires an approved retention revision before changing visibility.

Project up to 90 days of measured daily history on all offers. Keep the editorial archive at 90 days for Launch and up to 365 for Team and Scale under the approved retention policy. Separate observation time, publication time and last correction. Provide service filters, date ranges, durable incident links, paged history, timezone labels, keyboard-accessible day details and equivalent no-script text. Empty, missing, provisional, corrected and prelaunch periods need distinct labels. A day with no posts cannot imply uptime.

Test overlapping maintenance, a report older than the visible list, a late correction at midnight, sparse data, timezone changes, plan downgrade and removed services. Rebuild from an isolated checkpoint and compare totals, archived links and withdrawal outcomes. Bound page size, scans and stored editions. Keep imported history separate from measured data.

**Verification case.** With 95 measured days and 100 editorial days stored internally, Launch exposes at most 90 of each. A scoped removal cannot reappear in older cursors. Verify that redacted timeline pages stay redacted after restoring and reprojecting.

### F02-06 · Ship the public JSON API and revision feed

- [x] An independent polling client recovers edits and removals without leaking restricted content.

**Integration inputs** [F02-05](#f02-05--build-history-and-incident-archive) · **Regression starting point** [contracts](../../tests/contracts.test.ts) · [m1-performance-expiry](../../tests/m1-performance-expiry.test.ts) · [release-experience](../../tests/release-experience.test.ts)

Add `GET /v1/status` and a separate `GET /v1/updates?lang=tr&after=…` on the verified host. V1 status preserves its EN/TR contract and existing field meanings. Require approved EN and TR copy and compatible content for both. A page may offer more languages in HTML and the feed. Do not publish disabled languages in JSON. Qualify a versioned successor for other combinations before advertising them. Feed pages have a default of 20 and cap of 50 events. Opaque cursors bind host generation, locale and last sequence. Serve ascending changes, stable report ID, revision, action, publication time and approved link. A removal carries identifiers only. Return 410 and a full resync action for an expired cursor on an otherwise valid binding. A first read returns a snapshot reference and high-water sequence from one generation. Replace local state on resync. Persist each page of changes and next cursor together. If a valid page contains no surviving entries, advance over removed entries so polling cannot loop.

Provide current-state JSON on every offer and the feed on Team and Scale. Budget both read paths together under the v1 host and client limits. On downgrade revoke feed capabilities at the entitlement boundary, clear cursors and retain eligible HTML history and correction links.

Serve the [current v1 representation](../reference/contracts.md#public-read) and a separately versioned, bounded public update feed. Use a single sanitized snapshot generation for HTML, JSON and feed. Document examples, locale negotiation, freshness, schema, event ID, revision, ordering, pagination, correction links, removal markers, rate limits and retry. Preserve existing v1 semantics. Decide the additive history contract with consumers before expanding v1. Provide a polling example in the Management Portal.

Prove one client can resume after a missed page, reconcile an edit and remove a withdrawn entry. Test conditional reads, stale validators, host reassignment, language removal, out-of-order publication and private-page denial. Never serve a previous tenant’s cached data. Get a named consumer and record the revision and cache-withdrawal contract before opening R14. Customer apps must continue working if the feed is unavailable.

**Verification case.** Fetch through sequence 40, correct the report at 41 and withdraw it at 42. Resume from 40. Discard superseded text across every page, replay the removal and advance through 42 without exposing the withdrawn body. A new host generation cannot use the old cursor or get 304 from its validator. Test no-store missing projections, private hosts, unavailable translations and stale conditional requests.

### Proposed feed example

For a Team page, a successful `GET /v1/updates?lang=tr&after=cursor-forty` can carry the following redacted result when a correction at 41 has already been withdrawn. Sequence gaps are legal. Never render the withdrawn correction by replaying an older cursor.

```json
{
  "version": "1.0",
  "locale": "tr",
  "through": 42,
  "events": [
    {"sequence": 42, "report": "report-web", "revision": 3, "action": "remove"}
  ],
  "next": "cursor-forty-two",
  "more": false
}
```

For `publish` and `correct` include the approved same-host path, UTC publication time and event ID. Use (binding, sequence) to deduplicate all actions. For `remove` delete the local report and every cached revision. Keep polling from `next` after the indicated interval. Honor `Retry-After` on throttling. Publish the initial snapshot, resync and error fixtures with the consumer before enabling this proposed format.

## Compatibility and reference results

Preserve the 1.0 observation schema and existing [status semantics](../reference/contracts.md#public-read). Treat the new feed as a distinct contract. Pin its schema and publish valid, empty, correction, removal and cursor-reset examples before enabling it. Recheck publication and evidence deadlines on every hit. The cache lifetime is at most 30 seconds or the shorter remaining validity. M1 page validity ends at the earlier of generation + 180s and watermark + 240s. Expire individual evidence at 240s and recompute affected ancestors. Missing watermarks cannot assert health. Expired observations must not hide valid manual reports.

| November 2026 UTC, 43,200 expected minutes | D | U | K | Observed availability | Coverage |
| --- | ---: | ---: | ---: | ---: | ---: |
| Gateway loss only | 10 | 0 | 43,200 | 99.977% | 100.000% |
| Route A, separate 10 and 40 minute losses | 50 | 0 | 43,200 | 99.884% | 100.000% |
| Route A, same incidents overlapping five minutes | 45 | 0 | 43,200 | 99.896% | 100.000% |
| Gateway with 50 unknown minutes | 10 | 50 | 43,150 | 99.977% | 99.884% |

In the last row the conservative interval is 99.861% to 99.977%. The internal 99.9% objective is indeterminate. Use [the anchored cases](../reference/examples.md) and report provisional versus sealed editions. One extra one-minute target at two locations adds 86,400 expected events in 30 days before retries. Budget storage, processing and polling separately.

## Exit and reversal

Exercise both sponsor fixtures and a generic tenant through the packaged path with controlled clocks. Compare raw receipts, M1 counters, case count, alert recipients, public readbacks and feed revisions. Run `npm run rehearse:observe`, `npm run onboarding:check -- --rehearse fixtures/onboarding/relavium.json fixtures/onboarding/learnstack.json` and the [common checks](current.md#implementation-and-review). Hosted observers, paired producer tests and external latency belong to phase 06.

On false health or scope drift suspend the affected producer and numeric output, expire stale projections to unknown, retain manual communication, restore the previous approved map and replay from the last consistent cursor without duplicate alerts.

**Trace.** A1.3, A2.2, A4.2 · J06, J09, J10 · R01, R03–R07, R14 · H1–H4 · P3-TRANSPORT, P4-CONTROL, P6-CONTINUITY.
