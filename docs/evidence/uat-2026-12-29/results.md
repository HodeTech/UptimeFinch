# Local outcome register · 29 December 2026

[Decision and findings](report.md) · [Planned actions and acceptance criteria](cases.md) · [Phase and external decisions](gates.md) · [Execution diary](log.md)

**Baseline only · `5db667a`.** The original 90 passes do not establish acceptance on `cef4cd4` or later revisions. Only the [seven failed scenarios](remediation.md) were retested as a group. Re-run the full campaign on the selected candidate, including adjacent W01–09, A01, A03, A08, C09, C11, D12, D14–15 and I07. The browser completion assessment is partial for I06, I08, A11 and A12. Their original pass counts refer only to the controls actually exercised.

Each row counts once, including a failed row where other controls passed. Read the [plan](plan.md#acceptance-rules) for statuses. The outcome is for the local product behavior. External authorities and human acceptance have their own registers. A supporting test number is the ordinal in [the automated check index](checks.md). Reference simulations, release handlers and native browser evidence have different reach. The linked notes specify which path ran. Profiles, languages and scripts were sampled as described there. No claim of full combinatorial or human coverage follows.

| Area | Total | Pass | Fail | Partial | Blocked | Not run |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Website and acquisition | 10 | 9 | 1 | 0 | 0 | 0 |
| Enrollment and account | 8 | 8 | 0 | 0 | 0 | 0 |
| Application and checkout | 12 | 11 | 1 | 0 | 0 | 0 |
| Customer management | 15 | 11 | 4 | 0 | 0 | 0 |
| Publication and maintenance | 6 | 6 | 0 | 0 | 0 | 0 |
| Monitoring and measurement | 8 | 8 | 0 | 0 | 0 | 0 |
| Workforce, support and finance | 15 | 14 | 1 | 0 | 0 | 0 |
| Public status and subscriptions | 14 | 14 | 0 | 0 | 0 | 0 |
| Resilience and release | 9 | 9 | 0 | 0 | 0 | 0 |
| **All local scenarios** | 97 | 90 | 7 | 0 | 0 | 0 |

## Website and acquisition

| Case | Local outcome | Observation | Evidence |
| --- | --- | --- | --- |
| W01 | Pass | All five profiles linked localized home and product content. Static resources loaded locally. | [website](website.md) |
| W02 | Pass | All three setup pairs resolved. Sixteen demo selections and four local mail dialogs behaved as expected. | [website](website.md) |
| W03 | Pass | Catalog amounts and capacity columns matched pricing in EN/TR. | [website](website.md) |
| W04 | Pass | 424 Chromium and 106 WebKit finder comparisons matched the capacity and fragment oracle. | [website](website.md) |
| W05 | Pass | All eight hold masks passed the release checks. Six live-form local paths preserved the intended offer. | [website](website.md) · [customer](customer.md) |
| W06 | Pass | Filtering, clearing, native disclosures and a hidden deep-linked answer worked. | [website](website.md) |
| W07 | Pass | Short text blocked. Two corrected Team requests returned 201. Three inbox duties verified. Tests 372–374. | [website](website.md) · [workforce](workforce.md) |
| W08 | Pass | Ten native ZIP downloads matched their builds. Local links and kit integrity passed. | [website](website.md) |
| W09 | Pass | All 228 held responses matched profile, language, form, retry and cookie assertions. | [website](website.md) |
| W10 | **Fail** | UAT-06. Four demo views overflowed at 320 px and 200% text. Repeated in two engines. Packaged controls fit. | [website](website.md) |

## Enrollment and account

| Case | Local outcome | Observation | Evidence |
| --- | --- | --- | --- |
| I01 | Pass | Six browser registrations and return visits preserved the draft, locale and plan. Unknown plan stopped. | [customer](customer.md) |
| I02 | Pass | New proof superseded the first. Old and expired challenges returned 401. Tests 227–229. | [customer](customer.md) |
| I03 | Pass | QR displayed and manual authenticator entry completed. One account per journey. Physical scan unverified. | [customer](customer.md) |
| I04 | Pass | Replaced backup proof and re-enrollment worked after ending sessions. Tests 111 and 229–236. | [customer](customer.md) |
| I05 | Pass | Virtual passkey worked. Five-minute freshness and idle cutoff confirmed in browser. Test 228 covers absolute expiry. | [customer](customer.md) |
| I06 | Pass | **Partial browser evidence.** Signed offline identity and two-custodian recovery fixtures passed. Tests 193, 224–225 and 230–233. No hosted issuer. | [checks](checks.md) |
| I07 | Pass | Local issuer and metadata controls passed. Private sign-in succeeded. Post-login failures tracked under C12–13. | [customer](customer.md) · [reader](reader.md) · [checks](checks.md) |
| I08 | Pass | **Partial browser evidence.** Both pilot sessions expired at 30 minutes. Device and invitation checks passed, including 227 and 375–377. | [website](website.md) · [execution](execution.md) |

## Application and checkout

| Case | Local outcome | Observation | Evidence |
| --- | --- | --- | --- |
| A01 | Pass | Fresh and saved applications accepted manual, HTTPS and traffic setups without publishing. | [customer](customer.md) |
| A02 | **Fail** | UAT-02. Six equivalent previews displayed the same content but produced different digests. Test 242 used an earlier form. | [customer](customer.md) |
| A03 | Pass | Six maximum-size files accepted. All 36 negative imports preserved content, version and empty queue. Tests 109, 242–245. | [customer](customer.md) |
| A04 | Pass | Coupon add, remove and reapply reset consent. Stale/expired holds covered in tests 664–676. | [customer](customer.md) |
| A05 | Pass | Unpaid orders withdrew after reload. Seven-day controls and staff closure in 678–680. | [customer](customer.md) · [checks](checks.md) |
| A06 | Pass | Zero first month bypassed finance. Existing platforms required separate sponsor records. | [customer](customer.md) · [workforce](workforce.md) |
| A07 | Pass | One cent short returned 422. Exact approval released one review. Scope and retry in tests 664–680. | [workforce](workforce.md) |
| A08 | Pass | Two rounds of edits and repeat submissions left one current task, obsolete forms returned 409. Final decline left no workspace in both languages. | [workforce](workforce.md) · [checks](checks.md) |
| A09 | Pass | Proof, separate votes and interrupted placement passed. Tests 247–256. DNS was simulated. | [workforce](workforce.md) · [checks](checks.md) |
| A10 | Pass | One private workspace, no public claim. Placement and renewal controls passed in 248–255 and 859. | [workforce](workforce.md) · [checks](checks.md) |
| A11 | Pass | **Partial browser evidence.** Reassignment, lineage, shared hosting, replay and restoration passed in 110, 251, 257 and 856. | [checks](checks.md) |
| A12 | Pass | **Partial browser evidence.** Pilot setup, return, two reviews and invalid proof in 919–924, 940, 949. Pilot uses return for changes, with no terminal decline action. | [execution](execution.md) · [checks](checks.md) |

## Customer management

| Case | Local outcome | Observation | Evidence |
| --- | --- | --- | --- |
| C01 | Pass | New application and existing page were reachable together. Tests 390–391. | [customer](customer.md) |
| C02 | Pass | Two page selections and linked tools matched scope. Unrelated account could not reuse the page URL. | [customer](customer.md) |
| C03 | Pass | All ten zone saves, browser sharing, explicit overrides and reset worked. A separate quote submission issue is at D13. | [customer](customer.md) |
| C04 | **Fail** | UAT-03. Pilot help application action returned 404 in both languages. Operations destinations worked. | [customer](customer.md) |
| C05 | Pass | Workspace tools and ordering worked. Recreated service did not inherit the earlier key or subscriber. | [customer](customer.md) · [reader](reader.md) |
| C06 | Pass | PNG preview, alt text, rejection above 1 MiB and undo passed. Test 305 covers old asset removal. | [customer](customer.md) · [checks](checks.md) |
| C07 | Pass | Eight applications and 16 previews passed. Four designs across five locales. Older reader requires upgrade first. | [customer](customer.md) · [reader](reader.md) · [website](website.md) |
| C08 | Pass | Missing scheduled ES copy blocked. Applying a stale preview returned 409. After approval ES, TR and DE matched across reader, feed links and signup. | [customer](customer.md) · [reader](reader.md) · [checks](checks.md) |
| C09 | Pass | Directory, membership scope and invitation views passed. Tests 862–867. | [customer](customer.md) · [checks](checks.md) |
| C10 | **Fail** | UAT-04. Seat race and revocation passed. Eligible mail job contradicted the assurance of silence. | [customer](customer.md) · [workforce](workforce.md) |
| C11 | Pass | Two-person custody and remaining coverage held. Tests 850–859 include transfers and expiry. | [customer](customer.md) · [checks](checks.md) |
| C12 | **Fail** | UAT-01. Approval, sign-in and ordinary attachment succeeded. Four native browser sessions returned 403 for the approved export. | [reader](reader.md) · [customer](customer.md) · [workforce](workforce.md) |
| C13 | **Fail** | UAT-01. Logout and emergency withdrawal returned 403. Both left prior access active. Owner revocation worked. | [reader](reader.md) · [customer](customer.md) · [workforce](workforce.md) |
| C14 | Pass | Two import routes, duplicate approval, selective reversal, single file and missing consent exercised. Tests 617–632. | [customer](customer.md) |
| C15 | Pass | Two combined pre-closure restores preserved the exit, withdrawal, suppression and neighbor, including interrupted purge. | [customer](customer.md) · [workforce](workforce.md) · [reader](reader.md) |

## Publication and maintenance

| Case | Local outcome | Observation | Evidence |
| --- | --- | --- | --- |
| E01 | Pass | Progress preview defaulted to page only. Cancel stayed private, replacement published once. New incident openings default on. Simple form publishes directly. | [customer](customer.md) · [checks](checks.md) |
| E02 | Pass | Two-service browser handoff passed. Autosave, return and collision kept both copies in 409 and 891. | [website](website.md) · [checks](checks.md) |
| E03 | Pass | Template application, replacement and stale approval checks passed in 402, 408 and 868–870. | [checks](checks.md) |
| E04 | Pass | One Team incident reached all five locales. Launch, Scale and v1 paths in 400–409 and 892–896. | [website](website.md) · [checks](checks.md) |
| E05 | Pass | Corrected then withdrawn copy vanished from direct and feed views. Lifecycle controls in 392, 405 and 871–890. | [reader](reader.md) · [checks](checks.md) |
| E06 | Pass | Two repeated-hour windows lasted 120 and 60 minutes. Missing hour and invalid offset returned 422. Lifecycle in 607–616. | [website](website.md) · [reader](reader.md) · [checks](checks.md) |

## Monitoring and measurement

| Case | Local outcome | Observation | Evidence |
| --- | --- | --- | --- |
| M01 | Pass | Three of three Launch targets, replacement at the effective minute, stale diagnostic refusal and concurrent attempts passed. | [customer](customer.md) · [reader](reader.md) · [workforce](workforce.md) · [checks](checks.md) |
| M02 | Pass | Returned source was corrected, diagnosed and approved. Worker stayed idle until effective time. Tests 755–779. | [workforce](workforce.md) · [checks](checks.md) |
| M03 | Pass | Regional receipt replay, grant change and incomplete input passed. Tests 457–459, 580–589 and 633–652. | [checks](checks.md) · [execution](execution.md) |
| M04 | Pass | Threshold, empty, insufficient and mixed outcome tests passed. See 125–160 and 454. | [checks](checks.md) |
| M05 | Pass | Gap held recovery. Third clean minute enabled review. Revisions and dependent impact checked in 128–177. | [workforce](workforce.md) · [checks](checks.md) · [execution](execution.md) |
| M06 | Pass | 43,200 minutes matched in both orders. Outages 10/50/45/10, revised gap 50. Bounds straddle 99.9%. | [execution](execution.md) |
| M07 | Pass | Linked impact and coverage cases closed separately. Recurrence and two-person dismissal sent no visitor notice. Tests 316–336. | [workforce](workforce.md) · [execution](execution.md) · [checks](checks.md) |
| M08 | Pass | Two votes enabled and two withdrew disclosure. Scope and read-time expiry passed in 455. | [workforce](workforce.md) · [checks](checks.md) |

## Workforce, support and finance

| Case | Local outcome | Observation | Evidence |
| --- | --- | --- | --- |
| D01 | Pass | All 52 duty, profile and locale contexts exercised. Navigation and anchored help checked. | [workforce](workforce.md) |
| D02 | Pass | Suspension ended access. Two custodians restored the account without reviving its old session. | [workforce](workforce.md) |
| D03 | Pass | Three inquiry histories matched the operator sequence. A closed inquiry could not be linked. Tests 372–374 and 833. | [workforce](workforce.md) · [checks](checks.md) |
| D04 | Pass | Scoped transfer and review queues separated. One placement followed exact settlement. Tests 664–680 and 847. | [workforce](workforce.md) · [checks](checks.md) |
| D05 | Pass | Scope, votes, owner revocation and closure receipt passed. Viewer actions are evaluated in C12–13. | [workforce](workforce.md) · [customer](customer.md) |
| D06 | Pass | Synthetic missing series, delay, paused writes and two ambiguous jobs were distinguishable. | [workforce](workforce.md) · [checks](checks.md) |
| D07 | Pass | 27 tied platforms paginated 25 + 2 in domain order. Unassigned detail returned 403. Tests 701–703. | [workforce](workforce.md) · [checks](checks.md) |
| D08 | Pass | 360 → 336 → 360 hours. One second over cap rejected. Expiry and notices checked in 683–687. | [workforce](workforce.md) · [checks](checks.md) |
| D09 | Pass | Verified inquiry linked after reopening. Previous assignee lost access. Temporary assistance covered by 833–844. | [workforce](workforce.md) · [checks](checks.md) |
| D10 | Pass | Reopen, resolve and close preserved eight public transcript entries. No private note in customer outputs. Tests 835–848. | [workforce](workforce.md) · [checks](checks.md) |
| D11 | Pass | Revoked offer failed. Three service days applied once without extending trial. Tests 337–343 and 664–676. | [workforce](workforce.md) · [customer](customer.md) · [checks](checks.md) |
| D12 | Pass | Two Scale benefits of 365 and 90 days stayed separate. Neither scheduled a charge. Tests 338–362. | [workforce](workforce.md) · [checks](checks.md) |
| D13 | **Fail** | UAT-05. Team totals 5,900 and 4,425 were correct. Both acknowledgments lost Tokyo. Four statement downloads respected scope. | [workforce](workforce.md) |
| D14 | Pass | Customer support, incident and withdrawal survived simulated hold. Reference settlement before readback and post-cancel replay kept one period. | [workforce](workforce.md) · [execution](execution.md) · [checks](checks.md) |
| D15 | Pass | Both settlements differed by 100. Four movements replayed after restore, zero new entries. Correction applied once. | [workforce](workforce.md) · [execution](execution.md) · [checks](checks.md) |

## Public status and subscriptions

| Case | Local outcome | Observation | Evidence |
| --- | --- | --- | --- |
| V01 | Pass | Independent page survived writer loss. Wrong host returned 404. Cold and cached reads in 194, 277 and 281. | [reader](reader.md) · [execution](execution.md) · [checks](checks.md) |
| V02 | Pass | All 40 design, language and width combinations reached five views. Phone showed 30 cells and desktop 90. | [reader](reader.md) |
| V03 | Pass | Degraded measurement became unknown while the manual incident stayed readable. Tests 704–709. | [reader](reader.md) · [checks](checks.md) |
| V04 | Pass | History showed 20 + 5 in five languages. Reversed range returned 400. All 19 zones accepted. | [reader](reader.md) |
| V05 | Pass | 95 measured and 100 editorial days in 706. Two parts in five languages stayed removed after restore and reprojection. | [checks](checks.md) · [execution](execution.md) · [reader](reader.md) |
| V06 | Pass | EN/TR status returned 200, three other locales 404. Expiry superseded the old validator, then binding expiry produced 503. | [reader](reader.md) · [checks](checks.md) |
| V07 | Pass | Resuming the same checkpoint after removal returned no old text. Rebinding and polling covered in 707–708. | [reader](reader.md) · [website](website.md) · [checks](checks.md) |
| V08 | Pass | Five localized requests preserved invalid form input. No activation on request or link preview. | [reader](reader.md) |
| V09 | Pass | Each confirmation activated once and replay returned 410. Expiry and last place in 780–832. | [reader](reader.md) · [checks](checks.md) |
| V10 | Pass | Narrowing immediate. Widening required new proof. Earlier incident excluded. Rejoin survived stale removal. | [reader](reader.md) · [checks](checks.md) |
| V11 | Pass | Five writer-offline removals plus two one-click removals reconciled. Suppression survived packaged recovery. | [reader](reader.md) · [execution](execution.md) |
| V12 | Pass | One intent after readback, zero more on replay. Ambiguous transport results held in worker fixtures. | [reader](reader.md) · [website](website.md) · [checks](checks.md) |
| V13 | Pass | Simulated quota, feedback, delayed receipt, cancellation and reconciliation passed. See subscriber tests 780–832. | [reader](reader.md) · [checks](checks.md) |
| V14 | Pass | 26 direct previews, 25 subscriber samples and paired 30/30 checks. Separate invitation copy finding at C10. | [execution](execution.md) · [reader](reader.md) |

## Resilience and release

| Case | Local outcome | Observation | Evidence |
| --- | --- | --- | --- |
| O01 | Pass | Each organization arrangement produced 22 stored, 22 duplicate receipts and zero sends. | [execution](execution.md) |
| O02 | Pass | Local H1–H7 simulator passed. Joint product evidence and actual BYOK independence remain open. | [execution](execution.md) · [checks](checks.md) |
| O03 | Pass | Four synthetic education and retirement tests passed. Actual cohort approval remains open. | [execution](execution.md) · [checks](checks.md) |
| O04 | Pass | Primary restored twice to fresh readers. Earlier bulletin return refused after correction. Current return, withdrawal and expiry passed. | [reader](reader.md) · [execution](execution.md) · [checks](checks.md) |
| O05 | Pass | Local restore, upgrade and interrupted journal drills passed with effects held. Tests 694–700. | [execution](execution.md) · [checks](checks.md) · [workforce](workforce.md) |
| O06 | Pass | Pilot passed on repeat. Shared stayed closed. Prior reader refused three new designs as documented. | [execution](execution.md) · [website](website.md) |
| O07 | Pass | Five compressed minutes × 22 readings. Archive, 50/150/300 outcomes and three storage paths passed. Hosted throughput unverified. | [execution](execution.md) |
| O08 | Pass | Gate tests and empty evidence run blocked activation, sales and delivery. Offer decisions remain separate. | [execution](execution.md) · [checks](checks.md) |
| O09 | Pass | All 19 external decisions mapped. Empty input left all 95 evidence items outstanding and three extensions separate. | [execution](execution.md) · [gates](gates.md) |
