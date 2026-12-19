# ADR-02 · Separate entry readiness from completion

**Proposed · 2026-12-19 · Reliability owner.** How should an interrupted response affect uptime? Adopt [M1](../reference/measurement.md) subject to joint validation.

**Context.** The [Relavium attribution rule](../integrations/relavium.md) assigns a gateway failure to affected routes but isolates supplier-only failures. A successful connection and a finished response answer different questions.

**Choice.** Use two minute votes on a local admission predicate, private mapped outcome buckets, explicit unknown intervals and raw interval unions. Keep the live confirmation window separate from history. Preserve observed and revised editions.

**Alternatives and consequences.** Request-weighted availability hides quiet periods. Paid end-to-end calls add spend, credential scope and false confidence in untested routes. Fixed slots are reproducible but coarse and sensitive to regional selection. Low-volume routes may often show unknown.

**Validate.** Compare the [vectors](../reference/examples.md) at ST-00-03 and Portal H1–H4. Change method version if the predicate misses real gateway failures, the sample threshold masks frequent harm or joint reviewers disagree. Never substitute a contract guarantee.
