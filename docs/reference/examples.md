# M1 reproducibility cases

**For producer and consumer reviewers.** What should the same evidence produce? Numeric public copy assumes owner approval for the illustrated measure. Otherwise show the state, last evidence and uncertainty alone. These synthetic expectations test [M1](measurement.md), including cases in which an available gateway says nothing about the model. They are paper calculations. Use [v1](contracts.md) to encode each row.

## Time and attribution

Take the full 30 UTC days of November 2026. Every minute has two passing probes and 20 completed requests on each route unless replaced below. In this fixture both routes depend on the gateway. Outside provider faults, even if direct route evidence is absent during a gateway failure, inherited downtime still applies. All events arrive before cutoff.

- 30 × 24 × 60 = 43,200 minutes. 43,200 × 0.001 = 43.2 minutes = **43 minutes 12 seconds** of equivalent downtime. The minute proxy can measure 43 or 44 full minutes. No contractual SLA follows.
- Replace gateway votes by two failures for Nov 1 [10:00,10:10). Replace A's outcomes with 20 supplier failures per minute [11:00,11:40). Gateway D = 10, A D = 50, B D = 10. Display “Gateway 99.977% · Family A 99.884% · Family B 99.977%”. Coverage 100.000%.
- Move A's supplier interval to [10:05,10:45). Gateway D = 10. A loses 10 + 40 − 5 = 45 minutes, availability 99.896%. Display “Gateway 99.977% · Family A 99.896% · Family B 99.977%”. One combined incident can cover multiple components. Do not add their minutes for a page total.
- If instead a month has D = 10, G = 0 and U = 50, K = 43,150. Observed availability 99.977%, coverage 99.884%, lower bound 99.861%, upper 99.977%. Display “Coverage incomplete · 50 minutes unknown”. Internal objective indeterminate.

## Slot fixtures

Each case starts operational independently on Dec 1 UTC. Times name slot **starts**, finalization occurs two minutes later, and render here assumes an immediate projector. A/B votes start at +04 seconds with 200 ms duration except eight-second timeouts. Unspecified counters zero. All healthy companion series have 20 successes in each slot. Quoted copy is illustrative English for the indicated scope. Where a row cites a prior qualifying bucket ending at a stated time, seed that earlier bucket separately; the zero buckets in the row are not qualifying traffic.

| Raw input | Derived evidence | Exact visible result |
| --- | --- | --- |
| 09:00–09:04 inclusive, pass/pass every minute. Route A sends five complete zeros, last qualifying bucket ended 09:00. | Gateway H = 5. Route K = 0, U = 5. No independent end-to-end check. | At 09:06 “Gateway operational. Family A unknown · insufficient traffic. Last measured 09:00 UTC.” No success number. |
| 10:00 v1 traffic sample. One stream dispatched at 10:00:10, first token +700 ms, transport lost +3,000 ms without a final frame. Other 19 complete. Two limits and one empty balance. | N = 20, uncertain = 1, F/N = 5%. G = 1. Three refusals excluded. No provider blame. First-output n = 20, finish n = 19. | At 10:02 “Family A degraded · 95.000% completed. Some streams stopped early. Gateway operational.” Suppress finish latency. |
| 11:00 and 11:01 A times out, B passes. A passes again at 11:02–11:04. | A regional D = 2, global G = 2, global D = 0. First failure warns. Both healthy minutes before the third still show recovery. | At 11:03 “Gateway degraded · unavailable from Region A. Region B operational.” At 11:06 “Gateway operational.” |
| 12:00 supplier advisory, pass/pass and 20 of 20 A complete | Gateway and A H = 1. Staff note only. | At 12:02 “Gateway operational. Family A operational.” No subscriber event. |
| Approved work [13:00,13:10), pass/pass except fail/fail at 13:04–13:06. | D = 3, H = 7 in ten minutes. 70.000% availability. Active maintenance does not suppress the unexpected failure. | At 13:07 “Gateway unavailable. Maintenance scheduled until 13:10 UTC.” At 13:11 “Gateway operational. Maintenance ended.” |
| Fail/fail at 14:00 and 14:01. Pass/pass 14:02–14:04. Report resolves at 14:08. Both runners submit approved revision 2 for 14:01 at 14:20 correcting to pass/pass. | As observed D = 2. Revised D = 1 in five minutes. Keep the original recovery and resolution. | “Resolved 14:08 UTC. Measurement corrected 14:20 UTC · 1 minute unavailable.” No reopening or automatic mail. |
| 15:00 pass/missing, 15:01 missing/missing. Last two-sided evidence at 14:59:04. A valid 15:01 pair arrives at 15:05. | At 15:03 K = 0 of 2. Revised later K = 1, U = 1. The late pair cannot restore current health. | “Gateway unknown · coverage incomplete. Last probe 15:00:04 UTC.” Revised history “100.000% observed · 50.000% coverage.” |
| 16:00–16:01 A gives 16 throttle and four complete each minute. B gives 20 complete. Gateway passes. Duplicate A export for 16:01. | A down twice, 8/40 success. Duplicate contributes zero. One case for A. | At 16:03 “Partial disruption · Family A unavailable. Gateway and Family B operational.” |

**Delayed recovery.** After two down minutes at 17:00 and 17:01, both passes for 17:02 arrive at 17:06, missing the 17:04 cutoff. Timely pass pairs resume for 17:03, 17:04 and 17:05. At 17:04 show “Gateway unknown · awaiting evidence.” At 17:06 show “Degraded · recovery checks 2/3” despite the backfill. At 17:07 show “Gateway operational.” Revised history now has two down and four healthy minutes. As observed retains the gap. The publisher decides when to resolve.

Boundary checks include 19 of 19 (unknown minute), 19 of 20 (degraded), 4 of 20 (down raw), three consecutive clean recovery minutes, a missing minute between two failures, receipt exactly at cutoff and one second after. An idle minute with a verified gateway failure is inherited down for a dependent route. Mark its own request success unavailable.
