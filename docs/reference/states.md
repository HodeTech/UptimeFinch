# From a signal to a public report

**For responders and implementers.** When should a failed check notify a person? Separate the [measured display](measurement.md), internal case, approved report and planned work. Only approved public revisions enter [delivery](delivery.md).

**22 December 2026 UTC · Operations.** The [packaged rehearsal](../evidence/phase02-monitoring.md#observed-results) routes case alerts to the domain-scoped duty inbox. Acknowledgement, escalation, clean evidence and draft preparation stay private. A separate approved editorial action controls publication. External paging and customer delivery remain unqualified.

[PR 4 decisions](../evidence/pr-4-remediation.md) distinguish recovery, a two-person dismissal and administrative closure when scope ends. Link cases only within the same binding and active case editions. A new edition needs a new link. The second reviewer has 30 minutes while material evidence remains unchanged. Each monitored domain needs two distinct operations identities in the packaged configuration. A primary correction requires the editor to replace or explicitly confirm unchanged enabled translations. Later activation of a withheld language requires review.

## Evidence and response

Observed state transitions and expiry belong to M1. They cannot mutate a report. A down or degraded observation opens an internal case immediately on the first warning. Two consecutive unknown minutes open a distinct coverage case. One low-volume failure opens a private triage alert. Deduplicate by environment, product, primary series, scope and symptom class (impact, coverage or sparse failure). At most one active case per key. Alert suppression keys include the same scope and case generation. Raw fluctuations inside an active impairment attach to its case. They never produce another automatic page notice. Attach repeated alerts, preserving event IDs. Staff can link affected cases to one coordinating case without collapsing measurements. Never merge across products.

```mermaid
stateDiagram-v2
    [*] --> Open
    Open --> Acknowledged: Responder claims
    Acknowledged --> Mitigating: Action recorded
    Acknowledged --> Watching: No action needed
    Mitigating --> Watching: Contained
    Watching --> Mitigating: Regression
    Watching --> Closed: Evidence reviewed
    Closed --> Open: Same symptom within 30 minutes
```

A responder records owner, affected scope, timestamps and next check. Require three fresh qualifying clean minutes for automated recovery evidence, or a recorded independent manual verification for manual-only services. For a false alert, a responder submits a `false-alert-…` review reference. This leaves the case open. A second authorized responder must submit the same reference within 30 minutes for the same case generation and unchanged evidence. Recheck the first responder’s grant and audit both actions. Same key within 30 minutes inclusive reopens the case. Later symptoms create a linked new case. During a prolonged case alert once per transition, plus a staff reminder after each missed 30-minute checkpoint. Missing evidence never counts toward recovery.

## Editorial record

| Transition | Guard and effect |
| --- | --- |
| Draft → Investigating | Authorized publisher previews page, scope, uncertainty, action and next update. First publication starts the public timeline. A distinct internal case may remain private. |
| Investigating → Identified or Monitoring | State a cause only with verified evidence. Move directly to Monitoring when mitigated without confirmed cause. Append progress in the same stage as needed. |
| Identified → Monitoring → Resolved | Record mitigation then check clean evidence and responder agreement. No automatic resolution. A recurrence while monitoring returns to Investigating. |
| Resolved → Investigating | Publisher explicitly reopens within the case window for the same impact. Outside it use a new report. No silent changes to earlier text. |
| Any published stage → correction at same stage | Preserve source revision, editor, reason and time. A material change of impact or unsafe action requires an explicit corrective notice to the affected audience. Mask sensitive content immediately under incident authority, restricting the original. |

Masking a revision also hides its translations, successive corrections and dependent maintenance copies in history and on cached pages. When the original notice has yet to finish planning or has pending or uncertain handoffs, a silent correction returns 409. Wait for completion or review and approve an explicit corrective notification.

Set the public stage to investigating for an uncertain impact report. Only a confirmed scope can carry a definitive outage label. The public report is page-bound even when two page audiences share one internal case.

A publisher may emphasize **reported impact** independently with a reason and a UTC expiry up to 60 minutes from approval. Renewal requires fresh evidence and an audited revision. Always show observations alongside, never override a down measurement to green. Expiry removes the emphasis, retains the report and marks missed updates overdue. Close a report with known impact, duration, remaining uncertainty and follow-up. Optional reviewed post-incident analysis attaches as a later dated revision.

### Local review and expiry

[Phase 03](../evidence/phase03-publishing.md) binds every private revision to its author, scope, page claim, locale and plan. Saving edits invalidates approval. The 15-minute review deadline starts on submission. A rejection or return requires a new draft before another vote. Reopening is allowed within 30 minutes of resolution on the same service set. Later or unrelated incidents require a new report. An analysis follows resolution without restarting that clock.

An expired emphasis may be kept as history or cleared in a silent correction. Historical next-update promises never create an overdue warning on a later resolution. An ongoing incident can share its service with another incident or a maintenance window. The [reader](public-updates.md) keeps each report separate from measured state.

## Planned maintenance

Draft → scheduled with aligned UTC begin and end, affected keys and expected action → active at begin → awaiting verification at end → completed after responder check and publisher approval. Cancel before start with explanation. Extend by approved revision before end or publish late work as a specific update. Unexpected harm opens a separate incident. A late scheduler uses the recorded interval for the banner and flags late notices. Never send an obsolete start after end.

Default notify on approved opening, material impact or action change, reopening, resolution, maintenance schedule, material reschedule, start, completion and cancellation. In the local implementation, a schedule with `notify=true` also preauthorizes the start notice for that exact revision. For a new schedule or reschedule, the publisher can opt out of both with `notify=false`. A silent translation or correction of the same scheduled window leaves an approved start and its original recipient cutoff intact. At the start, preserve still-current impact and its original expiry. Translations require review against the new revision. A late pass after the end moves directly to awaiting verification without a start email. Corrections to older schedules leave the current interval unchanged. Other progress and postmortems are opt-in by the publisher. Editorial typos, translations, private alerts and raw state changes send nothing. Keep the reviewed recipient preview and actual send decision in the audit trail. See [incident procedure](../runbooks/incident.md).
