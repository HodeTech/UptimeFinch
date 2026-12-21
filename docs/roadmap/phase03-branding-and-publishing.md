# 03 · Branding, incident publishing and maintenance

[Current plan](current.md) · High · Product, design and communications · [Next phase](phase04-customer-and-support-operations.md)

**Outcome.** A customer can preview the correct brand, prepare a multilingual update, see who will receive it and follow it through publication, revision and recovery. Visitors can see current impact and planned work even when the customer application is down.

Start with the [packaged workspace](../../src/release/workspaces.ts), [publication queue](../../src/release/publication.ts), [reader](../../src/release/public.ts) and [reference editorial workflow](../../src/services/editorial.ts). Use the phase 01 event and recipient contracts and phase 02 service identifiers and history. Retain support for manual-only pages. Apply the [design review](../reviews/portal-experience.md) and [status experience](../reviews/status-experience.md).

## Identity and display

### F03-01 · Publish customer branding

- [ ] A validated theme can be previewed, applied and reversed without affecting another tenant.

Give owners a versioned theme with title, logo, accessible name, accent, component groups and ordering. Plan for Launch logo and approved colors, Team shared theme and badge control, Scale per-page variants. Show inherited values and effects on other pages before applying. Keep brand assets tenant-scoped. Allow only bounded, decoded and re-encoded raster images in the authenticated workflow. Strip metadata and reject unknown formats or excessive dimensions. Keep contact forms text-only. Do not allow custom scripts, HTML or remote image fetches.

Preview mobile, desktop, light backgrounds, missing-logo fallback and all published locales. Reject unreadable contrast and preserve a usable default. Compare changes, require the current revision, atomically publish assets and theme, invalidate stale variants and restore a prior theme. Test concurrent edits, removal, downgrade, inaccessible images, long names and cache reuse across identical page aliases. The last valid page must remain readable on failure.

### F03-02 · Improve the visitor journey and language controls

- [ ] All enabled languages expose the right content and no-script actions on mobile and desktop.

Carry the same identity through history, incident links, maintenance, subscriber forms and appropriate mail. Keep current impact, affected services, timestamps, action and next update above secondary history. Include stable links from the service list to its reports, a readable empty state, accessible day details and a distinct future maintenance list. Keep unknown values visible. Provide equivalent no-script navigation and avoid loading unneeded assets.

Support EN, TR, DE, FR and ES for every plan. Keep the default selector limited to enabled languages. Preview each locale before enabling it. Define an explicit treatment for legacy untranslated history with the original language marked. For new publications require reviewed copy in every displayed language. Show missing fields and focus the first error. Changing the language set invalidates stale previews and notification approval. Never silently copy a translation or expose a private draft.

## Editorial workflow

### F03-03 · Maintain a multi-service incident timeline

- [ ] Visitors can follow a single report through correction, reopening and resolution.

Implement the [state transitions](../reference/states.md) from draft through investigation, identification, monitoring, resolution and reopening. Record affected services, impact, next update, author, timestamps and reason. Add private autosave with revision checks, conflict comparison and draft recovery after reauthentication. Keep one canonical report per page with immutable revisions and durable public links. Show manual emphasis with a bounded expiry alongside measured results. Allow a dated post-incident analysis.

Preview the localized page and message for the selected audience. Track private, projected and mail states independently. Corrections preserve the original timeline and record why a change was made. Apply urgent privacy masking to translations, derived copies, HTML, feed, exports and caches. Halt pending work on unsafe content. Rehearse two editors, simultaneous events, a late material correction, stale translations, revoked access and failed projection. No correction can rewrite measured uptime.

### F03-04 · Add templates and publication approval

- [ ] A changed draft invalidates its approval and cannot reuse the old notification decision.

Give Team and Scale scoped, versioned incident and maintenance templates with reviewed variables and translations. Creating a draft copies a revision. Editing a template cannot change scheduled work. Show reviewer, changed fields, deadline, missing translations, estimated recipients and the precise send decision. Launch keeps direct authorized publication with preview. For independent review, separate author from approver, recheck role and freshness and bind the decision to revision, services, locale set and audience. Setup approval conveys no publication rights.

Provide request-changes, resubmission, rejection, cancellation, visible audit trail and a route for urgent action under the approved [access model](../reference/access.md). Invalidate votes on scope or content change. Verify self-approval denial, two approvals racing, withdrawn grants, plan changes, duplicate publish and mail uncertainty. A typo or translation change alone must never resend a notice.

### F03-05 · Schedule maintenance

- [ ] A schedule survives rescheduling, cancellation, late execution and recovery without a duplicate notice.

Collect a named timezone, local start and end, affected services, expected action, translation and notification choice. Show UTC and local times before confirmation. Reject invalid intervals and ask for clarification on ambiguous or missing daylight-saving times. Preview overlaps and allow a reviewed reschedule, extension or cancellation. Use a durable revision-bound job for each transition. The clock activates the approved window, then moves it to awaiting verification. Completion requires responder confirmation and publication approval.

Apply the [maintenance notification policy](../reference/states.md#planned-maintenance) through the phase 01 ledger. A replaced schedule cannot send. A worker resuming after the end must skip an obsolete start. Verify duplicate workers, restarts at both boundaries, calendar rollover, changed consent and a genuine outage overlapping planned maintenance. Preserve the separate incident and measured minutes.

## Exit and reversal

Publish and correct one report affecting two services on a branded page. Reschedule a maintenance window across a timezone change. Compare EN/TR management views, all five visitor translations, rendered email, feed, history and unaffected tenant. Test 320 px, zoom, keyboard, reduced motion, degraded connectivity and disabled scripts. Run the [common checks](current.md#implementation-and-review). Record participant outcomes in phase 06.

On mismatch pause new schedules and outgoing notifications for the affected revision. Restore the last safe presentation, preserve withdrawal and correction history, reconcile any sent messages and retain a manual publisher path with unchanged permissions.

**Trace.** A3.1, A3.3 · J09, J10 · R02, R07, R09 · P4-INCIDENT, P4-USABILITY.
