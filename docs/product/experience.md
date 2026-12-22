# Reading and publishing status

**For designers, editors and accessibility reviewers.** What should someone see first? Lead with affected actions, timing and uncertainty. Keep approved communication visible even if collection fails. Test against [requirements](requirements.md).

The [commercial experience standard](commercial-experience.md) adds hosted setup, portal and buyer journeys, and measurable accessibility and UX acceptance.

## Visitor flow

Page title and product identity → current notice and next update → monitored services and missing evidence → component details → planned work → recent incidents and reports → subscription choices. Provide a persistent fallback link and plain-language “How we measure” details. Each component opens a stable detail page with last evidence, location scope, observed history, applicable maintenance and related updates. Never link a public action to an account identifier.

Illustrative narrow-screen layouts use UTC and text status. Display wording maps down to “Unavailable”, a mixed degraded page to “Partial disruption” and an all-down page to “Major outage”. The maintenance banner is separate.

```text
Relavium service status             English
Monitored services operational
Last checked 10:00 UTC · Change time zone
Gateway        Operational       Details
Family A       Operational       Details
Billing        Manual updates    Details
Upcoming work · History · Subscribe
```

```text
Partial disruption                   10:03 UTC
Family A requests are failing.
Other families remain available.
Investigating · Next update by 10:33 UTC
Gateway operational · Family B operational
Family A unavailable · Follow Family A
Read updates · Independent bulletin
```

```text
Current status unknown
Last verified at 10:01 UTC · Data delayed
Family A — insufficient traffic
A previous notice remains open
Read its timeline · Independent bulletin
```

```text
Service restored                     10:07 UTC
Family A operational · Checked 10:05 UTC
Resolved · View what happened
10:06 Monitoring after three clean checks
10:03 Investigating failed requests
Get updates · Change preferences
```

Show newest update first, with chronological reading available. Each entry has absolute time, stage, affected actions, next update or closure, correction link and language. A recovery report states duration, user impact, what was restored, unresolved evidence and next preventive action. Do not prescribe a paid retry based on status. A maintenance card gives time range, anticipated effect, affected keys and changes.

On the status home, show the recent UTC history below each measured service with daily evidence. Use 90 days on wider screens and the latest 30 on narrow screens. Each bar shows the worst observed state in its day. Gray marks unknown or unmeasured days, and stripes mark partial evidence. The strip links to a text list of the full period. Monthly observations remain in history as monthly rows. Never paint prelaunch days green.

History offers separate views for incidents and maintenance, for measurements, and for both. Visitors can filter results by a service currently listed on the page. Preserve the applied service, view and time zone in the URL and through pagination and language changes. Start at the newest page when a filter changes.

Subscription form previews page, selected components, update types, language and expected email verification. A generic result protects address privacy. Provide accessible preference and unsubscribe links on every notice. If enrollment is unavailable keep reading available and show a retry-later explanation.

## Staff flow

Independent sign-in → product and environment selector → overview of evidence age and active cases → signal details with raw counts and missing reasons → incident workspace → public preview by locale and channel → explicit approval. Display environment and page on every screen. Use separate navigation for monitors and mappings, maintenance, delivery exceptions, domains, membership and audit. Disabled actions explain missing grants without revealing private identifiers.

A responder claims a case, compares regions and drafts scoped impact. The publisher previews affected keys, audience count, current expiry and language gaps. Confirm notification intent. A version conflict keeps the local draft visible, requires reload and comparison, and never auto-publishes. After commit show projection pending, published and mail status separately. Expose the emergency procedure offline.

Group maintenance dates and source revisions in an expandable section. Open it when a loaded or corrected draft needs those fields. Use the submission receipt to distinguish a saved private draft from an update approved for the next publication.

## Interaction and localization

Target [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/) (checked 2026-12-19). At 320 CSS pixels and zoom, stack rows and keep actions reachable without chart scrolling. Use headings, skip links, semantic lists, visible focus, accessible names, sufficient contrast and icons paired with words. Support complete keyboard operation and return focus after dialogs. Announce meaningful state changes once with a polite live region, reserve urgent alerts for immediate hazards. Never reset focus, auto-scroll or announce a ticking clock. Respect reduced motion. Keep a manual refresh and last-updated time without scripting.

Offer a visible English/Turkish switch. Prefer explicit choice, then supported browser language, then English. Avoid mixed language silently. Product editors own approved terms, a fluent reviewer validates both templates and dates. For the [Phase 03 release workflow](../decisions/17-branding-and-editorial.md#review-decisions), require reviewed text in every enabled language before publishing, including urgent updates. Label authorized legacy originals with their actual language in history. A later translation tracks its source revision and sends no duplicate. Invalidate stale translations on correction. Test Turkish casing, pluralization, long names and locale-aware sorting. Preserve product and model labels as approved.

Store UTC. Default UTC with optional named local time zone and explicit offset at each instant, including crossings of daylight changes. Show dates for cross-midnight ranges. Email includes UTC and the chosen zone if known. An archived snapshot shows absolute observation and expiry, never a timeless “now”.
