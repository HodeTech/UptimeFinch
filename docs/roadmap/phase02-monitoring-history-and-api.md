# 02 · Monitoring, uptime, archive and public data

[Current plan](current.md) · Critical · Reliability and integrations · [Next phase](phase03-branding-and-publishing.md)

**Outcome.** Operators see a reproducible signal, a distinct investigation and the limits of the evidence. Visitors can distinguish a measured disruption, a manual announcement and a gap. A public client can read the same approved state and track corrections.

Use [F01-01](phase01-subscriptions-and-notifications.md#f01-01--freeze-the-release-baseline-and-page-identity) identifiers and [F01-04](phase01-subscriptions-and-notifications.md#f01-04--freeze-the-audience-and-run-the-delivery-worker) delivery rules. Work on source contracts and deterministic evaluation can start in parallel. The [M1 implementation](../../src/domain/m1), [intake](../../src/services/intake.ts), [evaluator](../../src/services/evaluator.ts) and [history](../../src/services/history.ts) are reference behavior. The current reader’s manual activity strip supplies no measured minutes.

## Observation sources

### F02-01 · Register and approve sources

- [ ] A reviewed, authorized source can be enabled without executing the submitted configuration during import.

Extend the wizard and [v1 manifest](../reference/onboarding-manifest.md) through one validator. Keep manual services valid. Map each monitored service to an approved bounded HTTPS check or aggregate series with tenant, target owner, region pair, expected result, dependency set, method version and activation minute. Show an example, quota impact, redacted diff, evidence age and a separate test result in both portals. Recheck ownership, policy and current grant before apply. No outbound requests during form submission, preview or JSON import.

Enforce the [target and series limits](current.md#offer-boundaries) under concurrent registration. Use scoped credentials with explicit rotation, overlap boundary, revocation and drift detection. Keep validation jobs separate from measured samples. Reject invalid dependencies, duplicate keys, unapproved targets, stale approval, expired proof and out-of-scope endpoints. A dry run must leave public status, counters and alerts unchanged.

### F02-02 · Operate two independent observers and authenticated intake

- [ ] Both observer paths produce durable scoped evidence and loss on one path stays visible.

Run checks only for verified destinations in isolated workers with bounded time, response size, concurrency and network policy. Apply destination restrictions at dispatch, refuse redirects outside policy and stop on changed authority. Record heartbeat, clock health, region, expected and actual start, result and reason for a missing vote. Keep paid inference disabled. Use [private observation submission](../reference/contracts.md#private-observation-submission) for scoped, authenticated aggregate and probe receipts.

Deduplicate by source, slot and revision. Acknowledge after durability. Bound queues and retries per tenant. Prove zero versus silence, stale credentials, conflict, full buffer, out-of-order replacement, missing region, abrupt restart and handover between sources. Losing the consumer cannot delay a product request or break account-free BYOK. Verify a second tenant can still publish during replay.

## Evaluation and response

### F02-03 · Integrate M1 and reproduce the month

- [ ] Independent recomputation matches the recorded month, including gaps and late evidence.

Pin mapping, source and method per UTC minute. Implement the [measurement rules](../reference/measurement.md) for two votes, traffic sample thresholds, dependency propagation, display latches, the 120-second admission cutoff and 24-hour revision window. Persist the evaluation cursor and result atomically. Keep observed and revised editions, counts, gaps, union of overlapping failures and coverage. Apply the same rules to scheduled maintenance. Preserve late corrections without replaying public messages.

Recompute [worked vectors](../reference/examples.md) independently through day and month boundaries. Two failed locations produce raw down, a pass plus a missing vote gives unknown, and recovery requires three clean minutes. A failing family with a healthy gateway must leave unrelated families unchanged. Verify low volume, empty sets, saturation, dependency overlap and an interrupted replay. Keep public percentages off pending the [numeric approval](../decisions/07-public-numeric-approval.md) and required coverage.

### F02-04 · Detect automatically and notify the right people

- [ ] One symptom produces one staff case and no unapproved visitor communication.

Apply the [incident and case rules](../reference/states.md). Open one internal investigation per symptom, route deduplicated alerts to the staffed escalation channel and distinguish lost coverage from a detected incident. Show evidence, owner, impact, next check, acknowledgement, escalation, recovery progress and false-alert review. Repeated evidence updates the same case. Record notification lag and unacknowledged alerts.

Offer a prefilled private draft with affected services. Require the publication and audience decisions in phase 03 before visitor mail. Automatic detection alerts responders immediately. A sample alone cannot publish, notify subscribers or resolve an incident. Test alert delivery failure, isolated regional impairment, unknown streak, recovery, recurrence and a corrected historical sample.

## Visitor history and integrations

### F02-05 · Build history and incident archive

- [ ] The archive distinguishes measured, manual and missing periods at every plan boundary.

Project up to 90 days of measured daily history on all offers. Keep the editorial archive at 90 days for Launch and up to 365 for Team and Scale under the approved retention policy. Separate observation time, publication time and last correction. Provide service filters, date ranges, durable incident links, paged history, timezone labels, keyboard-accessible day details and equivalent no-script text. Empty, missing, provisional, corrected and prelaunch periods need distinct labels. A day with no posts cannot imply uptime.

Test overlapping maintenance, a report older than the visible list, a late correction at midnight, sparse data, timezone changes, plan downgrade and removed services. Rebuild from an isolated checkpoint and compare totals, archived links and withdrawal outcomes. Bound page size, scans and stored editions. Keep imported history separate from measured data.

### F02-06 · Ship the public JSON API and revision feed

- [ ] An independent polling client recovers edits and removals without leaking restricted content.

Serve the [current v1 representation](../reference/contracts.md#public-read) and a separately versioned, bounded public update feed. Use a single sanitized snapshot generation for HTML, JSON and feed. Document examples, locale negotiation, freshness, schema, event ID, revision, ordering, pagination, correction links, removal markers, rate limits and retry. Preserve existing v1 semantics. Decide the additive history contract with consumers before expanding v1. Provide a polling example in the Management Portal.

Prove one client can resume after a missed page, reconcile an edit and remove a withdrawn entry. Test conditional reads, stale validators, host reassignment, language removal, out-of-order publication and private-page denial. Never serve a previous tenant’s cached data. Get a named consumer and record the revision and cache-withdrawal contract before opening R14. Customer apps must continue working if the feed is unavailable.

## Exit and reversal

Exercise both sponsor fixtures and a generic tenant through the packaged path with controlled clocks. Compare raw receipts, M1 counters, case count, alert recipients, public readbacks and feed revisions. Run `npm run rehearse:observe`, `npm run onboarding:check -- --rehearse fixtures/onboarding/relavium.json fixtures/onboarding/learnstack.json` and the [common checks](current.md#implementation-and-review). Hosted observers, paired producer tests and external latency belong to phase 06.

On false health or scope drift suspend the affected producer and numeric output, expire stale projections to unknown, retain manual communication, restore the previous approved map and replay from the last consistent cursor without duplicate alerts.

**Trace.** A1.3, A2.2, A4.2 · J06, J09, J10 · R01, R03–R07, R14 · H1–H4 · P3-TRANSPORT, P4-CONTROL, P6-CONTINUITY.
