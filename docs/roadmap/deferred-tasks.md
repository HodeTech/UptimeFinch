# Deferred tasks

[Current work](current.md) · [Completed work](completed-works.md)

**21 December 2026 · No open out-of-phase findings recorded at consolidation.** Existing production, provider and review obligations already have phase IDs. The earlier R14–R16 decisions are covered by [F02-06](phase02-monitoring-history-and-api.md#f02-06--ship-the-public-json-api-and-revision-feed), [F03-01](phase03-branding-and-publishing.md#f03-01--publish-customer-branding), [F04-05](phase04-customer-and-support-operations.md#f04-05--implement-enterprise-sso-and-private-status-pages) and [F06-11](phase06-continuity-and-production-acceptance.md#f06-11--approve-each-offer-and-decide-extensions).

## When to add a finding

Use this register for a new test, implementation, UAT or review finding that has no existing task and whose postponement has a documented reason. Fix in-scope defects within their phase. Track an external dependency on the affected task. A release blocker also holds the relevant decision in [current](current.md#acceptance-register) until resolved.

## Open

| ID | Found on and source | Impact and priority | Owner and reason to wait | Revisit date or trigger | Disposition |
| --- | --- | --- | --- | --- | --- |

## Record format

Use the next stable ID `DTR-001`, then increment without reuse. Keep a short row above and add a section only when details are needed.

- Record the date, environment, release revision, affected audience and redacted reproduction or evidence link.
- State expected and observed behavior, severity, any interim mitigation and whether an acceptance decision is held.
- Name the accountable role, reason for postponement, dependency, review date or measurable trigger and acceptance test.
- At each phase review, either retain with a renewed reason, assign to a phase with its permanent task ID or close with dated evidence. Escalate expired or unsafe deferrals immediately.

## Disposition history

When work is assigned, move the row here and link its phase item. Track progress there. Link the [completion record](completed-works.md) after verification. For a rejected finding retain the reviewer, reason and date.
