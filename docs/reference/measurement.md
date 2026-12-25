# Measurement rules · M1

**For implementers and reliability reviewers · Proposed.** How do two readers reproduce the same month? Compute one raw classification per scoped UTC minute. Count that minute once. Confirm transitions separately for the live display. Preserve unknowns and the method revision. Next [worked vectors](examples.md) and [event format](contracts.md).

**22 December 2026 UTC · Reliability.** The [phase 02 full-month exercise](../evidence/phase02-monitoring.md#full-month) compares original and revised November UTC editions in the release store. The [reader](public-updates.md#current-state) recomputes expiry and rollup without querying the writer. Public numeric approval remains separate.

[Release measurements](../evidence/pr-4-remediation.md) use continuous producer grants from observation time. A gap cannot be healed by a later credential. Stopped or quarantined sources supply no new evidence. A day shows the worst known state with an independent gap indicator and, when available, the count of unknown minutes. A page day can include a service that has since been removed. Its original measurements stay in the aggregate. By default the public reader omits percentages. [Service-day approval](../runbooks/service-monitoring.md#public-percentages-and-removal) permits eligible daily rates for one service. The aggregate page state stays qualitative.

**Service collection · 25 December 2026.** The [regional collector](../../src/collector/http.ts) measures round-trip time with a monotonic clock from DNS lookup through the complete response. Verify the original HTTPS name, chain and validity period. Only explicitly approved HTTP-only services may omit TLS. A changed address outside the operator pin is missing evidence. A valid start with a DNS, TLS, connection, timeout or response failure is a failed vote. Diagnostics are outside M1.

The private dashboard pools the latest accepted revisions of successful probes in the current and preceding 59 UTC slots of the current registration. It shows sample count and nearest-rank p50 and p95. A response-time summary never changes the health vote. Calendar selectors sum raw revised service-day counts through the latest finalized minute. Keep low-volume complete buckets in request success, incomplete ones out. See the [measurement vectors](../evidence/service-monitoring.md).

## What each source can prove

| Source | Primary evidence for | Cannot establish |
| --- | --- | --- |
| Two external runners, each checking an approved entry point every minute | Public reachability of that exact path from those locations | Valid user session, successful payment, media or completion |
| Gateway readiness predicate served on the real public dispatch ingress | Gateway availability proxy when tested externally | A successful upstream invocation |
| Internal readiness, resource saturation, queue and release drift | Staff alert and corroboration | Automatic global outage |
| Allowlisted aggregate of real outcomes | Public observation for mapped route, operation or location when qualified | Silence as availability, private route names, other products' status |
| Bounded transaction on isolated fixtures | Staff validation of the tested journey | Actual customer success or an automatic replacement for missing traffic |
| Supplier notice or operator report | Staff investigation. A publisher can record verified or explicitly uncertain customer impact | Automatic alteration of measured history |

A gateway pass requires valid name resolution and certificate, a timely HTTPS 200 with the expected bounded ready marker and current local admission readiness. Propose a precomputed local predicate refreshed every five seconds, false after 15 seconds without refresh. It verifies that the gateway can accept work against its own required control state, without a paid call or a synchronous dependency walk. Exclude supplier capacity, individual entitlement, account sign-in and route choice. Validate false positives against staged admission failures. A responsive but broken stream handler can escape this measure. Report that impact separately and reconsider the proxy at P10-02.

If the gateway fails and an upstream also fails, preserve both facts. A green probe cannot erase a failed stream. Conversely a route error never changes the gateway counter. A confirmed gateway outage propagates to each configured dependent route for the affected interval even if route traffic disappears. Supplier warnings alone never win over measurement. An authorized [editorial notice](states.md) can lead the page while the measured state remains visible.

## Time and admission

1. Use UTC calendar months and half-open minute intervals `[t,t+60s)`, aligned to epoch minutes. Evaluate only active scope from the next aligned activation until an aligned retirement. On late renewal, finish pending slots that started before expiry. Slots starting from expiry up to but excluding renewal are outside scope and generate no missing votes or coverage alerts. Split at configuration changes and month boundaries. A midmonth activation gets a partial-period label and cannot pass a full-month objective.
2. Pin the monitor set, dependency graph, location pair, route mapping, release and method revision for each slot. A change takes effect at an announced minute. Reset live streaks when rule, monitored target or voting set changes. Carry streaks across midnight otherwise.
3. For the pilot use two fixed regions A and B. Each runner starts once at t+0 through t+10 seconds inclusive with an eight-second total timeout, no intra-slot retries. Wrong response, timeout, DNS, connection or certificate failure after a valid start is a failed vote. Invalid clock (absolute independently estimated skew over five seconds), missing heartbeat, runner self-test failure or missed start gives no vote. Record the reason, never substitute the other region. Staff receive a runner alert after one missing slot.
4. Assign traffic by terminal observation time, including deadline or detected stream break. An unresolved loss is a health outcome at detection even while billing remains open. Charge a very long job to the observed terminal minute only. Track stuck in-flight jobs by separate staff alarm. Export every closed minute, including zeros. Incomplete buckets have no vote.
5. Trusted receipt is at durable admission. Close a slot at `t+120s`, including receipts at that instant. Evaluate in event order at the first scheduler pass after the cutoff. Process only durable receipts through the cutoff. Select the highest admitted revision per semantic slot through that cutoff, even if it invalidates a previously complete bucket. Ties use ascending lexical event ID. Reject conflicting same-slot data per [v1](contracts.md). A delayed scheduler catches up from its watermark. Never issue a retroactive probe.
6. Freeze this **as observed** series. For the **revised** series take the highest valid revision per slot (an incomplete replacement contributes unknown) admitted by `t+24h` inclusive, including late first arrivals. Recompute affected raw minutes, derived unions and day sums, and label changed history with revision and time. Close the monthly revision 24 hours after month end. Later disputes require a named reviewer and a new annotated edition. Never rewrite what viewers saw, reopen automatically or replay notices for corrections. Show live state from as observed, historical percentages from revised data with provisional dates until sealed.

## Raw classification

**External.** Per region use pass = operational, fail = down and no vote = unknown. Global down requires two failures. Two passes give operational. One failure plus a pass or absence gives degraded and names the failed vantage. One pass plus absence, or two absences, gives unknown. Always display each region and missing-vote count. Both locations can share a network provider. This is observed reachability, with no claim about all users.

**Traffic.** For each private route × operation × public scope, or an independently defined journey series, count each eligible terminal attempt once. A replaced attempt is distinct. A reconnect or duplicate frame contributes nothing. Do not add operation aggregates to their constituent attempts. Product-wide logical success, if needed, requires a separate deduplicated series.

| Terminal evidence | Category and effect |
| --- | --- |
| Valid required terminal result including final stream frame or completed authorized media job | `ok` |
| Explicit supplier rejection due to capacity, including an upstream rate limit | `throttle` failure |
| Proven supplier error, local service failure or enforced deadline without completion | `supplier`, `service` or `timeout` failure respectively |
| Output began, required termination missing | `interrupted` failure, or `uncertain` failure for unknown origin. No automatic root-cause inference. |
| Connection lost before useful output with uncertain outcome | `uncertain` failure |
| Account rate or plan limit, balance refusal, invalid request or explicit voluntary cancellation before failure | `limit`, `balance`, `invalid` or `cancel`, excluded and counted separately |

Take the first terminal observation. For simultaneous evidence prefer proven earlier refusal/cancellation, then valid completion, then interruption after output, then timeout, then throttle, supplier, service and finally uncertain. Record uncertain failures as customer-visible without assigning gateway or supplier cause. Loss of the collector itself yields incomplete telemetry. Pre-dispatch platform queue expiry belongs to a separate journey series, never an upstream attempt.

Let N = ok + all six failure counters, F = N − ok. For a complete minute with N ≥ 20, down if 5F ≥ 4N, degraded if 20F ≥ N and below down, operational otherwise. At N = 20 one failure is 5%, sixteen are 80%. Below 20 even one of one could suggest 100% failure and one of one could suggest perfection. Mark unknown and alert staff on any failure. This threshold is a conservative design assumption, not statistical confidence. Pilot review must examine sparse coverage by route.

**Request success** over a selected interval = 100 × sum(ok) / sum(N) across all complete buckets, including small ones. Show counts and complete/expected bucket coverage privately. Public display requires total N ≥ 20 and approved granularity. Never average percentages. At zero or insufficient public N show “Insufficient traffic”, without a numeric value. Show partial collection explicitly.

**Performance** is independent. Producer measures monotonic elapsed milliseconds for enqueue to admission or terminal refusal, dispatch to first useful output (exclude headers, keepalives and invisible reasoning) and dispatch to terminal success. For a completed stream with at least two visible tokens and positive span, sustained rate = (visible tokens − 1) × 1,000 / milliseconds from first through last visible token. Exclude ineligible samples per metric. First-output timing includes subsequently interrupted streams. Report sample counts, interruptions and timeouts alongside speed to expose survivorship bias.

For each minute sort eligible per-attempt values ascending and select ranks ceil(0.50n) and ceil(0.95n), one-based. Round once half up to whole ms or tenths of a token/s. Publish only at n ≥ 20 for that metric. No percentile merging. If a wider range is selected show the minute series with gaps. Proposed staff-only slow alert after two qualified minutes with first-output p95 > 5,000 ms, clear after three at or below. No speed-only downtime.

## Dependencies and live display

Use only approved required edges in an acyclic graph within the same production scope. Apply in topological order **before** live confirmation. For a serial route take down if any required input is down, else degraded if any degraded, else unknown if any unknown, else operational. Always propagate separate missing flags. Manual components cannot participate in a required edge. Include the route's own direct observation. An optional supplier or a relation to an unrelated component has no automatic effect. For redundant paths use an aggregate of actual journey outcomes or split the paths. Do not infer total failure from one redundant path.

For an inherited degraded or down state, freshness follows the most recent evidence that supports the strongest effective impairment, including through a chain of required edges. Keep the direct observation time separate. For example, a split gateway vote can make an idle route degraded while its own last traffic time remains null. A newer degraded vote cannot keep a stronger down state fresh. An unknown input contributes a missing flag without an invented timestamp.

A family, group or page is down only if every active visible child is down. Otherwise any down or degraded child makes it degraded, then any unknown makes it unknown, otherwise operational. Empty sets are unknown. Always list affected and uncertain children including locations. Apply this group rule to **displayed** children, without a second streak. Compute a separate raw group history by the same rule from raw children. Never sum component downtime or invent a page SLA. Cross-product shared services supply separate sanitized inputs, never graph edges across products.

For each measured leaf (including a derived route), process the raw minute as follows. Keep an alarm latch and a clean streak, initially clear. Missing minutes break consecutive counts.

| Input | Display after finalization |
| --- | --- |
| Down | Latch impairment. First consecutive down displays degraded, second and later down display down. Once confirmed down, retain down through further down until a different input. |
| Degraded | Latch impairment and show degraded immediately. Reset down and clean streaks. |
| Operational | Reset down streak. Without impairment show operational. While latched show “Degraded · recovery checks 1/3” then 2/3, clear on third consecutive operational. |
| Unknown | Always show unknown immediately. Reset both streaks, retain impairment latch for eventual recovery. |

A missing scheduled result means unknown at finalization, subject to the external split rule. A snapshot's page-wide expiry is the earlier of creation + 180 seconds and evaluation watermark (last finalized slot end) + 240 seconds. At or beyond that point mark all observed states unknown. Without a watermark all observations are unknown. No fixed display lifetime can revive old evidence. A leaf whose last qualifying evidence is at least 240 seconds old is unknown even on a freshly republished page, except for a current measured dependency failure, which is labeled inherited. For probe age use the latest valid vote start, for traffic the latest complete qualifying bucket end. Group evidence time is the oldest contributory child time, null if any required time is missing. Display a region's own timestamp alongside its vote. Apply the [reader deadline](contracts.md#public-read) on cache hits too. Show last valid observation time or “Never observed”. A zero bucket proves collection only. Manual-only components show “No automated coverage” with last report time separately. Exclude them from measured group inputs and label summaries “Monitored services”. Expiry never clears a notice.

## Time arithmetic

For a scope let E be active minutes expected so far through the finalized boundary. D, G, H and U are raw down, degraded, operational and unknown minute counts. E = D + G + H + U. K = E − U. Coverage = 100K/E. Observed availability = 100(K − D)/K. Also show degraded minutes, and for probes valid votes / (2E) to expose partial observation. Apply [page approval](../decisions/07-public-numeric-approval.md) to public numbers. Show degraded minutes only with at least 20 expected minutes, and valid-vote coverage with at least 20 expected probe minutes. Keep the selected day or month window when an approval is revoked. Planned maintenance changes **none** of these counts. Partial degradation consumes no full-outage minute. Report it separately. Annotate any hour or day by worst known severity plus a gap count. An all-gap block stays unknown.

For E = 0 show “Outside observation period”. For E > 0 and K = 0 coverage is 0% and availability is “Unknown”. Otherwise render percentages to three decimals half up, compare exact fractions before rounding. Conservative full-period bounds are [100H/E + 100G/E, 100(E − D)/E]. For a fully elapsed gateway month compare the lower bound to the internal objective for a pass, upper bound below target for a miss, otherwise indeterminate. Include the bounds and unknown minutes even on a pass. Keep current-month results provisional. Portal approval is required before operational use. No route, UptimeFinch or contract target inherits this comparison.

Approved public service days show unknown minutes alongside coverage after 20 expected minutes. Show uptime after 20 known minutes, valid regional vote coverage after 20 scheduled probe minutes and traffic success after 20 attempts. Preserve missing observations as unknown. Never publish raw request totals. Restore approval invalidates earlier disclosure decisions.

## Paid checks

Default off. Prefer passive exports plus the readiness check. Only after separate route permission, funds, a harmless fixed fixture, provider terms and a tested stop switch, sample up to one approved route per family every six hours from one location with a hard aggregate daily and monthly spend cap. Reserve worst-case cost first. Bound output, duration and concurrency to one, discard bytes immediately, record only category and timing. No retries or fallback. Stop on ambiguous billing, throttling, stale permission, quota pressure, incident, lost meter or cap risk. Keep synthetic identity and counters separate. See [sensitivity](../research/cost.md).
