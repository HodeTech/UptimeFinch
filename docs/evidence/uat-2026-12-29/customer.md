# Management browser observations · 29 December 2026 UTC

[Plan](plan.md) · [Cases](cases.md) · Development `5db667a`. Customer review by the management subagent. Supplement to the standard suites. The acquisition runs use an isolated local applications build, in-memory [release fixture](../../../tests/support/release.ts) and fixed clock starting 2026-12-21 00:00 UTC. Later runs use the clocks from the indicated fixtures. The private certificate test uses current time for validity checks. Mail is collected in memory, no outside destination is allowed. State is discarded between runs. Only synthetic data is used. No payment or hosted activation.

## Execution log

- 11:15 UTC — Started acquisition and control checks. Hand-off to workforce and delivery suites is tracked separately. A selection of cases receives additional browser evidence below.

## W05, I01–I03, A01, A04–A06 · Acquisition

Observed six complete applicant journeys in the operations profile with Chromium Headless Shell 161.0.8219.4. A private copy of the [application website](../../../tests/support/application-site.ts) had all three offers enabled. The local harness at `artifacts/uat-2026-12-29/customer/acquire.ts` intercepted browser traffic and sent management requests to the in-process app. Redirects used a temporary loopback TLS listener with a disposable certificate. An initial harness attempt blocked its own redirect after verification. Restoring the same-app loopback redirect allowed the browser to follow the application's actual 303 responses. No manual session substitution in these six journeys.

1. Open the matching English or Turkish pricing page and click the plan card. Confirm locale and selected offer. Use a new synthetic work account, collect the challenge in the local sink and press Enter to verify. Check the enrollment QR is rendered, expand the manual key and enter the locally calculated authenticator code.
2. Open the sole draft. Verify locale, primary language and plan. Fill organization, title, product domain and status subdomain. Add one service, preview the application, accept pilot terms, save and compare the checkout amount. Sign out. Advance the fixture clock by 61 seconds, return via the pricing card, choose Sign in, verify both factors again and reopen the single application. Check saved title and amount, with no new QR prompt.
3. For Team and Scale, accept the original total then apply a synthetic coupon. Confirm that consent resets, remove the coupon, check the original amount, reapply and confirm the new terms. Submit, reload and compare the single stored order, method, offer, signed-in account count and page count. Withdraw the unpaid orders and verify the terminal application state. Check that a free order has no unpaid withdrawal action.

| Offer and service | EN viewport / scripts | TR viewport / scripts | Observed in both languages |
| --- | --- | --- | --- |
| Launch, manual | 320 / on | 360 / off | USD 19 transfer, unpaid withdrawal recorded |
| Team, HTTPS request | 1360 / off | 320 / on | USD 59 reduced by 25% to USD 44.25, unpaid withdrawal recorded. 130 ms artificial delay per intercepted management document |
| Scale, traffic series | 360 / on | 1360 / off | USD 199 reduced by 100% to zero, order method waived |

All six passed the checks above. Each had one principal, one order, no public page, no failed document, asset or script checks. These runs cover an isolated mailbox, manual authenticator entry and order creation. They do not establish QR scanning by a physical device, real delivery, settlement, staff approval or production activation.

## C01, C02, C04, C05 · Menu, settings and guide

At 11:18 UTC, `guide.ts` used a signed-in fixture owner with two synthetic pages, one Scale and one Team, plus an unfinished application in operations. For each session visit every chapter in the guide, compare the selected menu label with its heading, search for monitoring in the current language, enter an unmatched query and clear it. Open overview, both settings URLs and both workspaces. Follow distinct internal paths gathered from these screens, their top menus, the settings tool links, chapter actions and footers inside the guide. Check HTTP status, document locale, script failures and horizontal overflow. Check the selected page and template visibility. The operations owner has no publisher duty.

| Profile | EN and TR runs | Topics per language | Distinct paths including query per language | Observed |
| --- | --- | ---: | ---: | --- |
| Invited pilot | EN 320 scripts off, TR 1360 scripts on | 12 | 43 | 42 returned 200. One dead destination reproduced in both locales |
| Operations | EN 1360 scripts on, TR 320 scripts off | 14 | 47 | All 47 returned 200 |

Each search and clear completed. All successfully loaded destinations matched the expected language with no horizontal overflow or script errors detected. These checks visit linked tools, they do not perform all of their mutations.

### C04 · S3 · Pilot guide exposes a missing destination

1. As a signed-in invited pilot owner open Guide (`/help`). Under the chapter select **View applications** or **Başvuruları aç**.
2. Expected a usable pilot destination or no applications shortcut when customer operations are disabled. The link opens `/applications` and returns HTTP 404. Reproduced by clicking in both independent language sessions and by direct navigation. Other guide destinations stayed reachable.
3. [Guide rendering](../../../src/release/help.ts) falls back to the applications link without a profile check. [Route registration](../../../src/release/app.ts) installs that handler only when operations are enabled. The [new-page screen](../../../src/release/setup.ts) and overview remain available to eligible pilot owners.
4. Management UI owner should suppress the unavailable link or choose an authorized pilot destination. Retest all pilot guide topics, search and no-result states with an owner and a page member, in EN and TR with scripts both on and off. Retain the valid operations link for applicants.

## I01, I02, A02 and A03 · Validation and recovery of prior input

At 11:19 UTC, repeated the browser exercises in EN 320 px with scripts and TR 360 px without scripts. Used fresh Team accounts for the two flows. The harness is `validation.ts`, with redacted observations in `comparison.log`.

- An unknown offer did not proceed to email entry. Request another code at 61 seconds, submit the superseded proof, then the current one. Both browsers returned 401 with an alert for the old proof and rendered enrollment after the new proof. At ten minutes the unfinished enrollment returned 401 and no account had been created.
- Download the application-specific template through the browser. Save a valid bilingual, 65,536-byte UTF-8 import containing a 240-character Turkish label. Reopen the saved editor between invalid uploads. In order, a 65,537-byte file returned 413, a duplicate field 400, a production scope 422, an unsupported field 422, an invalid component key 422 and malformed JSON 400. All twelve rejections kept the prior candidate and version unchanged, with zero review tasks.

### A02 · S3 · Equivalent browser previews differ in the signed candidate

The [F04-02 acceptance example](../../roadmap/phase04-customer-and-support-operations.md#f04-02--enable-self-registration-and-admin-assisted-onboarding) expects digest parity. Both languages showed the same review text for the wizard and JSON but produced different digest values. This prevents proving identical revision identity by these two routes. No data loss, incorrect grant or duplicate order was observed.

1. Use a fresh Team draft, enable exactly EN and TR, and enter one manual service with English label API and a Turkish label of 240 repeated letters. Download the assigned template, match its product name and both titles to the entered public title and give the component the same labels. Leave the component key, mapping and scope unchanged.
2. Preview the wizard without saving. Choose Edit and import the equivalent template, padded with trailing spaces to 65,536 UTF-8 bytes. Compare the review text and the form's candidate and digest fields in memory.
3. First run with the unmodified metadata also differed. In the controlled rerun with matching metadata the only different top-level field was the optional audience. The [current wizard](../../../src/release/admissions/proposal.ts) emits explicit EN/TR and an empty names map. [Import](../../../src/release/admissions/routes.ts) omits that field and defaults to EN/TR. The [existing test](../../../tests/release-admissions.test.ts) exercises the earlier wizard format without the current browser row count. [Legacy digest retention](../../reference/onboarding-manifest.md#customer-import-contract) is intentional.
4. Product and admissions engineering should reconcile the parity criterion with backward compatibility. Retest equivalent newly created previews for every plan and locale with actual browser fields. Preserve already witnessed revisions and verify that a genuinely different language set changes the result.

## I04, I05 and C03 · Account and display

At 11:20 UTC, the `account.ts` browser run observed the following.

- EN 1360 px with scripts and TR 320 px without scripts. A new Team applicant created and replaced the recovery code. Add-passkey controls were visible 299,999 ms after verification and absent at 300,000 ms. A fresh authenticator verification made them available again. In English a Chromium virtual authenticator registered a passkey, removal was hidden after five minutes, passkey verification restored the control, and confirmed removal deleted the test registration. In Turkish the no-script fallback explained the limitation and disabled continuation.
- In both sessions the applicant terminated all sessions, verified that the store contained none, then recovered through the isolated email sink and the latest recovery code. The new authenticator setup worked and the account was reachable. After 15 idle minutes the account returned 401. No physical authenticator, managed issuer or real device was involved.
- EN 320 px without scripts and TR 1360 px with scripts. In each two-page owner fixture select the first page, set the other portal language, and cycle through UTC, Istanbul, London, Tokyo and New York. For all ten saves the selected page survived, portfolio list and detail and billing used the saved zone, and explicit links overrode the language and zone. After logout a separate signed-in account in the same browser retained the display defaults, had no page selector, and received 404 at the previous owner's settings URL. Reset restored the browser locale and Istanbul default. The account transition in this display test used synthetic fixture sessions.

## C05–C08 and M01 · Page operations

At 11:21 UTC, `workspace.ts` exercised three additional owner sessions with signed-in fixtures, the [monitoring seed](../../../tests/support/monitors.ts), isolated local snapshots and [reader](../../../tests/support/reader.ts). Scale ran in EN 320 px with scripts, Team in TR 1360 px without scripts and Launch in TR 360 px with scripts.

1. From page settings, open Monitoring and enter a health URL outside that product domain. Each attempt returned 422 with no stored request. Correct it to a same-domain HTTPS target. The service remained manual, with one private request. Edit it to a traffic series in region B, check the overview count of one and withdraw it. All three stores ended with zero outstanding requests. These steps did not exercise a real probe.
2. Open branding, use a synthetic PNG and alternative text, change the palette, assign a group and reverse two service positions. Choose Comic and Desktop on every plan, then Xray and Layers on Scale. Check that preview keeps the prior revision active. Inspect the embedded 320 and 1360 px previews for the selected locale, frame width and descriptive logo. Confirm, project locally and re-read service order, chosen design and PNG. Across eight applications and sixteen preview frames the page-specific Scale theme stayed local, Team changes propagated to its sibling, and the unrelated customer's projection remained unchanged. A 1,048,577-byte replacement returned 413 with no change in each run. Undo and confirm restored the previous design on all three plans.
3. In Languages enable DE, FR and ES alongside EN/TR. Choose Spanish as primary. Save with missing service names and verify publication is absent and the previous primary remains active. Reuse approved labels, save again, review all five previews and confirm. In all three runs the primary became ES while the portal language stayed unchanged. All fifteen in-process localized reader requests returned 200 and the requested HTML language. These runs cover missing service names. Scheduled-copy, feed and subscriber consistency are separate checks.

## A02 and A03 · Repeat across all offers

At 11:22 UTC, `parity.ts` repeated the controlled comparison with independent drafts on Launch, Team and Scale in EN 320 px with scripts and TR 360 px without scripts. All six pairs had equal visible text and only the optional audience field differed. All six digests differed. Each exact-size upload succeeded and all 36 invalid uploads returned the expected errors with no change to saved version or content and no queued review task. These six replace the narrower two-run comparison for counting coverage.

## C14 and C15 · Migration, review and exit

At 11:23 UTC, `exit.ts` ran EN 320 px with scripts and TR 1360 px without scripts. The setup functions were adapted from [migration](../../../tests/release-migration.test.ts) and [portfolio](../../../tests/release-portfolio.test.ts) fixtures. Each exercise used its own store. Actor sessions were prepared by the fixtures. User actions below ran in separate Chromium contexts, with synthetic publication and database checks outside the browser.

- **Team migration** used a publisher, a second publisher with privacy duty, the owner and an unrelated customer. Select the authorized page. Stage two historical multilingual notices by file picker in EN and pasted JSON in TR. The author had no approval action, the public snapshot stayed empty and the unrelated customer received 403. Open the review in two tabs and approve from both. Each run persisted exactly two publication events and two reports. Correct the first item using the authenticated local `/manage` fixture command, then reverse unchanged reports in the browser. Only the corrected report remained. Daily measurement arrays stayed unchanged, with no notification event marked for delivery and no delivery intent.
- **Export** used the owner to request a file. The download control was absent until a separate privacy reviewer approved. The single downloaded JSON contained the intended host and corrected item, excluding the reversed item. The download control disappeared after refresh. The temporary file was deleted. Submitting a source with no consent evidence recorded missing evidence in both sessions.
- **Launch closure** used a separate owner, unrelated account and assigned workforce reviewer. Follow Portfolio to closure. The unrelated account received 403. A mismatched confirmation name saved no exit request. Correct confirmation showed pending review while the projection remained present. Save a local checkpoint, have the independent reviewer use the pending queue and confirm. In both runs the receipt appeared on the retained queue, the public artifact disappeared, and the previous owner session returned 401 on page access. Reopen the prior checkpoint in quarantine and reconcile with the independent ledger. Each retained exactly one exit receipt and one consumed trial with no restored projection. Continued opt-out and unaffected-neighbor recovery require their own tests.

## C12 and C13 · Management controls and isolated reader comparison

At 11:24 UTC, `private.ts` exercised EN 320 px with scripts and TR 1360 px without scripts using the [Scale fixture](../../../tests/release-restricted.test.ts) with an ephemeral test certificate and synthetic verification. In Chromium an owner submitted restricted metadata and content. An independent staff reviewer approved the binding. The owner granted a viewer. An unrelated owner had no revoke control for that grant. The staff reviewer authorized two separate export requests. The owner revoked the viewer, granted that subject again and added a custodian. After an in-process withdrawal the granting control disappeared.

The reader part of this exercise used the fixture's request helper with an explicit same-origin header and synthetic signed sign-in. In each run the viewer read the report and attachment, an unsigned request returned 403, and a one-use export returned 200 then 403. After revocation the report, attachment and second authorized export each returned 403 with no-store and no report text. The new viewer's sign-out and custodian's withdrawal returned 303 with generic 200 landing pages.

**The native browser controls remain failed.** These in-process reader checks only establish behavior with a supplied origin. See [the independent native browser runs](reader.md) for the observed form failures and required retests.

## C09–C11 · Team directory, seat contention and custody changes

At 11:26 UTC, `team.ts` exercised EN 320 px with scripts and TR 1360 px without scripts using the [Launch team fixture](../../../tests/release-team.test.ts), with seven independent actor contexts per run.

1. Start with the owner and a second administrator covering all four publication duties. Verify two directory entries. In English search once with no matches and once for a single account. An unrelated platform owner received 403.
2. Open Invite in two tabs, enter different account codes and select Viewer. Submit both against the last seat. Each run returned one 303 and one 409, leaving two used seats and one reservation. The second administrator approved the surviving request. Its recipient still received 403 on the directory before acceptance. Open the invitation in two tabs, accept in one and repeat from the old tab. The first returned 303, the second 403, with three seats used and no reservations.
3. As the owner filter by Viewer, open the one matching member and request removal. The second administrator approved. In each run the former viewer received 401, access was absent and two seats remained occupied.
4. From Recovery and ownership the owner proposed a new custodian to replace the second administrator in that duty. A single workforce approval did not expose acceptance. A second reviewer approved and the recipient accepted. Both runs ended with custody reassigned, the previous custodian retaining primary publishing, complete publication duties and one unchanged occupied seat on the unrelated platform. The team consistency check passed.

In a second pair of runs, `restart.ts` checked that the only primary publisher, also the second administrator and one of two custodians, had no removal control for those three essential duties. Let the first pair of approvals reach 15 minutes without acceptance. With fresh fixture sessions, the recipient could decline but could no longer accept. The owner restarted review. One new vote was insufficient, a second new vote enabled acceptance and the final role and seat checks passed in both languages.

## Scope of this supplement

The management checks above use Chromium and scoped synthetic fixtures. These runs did not exercise actual delivery, payment, managed identity, live probes or production opening. Workforce handoffs, subscriber delivery, native reader forms and the broader regression suite have [separate records](execution.md). The remaining management findings in this file are A02 and C04. The C12 and C13 failures are reported separately by the reader reviewer and still apply.

## E01 · Pass for the release progress workflow

At 11:32 UTC, `editorial.ts` ran two Launch fixtures in Chromium. The English pilot owner used 320 px with scripts. The Turkish operations publisher used 1360 px without scripts. Each had a synthetic session, local subscriber journal and [independent reader](../../../tests/support/reader.ts) over temporary files.

- The [simple form](../../../src/release/workspaces.ts) on `/page` presented an unchecked notification box and direct Publish. It has no draft preview or cancel step. One announcement stayed absent until projection, then appeared with one receipt.
- On `/updates`, open a one-service incident in EN/TR and explicitly choose Page only for the opening. Prepare ordinary progress with unchanged scope and leave [stage defaults](../../reference/states.md#planned-maintenance) untouched. Save and preview r2, verify Page only, cancel with a reason and project again. Only r1 remained visible. Save fresh wording as r3, preview Page only, confirm both translations and publish once. The management view waited for public confirmation and the reader still had r1. Advance one second and project. Management showed visibility, both localized home and history pages contained r3 and excluded r2. Refresh and project again.
- Each run ended with two editorial readbacks for r1 and r3, r2 cancelled, one current incident in the status API, zero notification flags and zero delivery intents. An initial assertion also counted the announcement in that API. The [API excludes announcements](../../../src/release/reader-data/api.ts) and the corrected check passed in both fixtures. This pass covers default-off progress. Openings have a different default. No real mail or hosted edge was exercised.

## C15 and F04-08 · Combined closure and withdrawal recovery passed

At 11:37 UTC, `combined.ts` closed the earlier gap between the browser closure test and subscriber recovery. Two independent runs joined the [portfolio](../../../tests/release-portfolio.test.ts) and [subscriber](../../../tests/release-subscriptions.test.ts) fixtures. The first run closed normally. In the second, an injected purge interruption returned 503 after the independent retirement record had committed. The writer paused and a retry completed closure. An earlier setup used only English, which correctly withheld the [bilingual status API](../../../src/release/reader-data/api.ts). Both counted runs enabled EN and TR before enrollment.

1. Start two Launch platforms with distinct owners, domains, synthetic subscribers and incident text. Confirm both subscriptions through the in-memory sink. Queue one notification for the first platform. Checkpoint the writer **before requesting closure**, retaining both active destinations, a pending delivery and a separate copy of the original public root.
2. The owner requested retirement and the assigned reviewer confirmed. The first platform lost its projection, destination and owner session. The queued notification was withheld. Correlate a synthetic complaint with its earlier confirmation via the local feedback function. Use the saved one-click URL from before closure against [the independent removal service](../../../src/release/subscribers/routes.ts) with only the journal attached. Two POSTs returned 204 and produced one revocation while the writer still had zero removal receipts.
3. Restore the older writer checkpoint and the stale public root in quarantine. Reopen the current [retirement ledger](../../../src/release/operations/continuity.ts) and [subscriber journal](../../../src/release/subscribers/journal.ts). Reconcile twice, process pending work and retry one-click a third time. Each run retained one exit receipt, both consumed trials, one suppression, one scoped removal and one withheld delivery. The stale public root was removed again. The sink ended with only the two confirmation messages.
4. Immediately after closure and after recovery, the closed host returned 503 for home, history and current JSON without its incident text. The old status and enrollment aliases returned 404 and the previous preferences session returned 410. All three reader checks on the neighbor returned 200 with its incident text. Its projection remained byte-identical, the alias redirected, and enrollment, preferences and destination stayed active. Recovered management sessions returned 401 for the former owner and 200 for the neighbor.

These are local HTTP handler, reader, file and database observations with isolated test data. No external callback, real delivery, DNS change, installed restore or production failover was attempted.
