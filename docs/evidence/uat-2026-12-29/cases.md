# Acceptance case book

[Run conditions, severity and retest policy](plan.md) · [Detailed phase vectors](requirements.md) · [Full file inventory](suites.md)

Each ID is a local acceptance scenario. The first column after the ID specifies the starting persona or state and the actions. Compare readback and counterexample in the final column. The exact phase examples and external decision cases are additional controls, tracked separately. Use only scoped synthetic fixtures. Unless stated otherwise run the release profile supporting the feature. Compare both portal languages and distinguish invitation, operations and shared holds. The outcome register must identify any narrower exercise.

## Website and acquisition · J01, R09, F04-02, F05-01, F06-11

| ID | Start and perform | Expected and negative control |
| --- | --- | --- |
| W01 | Visitor opens home, Why, monitoring explainer and four theme examples in EN/TR. Follow header, footer and language. | Page topic and locale persist, illustrations convey no health, no off-site dependency or initiated check. |
| W02 | Open standalone setup for each plan and the journey build. Cycle demo incident, maintenance and notification preview. | Demo stays local, correct plan and single 15-day offer. No demo, visitor totals or sample notice in release. |
| W03 | Compare pricing cards, table, finder and plan destination with catalog. | USD 19, 59, 199+ estimates, 1/3/10 pages, 3/10/25 people, 15/35/50 services, 3/8/25 checks, 5/15/40 streams. |
| W04 | Enter each capacity boundary, zero checks and series, overflow and invalid input. Switch language with a result. | Smallest supported offer, guidance above Scale, no invalid quote, numeric selections alone retained. |
| W05 | Follow card and recommended CTA per build including the eight held-plan combinations. | Preview, invitation contact, allowed signup or held guidance as configured. No ordering a held plan. |
| W06 | Search FAQ, filter, deep-link to another topic, clear, change locale and use native disclosure without JS. | Correct answer visible, empty search recoverable, filter cannot hide targeted answer. |
| W07 | Open generic and plan-specific contact, switch topic, enter bad and valid text, submit to isolated inbox. | Selected plan carried, valid item assigned to right queue, preview and shared do not collect, errors recoverable. |
| W08 | Open brand guide, download local kit and inspect fonts, artwork, licenses, share assets and static links. | Kit loads, navigation and fragment destinations exist, no broken local asset. |
| W09 | Open all shared pages, access explanation, management and workforce destinations. | Read-only offers and guidance, public access explanations 200, protected actions 503 with retry instructions and no new session. |
| W10 | Traverse builds on a small screen and wide desktop, enlarge text, use keyboard, slow resources, reduced motion and no script. | Understandable focus order, usable navigation, no clipped main action, no script or font errors. |

## Enrollment and account · J01–J03, R02, F04-01–02

| ID | Start and perform | Expected and negative control |
| --- | --- | --- |
| I01 | New visitor follows signup from all plans in EN/TR, returning user signs in and resumes. | Correct plan and language survive, unknown offer requires correction, previous work reachable. |
| I02 | Submit /signup or /access, inspect sink challenge, reissue and /verify. | Latest fresh proof works once, older or expired proof fails, no workspace yet. |
| I03 | Complete QR or manual same-device authenticator setup, sign out and sign in. | One account, recovery option, no duplicate enrollment. Confirm ordinary validation guidance. |
| I04 | Exercise /recover, interrupted enrollment and revocation with test clock. | Prior proof retired, original deadline honored, unrelated identity unaffected. |
| I05 | On /account reverify, manage passkeys, end sessions and retry a pending decision. | Fresh proof required before five minutes, operations idle 15 minutes, absolute eight hours or earlier issuer expiry. |
| I06 | Customer and workforce use separate sign-in, local OIDC link, replacement and issuer outage. | Equal addresses do not merge authority, two custodians required, no email fallback. |
| I07 | Use Scale SAML team sign-in and private viewer binding, review metadata and renew. | Distinct grants and issuer roles, denial after removal or expiration, no implied platform owner. |
| I08 | Pilot owner and workforce use invitation and device paths, verify session end and return. | Only invited environment opens, 30-minute pilot timeout enforced, workforce and customer duties distinct. |

## Application, checkout and provisioning · J03–J07, F04-02–03, F05-01–02

| ID | Start and perform | Expected and negative control |
| --- | --- | --- |
| A01 | Start /applications from empty account, set domain, page, locale, manual services and monitored sources. | Draft survives save, resume and language change. No checks or publication. |
| A02 | Download template, compare wizard and v1 JSON preview, edit services, inspect narrow preview. | Same normalized content, revision and comparison, plan limit enforced. |
| A03 | Import at 65,536 and 65,537 bytes, long labels, duplicate, unsupported field, bad reference and malformed document. | Enforce [import rules](../../reference/onboarding-manifest.md#customer-import-contract), preserve last valid draft, zero external effect. |
| A04 | Confirm order summary, add, remove, expire and replace discount, change terms. | Server total and agreed terms match, stale consent rejected, no card route. |
| A05 | Submit positive balance via the transfer/SWIFT choice, refresh status, withdraw unpaid or wait seven days. | Single pending order with deadline, no early review, closure or expiry releases applicable reservations. |
| A06 | Apply full first-month discount and repeat checkout. Compare existing Scale funding separately at /billing. | Zero amount bypasses finance, separate funding by platform, no duplicate redemption. |
| A07 | Finance or admin opens a pending order, confirms matching receipt or closes unpaid. Repeat. | Exactly one permitted handoff. Wrong scope and changed amount do not grant access. |
| A08 | Reviewer claims, returns for changes, applicant edits and resubmits twice. Review obsolete revision and refuse separately. | One current review task, visible state and reason, no obsolete vote or access before approval. |
| A09 | Verify ownership challenge, renew proof, compare interrupted activation and distinct approvals. | Reviewer cannot self-confirm both decisions. Expired or disputed proof blocks only affected placement. |
| A10 | Complete placement, retry, inspect /applications/workspace, /opening and renewal. | One usable private workspace. Public opening requires staffed roles, current proof and authorization. |
| A11 | Change account, domain or plan, compare shared provider with distinct platforms and retry after restore. | At most one trial per durable customer/platform, other legitimate product unaffected. |
| A12 | Pilot owner opens /setup, changes service draft, two distinct reviewers act at /reviews, check /customers. | Separate pending and active values. Corrected, rejected and approved placement visible only in proper scope. |

## Management workspace · J08–J09, J11–J14, R11, R15, F03-01–02, F04-04–08

| ID | Start and perform | Expected and negative control |
| --- | --- | --- |
| C01 | Open / with no page, active pages and a pending application. Follow page cards and portfolio. | Pending work remains reachable. Correct domain and status, accessible tools only. |
| C02 | Inspect /settings identity, sign-in method, timeout, access, page switch and scoped links. | URL selects the page. No publisher duty inferred from ownership or another page. |
| C03 | Save browser defaults, visit billing and portfolio, follow explicit override, sign out, reset. | 180-day language and zone defaults only, no page or identity stored, pilot ignores zone. |
| C04 | Open customer /help through each main task and language, search, clear a no-match result, use anchors and forms without scripts. | Guide and enabled links follow the active profile, keyboard and return navigation usable. |
| C05 | On /page open updates, design, team, term and delivery. Use /manage, rename, group and reorder services. | Only permitted actions appear. Rename retains identity. Replacement does not inherit subscriptions. |
| C06 | Preview, upload and apply logo, alt text, contrast and palette. Try invalid file and restore. | Valid asset delivered, rejected file leaves prior state, retired asset unavailable. |
| C07 | Select Layers, comic, desktop and xray. Confirm twice, inspect other pages, revert. | Launch page, Team shared, Scale override and neighboring tenant correct. Reader compatibility recorded. |
| C08 | Change /languages, omit scheduled copy, complete service names and select valid primary. | Incomplete set blocked without loss. Published HTML, feed and subscriber language agree. |
| C09 | /team directory, member search, own invitations, duties and advanced requests. | Group distinct accounts and scope roles. Pending recipient cannot browse another roster. |
| C10 | Invite to last seat, race a second invite, review and accept, replay and revoke. | One reservation, scope rechecked, no lingering access, other platform unchanged. |
| C11 | Transfer ownership or custody, restart expired approval and try removing required coverage. | Independent quorum and minimum duties maintained. Stale requests ineffective. |
| C12 | /restricted owner proposes, reviewer approves, grant viewer, serve page, attachment and one export. | Scale only. Grant, term and download limits enforced independently at readback. |
| C13 | End restricted access, log out, inspect hold, withdrawn and signed-out pages. | Revocation covers page, file and export. No private material on public paths. |
| C14 | /migration preview, apply twice, edit one imported item, reverse and export. | No duplicate, edited conflict held, measured slots unchanged, unsupported consent blocked. |
| C15 | /retirement request, independent confirmation, receipt, restore previous snapshot. | Access remains closed, old alias unavailable, independent opt-out and adjacent platform survive. |

## Editorial and monitoring · J06, J09–J10, R03–R07, F02-01–04, F03-03–05

| ID | Start and perform | Expected and negative control |
| --- | --- | --- |
| E01 | Publisher prepares simple update, previews, cancels, saves again and publishes once. | Cancellation is private, notification defaults off, visible revision and readback distinct. |
| E02 | Responder drafts multi-service /updates, autosaves, resumes and compares concurrent edit. | Current draft survives delay and collision, stale text recoverable, viewer cannot edit. |
| E03 | Create and reuse /templates, edit locale, roles, plan or service set after review. | Correct substitution. Changed candidate requires fresh preview and approvals. |
| E04 | Launch confirms directly, Team and Scale use independent publisher. Repeat command via v1. | One authorized timeline and projection. Denied or stale vote has no new effect. |
| E05 | Investigate, update, correct with reason, resolve, reopen and urgently withdraw. | Ordered history, revised copy, delivery choice and removed detail, asset and feed reflected. |
| E06 | Schedule, move, extend, cancel and complete maintenance across repeated or missing local hours. Resume after end. | Matching offsets, no obsolete start, awaiting verification after gap. Unexpected impact counts. |
| M01 | Owner requests /sources manual, HTTPS, explicit HTTP or aggregate, then edits at capacity. | Connection intent private, prior proof invalidated, no diagnostic counted as health. |
| M02 | Operator returns request, reviews target, test and enable, rotates or stops registration. | Current grant and effective minute enforced. Independent scope survives. |
| M03 | Deliver two synthetic regional outcomes, TLS and duration, replay, conflict, revoke and retry intake. | Scoped durable receipt, no duplicate count, changed content rejected, missing region explicit. |
| M04 | Send aggregate buckets with 0, 19, 20 attempts, 1 or 16 failures, interrupted streams, errors and refusals. | Insufficient stays unknown, degraded at 1/20, raw down at 16/20. Timing uses qualified population. |
| M05 | Compare split, loss, inherited gateway fault, 2 down, gap and 3 clean minutes, late evidence. | No recovery from silence. Observed and revised differ, downstream loss counted once. |
| M06 | Reproduce November 2026 month from interval unions, cutoff and corrections. | 43,200 expected, D 10/50/45/10, gap U 51→50, correct bounds, no publication. |
| M07 | Inspect dashboard and case queue after impact and coverage loss. Assign, link, annotate, check recovery and close. | One case per symptom, false alarm handled, no automatic visitor mail or incident resolution. |
| M08 | Approve and revoke eligible service percentages, compare expired data and history. | Numeric disclosure off by default. No aggregate SLA or raw private series. Unknown remains visible. |

## Workforce, support and money · J05–J14, R02, F04-06–07, F05-01–05

| ID | Start and perform | Expected and negative control |
| --- | --- | --- |
| D01 | Compare admin overview, navigation, direct destinations and /help for each duty and both profiles. | Role-filtered actions, topics and working anchors. No implied finance, case or publishing right. |
| D02 | /account and custody, verify, end other sessions, test independent identity review. | Two authorized decisions where required. Session termination stops stale action. |
| D03 | /inbox claim sales, support and integration inquiries. Wait, follow up, release, close and reopen. | Correct owner and history, stale assignee denied, no private note in customer view. |
| D04 | /applications invite, filter, search transfers, review and verify transfer controls by role. | Scoped finance and explicit admin decisions separate from review. No amount exposed to support. |
| D05 | /team, /restricted and /retirement review exact grant, export and closure. | Votes require current relevant duty and domain. Stale or duplicate decision has no new effect. |
| D06 | /sources, /cases, /diagnostics compare missing data, lag, ambiguous dispatch and unhealthy process. | Operator can identify next action, no other tenant records or secret material. |
| D07 | /portfolio list, detail, filter by state, verify deadline and domain ordering, paginate, switch zone, inspect license. | Accurate scoped counts, boundaries, plan and dates. No inactive grant through stale link. |
| D08 | Start usable trial after delayed review. Shorten one day then reinstate by independent terms reviewers. | 360-hour original cap, no extra second, reinstatement at expiry or obsolete reminder. |
| D09 | /support open verified case, assign temporary access, reply, add internal note, reassign and escalate. | Customer thread excludes note, access expires and previous owner loses control. |
| D10 | Resolve, customer reopens, staff resolves again and closes, inspect both portals, searches, transcript and notification. | Consistent state, public replies only in customer outputs. Independent case unaffected. |
| D11 | /promotions issue restricted code, enforce date, identity, count and limits. Revoke then submit /redeem from Management. | Extra days separate from trial, first-month discount scoped, revoked code blocked. |
| D12 | /billing funded Scale, zero agreement, separate products, budget and quote. | One code per eligible platform, no charge or scheduled collection, no cross-funding. |
| D13 | Compare plan change estimate, terms, usage, historical amounts and /billing/statement. | Team 5,900 minor units and 25% concession = 4,425. No unauthorized statement. |
| D14 | Simulate paid before return, duplicate, renewal failure, grace, credit, cancellation and recovery. | One entitlement or hold. No duplicate movement or automatic debit. Support and withdrawal remain usable. |
| D15 | Reconcile payout, discrepancy and recovery, replay batch and compare operating costs. | 5,900 − 1,000 − 200 = 4,700. 4,600 payout holds difference 100 without losing service. |

## Public status, mail and subscription · R01, R07–R09, R11, R14–R15, F01-01–05, F02-05–06

| ID | Start and perform | Expected and negative control |
| --- | --- | --- |
| V01 | Open anonymous / on known and unknown hosts, cold then warm, with and without writer. | Correct binding only, independent HTML, localized errors and no unrelated tenant default. |
| V02 | Inspect four published themes in five languages at mobile and desktop. Follow skip, service, planned, report and history links. | Names, order, focus, legibility, no overlap, no script required to read. |
| V03 | Compare manual calendar, monitored summary, incident, maintenance, no data and expired snapshot. | Empty prelaunch, measured, manual, partial and missing time distinguishable. Never convert silence to healthy. |
| V04 | Filter /history by service, view, zone, date and language. Follow report, before/after, part and reset. | UTC day windows, localized timestamps with offsets and correct detail, stable pagination, recoverable invalid range. |
| V05 | At archive boundary compare Launch and extended retention, scoped removal, stale cursor and restore. | At most 90 measured days, approved archive up to 365. No restored withdrawal. |
| V06 | Request /v1/status in supported and unsupported languages. Compare current page, cache validator and expiry. | Approved EN/TR projection, no-store for missing, no stale 304 after change. |
| V07 | Poll /v1/updates, correct and remove, resume from earlier sequence, rebind host. | Entitled feed only, old body purged and old cursor invalid. No private content. |
| V08 | Visitor follows subscription link to /p/:page/subscribe. Select services, locale and consent, submit request. | Correct origin, preserved invalid selection, generic check or pause state, no activation from request alone. |
| V09 | Confirm via sink, scanner GET, expiry, replay and competing last slot. | One active enrollment for current generation. Old proof and wrong page do not add another. |
| V10 | Narrow then broaden /preferences. Compare enrollment before and after publication cutoff and rejoin. | Only eligible future content, new proof on widening, no prior generation leakage. |
| V11 | Use unsubscribe, one-click and deletion during writer loss. Test /removed, return, old removal and restore. | Durable suppression and scoped return. No resurrection or cancellation of unrelated rejoin. |
| V12 | Publish two-service incident and replay, stop after attempted dispatch, reconcile late receipt. | One eligible intent, ambiguous status held, no resend. Compare another service audience. |
| V13 | Simulate last quota slot, refusal, feedback /events, cancellation and delayed month-end receipt. | Reservation released only when definitive, accepted once, suppression applied and reconciled. |
| V14 | Render transactional templates, review EN/TR, sender isolation, held subscribers and authority expiry. | Correct language and purpose. Synthetic sink only, no provider acceptance inferred. |

## Resilience, integrations and decisions · R03–R06, R10–R13, R16, H1–H7, J15–J16, F06-01–11

| ID | Start and perform | Expected and negative control |
| --- | --- | --- |
| O01 | Validate both product manifests together then separate organizations. Replay receipt set. | Two scoped pages, 22 original and 22 duplicate receipts, zero sends. Wrong scope refused. |
| O02 | Relavium v0.2 test family failure, terminal streams, missing gateway, reverse outage and load. | Unrelated family unaffected, lost observations visible, no new product dependency, real BYOK remains unverified. |
| O03 | LearnStack cohort privacy, partial loss, retirement and unaffected sponsor. | Insufficient cohort stays unknown. Removed access and audience stay retired. |
| O04 | Interrupt primary, identity and writer. Read independent bulletin EN/TR, correct, return after verified recovery and withdraw. Independently expire or withhold. | Dated manual copy, independent custody, no overwrite of later correction, recovery checked. |
| O05 | Review alarm thresholds, backup, journal and platform upgrade, restore with effects held. | Verified compatible inventory, counts and permissions, deletion and receipts reconciled before release. |
| O06 | Build pilot and shared archives, inspect provenance, bootstrap, edge and read-only roles, exercise local rollback. | Clean SHA, independent readers, shared profile empty and held, no fixtures in release. |
| O07 | Measure 50/150/300 streams, archive, readback, database comparisons, 22 observations per minute. | Record correct acknowledgements, neighbor and restore consistency. No hosted capacity claim. |
| O08 | Assess missing, stale and inconsistent evidence. Review fallback, external sender, paid and offer order. | Earlier missing evidence holds dependents. Each offer and comparison charts need explicit approval. |
| O09 | Compare synthetic pre-activation review against the external P, J, H and R requirements. | No release or live readback without independent decision. Record untested tasks and owners. |
