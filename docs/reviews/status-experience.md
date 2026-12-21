# Status experience review

**Historical review.** Counts and observed deployment state refer to the review baseline. See [current qualification](pr-1-remediation.md#qualification).

This review covers the public status page, service detail, history, enrollment and the staff publishing workspace. The baseline is the local reference at `74494f9`. External pages were checked on 2026-12-19 for interaction patterns.

| Reference | Observed pattern | Decision for UptimeFinch |
| --- | --- | --- |
| [Linear Status](https://linearstatus.com/) | A short page-level statement precedes individual regional services. | Give product identity, overall state and the publication time one visual anchor. Keep evidenced impact and unknown states distinct. |
| [GitHub Status](https://www.githubstatus.com/) | Historical evidence and dated incident updates serve different questions. Missing data has its own description. | Keep observed service periods and editorial updates separately labeled. Show gaps and avoid uptime charts with ambiguous or insufficient coverage. |
| [OpenAI Status](https://status.openai.com/) | Subscription is discoverable from the top. Component summaries and history are separate. Aggregate metrics carry an applicability note. | Give status, history and subscriptions predictable navigation. Keep public measurements within the existing approval and coverage limits. |
| [Atlassian Statuspage](https://support.atlassian.com/statuspage/docs/read-the-statuspage-user-guide/) | Groups help visitors find components, planned work has a distinct presentation, and component subscriptions narrow what subscribers receive. | Surface affected services through the current measured states, separate maintenance from incidents and link from each eligible service to its scoped email form. |
| [WCAG 2.2](https://www.w3.org/TR/WCAG22/) | Reflow, text equivalents for color, visible focus and minimum target size are testable criteria. | Use text with colored state markers, resilient grids, native controls and clear focus. Exercise narrow layouts and reduced motion without a browser script. |

## Implementation plan

1. Put the overall state, publication time, current incident and affected services before lower-priority detail. Keep a reachable independent bulletin on failures and across public views. Give measured, manually covered and unavailable evidence distinct labels.
2. Make service details answer whether the service is affected, when it was observed and what each region saw. Keep history navigation and chosen time zone through translation. Link directly to the scoped subscription form and let people review the services and notification categories before submission.
3. Apply a consistent visual system to forms, consent outcomes and the staff workspace. Separate publication, evidence and delivery tasks in the workspace without changing role or approval behavior.
4. Exercise both languages, initial and stale reads, mixed impact, maintenance, empty history, scoped consent and wrong-host denial. Compare the actual browser at narrow and desktop widths. Measure the delivered HTML and check that no script or external asset is needed to read or use the page.

The consumer remains on v1. These presentation changes read the existing scoped projection and consent rules. There is no storage migration, new producer revision or public numeric disclosure. The experience can be reversed by reverting the consumer templates, routes and stylesheet together. Live readability, human comprehension and assistive-technology trials remain governed by the [evidence matrix](../evidence/verification.md).

## What the local checks showed

- Brave passed eight views at both 320 and 1280 CSS pixels. The checks covered accessible names, the focused main landmark after activating the skip link, and no horizontal overflow. The pages contained zero script elements. A Turkish subscription traveled from Family A to the email form and confirmation using keyboard activation and the local mail sink. The separate staff sign-in flow completed with synthetic MFA. Sampled text and background pairs measured between 6.49:1 and 7.75:1.
- The first real browser submission returned a scope error despite passing mocked HTTP submissions. HTML form responses now send an origin-only referrer policy so browsers can supply a usable form `Origin` while omitting the path and query. Origin and CSRF checks stay in place. JSON and the independent bulletin keep `no-referrer`. [MDN Origin](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Origin) · [MDN Referrer-Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Referrer-Policy)
- Loopback readback returned the mixed Relavium status, unmeasured LearnStack status, independent bulletin and v1 JSON. The populated Turkish home returned 19,016 bytes in one response, including the stylesheet. Offline gzip of that body produced 5,135 bytes. The local HTTP response was uncompressed. The v1 JSON body was 1,722 bytes.
- The 101-test repository suite covered the underlying authority and measurement behavior. Presentation regressions exercised separate maintenance, region evidence on details, locale and time-zone persistence, invalid-zone recovery, scoped enrollment without broadening, closed-scope rejection, and returning from a staff preview without creating a revision.

Run `npm run preview:ui` for the two independent local page hosts. Run `npm run check:ui` with `UPTIMEFINCH_BROWSER` pointing to a local Chromium-family executable. Set `UPTIMEFINCH_UI_SCREENSHOTS` to save the inspected browser views. This evidence covers one Chromium-family browser with synthetic users. Representative screen-reader, comprehension and production checks remain open.

## Home-page history · 2026-12-20

Daily measurement strips now sit under the affected and other measured services on the overview. The full-width service cards show 90 UTC days on desktop and 30 on narrow screens. The same strip links to a text list of all 90 days. Missing days stay gray, partial days are striped and monthly history remains in the period list. The reader uses the existing visible daily windows without adding a metric or changing v1.

Brave checked 90 visible cells at 1280 CSS pixels and 30 at 320 for the synthetic Family A scenario. LearnStack's unmeasured fixture showed no strip. Tests also compared late correction with the current state, rejected cross-product history, and checked that monthly approval does not generate daily bars. The populated fixture returned nine service strips and 43,852 bytes of uncompressed HTML. Offline gzip produced 5,954 bytes. The scoped v1 response was 1,722 bytes.

## Second interface review · 2026-12-20

The comparison started at `b85fcfc` and covered layout, information priority, keyboard interaction, recovery from form errors, tenant scope and response size.

| Journey | Issue observed | Change verified locally |
| --- | --- | --- |
| Read current status | The dark banner and repeated cards competed with incident text. | A compact health banner anchors the current state and publication time. A single service list groups affected and other services. Daily strips keep their plain-text equivalent. |
| Investigate history | The overview columns left gaps under a short incident list. Finding maintenance or a single service required scanning both feeds. | Full-width history sections and links for all entries, incidents and maintenance, or measurements. The selected service and time zone travel through pagination and language switching. A service absent from the bound page is rejected. An invalid time zone keeps the form visible and displays times in UTC. |
| Follow a service | Enrollment repeated the verification explanation above the controls. | A short introduction describes when enrollment starts. Service-specific choices and the unsubscribe explanation remain visible in the form. |
| Sign in and prepare an update | Wrong credentials replaced the form. The service checklist and operational controls lengthened the workspace. Loading a saved maintenance draft lost its schedule. | Inline sign-in feedback, grouped workspace controls, an expandable maintenance and revision section, and a scoped save confirmation. Reloading a private draft restores both maintenance dates. |

Brave passed the eight views at 320 and 1280 CSS pixels with no horizontal overflow, no scripts and a working keyboard skip link. Additional browser flows covered a scoped history filter, the staff maintenance preview and draft save with reload, a rejected sign-in followed by synthetic MFA, and a scoped email subscription through local verification. Sampled text contrasts ranged from 6.82:1 to 13.58:1. The focus outline against the page background measured 6.31:1.

The loopback Turkish home for the nine-strip fixture delivered 46,169 bytes of HTML with inline styles. Offline gzip produced 6,321 bytes. The scoped v1 JSON readback was 1,742 bytes. The repository suite passed 101 tests and the education rehearsal passed four tests. All data were synthetic. Representative users, screen readers on other platforms and production traffic remain outside this pass.

The changes are confined to the web presentation layer and its checks. Revert the web changes together to restore the previous experience. No data migration is needed.
