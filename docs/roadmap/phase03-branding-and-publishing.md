# 03 · Branding, incident publishing and maintenance

[Current plan](current.md) · High · Product, design and communications · [Next phase](phase04-customer-and-support-operations.md)

**Outcome.** A customer can preview the correct brand, prepare a multilingual update, see who will receive it and follow it through publication, revision and recovery. Visitors can see current impact and planned work even when the customer application is down.

**Complete and merged · 5/5 · 22 December 2026 UTC.** [PR 5](../evidence/phase03-publishing.md#merge-and-verification) merged F03-01 through F03-05 into Master at `31ce2da`. [Two deliveries with two reviews each](../evidence/phase03-publishing.md#baseline-and-scope) implement [ADR-17](../decisions/17-branding-and-editorial.md). The [hosted email hold](../integrations/hodeconnect.md) and [hosted acceptance gates](current.md#acceptance-register) remain in force.

Start with the [packaged workspace](../../src/release/workspaces.ts), [publication queue](../../src/release/publication.ts), [reader](../../src/release/public.ts) and [reference editorial workflow](../../src/services/editorial.ts). Use the phase 01 event and recipient contracts and phase 02 service identifiers and history. Retain support for manual-only pages. Apply the [design review](../reviews/portal-experience.md) and [status experience](../reviews/status-experience.md).

## Engineering contract

Use [shared conventions](current.md#technical-conventions) and the [editorial contract](../reference/contracts.md#editorial-command). Route edits through one server-side operation used by the existing `/manage` forms and any versioned API. Keep the transaction out of HTML templates. Introduce distinct version checks for appearance, editorial content, reviewer grants and public generation. A monitor refresh must never invalidate an unrelated draft.

| Aggregate | Required fields | Concurrency boundary |
| --- | --- | --- |
| Theme | Scope, inherited theme revision, page overrides, asset ID, accent, logo description and display settings | Publish only a fully validated asset and theme pair. Maintain a rollback pointer. |
| Report | Page, stable public ID, affected service IDs, stage, declared impact, next update, current revision | Unique report revision. Append immutable decisions, scope changes and correction reasons. |
| Translation and review | Revision, locale, source revision, approved text, author, reviewer and audience digest | A locale or service change invalidates stale reviews. Reject pending or mismatched approval at commit. |
| Scheduled work | Report revision, UTC interval, source zone, notification decision, due transition and fence | One transition per revision and action. Guard the job against current authority, state and UTC deadline. |

### Portal and visitor states

| Action | What the operator sees | Public effect |
| --- | --- | --- |
| Edit theme, message or schedule | Current revision, unsaved change, validation errors, locale completeness and private preview | None during editing or review |
| Submit for review | Diff, reason, exact service set, approval status, affected languages and projected audience count | None until the final authorized command |
| Publish | Receipt and pending state, retry or escalation if projection stalls | One visible revision after validated readback. Stamp first visibility separately from event time. |
| Correct or mask | Prior revision, reason, changed audience and remaining copies to reconcile | Preserve correction history. Remove restricted text from every variant and stop its queued work. |
| View degraded service | Last safe update, current evidence age, issues and next scheduled notice as separate elements | Use text plus symbols, an accessible timeline and fallback links. A failed measurement cannot erase an approved bulletin. |

## Identity and display

### F03-01 · Publish customer branding

- [x] A validated theme can be previewed, applied and reversed without affecting another tenant.

**Integration inputs** [F01-01](phase01-subscriptions-and-notifications.md#f01-01--freeze-the-release-baseline-and-page-identity) · **Regression starting point** [commercial-portals](../../tests/commercial-portals.test.ts) · [release-experience](../../tests/release-experience.test.ts)

The [isolated decoder](../architecture/dependencies.md) accepts one PNG or WebP, at most 1 MiB and 2048 × 2048 pixels. Validate dimensions and decoded resource use before persistence. Produce safe bounded variants, store immutable tenant-scoped bytes and send only an approved asset reference to the reader. Use a dedicated upload handler and route-specific edge limit. The [Caddy config](../../infra/release/uptimefinch.caddy) limits the upload route to 1 MiB plus 32 KiB of framing. The regular cap stays at 180 KB. Do not raise the general form or contact limits. Review decoder maintenance and resource limits before selecting a library.

Give owners a versioned theme with title, logo, accessible name, accent, component groups and ordering. Plan for Launch logo and approved colors, Team shared theme and badge control, Scale per-page variants. Show inherited values and effects on other pages before applying. Keep brand assets tenant-scoped. Allow only bounded, decoded and re-encoded raster images in the authenticated workflow. Strip metadata and reject unknown formats or excessive dimensions. Keep contact forms text-only. Do not allow custom scripts, HTML or remote image fetches.

Preview mobile, desktop, light backgrounds, missing-logo fallback and all published locales. Reject unreadable contrast and preserve a usable default. Compare changes, require the current revision, atomically publish assets and theme, invalidate stale variants and restore a prior theme. Test concurrent edits, removal, downgrade, inaccessible images, long names and cache reuse across identical page aliases. The last valid page must remain readable on failure.

**Verification case.** Reject an over-limit file without changing the active asset. Restore a previous theme while a newer variant is cached. A removed private logo must not be reachable through a public asset URL. Compare 320 px and 1360 px renders with descriptive alt text or an empty alt when the visible title duplicates it.

### F03-02 · Improve the visitor journey and language controls

- [x] All enabled languages expose the right content and no-script actions on mobile and desktop.

**Integration inputs** [F03-01](#f03-01--publish-customer-branding), [F01-05](phase01-subscriptions-and-notifications.md#f01-05--provider-feedback-quotas-and-reconciliation), [F02-06](phase02-monitoring-history-and-api.md#f02-06--ship-the-public-json-api-and-revision-feed) · **Regression starting point** [portal-experience](../../tests/portal-experience.test.ts) · [release-experience](../../tests/release-experience.test.ts)

Store draft locale changes separately from the live set. Before enabling a language enumerate current reports, templates, service labels and future schedules with missing or stale copy. Return exact blockers. Save `enabledLocales, primary, expectedRevision` atomically. Keep visitors on a valid locale, and ask users affected by a subscription language removal to choose a replacement before further delivery. Do not broaden audiences during migration.

Carry the same identity through history, incident links, maintenance, subscriber forms and appropriate mail. Keep current impact, affected services, timestamps, action and next update above secondary history. Include stable links from the service list to its reports, a readable empty state, accessible day details and a distinct future maintenance list. Keep unknown values visible. Provide equivalent no-script navigation and avoid loading unneeded assets.

Support EN, TR, DE, FR and ES for every plan. Keep the default selector limited to enabled languages. Preview each locale before enabling it. Define an explicit treatment for legacy untranslated history with the original language marked. For new publications require reviewed copy in every displayed language. Show missing fields and focus the first error. Changing the language set invalidates stale previews and notification approval. Never silently copy a translation or expose a private draft.

**Verification case.** TR and DE are active. Add ES, leave one scheduled message blank and try to select FR as primary. Reject both unsafe changes and keep the live revision. Complete ES, choose ES, publish and verify HTML attributes, language links, feed and subscription copy.

## Editorial workflow

### F03-03 · Maintain a multi-service incident timeline

- [x] Visitors can follow a single report through correction, reopening and resolution.

**Integration inputs** [F01-04](phase01-subscriptions-and-notifications.md#f01-04--freeze-the-audience-and-run-the-delivery-worker), [F02-04](phase02-monitoring-history-and-api.md#f02-04--detect-automatically-and-notify-the-right-people), [F02-06](phase02-monitoring-history-and-api.md#f02-06--ship-the-public-json-api-and-revision-feed) · **Regression starting point** [editorial-review](../../tests/editorial-review.test.ts) · [release-workspace](../../tests/release-workspace.test.ts)

Use `If-Match` against the editorial version and a unique intent key. Reauthorize, look up an identical receipt, compare versions, append report and translations, audit and pending publication in one commit. Return 201 with private or pending state, 412 on stale version, 409 for incompatible intent or unsafe correction. Retain command receipts per v1. Reconcile existing `notices.id` links to immutable report anchors without rewriting historical timestamps.

Implement the [state transitions](../reference/states.md) from draft through investigation, identification, monitoring, resolution and reopening. Record affected services, impact, next update, author, timestamps and reason. Add private autosave with revision checks, conflict comparison and draft recovery after reauthentication. Keep one canonical timeline per report on a page with immutable revisions and durable public links. Allow concurrent unrelated reports. Show manual emphasis with a bounded expiry alongside measured results. Allow a dated post-incident analysis.

Preview the localized page and message for the selected audience. Track private, projected and mail states independently. Corrections preserve the original timeline and record why a change was made. Apply urgent privacy masking to translations, derived copies, HTML, feed, exports and caches. Halt pending work on unsafe content. Rehearse two editors, simultaneous events, a late material correction, stale translations, revoked access and failed projection. No correction can rewrite measured uptime.

**Verification case.** Editor A publishes while editor B saves from the old revision. A replay by A returns the first result. B receives a conflict retaining their text and starts a new reviewed revision. Revoke A before replay and require denial. A delayed projection cannot notify from a superseded body.

### F03-04 · Add templates and publication approval

- [x] A changed draft invalidates its approval and cannot reuse the old notification decision.

**Integration inputs** [F03-02](#f03-02--improve-the-visitor-journey-and-language-controls), [F03-03](#f03-03--maintain-a-multi-service-incident-timeline) · **Regression starting point** [editorial-review](../../tests/editorial-review.test.ts) · [journey-operations](../../tests/journey-operations.test.ts)

Persist immutable template revisions by plan scope and locale. Render only approved typed variables such as service, start time and next update. Require plain text, no executable interpolation. Expose separate draft, submit, approve, return, publish and withdraw actions. Tie votes to the exact candidate and notification choice with a fresh role check. Store the decision even when mail is intentionally disabled. Keep the manual form default-off until the reviewed publishing policy applies. For the phase 03 workflow preselect the [stage-specific policy](../reference/states.md#planned-maintenance), display the actual choice and require confirmation. Never infer a new choice during replay.

Give Team and Scale scoped, versioned incident and maintenance templates with reviewed variables and translations. Creating a draft copies a revision. Editing a template cannot change scheduled work. Show reviewer, changed fields, deadline, missing translations, estimated recipients and the precise send decision. Launch keeps direct authorized publication with preview. For independent review, separate author from approver, recheck role and freshness and bind the decision to revision, services, locale set and audience. Setup approval conveys no publication rights.

Provide request-changes, resubmission, rejection, cancellation, visible audit trail and a route for urgent action under the approved [access model](../reference/access.md). Invalidate votes on scope or content change. Verify self-approval denial, two approvals racing, withdrawn grants, plan changes, duplicate publish and mail uncertainty. A typo or translation change alone must never resend a notice.

**Verification case.** Review a two-service template, edit one translation, then attempt to publish the previous candidate. Expect a new preview and approval. A revoked approver, a downgraded plan or a changed service set cannot silently bypass review.

### F03-05 · Schedule maintenance

- [x] A schedule survives rescheduling, cancellation, late execution and recovery without a duplicate notice.

**Integration inputs** [F03-04](#f03-04--add-templates-and-publication-approval) · **Regression starting point** [editorial-review](../../tests/editorial-review.test.ts) · [journey-delivery](../../tests/journey-delivery.test.ts)

Resolve a named zone and explicit offset into aligned UTC boundaries before scheduling. Persist `scheduled → active → awaiting-verification → completed` with separate cancel and reschedule revisions. Index due actions by state, next instant and ID. Compare-and-set the active revision on each transition. Commit state, public event and the preauthorized notification choice together. Create recipient intents only after the first projection receipt from F01-01. Check the current interval again when a paused worker resumes.

Collect a named timezone, local start and end, affected services, expected action, translation and notification choice. Show UTC and local times before confirmation. Reject invalid intervals and ask for clarification on ambiguous or missing daylight-saving times. Preview overlaps and allow a reviewed reschedule, extension or cancellation. Use a durable revision-bound job for each transition. The clock activates the approved window, then moves it to awaiting verification. Completion requires responder confirmation and publication approval.

Apply the [maintenance notification policy](../reference/states.md#planned-maintenance) through the phase 01 ledger. A replaced schedule cannot send. A worker resuming after the end must skip an obsolete start. Verify duplicate workers, restarts at both boundaries, calendar rollover, changed consent and a genuine outage overlapping planned maintenance. Preserve the separate incident and measured minutes.

**Verification case.** Schedule [10:00,11:00) UTC, replace it with [12:00,13:00), then resume at 13:05. Ignore old jobs, show awaiting verification and send no stale start. Completion uses a new approval. Include one ambiguous and one nonexistent local time in UI tests.

## Projection compatibility

The release accepts 1,500-character messages and a reader file up to 4 MiB with 80 items. V1 status allows 1,000 characters per notice, 20 active notices and 50 components. Keep the active set independent of the latest-30 history window. Never silently truncate impact or invent a translation. Show a preflight report of incompatible entries, preserve existing HTML and keep the new API disabled until reviewed compatible copy or a successor contract is ready. Split history into bounded pages with separate files. Test each maximum and maximum plus one.

Keep the 8 KiB v1 editorial envelope unchanged. In the portal store translations separately against the private candidate revision. Use an internal command to commit one reviewed locale set and notification choice. A v1 action can reference only supported fields and must satisfy the same publication checks. Do not concatenate five messages into an oversized v1 payload. Treat a changed multi-locale payload format as a new version. Verify the receipt and visible generation before dispatching any audience work.

## Exit and reversal

Publish and correct one report affecting two services on a branded page. Reschedule a maintenance window across a timezone change. Compare EN/TR management views, all five visitor translations, rendered email, feed, history and unaffected tenant. Test 320 px, zoom, keyboard, reduced motion, degraded connectivity and disabled scripts. Run the [common checks](current.md#implementation-and-review). Record participant outcomes in phase 06.

On mismatch pause new schedules and outgoing notifications for the affected revision. Restore the last safe presentation, preserve withdrawal and correction history, reconcile any sent messages and retain a manual publisher path with unchanged permissions.

**Trace.** A3.1, A3.3 · J09, J10 · R02, R07, R09 · P4-INCIDENT, P4-USABILITY.
