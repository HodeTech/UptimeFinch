# ADR-17 · Page identity and reviewed publishing

**Proposed · 22 December 2026 UTC · Product, Design and Communications.** [Phase 03](../roadmap/phase03-branding-and-publishing.md) starts from `4aa4bc6`. This decision covers isolated engineering on the [release writer](14-cx33-release.md). Hosted rollout, provider work and live messages remain held under the [owner decisions](../reviews/owner.md).

## Constraints and decisions

A monitoring refresh may change the public generation while an editor is working. A host transfer, plan change or new translation can invalidate a preview without changing the report text. The [Phase 02 reader](16-monitoring-and-reader.md) must keep working without writer access. There are two independently reversible changes.

1. Add appearance and locale data to the release store. Bind assets to the owner and platform, and page-specific choices to the current binding. Launch gets a page theme. Team and Scale can share a theme across eligible pages under the same owner and domain. Scale can override it per page. Never copy page-local service keys across pages. Expose inheritance and affected hosts before saving. Recheck the plan at application and projection. Keep a prior revision for rollback. Preview privately before switching a complete generation. Only a reference to approved, decoded and re-encoded raster data can leave the writer. Revalidate the current host and reference on each asset read. Bound upload bytes, decoded dimensions, time and concurrency independently. Keep ordinary form limits and the contact route unchanged.
2. Append editorial revisions, votes, receipts and scheduled transitions. Bind a private candidate to the page, binding, affected service keys, plan, locale set and current authority. A report has one permanent public anchor. Separate draft and public revisions, reviewer decisions and delivery evidence. Keep the existing authorized manual publisher for simple updates and urgent withdrawal. Launch uses direct confirmation after preview. Team and Scale reviewed publications require a distinct current publisher. A change requires new review. Keep setup and incident response authority distinct from publication.

The [editorial v1](../reference/contracts.md#editorial-command) envelope remains single-locale and bounded at 8 KiB. Portal translations belong to a private revision. Require explicit review of each enabled translation. Label legacy originals when a requested translation is unavailable, without representing the original as translated in the feed. Never silently change subscription language. An approval covers an explicit audience and notification decision. Send only through the existing [receipt and consent path](15-subscriber-delivery.md) in an isolated rehearsal. No provider or transport change.

Store maintenance as aligned UTC instants with the original named zone and offset. Reject nonexistent local times and require an explicit matching offset at a fold. A worker may advance only the current authorized revision. After the end, go straight to verification. Completion needs human confirmation. Neither a schedule nor a manual emphasis changes measured time. Follow [stage and message policy](../reference/states.md#planned-maintenance).

## Review decisions

The document review identified a conflict with the earlier English-first proposal. Require current copy in every enabled language, even for urgent publication. The HTML archive can mark an authorized legacy original using its actual language. Never label it as a translation or silently populate an incomplete feed. Existing service names are shared identifiers until localized labels are explicitly reviewed. A removed language needs a fresh recipient choice even after re-enabling it.

Use a current-host lookup for each logo request. Keep originals out of storage and use the existing 4 MiB root budget. Replacing a logo retires its old URL. Keep rollback data private. Limit multipart requests to 1 MiB plus 32 KiB framing on the dedicated management route. Only the owner can save a preview or apply it. Separate simultaneous report heads from the latest service state. A completed maintenance window cannot resolve an incident.

## Decisions after local review

The [two local deliveries](../evidence/phase03-publishing.md) finished on `development` at `adb5fab`. [PR 5](../evidence/phase03-publishing.md#merge-and-verification) merged the reviewed implementation into Master at `31ce2da`. The decision remains Proposed pending owner disposition. Release authority stays with the owner.

- Review expires 15 minutes after submission. Each substantive edit needs a fresh revision. A change to the displayed identity or catalog invalidates the preview. The approval freezes the resolved notification choice even when the author chose stage defaults.
- The reviewed recipient set is an upper bound at allocation. Enforce continuity of consent until handoff. Keep the earlier visibility rule for the existing simple publisher. A scheduled start inherits the approved window's cutoff. Only corrections and closure may inherit an earlier direct match.
- A reader switch can install multiple approved versions of one report. Record the verified versions separately from the single eligible delivery head. After interruption, recover visibility only from the matching, validated root and timeline files. Missing authority prevents a new exposure. A new authorized review can replace a held head.
- The independent journal needs the private workflow ID to recognize a restored draft from before the public anchor existed. Keep the ID opaque and the journal free of report copy. The [new fingerprint](../runbooks/cx33-production.md#appearance-and-publishing-compatibility) requires a separately qualified transition.

## PR 5 review decisions

The [PR review record](../evidence/phase03-publishing.md#pr-5-review) covers the following local decisions.

- Keep one previous applied language set with its reviewed labels. Restore only into an empty private draft on the same claim. The owner must preview and review again. Subscription language holds survive rollback.
- Offer a private [Launch submit action](../reference/contracts.md#editorial-command) for an exact single-language, page-only draft. Older consumers can keep using the portal. Independent review remains mandatory on Team and Scale.
- Keep the simple publisher's latest state independent from report timelines. When no current status takes precedence, a visible incident resolution supplies the HTML service badge. It cannot close a concurrent report or change measured time. In legacy history a fallback names the displayed language. No authorship is inferred.
- Allow overlapping windows with a warning. A silent translation or correction of the same schedule retains its authorized start and audience cutoff. On a lost grant, [hold for intervention](../runbooks/incident.md#reviewed-publishing-in-the-local-package). Do not call a past start upcoming.
- On claim replacement, retire the old work, audit the retirement and clear pending effects. Never migrate a private template or publish a cancellation under the next identity. A plan downgrade on the same claim disables templates and preserves their revisions for a later eligible plan. Review every new use under the current plan.
- Expire [private draft text](../architecture/data.md#release-store--phase-03) after 90 days without a decision on that revision. Receipts also expire after 90 days. Treat a later command as a new intent subject to the current version and permissions. Clients must not retry expired commands automatically.
- Keep the [journal](15-subscriber-delivery.md) suppression namespace shared by the sending installation. The single archive cursor protects restored claims. A continuity mismatch holds new exposure until reconciliation, while independently published reads remain available. Splitting the cursor would require new recovery evidence.

## Compatibility and reversal

Keep existing commands, claim-bound report links, v1 status and update replay compatible. Check status limits separately from HTML. Preserve older readers for fixtures. Install a compatible reader first, then the writer and scheduler. Exercise fresh and populated upgrades, two unrelated tenants, stale approvals, replay, withdrawal, recovery and a late clock. Use bounded history and keep sensitive data out of links, diagnostics and public copies. Invalidate old copies on withdrawal and retain independent restrictions through restore.

On an unsafe result hold publication and scheduled or subscriber work for the affected scope. Restore the last valid presentation using a new revision. Preserve the withdrawal journal separately. After new writes use a compatible corrective build and reconcile projections, permissions and handoffs before resuming. The release owner needs [hosted evidence](../roadmap/current.md#acceptance-register) and a compatible recovery rehearsal before activation. Independent fallback remains governed by [continuity](../runbooks/continuity.md).
