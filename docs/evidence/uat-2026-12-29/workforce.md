# Workforce UAT · 29 December 2026 UTC

[Plan](plan.md) · [Scenario definitions](cases.md)

Candidate `5db667a`. This supplement drives the release portal handlers from Chromium in isolated browser contexts. Stores, identities, approvals, inbox, mailbox, and DNS are synthetic. A fresh in-memory fixture supplies an authenticated actor through the normal local sign-in helper. Requests are intercepted before network access. Browser submissions use the rendered forms. The harness follows same-origin 303 destinations with a new page navigation to preserve interception. Authentication ceremony, transport, hosted configuration and human acceptance require separate evidence.

## D01 · Workforce roles and help

**Observed pass** across 52 fresh browser contexts, with 480 intercepted document requests. Each of the 13 duties ran alone in the invitation and operations profiles. English used 1360 px and scripts enabled. Turkish used 320 px and scripts disabled. Monitoring scope and telemetry were available. For each combination, compare the header and overview to this expected list. Open every visible guide topic, follow its action to the matching path and check the language and page width at 100% and 200% root text size. Search for a nonexistent term and clear the filter.

| Duty | Extra routes in pilot | Extra routes in operations |
| --- | --- | --- |
| sales | /inbox | /applications, /inbox |
| support | /inbox | /support, /inbox |
| integrations | /inbox | /inbox |
| review | /sources, /reviews | /sources, /applications, /team, /restricted, /retirement |
| operations | /customers, /cases, /diagnostics | /portfolio, /cases, /diagnostics |
| terms | None | /portfolio |
| finance | None | /applications, /billing |
| admin | None | /applications |
| promotions or revokePromotions, separately | /promotions | /promotions |
| privacy, suppression or custody, separately | None | None |

All include `/` and `/help`. The operations profile adds `/account`. Observed 188 menu entries across contexts, 17 unique destinations, 136 article-to-screen links and 52 clear-search returns. All tested destinations loaded with matching language, no document overflow and no unexpected origins. Blank queues were intentional. These observations address menu discoverability and guide links. They do not adjudicate every permission, substep or combination of multiple roles.

## A04–05, A07–10 and D04 · One application from sales to private readiness

**Observed pass for this path** in Chromium 159.0.8154.113. A fresh operations store used the release sign-in and application test helpers. EN sessions used 1360 CSS pixels with JavaScript. TR sessions used 320 without scripts. No unexpected origin was requested. The harness recorded 47 intercepted document requests including forms and subsequent GETs.

1. A sales-only user invited a Team owner with TR selected at `/applications`. The new management fixture requested Launch, inherited the invited Team offer and Turkish language, then submitted a wizard preview and saved the initial manual service via the HTTP helper.
2. The applicant opened checkout, saw Team at USD 59, marked consent and submitted. No trial started. A review-only operator found no paid review task. A finance-only operator found the pending order by domain, submitted a one-cent short synthetic amount, received a 422 with an alert and no settlement, then confirmed the exact total. The confirmed queue contained one result.
3. The first reviewer searched by domain, claimed and returned the job with a visible reason. The applicant saw that reason, edited the title, previewed, accepted terms, saved, reconfirmed and resubmitted. Settlement count stayed one.
4. The first reviewer reclaimed the revision, saw the changed title, verified synthetic ownership and recommended approval. No self-approval button appeared. A second reviewer found the item independently and approved it. The store showed one order, settlement, placement, workspace and trial with a 360-hour cap, plus zero public host claims. The applicant followed the workspace link, visited opening guidance, and saw the transfer confirmation in billing.

The initial application preview used HTTP. The correction, finance and reviewer actions used browser forms. This exercise did not open a page, move money or test an external proof. Delayed placement and expired permissions require the separate regression controls.

## D03, D09–10 and F04-07 · Inquiry, handoff and closure

**Observed pass** in the full repeat with 100 intercepted document requests. Contact submission used the site handler. All queue, participant and transcript actions used browser forms. Three inquiries for pricing, migration and general assistance went to sales, integrations and support respectively. Each operator at 320 px without scripts opened their inquiry, claimed, waited, resumed, released, reclaimed, closed, reopened and closed. All three event histories reflected that exact sequence.

The initial run expected to link the general inquiry after closing it. A 403 stopped that attempt. [Linking rules](../../guides/customer-workspace-tr.md#9-destek) require an open inquiry. The clean repeat treated closure as the negative control. It confirmed 403 with no support record, retained subject and cleared proof. The operator reopened the inquiry. The verified customer entered the original reference and proof again and successfully linked the open inquiry without copying the inquiry body.

A second customer received 403 for the thread. The unassigned staff queue omitted its initial text. In EN at 1360 px, the first support operator claimed the case and waited for customer input. The TR customer at 320 px responded. The operator saved a private note and escalation, then handed the case to a separately signed-in support operator. The prior operator received 403 for the thread. The second operator at 320 px in TR found it through the escalation filter, read the note and investigated. After resolution the customer reopened. The operator resolved again and closed. The closed state, five customer notices, five isolated operations jobs and eight public transcript entries agreed. The private marker was absent in the customer view, filtered results, downloaded JSON, case events and message payloads. The consumed download button disappeared on reload. No worker was dispatched.

## D07–08 and D11 · Trial, portfolio and promotion

**Observed pass** for this subset in 33 intercepted document requests. An isolated owner fixture provided 27 Launch platforms tied at the same deadline and a single ready manual page. A scoped operator could list the assigned platform only and received 403 on another detail. Two separate terms reviewers used TR at 320 px without scripts and EN at 1360 px with scripts. The next-seven-days filter was empty. Switching to active and Tokyo time produced 25 then two rows in domain order with no missing or repeated platform.

The first reviewer proposed one second above the original trial cap. The form produced a 422 alert with the reason preserved. Two subsequent proposals shortened the 360-hour trial to 336 hours then restored it to 360. No self-confirmation appeared. The other reviewer approved each one and management displayed each reason. The stored original end stayed fixed.

An issuer created a restricted three-day campaign. The owner previewed it, then an independent revoker stopped it before confirmation. The revoker saw neither the full code nor recipient. Apply returned 422 with no grant. A fresh campaign succeeded once, adding three service days without changing the trial cap. The exercise did not redeem actual sponsorship.

## D02, D05 and C10 · Identity review and team access

In 54 document requests across three invite runs and a separate custody run, both eligible-mail runs exposed the same copy mismatch. The invitation authority and custody checks below passed. No external delivery was attempted.

- Two different workforce custodians and two customer accounts exercised `/account`. Suspension ended the target's session. One reinstatement vote left it suspended. Matching confirmation by a second custodian reactivated the account without restoring the old session. The unaffected account remained usable. At five minutes the second custodian submitted a new synthetic authenticator proof, invalidating the earlier session, then terminated all sessions. The final account GET returned 401.
- For each invitation run, a TR Launch owner at 320 px without scripts and an EN owner view at 1360 px inspected the role editor. The owner selected a viewer over the platform. Two separate reviewers voted from filtered `/team` queues in English and Turkish. The request left the first reviewer's queue. Recipient acceptance created the viewer grant. Any pending invitation job lost eligibility at acceptance.

### WF-01 · S3 · The invitation form promises silence even when an email job is eligible

**Reproduction.** Configure only the synthetic [operations mail route](../../../tests/support/hodeconnect.ts) with no worker. Open Team access → Invite a teammate in both portal languages. The [role editor](../../../src/release/team/editor.ts) says “No email will be sent” and “E-posta gönderilmez”. Submit the viewer request, give one then two approvals, and inspect outbox eligibility using the release mail contract before the recipient accepts.

**Expected and observed.** With the operations profile enabled, copy should explain that the recipient may receive an invitation after final approval. In two independent fixtures no job existed after one vote. After the second vote there was one eligible `team-invite` job each time, as designed by [team commands](../../../src/release/team/commands.ts) and [operations delivery](../../../src/release/hodeconnect/operations.ts). A separate disabled-route fixture showed the same wording and produced zero jobs. The issue concerns what the user is told before deciding to invite someone. No actual message or provider behavior was observed.

**Retest.** Team and messaging owners should align EN/TR text with the configured channel. Repeat both profiles with zero, one and two approvals and acceptance before dispatch. Ensure the invitation remains reachable in the portal regardless of email outcome.

## D05, C12–13 and C15 · Restricted page and closure

The completed 32-request run used a synthetic public test certificate and mock proof, two Scale owners, one matching and one unrelated reviewer. The owner in TR at 320 px submitted metadata and private material. The EN reviewer at 1360 px saw metadata without the private title, report or attachment. The other reviewer saw no proposal for this platform. The matching reviewer approved it. The owner granted a viewer, requested a single export, obtained independent authorization and revoked the grant. The reviewer withdrew the binding. Storage showed one approved export, no live grant and no active binding. This run stopped before viewer authentication and file retrieval. See the [restricted reader suite](../../../tests/release-restricted.test.ts) for those separate controls.

The same owner requested platform closure. Direct detail for the unrelated reviewer returned 403. The assigned reviewer found the pending request, confirmed the exact domain and obtained a receipt. The first attempt had assumed the owner could still use their old session. Its 401 was correct for a single-platform owner under [closure handling](../../../src/release/operations/continuity.ts). A clean repeat checked that denial explicitly, advanced the synthetic clock, signed in again, then followed Portfolio → Closed → receipt. Owner and reviewer saw identical references. The retained queue showed one receipt, both original trial rows remained and the other owner's portfolio detail returned 200.

## D06, M05 and M07 · Investigations and diagnostics

**Observed pass for this sequence** in 34 intercepted document requests. Using the [evaluation fixture](../../../tests/release-evaluate-fixture.ts) on the invitation profile, load two successive traffic minutes with 20 of 20 failures, then two missing minutes. Exactly one impact and one coverage investigation appeared. The actual counters showed one missing traffic series and one open coverage review. For the diagnostic display only, add synthetic values of 61 seconds behind, two uncertain submissions and paused writes. The operator saw separate delay, coverage and traffic guidance and the uncertain count. The TR sources index and diagnostics fit a 320 px viewport with scripts off.

The operator linked the coverage case to impact, claimed impact, started mitigation, watched recovery and saved a private draft. Closure was absent on missing evidence and after each of two clean readings. It became available on the third clean minute. The two cases closed with recovered dispositions. A new minute with one failure in 20 reopened impact in generation two. The first reviewer could not supply both dismissal votes. The second confirmed the same synthetic reference. The system recorded a dismissed disposition and 12 private staff signal records overall. No publication event or visitor notice was recorded. These are browser and service observations with synthetic input. They do not demonstrate a real worker failure, real dispatch or receipt.

## D12–13, D15 and C03 · Sponsorship, finance and statements

The 54-request sequence used one scoped finance operator, separate platform owners, a pre-approved billing representative for the Team flows and a support-only identity for a denial control. A display issue recurred in both Team runs. The observed monetary and entitlement controls below passed.

1. In a Scale fixture, record 4,215 cents in hosting at `/billing` and check the USD 42.15 cost in Finance. Issue a 365-day sponsorship for the first platform and attempt to preview it on the second. The latter returned 422 with no sponsorship. Issue the second its own 90-day benefit. Each owner previewed and accepted their own benefit. Neither preview echoed the code. Both headings retained Tokyo time and indicated zero payment with no collection scheduled. Neither rendered a price confirmation action or hosting control. Two distinct records existed. Stopping the first at expiry preserved both promised end dates and both original 360-hour trial caps.
2. In each of two fresh Team fixtures, issue an estimate in Finance. The owner with no billing grant lacked both acknowledgment and download actions. The authorized representative saw and confirmed USD 59.00 at full price in EN and USD 44.25 with a seeded 25% concession in TR. There was one acceptance per fixture.
3. Through the synthetic [ledger](../../../src/release/commerce/book.ts), submit capture, fee, refund and deposit out of order. Four entries reconciled. Repeating the capture was a duplicate. At full price, 5,900 less 1,000 refunded and 200 in fees left 4,700 against 4,600 deposited. With the concession, 4,425 less 1,200 left 3,225 against 3,125. Each gap was 100 minor units. Only the affected platform appeared in the review queue.
4. In both fixtures select the mismatch in Finance and download `/billing/statement` from each authorized portal. All four JSON downloads had no-store responses, matching capture and refund, no scheduled payment and audit records. Finance saw the mismatch and settlement. The representative saw the refund without fees, deposit or settlement difference. Direct HTTP checks for owner alone, support and wrong platform each yielded 403. Finance took the 24-hour review. The representative requested Launch for the end of the term. Finance saw that request, with no immediate change to access or the trial cap.

### WF-02 · S3 · Acknowledging a price estimate resets the displayed time zone

**Reproduction.** Open the authorized Team plan with an explicit `zone=Asia/Tokyo` override. Verify Tokyo in the heading. Expand the price estimate and acknowledge. The next plan heading switches to Europe/Istanbul. This recurred in EN at 1360 px with scripts and in TR at 320 px without scripts. The control paths through sponsorship and a term change request kept Asia/Tokyo.

**Expected and observed.** The deadline should continue to display in the selected zone after the action. The [quote form](../../../src/release/commerce/quotes.ts) posts to bare `/billing`. The [sponsorship form](../../../src/release/commerce/routes.ts) and [term change](../../../src/release/commerce/resources.ts) carry the [explicit zone](../../../src/release/management-ui.ts). No change to the stored deadline or estimate amount was observed.

**Retest.** Commerce and Management owners should repeat the acknowledgment and validation paths in both languages, with and without scripts, with explicit and saved preferences, including a deadline near local midnight.

## D06, M01–02 and M08 · Source registration and daily disclosure

**Observed pass for this subset** in 30 intercepted document requests. In the invitation profile an owner at 320 px in TR without scripts requested an HTTPS source in `/sources`. An EN reviewer selected it from the pending queue and returned the predicate. The owner saw the preserved marker and corrected it. The new request created no active draft on its own.

Use a synthetic approved target, two regional grants and matching offline diagnostics as in the [source fixture](../../../tests/release-sources.test.ts). The owner previewed and submitted. The local worker passed the checks, then an independent TR reviewer approved. The worker was idle before the effective minute and active after two synthetic minutes. The reviewer saw “Waiting for data”. The store had zero observations, usage entries, publications or investigations.

For the disclosure control, add an eligible service and review record in the isolated configuration. Two named reviewers confirmed separately through the portal. The first confirmation left the gate disabled. The second enabled it. Repeat for withdrawal. Only the second decision disabled it and triggered one projection invalidation callback. This tested the decision and callback, without probing a network endpoint or delivering a live projection. Source rotation, additional kinds, stale data and reader history require separate coverage.

## D14–15 · Grace, cancellation and recovery

**Observed pass for the simulated lifecycle** in 49 additional intercepted document requests. Two fresh, full-price Team fixtures used the same Finance and delegated billing roles as D13. Browser agreement in the default zone preserved Europe/Istanbul in both. Each movement used the local ledger interface. The browser checked the current status in both portals and the customer statement via the HTTP helper. A replay of every accepted fact was a duplicate and a second reconciliation applied zero entries.

- In the first fixture a synthetic failure showed Unpaid and an exact 72-hour grace period. Finance took the item. The same assignment action disappeared and became available exactly 24 hours later to a new session. At the 72-hour mark, the synthetic hold produced On hold in both portals. Management at 320 px without scripts could still follow Contact support. A single capture of 5,900 cleared the hold, followed by a credit of 500, a dispute of 1,000, its full reversal and a deposit of 5,400. The remaining difference was zero. The review queue no longer listed this platform. A subsequent cancellation showed Ends at expiry.
- In the second fixture, cancellation before capture cleared the grace deadline and the review queue. A later attempted hold went to Finance for review and initially applied zero entries. Finance claimed and resolved the exception from the browser. The platform left that queue with cancellation intact, no hold and no capture.

No statement scheduled payment. The trial and service dates stayed unchanged throughout these simulations. This exercises ledger and display states only. Actual renewal collection and a real entitlement change remain outside this rehearsal.

## Execution accounting and limits

Ten completed local sequences recorded **913 intercepted document requests**, zero unexpected origins and two distinct S3 findings, each reproduced twice. Requests include forms, redirects followed by navigation and document downloads. They are not a count of acceptance cases. The two initial interrupted runs described above are excluded. Local harness summaries under `artifacts/uat-2026-12-29/workforce/` are `menu.log`, `order.log`, `care2.log`, `economy.log`, `team.log`, `exit2.log`, `monitor.log`, `billing.log`, `source.log` and `grace.log`.

The exercises cover selected duties and cross-portal sequences on synthetic fixtures. The browser sequence did not include every combination of duties, all pricing and quota boundaries, all review timeouts, actual collections, restoration of a reconciled book, a live worker outage, actual single sign-on, physical devices or participant evaluation. See the main execution log for separate regression, reference and readiness evidence. No approval for production follows from this supplement.

## Follow-up · A08 and F04-02–03 · Repeated revisions and reviewer decline

**Observed pass** in two additional Team fixtures, separate from the ten sequences above. `refusal2.log` covers 142 intercepted Chromium document requests with zero mismatches or unexpected origins. Applicants used TR at 320 px without scripts and EN at 1360 px with scripts. The initial attempt completed TR then stopped before the EN preview because the harness skipped Continue to services. The completed repeat used that control in EN, with two fresh stores. No interrupted run is counted.

1. Repeat the invitation, initial manual-service save, checkout and one synthetic settlement from D04. A TR reviewer claimed, checked the simulated proof and recommended. A different EN reviewer left the resulting approval page open.
2. The first reviewer requested a title change. The applicant saw the exact reason, edited, previewed, saved and resubmitted. Replay that same submit through the HTTP helper. One current review task remained and the old reviewer form returned 409. Repeat this entire cycle with a second correction. The browser again rejected the old approval. No workspace, trial or public claim existed at either point.
3. The first reviewer reclaimed the latest name, entered a distinct visible reason and clicked Decline. The applicant saw the reason, left and reopened the application and still saw it. Edit, submit and workspace actions were absent. Each store had three distinct submissions and three corresponding submission notices, two changes notices, one decline notice, one order, one previous settlement, zero pending reviews and no placement, workspace, trial, platform or host claim.

The decline closes review while retaining the earlier financial record. No refund or actual settlement was requested or observed. The pilot review handler separately supports check, changes and approval under [pilot review handling](../../../src/release/setup.ts). The terminal decline here belongs to the operations profile.

## Follow-up · D14, F05-03–04 · Incident reading and withdrawal during a simulated hold

**Observed pass for a ledger hold** in a separate Team fixture. The final `withdraw3.log` adds 30 intercepted Chromium document requests with zero mismatches or unexpected origins. It includes the finance, customer and support views described in D14. The incident, subscriber and journal checks used local HTTP handlers and service functions in the same fixture. No provider, real charge, live subscriber or hosted publication took part.

1. Seed a bilingual incident without a notification on the Team platform. Confirm one Turkish subscription with an in-memory sink as in the [subscription tests](../../../tests/release-subscriptions.test.ts). Keep ownership current using a synthetic proof callback every twelve hours. Apply the synthetic failure, then the hold exactly after the 72-hour grace period.
2. Before the failure, while held and after the recovery capture, read the Turkish status page and current JSON plus the English history. All nine responses returned 200 with the expected incident text. During the hold the billing representative still reached support. The [independent removal service](../../../src/release/subscribers/routes.ts) returned 204 for both the one-click request and its replay. One journal revocation and one reconciled removal remained. The destination disappeared and the enrollment was withdrawn. The capture cleared the simulated hold without reviving the subscription.
3. Apply credit, dispute, reversal, deposit and cancellation as in D14. Replay the original capture after cancellation. The ledger returned duplicate, applied no new movement, retained eight entries and one 5,900-unit capture, and remained in the ending state.

The first fixture advanced 72 hours without refreshing the one-day [ownership proof](../../../src/release/publication.ts). Withdrawal still succeeded, while the reader returned 503 during and after the hold. Repeating with continuous synthetic proof restored the home page. The final fresh repeat added explicit incident-content and delayed-duplicate checks and is the only one counted here. This simulation does not suspend customer entitlements. Payment before a hosted checkout return, an actual subscription hold and a provider callback remain unverified.
