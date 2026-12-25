# UptimeFinch interface review

**20 December 2026 · development · local synthetic evidence**

Reviewed the website, customer portal and workforce portal from `81a9c78` through `2010ec3`. The separate [Helsinki release record](helsinki-uat-2026-12-20.md) describes the deployed experience.

**Evidence scope · 25 December 2026.** The wide crawls, individual screenshots and manual browser rehearsals below are point-in-time local observations. The committed [release](../../scripts/check-release.ts), [customer](../../scripts/check-customer.ts) and [UI](../../scripts/check-ui.ts) suites exercise defined journeys. Their totals are reported separately in the [PR 8 record](../evidence/pr-8-remediation.md). Do not infer a rerun of the full 292-route crawl from those checks.

## Application checkout and workforce menus

**25 December 2026 UTC · application checkout at `3226cd9`.** [Owner direction](owner.md#application-transfers) · [ADR-22](../decisions/22-application-transfers.md) · [Order and approval rules](../reference/contracts.md#application-checkout-v1) · [Current plan](../roadmap/current.md).

Previously the handoff went from saved draft to technical review. The customer operations flow now shows plan, optional coupon, net USD amount, period, correction link and explicit confirmation on step four. A receipt tells the applicant who acts next and which reference to use. The design follows the [GOV.UK review pattern](https://design-system.service.gov.uk/patterns/check-answers/), [confirmation guidance](https://design-system.service.gov.uk/patterns/confirmation-pages/) and [WCAG 3.3.4](https://www.w3.org/WAI/WCAG22/Understanding/error-prevention-legal-financial-data.html).

| Workforce destination | Local change |
| --- | --- |
| Team access | Find access requests by platform and keep the filter while paging. |
| Monitoring | Show pages with pending connections and explain an empty result. |
| Applications | Separate pending and confirmed transfers, search by domain or reference and jump to independent setup review. |
| Portfolio | Explain expiry order and link to billing within the assigned finance scope. |
| Plans and billing | Separate review and deadline queues, link to approvals and show the funded month. |
| Support | Switch queue status without losing the domain or case reference. |
| Closure requests | Separate current approvals from retained receipts. Suppress expired actions. |
| Account | Group session and passkey actions and separate custody controls. |
| Inbox | Separate open, assigned to me and closed inquiries. |
| Campaigns | Default to first-month discounts, explain full discounts and show campaign status. |
| Investigations | Filter active and closed investigations while retaining pagination. |

**Observed locally.** [Order tests](../../tests/release-payment.test.ts) covered prices, expiry, revocation, caps, exact credit, duplicate handling, and duty changes. [Commerce tests](../../tests/release-commerce.test.ts) exercise recovery and funded access. [Browser checks](../../scripts/check-customer.ts) covered a Turkish no-script coupon and English transfer approval. Thirteen focused Turkish screens returned 200 at loopback. Layout checks at 320, 375 and 1280 CSS px with 100% and 200% text found no horizontal overflow. The automated axe checks at 320 px reported no violations in the tested rules. These checks do not establish full accessibility conformance.

**Limits.** No bank connection, real credit, provider, email, hosted opening or assistive technology user testing. The two decisions use existing hosting and a local database. Hosted load and cost impact remain unmeasured. For rollback follow the [v20 recovery procedure](../runbooks/cx33-production.md#application-checkout-rehearsal).

## Platform management · 25 December 2026

**Local change record · development after `c7ebc60`.** [Platform management](../product/portal-workspaces.md#managing-a-platform-in-the-local-package) connects Portfolio, Plans and billing, Monitoring, Applications, Support, Private pages and Data transfer. Customers can now identify a platform, see their next action and return to the list. The overview keeps term history and closure separate from routine page actions. Monitoring distinguishes a registered source from evidence of health. A local file chooser fills the existing history field. The publisher still submits the preview explicitly. No new permissions, payment, delivery or publication behavior was introduced.

| Area | Local synthetic observation |
| --- | --- |
| Scope and recovery | The suite covered scoped portfolio links, unverified pages, expired access, application handoff, unavailable support destinations, pending private bindings and role-specific transfer actions. A malformed history submission displayed guidance without returning its contents. |
| Browser journeys | [Customer checks](../../scripts/check-customer.ts) followed the selected time zone into billing, through a coupon preview and acceptance, and exercised the private platform selector. In an isolated browser rehearsal a local file over 48 KiB and a malformed JSON file produced warnings. Selecting valid JSON caused no POST. Explicit preview and opening a scoped case from Portfolio both succeeded with scripts and with manual entry without scripts. |
| Navigation and layout | 28 local preview links passed in both script modes. Fourteen focused views passed automated axe and layout checks at 1370, 375 and 320 px, including a separate overflow check with 200% text at 320 px. A wider crawl of 292 route and language combinations checked axe at 1360 px and layout at 1360, 375 and 320 px including 200% text at 320 px. |

**Limits and rollback.** This is browser and fixture evidence. Testing with assistive technology users, hosted identity, live checks, delivery, payments and deployment were outside this exercise. Restore the previous portal code and its assets together. No storage migration is needed. Existing access decisions, cases, coupon confirmations and import batches keep their normal review and retention rules.

## Team management · 25 December 2026

**Local change record · development after `df77e8c`.** The authenticated Management portal groups members by platform and shows direct and inherited rights for a selected status page. Operations reviewers have a separate queue. [Team management](../product/portal-workspaces.md#managing-a-team-in-the-local-package) describes the workflow. The existing page identifier and platform domain define the two scopes. The directory resolves existing members within the selected platform and preserves the role and tenant boundaries.

| Check | Observed result with synthetic accounts |
| --- | --- |
| People and roles | [Team tests](../../tests/release-team.test.ts) covered a manager with two platforms, member-link separation, ordinary members, contacts, scoped additions, protected removals, stale requests and billing-only entry. |
| Invitation lifecycle | In a disposable local browser rehearsal an owner selected a page, changed language with a viewer role checked and submitted. Another administrator approved. The recipient accepted and saw the role. A reviewed removal ended membership. Both script modes passed. |
| Navigation | [Customer browser checks](../../scripts/check-customer.ts) exercised the team screens and language switch. Local navigation covered 19 preview links with and without scripts, including the support form, staff queue, mobile menu, public help and paused entry points. |
| Layout | A local crawl of 274 route and language combinations checked axe at 1360 px, layout at 1360, 375 and 320 px and 200% text at 320 px. Nine dedicated team views were checked at 1370, 375 and 320 px. No automated violations or horizontal document overflow were reported. A separate website pass covered 84 generated pages across 12 widths. |

**Limits and rollback.** Browser results are local observations. Hosted identity, real email, live probes, production activation and assistive technology testing with users remain outside this exercise. Restore the prior portal code and matching assets together if needed. No storage migration is required. Accepted grants and pending requests remain authoritative and must be changed through the [reviewed access workflow](../reference/access.md#team-directory-and-invitations).

## Service applications and languages · 25 December 2026

**Local change record · UTC.** On `development` after `d60822b`, the [customer application](../roadmap/phase04-customer-and-support-operations.md#f04-02--enable-self-registration-and-admin-assisted-onboarding) uses three steps and an explicit save. The [journey](../product/customer-journey.md#setup-wizard) describes the keyboard and no-script paths. Applicant-facing changes follow [ADR 18](../decisions/18-customer-operations.md) under the same decision owner and private review boundary. No change to the independent reader, monitoring thresholds, producer contract, external costs or delivery permissions.

| Check | Local observation |
| --- | --- |
| First service | One blank name replaces a prefilled API and two required names. Field hints explain the address, method and optional translation. Switching portal language preserved typed values on both edit and review screens. |
| Revisions | A reviewed edit is bound to owner, application, version and exact candidate. Removing a preceding row preserved the intended source and linked errors to the remaining row. A modified or stale edit basis was rejected. |
| Publication | [Application tests](../../tests/release-application-editor.test.ts) cover one and five languages, fallback collisions and 50 services. [Opening tests](../../tests/release-opening.test.ts) verified French as primary, Turkish as an additional language and no implied English selection. |
| Other screens | Audited 223 synthetic route and language combinations with axe at desktop width and layout checks at 1360, 375 and 320 px including 200% text at 320 px. No violations from those checks. Reviewed 12 monitoring views and 84 generated website pages at 12 widths. Verified menu, support, connection corrections and withdrawal with and without scripts in Chromium. |

**Compatibility comparison.** Ran the candidate normalizer from `d60822b` and the current normalizer with the same synthetic page and dependencies. Both use the same staging map and release references. The change affects the private candidate, with no change to v1 units, measurement attribution or command idempotency.

| Fixture | Previous normalizer | Current normalizer |
| --- | --- | --- |
| Original bilingual service without `audience` | Accepted | Identical candidate and settings bytes |
| Missing v1 English label, duplicate names or unknown primary | Rejected | Rejected |
| Valid Turkish-only selection | Rejected | Only Turkish labels in opening settings |
| Repeated visitor language | Rejected | Rejected |

The current suite also covered withdrawal on a previous host binding and the subscriber hold after removing and restoring a language. No real tenant was added or transferred. Production operations must check the candidate format before any package reversal.

**Compatibility and recovery.** The [private format](../reference/onboarding-manifest.md#customer-import-contract) extends the candidate covered by the existing review receipt. No table migration or rewrite of historic records. Upgrade admission, review, opening and restore validation together before accepting new writes. Before any new-format save, a coordinated rollback to the previous package remains possible. Once extended candidates exist, retain compatible validation and roll back presentation changes separately or roll forward under the existing hold. An older validator rejects these records. Never erase language choices, bypass validation or replay an approval against a modified candidate.

Hosted operation, physical devices, other browser engines, live checks, email delivery and public opening remain unverified by this review.

## Monitoring and access · 25 December 2026

Reviewed the local development build after `314c500`. The [website](../../website/README.md) explains the same [monitoring rules](../runbooks/service-monitoring.md) in Turkish and English across the preview, local journey, invitation, application and shared profiles. Availability follows the selected profile. On shared CX33, live checks, sign-in, applications and message collection stay closed.

| Journey | Change | Verification |
| --- | --- | --- |
| Discover and compare | The home page links HTTP/HTTPS, traffic and 90-day history to the relevant answers. The comparison separates service history from the incident archive. The finder and signup use catalog limits. | Switch languages from a linked answer and from a changed plan. Check zero monitoring inputs, plan boundaries, a custom quote and the 90-day retention default. |
| Apply and connect | The form shows the selected plan’s limits even without scripts. The owner can see request counts for the current page binding and open Monitoring, then check a test or change a request. | Change the plan, submit a URL, receive a correction, switch to traffic and withdraw. No real target or customer identifier is needed. |
| Navigate and get help | The menu identifies the parent of nested screens. Owners can open setup guidance from Monitoring. The guide distinguishes data arrival from service health. Empty portfolio, transfer, billing and team views explain the next step. | Review both locales with and without scripts, exercise the keyboard menu, and check the help, support, approval and restricted states. |
| Read status | Manual updates have a page-specific explanation. The guide explains unknown minutes and the additional approval required to publish percentages. | Compare manual, waiting, measured and incomplete states. Verify that private addresses, traffic counts and certificate details stay out of visitor copy. |

Local checks included `npm run check`, `node website/build.mjs && node --test website/check.mjs`, `npm run check:ui`, `npm run check:customer` and `npm run check:release`. Browser checks used isolated Chromium and synthetic records. An additional local sweep covered 84 generated HTML files across 12 widths between 320 and 1280 px. A Turkish header wrap at 825 px led to an earlier menu breakpoint. The repeat sweep passed. A separate crawl checked 223 route and language combinations with axe at desktop width and layout checks down to 320 px with enlarged text. A further 12 monitoring views covered pending and measured data. These samples do not establish physical device, other engine or hosted acceptance.

This observation concerns the presentation changes alone. The wider PR includes v19 and v20, collector and history changes and the application checkout. To roll back the presentation, rebuild the prior application and website together using the same release profile. Keep the existing maintenance and mail holds.

## Design decisions

Follow the [brand guide](../../website/assets/brand/guide.txt). Use the original full-color finch and wordmark on quiet light backgrounds. Use the symbol alone where the wordmark would be crowded. Keep the header name of the current portal and its environment visible. The website retains the illustrated landscape. Private entry screens use a cropped landscape on wider screens. Workspaces devote that space to navigation, customer context and tasks.

Use Newsreader for page titles and DM Sans for navigation, forms and operational data. Keep surfaces white or warm off-white, use pine for primary actions and a pale tint for the current section. Reserve the orange accent for the finch. Convey status and selection in text and markup. Preserve a visible keyboard focus ring. Keep the public status reader independent of portal styling and assets.

## Findings and changes

| Surface | Observed friction | Change |
| --- | --- | --- |
| Website and local signup | The sign-in action disappeared on narrow screens. At 430 px the open language menu could extend beyond the viewport. Setup and FAQ copy mixed two access modes. | The local site keeps sign-in visible, uses the symbol at small widths and carries plan and language through pricing, calculator and setup. The default preview continues to offer contact and setup guidance. |
| Sign-in and verification | Substitute shapes replaced the logo. Expired sessions offered a loop back to the same error. Changing language could discard a setup key, recovery code or restored form. | Use the same identity on both portals. Provide a direct sign-in path with the validated plan. Offer alternate instructions in place for one-time staff screens. |
| Application and review | Progress, revision IDs and preview competed for attention. The waiting screen promised real email. | Show the current step, group application details, keep references available on demand and explain how to follow or edit an application in the private test. |
| Customer workspace | Repeated membership rows obscured seat usage. Inactive plans offered unavailable edits. | Group roles by member. Surface plan status and remaining time to permitted roles. Keep read-only settings, permitted emergency actions and closure available after expiry. Link to billing or support according to access. |
| Workforce portal | A support-only session could land on an empty applications screen. Search lost its filters on language changes and missed Turkish names. Test payment forms preselected a successful result. | Route by capability, retain search state, compare normalized text and require a deliberate payment outcome. Keep technical references in expandable details. |
| Support | A multiline message could fail validation and a long Turkish reply could exceed the encoded form limit. | Handle form line endings, show escaped paragraphs and allow room for encoded text within a bounded request. The [packaged support commands](../../src/release/support/commands.ts) now accept up to 3,000 characters. |

## Verification

Run the following from the repository root. See [the local journey runbook](../runbooks/journey.md) for the isolated application and staff flow.

```sh
npm run qualify:local
node website/build.mjs
node --test website/check.mjs
UPTIMEFINCH_BROWSER="/path/to/chromium" npm run check:ui
```

- Qualification passed with 197 application tests, static checks and the observation rehearsal. At that revision 12 website tests passed. The [PR 8 run](../evidence/pr-8-remediation.md) covers 18. [Portal regression tests](../../tests/portal-experience.test.ts) cover brand resources, plan handoff, role visibility, session expiry, account state, support and localized search.
- The browser check exercised 15 reference views at 320 and 1280 CSS pixels. It verifies logo and font loading under the actual content policy on staff screens. It also exercises staff sign-in, maintenance drafts, history and subscriber verification with synthetic data.
- The private portal installation rehearsal ran in an isolated container. It served the common identity on both portal origins, checked asset availability and exercised upgrade and rollback after a simulated activation failure. Package the CSS, licensed fonts and marks together with the server revision. The [packager](../../infra/hetzner/package-commercial-test.sh) includes `portal-assets.json` in the release checksums.

Additional local Brave observations used a temporary browser harness with example data. These counts describe this review and are separate from CI.

| Sample | Checks |
| --- | --- |
| Nine website destinations per language | Home, why, pricing, three plan previews, FAQ, contact and brand kit at seven widths from 320 to 1440 px. No horizontal overflow in 126 views. The 36 automated axe scans at 320 and 1280 px reported no violations for the selected WCAG tags. |
| Local website with and without scripts | 324 layout and sign-in checks across nine widths, including 417, 430 and 449 px. Also checked the open language panel, Escape focus return, pricing links, plan estimates, FAQ clearing and long contact drafts. |
| Fifteen customer views | Registration, plan chooser, sign-in, four wizard stages, pending application, platform list, overview, team, settings, updates, billing and support. |
| Ten workforce views | Sign-in, application queue, review, customers, licenses, finance, support, operations, seat review and activity. |
| Combined portal sample | Both languages at 320, 430, 710 and 1280 px. No horizontal overflow. The 100 axe scans at 320 and 1280 px reported no violations. The temporary scanner allows its inspection script to run. A separate local form walkthrough with normal browser policy completed registration, email verification, authenticator enrollment, recovery display and plan selection in both languages. |

Automated checks cannot establish full accessibility conformance. Manual screen-reader testing, physical iOS and Android devices, Safari and Firefox, every legacy staff operation and hosted end-to-end acceptance remain outside this sample. Some older operator workflows still use English. This review did not send real mail, take payments, change DNS or deploy to a hosted environment. No database migration is required for these visual changes.
