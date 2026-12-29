# UAT corrective actions and retest · 29 December 2026 UTC

**Local result — six corrections verified. Release recommendation — hold.** The [corrective action plan](remediation-plan.md) covered the seven failed rows from the [first run](report.md). All seven passed their targeted retests. The earlier 90 passes remain evidence for the original build. We did not repeat the entire 97-case manual and synthetic campaign. No independent release sign-off has been recorded.

| Finding | Original cases | Local retest | Decision owner | Guard before any opening |
| --- | --- | --- | --- | --- |
| UAT-01 · S2 | C12, C13 | Pass · 24 native form actions across eight sessions with fresh fixtures | Identity and Release | Keep restricted availability held pending independent approval of the intended build |
| UAT-02 · S3 | A02 | Pass · six equivalent previews, 36 rejected imports, both reader generations | Admissions | Retain historical application bytes and existing approval scope |
| UAT-03 · S3 | C04 | Pass · four guide crawls and eight keyboard journeys | Management | Keep held profiles closed |
| UAT-04 · S3 | C10 | Pass · both languages, channel off, draining and enabled | Team and Messaging | Keep real dispatch and provider qualification paused |
| UAT-05 · S3 | D13 | Pass · two price paths, 12 deadline cases including reload | Commerce | No collection or renewal approval |
| UAT-06 · S3 | W10 | Pass · 144 layout checks and 144 visible label checks | Website and Accessibility | Obtain participant review on the intended release |

## Correction and evidence by finding

<a id="uat-01"></a>

### UAT-01 · Restricted reader · F04-05 and R15

The [reader](../../../src/release/restricted/reader.ts) used a global no-referrer policy. Native form posts from the signed-in page lost the origin required by the receiver. Apply the same-origin referrer policy on the authenticated page containing the forms only. The browser may send the referring page inside this origin. The original policy remains on the terminal document. The existing exact-origin check, anti-forgery token, authentication, grant, freshness, cache and one-time rules remain in place.

- Repeated [RR-01](reader.md) using local HTTPS, the synthetic signed identity flow and ordinary browser submissions. Chromium 159 and WebKit 27.2 each ran EN and TR with scripts on and off. No injected origin or outside traffic. All eight runs passed 30 checks each.
- In each run an approved export returned 200 with the expected data, consumed its authorization and disappeared after reload. Sign-out and emergency withdrawal each returned 303 and led to the appropriate translated 200 page. The affected page and attachment then returned 403. Withdrawal covered the viewer and custodian. A separate organization remained readable.
- The [request-level tests](../../../tests/release-restricted.test.ts) rejected an invalid origin and missing proof without ending valid access, denied repeat export, checked owner revocation, replacement grants and stale restore. The [permanent browser tests](../../../scripts/check-customer.ts) reuse a [synthetic signed fixture](../../../tests/support/restricted.ts) and exercise the native browser forms. Their intercepted redirects check location. The separate HTTPS matrix followed the actual redirects.

<a id="uat-02"></a>

### UAT-02 · Equivalent applications · F04-02 and J03

The modern bilingual wizard included an explicit default audience. An equivalent v1 upload omitted it. The [preview route](../../../src/release/admissions/routes.ts) now fills the default only on new previews before the review digest is computed. The [manifest reference](../../reference/onboarding-manifest.md) explains the boundary. The [admissions tests](../../../tests/release-admissions.test.ts) retain the earlier wizard, exercise the current form and save an older reviewed candidate unchanged.

- Launch, Team and Scale in EN and TR matched visible content, serialized candidate and digest within each pair using a 240-character label and a 65,536-byte upload. A different visitor language selection remained distinct.
- Per pair the browser submitted an oversized document, a duplicate key, the wrong stage, an extra field, an invalid service key and incomplete JSON. The responses were 413, 400, 422, 422, 422 and 400. All 36 retained the prior draft and version with zero queued reviews.
- The paired comparison below used two actual source revisions in local stores. Each producer saved its own preview twice with the same operation and submitted it once. The two readers rechecked the same store after both steps. Results cover compatibility of the private preview representation.

| Input or condition | Original development reader or handler | Corrected reader or handler |
| --- | --- | --- |
| Original saved and submitted preview without audience | Exact bytes and digest, EN/TR | Exact bytes and digest, EN/TR |
| Corrected saved and submitted preview with default audience | Exact bytes and digest, EN/TR | Exact bytes and digest, EN/TR |
| Missing components, duplicate owner key, unsupported production stage | 422, 400, 422 with saved record intact | 422, 400, 422 with saved record intact |
| Stale editor or expired or withdrawn reviewer | Superseded edits and final activation denied | Same denials |
| Revoked private access, spent export after restore, replacement grant | No restored authority, fresh proof required | Same behavior |

The last two rows were separate controls. All five named tests passed on each revision. The producer is private Admissions preview. Consumers are the saved draft, review and submission handlers. No v1 schema, new field, public reader, map, measurement, actor scope, unit, retention, fee or duplicate-operation rule changed. The optional representation already existed. Preserve all historical records. No migration, bulk rewrite or reader upgrade is required for this change. Keep the [existing contract](../../reference/contracts.md) and [integration agreement](../../integrations/relavium.md). The two synthetic onboarding maps were `review-map-one` and `classroom-fixture-one`. No sibling producer was cut over.

<a id="uat-03"></a>

### UAT-03 · Management guide · F04-02

The [guide](../../../src/release/help.ts) previously used an unconditional application fallback when support cases were unavailable. It now uses only destinations the guide offers for that profile. Pilot users retain contact guidance. Operations users can open applications and their available support tools. See the [guide regression](../../../tests/release-experience.test.ts).

EN and TR pilot crawls each covered 12 chapters and 42 distinct local paths. Operations covered 14 chapters and 47 paths per language. Search, no results, clear, settings and in-scope links had no failed destinations, language mismatch or width overflow. Eight additional keyboard journeys covered each profile and language with scripts enabled at 1360 px and disabled at 320 px. Enter opened the topic, Back returned to the guide, the pilot omitted the unavailable action, and the operations destination returned 200. The held shared profile stayed closed.

<a id="uat-04"></a>

### UAT-04 · Team invitation · F04-04

The form promised no email regardless of configuration. The [editor](../../../src/release/team/editor.ts) now uses the [same channel condition](../../../src/release/hodeconnect/operations.ts) as the queue via the [team view](../../../src/release/team/views.ts). Both languages describe a possible message after approval only when sending is enabled. Otherwise no new invitation email is scheduled. Acceptance always takes place in the portal. Updated the [Turkish guide](../../guides/customer-workspace-tr.md).

The three browser fixtures saw zero eligible invitations after one decision. Two enabled fixtures each saw exactly one eligible invitation after the second decision. The disabled fixture saw none. [Team regressions](../../../tests/release-team.test.ts) cover disabled, draining and enabled wording, suppression on early acceptance, grants, seats and revocation. Separate REST v2 tests used a synthetic sink. Eligibility does not prove delivery to a real mailbox.

<a id="uat-05"></a>

### UAT-05 · Estimate and acknowledgment · F05-04

The [quote forms](../../../src/release/commerce/quotes.ts) previously posted to a bare billing path. Issue and acknowledgment now use the existing zone-preserving helper. The [commerce tests](../../../tests/release-commerce.test.ts) check the Turkish Scale forms, a 422 validation return, explicit Tokyo redirects and repeat confirmation.

The delegated customer saw the expected Team amounts of 5,900 and 4,425 USD cents. Both estimates kept Tokyo after acknowledgment. Synthetic statement reconciliation, limited statement visibility and sponsored controls passed. An additional 12 runs covered EN and TR, explicit Tokyo, saved Tokyo and default Istanbul at 23:59 on 5 January and 00:01 on 6 January 2027 local fixture time. The deadline and zone matched before submission, after the return and after reload. Each had one acceptance. The stored term, UTC issue and acceptance instants stayed unchanged. Finance continued to show the UTC reference.

<a id="uat-06"></a>

### UAT-06 · Demo history · R09

The [history tooltip](../../../website/site.css) required an unbroken line even while hidden. It now fits its track and wraps. No clipping or horizontal scrolling was used to suppress the symptom. A [browser regression](../../../scripts/check-customer.ts) exercises Home, 15 arrow steps, End, the accessible value and Escape at 320 px with 200% text.

Chromium and WebKit each checked three builds (preview, journey and applications), both languages, scripts enabled and disabled, five widths at 200% text (320, 360, 375, 390 and 412 px) and 1360 px at 100%. Resources were delayed and reduced motion enabled. All 144 page widths matched their viewports. Across the two interactive builds with scripting enabled, 48 page visits (2 engines × 2 builds × 2 languages × 6 sizes) produced 144 checks. The first, middle and last labels stayed inside the track, matched their accessible values and had no internal overflow. Escape hid the label 48 times. The applications build and script-free versions were layout controls.

## Revisions and reproducibility

Local synthetic rehearsal on macOS, Node 22.23.1. Chromium 159 handled the private reader, billing, team and reflow exercises. The guide and application supplements used Chromium 161. WebKit 27.2 independently exercised the restricted reader and reflow. No installed settings, live identities, public infrastructure or sibling working trees were changed.

| Material | Reference |
| --- | --- |
| Source before correction | development `5db667a1bf1dfe2d1416eed8a862237b97dc0895` |
| Local candidate | Disposable commit `7ca6a1040e9895cb016bfef3b14c48ac23164a41` with tree `e63d515cdc870db14ad5df7024accdbacbd77770` |
| Edited code and test files | 15 paths compared byte for byte in both isolated copies. SHA-256 of sorted checksum lines `62491b634124c2b9ddb1998b26fba2b871038fac965d59144cd26bb96293efee` |
| Production profile | 64 files, local tar SHA-256 `5bb781c4261cb15613a6eb6f93a63648e344801aa69c558c11478064d45498b6` |
| Shared profile | 59 files, local tar SHA-256 `1209a9ee320324ab3e0bce7294a75020aefc0c65bdb8178344ff8d0e08acb178` |
| Paired sender | HodeConnect `5380b20ad756aad5bf9e99445b99a0d989e9ae8f` from a read-only local source, [M4f reference](../hodeconnect-m4f.md) |

The candidate was built from the baseline plus code and tests only in disposable local copies. The candidate identifier belongs to those copies. The 15 source and test files in development commit `cef4cd4` match the recorded checksum. To compare them, sort the changed and new paths under `src`, `scripts`, `website` and `tests` between the baseline and `cef4cd4`. For each UTF-8 line use lowercase SHA-256 of raw bytes, two spaces, path and LF. Hash the concatenated lines. Rebuild and repeat qualification against the selected release commit before any promotion.

## Execution ledger

All times UTC. Durations are rounded wall seconds. Jobs overlapped. The six focused assertions initially failed on the original behavior. They passed after the fixes. A separate 126-test focused run passed. While extracting the shared fixture, type checking identified a missing import and an unused import. Both were corrected before qualification. A shell wrapper for the reflow harness attempted to assign a reserved variable after the browser checks. The entire harness was repeated with a clean exit. No unsuccessful test was counted as a pass.

| Start UTC | Command | Seconds | Exit | Result |
| --- | --- | ---: | ---: | --- |
| 12:07:42 | `npm run check` | 85 | 0 | Type checking, lint and 974 tests passed, zero skipped |
| 12:07:50 | `node website/build.mjs` | 1 | 0 | Preview built |
| 12:07:50 | `npm run build:production` | 2 | 0 | Production archive created locally |
| 12:07:51 | `node --test website/check.mjs` | 1 | 0 | 19 tests passed |
| 12:07:52 | `node website/build.mjs --journey` | 0 | 0 | Journey build passed |
| 12:07:52 | `npm run build:applications` | 1 | 0 | Applications build passed |
| 12:07:52 | `bash infra/release/verify.sh` | 87 | 0 | Disposable installation and rollback passed |
| 12:07:53 | `npm run check:customer` | 117 | 0 | Five tests passed including both new browser regressions |
| 12:08:45 | `npm run check:hodeconnect -- ../HodeConnect` | 79 | 0 | Local paired REST v2 passed |
| 12:09:07 | `npm run coverage` | 94 | 0 | 974 passed again, 67,413 of 70,325 mapped lines (95.86%) across 302 files |
| 12:09:19 | `npm run check:shared` | 22 | 0 | Shared installation remained held |
| 12:09:50 | `npm run check:release` | 82 | 0 | 18 static pages, 193 accessibility scans and native flows passed |
| 12:10:41 | `npm run journey:evidence -- --summary` | 1 | 2 | Expected hold, 0 of 11 tasks accepted |
| 12:11:12 | `npm run check:ui` | 30 | 0 | Keyboard, maintenance, sign-up and 12 plan/language/width paths passed |
| 12:12:26 | `npm run onboarding:check -- --rehearse fixtures/onboarding/relavium.json fixtures/onboarding/learnstack.json` | 0 | 0 | Two pages, 22 stored, 22 duplicate receipts, zero sends |
| 12:12:26 | `npm run mail:templates` | 0 | 0 | 26 direct and 25 subscriber previews passed |
| 12:14:44 | `node scripts/check-registry.mjs` | 0 | 0 | 205 entries checked |
| 12:14:44 | `npm run test:month` | 137 | 0 | 43,200 minutes, overlap, gap and late arrival passed |
| 12:14:55 | `npm run rehearse:observe` | 1 | 0 | Synthetic observation loss passed |
| 12:14:56 | `npm run rehearse:education` | 3 | 0 | Four tests passed including withdrawal and independent opt-out |
| 12:14:59 | `npm run qualify:local` | 52 | 0 | H1–H7 locally passed, all seven joint results unverified |

The independent [synthetic month](../../../tests/release-metrics-month.ts) verified 43,200 finalized minutes for each of four series. Observed availability remained 99.977%, 99.884%, 99.896% and 99.977%. The gap case retained an indeterminate objective after a late arrival, with 99.884% coverage and bounds of 99.861% to 99.977%. No publication event was written. The separate local qualification used the M1 method and fixture `local-qualification-one`. Joint H1–H7 evidence is outstanding.

The package verifiers exercised only disposable installs. Production covered installer isolation, held startup, independent reading during writer loss, interrupted recovery, restored withdrawal, quarantine, missing state refusal, schema rollback and paused retry. The shared archive preserved the hold, reconciled startup and checked checkpoint metrics. The rejection messages during deliberate fault injection were expected. Pre-activation and simulated readback evidence are local. No post-activation evidence exists for a hosted environment.

The paired REST v2 exercise counted 6 accounts, 6 alerts, 2 billing and 16 operations EN/TR samples in its isolated sink. Cancellation, expiry, replay, duplicate and contradictory feedback and removal passed. The separate offline renderer covered 26 direct previews and 25 subscriber examples. No real message was sent.

## Release decision and remaining work

**Hold pending owner review.** The [acceptance register](../../roadmap/current.md#acceptance-register) still has 19 outstanding decisions. The [external evidence inventory](gates.md#external-evidence-inventory) and [release procedure](../../runbooks/release.md) apply. The local test intentionally supplied no external evidence. All 11 Phase 06 tasks remained unaccepted in that check, with 95 outstanding inputs. The check neither queried private records nor changed prior owner decisions.

1. Product and Release should select an immutable release revision, compare the tested source, confirm Master coverage import, triage branch findings and record the owner's UAT decision under P1-UAT. Repeat the relevant scenarios if that revision changes.
2. Identity and Release should witness the three restricted-reader actions, an unrelated tenant and withdrawal after restore on the approved target before enabling availability. Messaging owners retain authority over provider qualification and hosted cutover.
3. Apply the [experience criteria](../../product/commercial-experience.md#quality-measures-and-release-evidence), [assurance requirements](../../architecture/commercial-assurance.md) and [verification matrix](../verification.md). Independent participants, hosted recovery, capacity and cost evidence, support coverage, provider approval, payment evidence, paid pilot and public offer approvals remain separate. No new external testing, sibling product change, private cutover, live notice, collection or deployment occurred. The archived performance comparisons and the other 90 case dispositions were not rerun as a campaign.

**Stop and reverse.** If a revoked grant reappears, an export repeats, approved content changes, a deadline or price moves, an invitation is unexpectedly queued or controls become unreadable, stop the affected path. Keep availability and sending paused. Preserve existing approval, consent, suppression and withdrawal records. Reverse the scoped change on a separate candidate and repeat the failing case and cross-version checks. The original build carries the six known defects. Do not activate it as a workaround. Release and the relevant owners decide on the next candidate.
