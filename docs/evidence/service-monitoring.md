# Service monitoring review

**Merged into Master at `abb25c7` · 25 December 2026, Istanbul.** See [PR 8 verification](pr-8-remediation.md#merge-and-verification) for final test counts and release holds. The results below remain scoped to the original revisions.

**25 December 2026, Istanbul · 24 December 2026 UTC · Local development from `c8174ec`.** [Scope and choices](../decisions/21-service-monitoring.md) · [Operations](../runbooks/service-monitoring.md) · [Phase 02](../roadmap/phase02-monitoring-history-and-api.md) · [Acceptance register](../roadmap/current.md#acceptance-register)

## Scope and compatibility

Cemil ILIK requested service-level HTTP and HTTPS checks, certificate and response timing, detection and recovery, traffic statistics and automatic uptime history. Reliability owns the two regional clients and writer. Product teams own request attribution. The independent reader consumes a bounded projection. The [Portal handoff](../integrations/relavium.md) remains a separate owner decision.

| Boundary | Prior behavior | New behavior and checks |
| --- | --- | --- |
| Target | Synthetic runner and HTTPS manifest | Existing manifest remains strict. Service registration can also select operator-approved HTTP. An unapproved HTTP target and a protected host are rejected. |
| Observation v1 | One scoped receipt for a UTC slot | Same normalized event, map and idempotency checks. Private check authorization is additive. A duplicate is counted once. Incorrect credentials, mismatched region, changed map and hold prevent admission. |
| Readiness | Injected response classification | The local socket exercise used a temporary CA, HTTP and HTTPS listeners, a mutually authenticated gateway and a writer socket. A matching response passed. A redirect was rejected without a second request. A wrong certificate name failed TLS. A different DNS pin gave no vote. |
| Private measurements | Registration and evidence processing | Owner and domain reviewer see per-service timing, expiry, coverage, availability and traffic totals. Two setup checks for a replacement leave the original receipt alone. Invalid grant replacement closes authority. |
| Public HTML | State, evidence and manual notices | Without an audited decision the same qualitative output remains. Two scoped reviewers with separate fresh codes can enable a UTC service-day policy. Replay, self-confirmation, a changed page version and expiry do not grant permission. Withdrawal invalidates the projection. |
| Public JSON | v1 state and updates | No new fields. No change to stored M1 history or the publication command. A malformed rate fails snapshot validation. |

Install compatible readers before writers. A legacy reader binary was not paired with these artifacts. Do not depend on legacy rendering of the new optional HTML data. The original collector commit required no schema change. The [portal follow-up](#portal-follow-up) requires v19. Preserve the current release for any store retaining an HTTP registration. [Rollback and withdrawal](../runbooks/service-monitoring.md#public-percentages-and-removal) require closing the gateway and reconciling newer decisions before recovery.

## Portal follow-up

Review of `437e51b` found that signing up and opening a page could lose the service preference, the owner could only select operator-defined targets, and reporting a failed diagnostic could suppress an active receipt. The guided application and invitation flows now keep private requests separate from dispatch and public settings. The management view uses localized labels and distinguishes data arrival from M1 state. Requests are bound to a service and a page claim. A stale edit or activation cannot override a newer request.

[Application](../../tests/release-admissions.test.ts), [opening](../../tests/release-opening.test.ts), [invitation](../../tests/release-workspace.test.ts) and [source](../../tests/release-sources.test.ts) tests cover correction, ownership, role boundaries, stale forms, quotas, cancellation and activation. [Collector tests](../../tests/release-field-monitoring.test.ts) exercise independent acknowledgements, one missing region, silence and expired grants. [Migration rehearsal](../../tests/release-commerce.test.ts) interrupts and retries the populated v18 upgrade. Hosted acceptance remains open.

Local qualification at `cd42992` passed type checking, lint, 778 tests, the collector build, the customer and release browser checks and both package profiles. The initial package drill rejected a JSON function in the table constraint under the backup host’s `trusted_schema=OFF`. The [snapshot helper](../../infra/release/snapshot.py) now checks JSON on the closed copy. The repeated drill passed checkpoint, quarantine, restore, interrupted activation and rollback with the restriction intact.

## Recalculation

Use aligned UTC minutes, an unchanged M1 graph, receipt cutoff at start + 120 seconds and revision cutoff at start + 24 hours. The private dashboard and optional public service day take revised totals. A late correction cannot repeat a live alert.

| Synthetic input | Denominators | Result |
| --- | --- | --- |
| Two TLS failures per minute twice, one single-region minute, three healthy minutes | 6 expected, 5 known, 2 down, 1 unknown | 60.000% observed availability and 83.333% coverage. Degraded, down, unknown, recovery 1/3, recovery 2/3, operational. Zero notices or notification intents. |
| 19 successes, one timeout, one invalid request | 20 eligible, one failure | 95.000% request success. The minute is degraded. Replaying the export preserves counts. |
| One failed minute, 20 clean minutes, each with 20 eligible outcomes | 21 expected and known, 400 successes in 420 attempts | 95.238% availability, 100.000% coverage, 95.238% success after authorization. 19 known minutes suppress availability. All 20 minutes unknown give zero coverage and no uptime figure. |
| November 2026 with a ten-minute entry outage and 40-minute route outages | 43,200 minutes. Disjoint union 50, five-minute overlap gives 45 | Entry 99.977%, disjoint 99.884%, overlap 99.896%. Original 51 unknown minutes become 50 after one correction. Revised coverage 99.884%. The objective remains indeterminate. |

## Verification and limits

- [Field and disclosure tests](../../tests/release-field-monitoring.test.ts), [local transport](../../tests/release-monitor-channel.test.ts), [deployment separation](../../tests/release-gateway.test.ts) and [full-month replay](../../tests/release-metrics-month.ts). The transport test redirects DNS and TCP destinations to temporary listeners within the test process. No production endpoint was contacted.
- Checked twelve isolated browser views covering empty and waiting states, populated English and Turkish dashboards, application entry, errors, preview, pending requests, reviewer controls, public summary and filtered history. With and without JavaScript the owner could submit a request, receive a correction, change the method and withdraw. The visitor page omitted the private series. No overflow at 320, 375 or 1360 CSS pixels. The additional narrow-screen axe pass used expanded details. The release browser checks covered 18 static pages and 153 accessibility scans. Customer and staff keyboard and no-script journeys passed. Manual assistive technology validation remains open.
- The incremental infrastructure spend in this exercise was zero. A continuously active entry point schedules up to 2,880 target requests per UTC day across two regions. Each traffic series exports 1,440 closed buckets per day. Check channel capacity and target load before enabling. The first hour view reads at most 60 slots per stream. No hosted performance or cost measurement was made.
- No external region, actual target certificate, live traffic counter, hosted identity rotation, sibling product change, sender, public approval or deployment. Network independence, durable upstream completeness, operator drill and joint acceptance are unverified. Shared CX33 stays held.
