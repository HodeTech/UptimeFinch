# MVP acceptance report · 29 December 2026 UTC

**Recommendation — hold this release.** The Scale restricted reader did not complete sign-out, emergency withdrawal or an approved one-time download in either tested browser engine. One S2 blocks that capability. Five S3 issues also need disposition. Production acceptance, including the owner review, is outstanding. No feature waiver or activation decision was made.

| Local result | Count | Interpretation |
| --- | ---: | --- |
| [Planned scenarios](cases.md) | 97 | Nine areas, one row per named behavior |
| [Passed](results.md) | 90 | Observed locally at the indicated browser, handler, domain or simulator layer |
| Failed | 7 | W10, A02, C04, C10, C12, C13, D13. One issue affects two rows |
| Distinct open findings | 6 | One S2 and five S3. No S1 observed in scope |
| [Phase 06 external outcomes accepted](gates.md) | 0 of 11 | No hosted or participant acceptance in this run |

**Candidate** — UptimeFinch development `5db667a1bf1dfe2d1416eed8a862237b97dc0895`. The local checkout was clean, four commits ahead of origin/development at freeze. This assessment is specific to that snapshot. The [current roadmap](../../roadmap/current.md) separately records Master `9b3ad52`. Reviewers were the lead agent and three specialist agents covering management, workforce and readers. They reviewed the [plan](plan.md) before execution and cross-checked gaps after execution. [Decisions and time line](log.md) · [All local results](results.md) · [Phase vectors](requirements.md) · [Decision register](gates.md).

**Authority and environment** — Local synthetic work under the [owner direction](../../reviews/owner.md#local-design-and-uat-scope) on macOS, Node 22.23.1, Chromium 159 and WebKit 27.2. Inputs were synthetic with disposable local stores, isolated mail sinks and local responses. The tests exercised the invitation pilot, customer operations, held shared profile, standalone and journey demonstrations. See [commands, elapsed times, versions and package hashes](execution.md), [88 test files](suites.md) and [test names](checks.md). During the baseline run at `5db667a` no product source, installed settings, sibling project, hosted system or real customer data was changed. The [source corrections and targeted retests](remediation.md) followed separately. No independent human sign-off was obtained.

## Findings requiring a decision

All six are open on the tested commit. Owners below are recommended teams for follow-up. The linked supplements give setup, controls, repetitions and evidence. These are historical failures at `5db667a`. See [targeted retests](remediation.md) for the later disposition.

### UAT-01 · S2 · Restricted reader cannot complete three actions

**C12, C13 · F04-05 · R15 · Identity and Release** — See [RR-01](reader.md) and the [management](customer.md) and [workforce](workforce.md) controls. Approve a private Scale page, grant viewers, approve one export and sign in through the synthetic SAML issuer. Use the ordinary browser forms for Download once, Sign out and Withdraw page and all grants. Each returned 403 in all four independent HTTPS runs, totaling 12 failed submissions. Chromium and WebKit each ran English with scripts and Turkish without. The approved download remained unused. After the attempted sign-out and emergency stop the previously authorized viewer could still read the report. This is a failure to end access. No cross-tenant access was observed.

**Release condition** — Hold restricted availability. Repeat native browser actions without artificial request headers. Require exactly one download, final denial on replay, no access to page or attachment after sign-out and removal of all affected grants after emergency action. Verify the independent owner revocation path, continued unrelated access, both language and script combinations, restored state and the negative controls. The ordinary attachment worked. Owner revocation correctly stopped later access. Request-level successes alone cannot close this issue.

### UAT-02 · S3 · Identical application previews have different review identities

**A02 · F04-02 · J03 · Admissions** — In [six EN/TR plan pairs](customer.md), create the application through the wizard, then import the equivalent assigned v1 template with matching titles and service labels. Both visible previews agreed. All six candidate digests differed because of the representation of the optional audience. Test 242 used the earlier wizard input. No duplicate order, wrong grant or data loss was observed.

**Retest** — Compare both entry paths at maximum label and upload sizes, default and explicit audiences, an intentionally different locale and stale revisions. Require matching identities for equivalent applications, different identities for different content and unchanged historical approvals.

### UAT-03 · S3 · Pilot guide offers a missing destination

**C04 · F04-02 · Management** — A pilot owner opens Help and follows View applications or Başvuruları aç. Both linked to a 404. The [operations guide](customer.md) passed its destination checks. Offer only actions available for the current profile. Retest both languages, logged-in roles, search, keyboard and back navigation, with scripts on and off. Keep the held profile closed.

### UAT-04 · S3 · Team invitation copy promises no email

**C10 · F04-04 · Team and Messaging** — See [WF-01](workforce.md). The English and Turkish forms said no message would be sent. With operations mail enabled, the second approval created one eligible test job in each of two fixtures. One approval alone created none. A disabled channel also created none. A user cannot reliably predict the consequence of inviting a colleague. No real invitation was sent.

**Retest** — Match the explanation to the actual channel. Repeat disabled and enabled profiles in both languages after zero, one and two decisions and after acceptance before dispatch. Require in-portal access and no stale invitation.

### UAT-05 · S3 · Acknowledging a quote resets the selected time zone

**D13 · F05-04 · Commerce and Management** — See [WF-02](workforce.md). Select Asia/Tokyo for Team and confirm the estimate. The next heading showed Europe/Istanbul in both languages. The amount and stored deadline were unchanged. Funding and plan-change controls preserved the selected zone. Repeat with saved defaults, explicit overrides, validation errors and a deadline near midnight. Display the same selected zone and instant across submission, return and reload.

### UAT-06 · S3 · Demo history overflows on enlarged mobile text

**W10 · R09 · Website and Accessibility** — In [preview and journey home](website.md) with scripts at 320 CSS pixels and 200% root text, EN expanded to 407 px and TR to 361 px. Both engines reproduced this. The history tooltip continued off-screen. The packaged applications control fit. Recheck widths 320, 360, 375, 390 and 412 with both languages, scripts on and off, slow resources, reduced motion and keyboard on the first, middle and last day. Require no horizontal overflow and a readable label.

## End-to-end evidence

These are linked flows across synthetic fixtures. The run did not use a single live organization or an external account.

| Plan path | Evidence and endpoint |
| --- | --- |
| A · Acquisition | Six [pricing-to-order journeys](customer.md) covered Launch, Team and Scale in EN/TR. One separate [Team transfer](workforce.md) rejected a one-cent short payment, accepted the exact amount, returned a revision for editing and reached one private workspace after separate reviews. Two other runs ended in a terminal decline after two corrections. No public claim. |
| B · Operations | [Page, team and languages](customer.md), [source approval and operator cases](workforce.md) and [publication](website.md) ran on separate stores. Two browser actors took one two-service incident through independent approval to five language versions and one Turkish test message. The second page was unchanged. |
| C · Subscriptions | [Five reader journeys](reader.md) covered selection, confirmation, narrowing, broadening, future-only messages and removal during writer loss. Two rejoined users survived an old removal and could withdraw independently. The packaged verifier separately restored suppression. |
| D · Customer care | [Three inquiry queues and an authenticated support thread](workforce.md) covered assignment, open-inquiry link, staff-only note, escalation, resolution, reopen, final closure and a scoped transcript. The former assignee lost access. |
| E · Terms and exit | [Portfolio and money](workforce.md) covered 360-hour trial bounds, discounts, independent funding, grace, recovery and cancellation. [Replay after restoration](execution.md) kept a 100-cent mismatch exactly once. [Migration and retirement](customer.md) ran separately from settlement. |
| F · Loss | [Monthly measurement, storage, packages and primary return](execution.md) and [fallback](reader.md) verified local continuity. Unknown time remained explicit. Independent recovery and actual outside-network results remain open. |

## Observed strengths and limits

- **Automation** — Typecheck and lint passed. All 970 tests passed with zero skips and repeated under coverage. Mapped coverage was 67,398 / 70,310 lines, 95.86%. The website added 19 passing checks. Browser investigation found issues despite these results. Do not infer a user success rate from automated assertions.
- **UI breadth** — 84 marketing documents, 252 Chromium and 60 WebKit views in the main matrix, 530 recommendation comparisons, 52 workforce contexts across 13 separate duties and 40 design, language and viewport combinations on public pages. The release suite ran 193 automated accessibility scans. A further 84 website scans reported no violations. UAT-06 emerged in a separate text enlargement check. No blanket claim about accessibility, all role combinations or physical devices.
- **Data and recovery** — Both onboarding arrangements yielded 22 new and 22 repeated receipts and sent nothing. The 43,200-minute example retained 50 unknown minutes after revision. The bounds of 99.861% to 99.977% leave 99.9% undecided. Anonymous reading and independent removal survived writer loss. The paired offline HodeConnect run used the pinned producer and an isolated sink, with 30 passing samples. No live notices.
- **Reruns** — Local PostgreSQL lost its initial connection. An unchanged repeat passed three database paths. The pilot verifier first encountered a read-permission problem in the isolated clone. Matching the source file modes in that copy let the identical archive pass. The shared verifier passed with opening held. Fixture corrections, earlier failed attempts and recovery are retained in the supplements. Firefox could not initialize a disposable profile. It has no result.

## Compatibility and reversal

The [side-by-side comparison](website.md) reproduced the known rollout constraint in 21 checks. Reader `c8bf856` refused comic, desktop and xray projections with 503 on home, history and status JSON. The candidate read each with 200. Both supported the compatible default. Upgrade and verify all readers before emitting new themes. Before reverting readers, restore compatible projections and check all three endpoints on each affected host. Preserve consent, withdrawal and financial records during recovery. A stale snapshot cannot supersede a later removal. The earlier reader is a compatibility reference only.

Stop the affected exercise for loss of isolation, unintended delivery, a failed withdrawal, incorrect access or an unreconciled restore. Hold effects and follow the [release procedure](../../runbooks/release.md) and [reversal procedure](../../runbooks/cx33-production.md). No live rollback was performed. Local reversal consists of discarding the test fixture.

## Unverified work and next decision

1. Identity and Release should close UAT-01 on a new candidate. Resolve each S3 or obtain an explicit, scoped owner disposition. Re-run affected cases, both package profiles, automated checks and native negative controls. Before an offer can exclude a held feature, obtain an explicit scope decision and verify its absence from claims and access.
2. Product and Release must confirm Master coverage ingestion, triage the [501 Master findings and PR 6 and 7 carryovers](../../roadmap/current.md#acceptance-register), conduct owner UAT and the [EN/TR participant protocol](participants.md). No real participants, screen-reader users, physical devices or external issuers were tested.
3. Platform, privacy, delivery and product owners need the [ordered evidence](gates.md). The empty-input control left 95 distinct items outstanding across 19 decisions. Obtain the uninterrupted 72-hour baseline, matched hosting and cost comparison, independent network and recovery results, approved processors, both sender decisions and duty coverage. No provisioning, real probes, recipient delivery, product cutover, real BYOK checks, sandbox qualification, actual payments or deployment.
4. Obtain separate sponsor decisions, actual paired product tests, then any authorized provider, paid Team and per-offer decisions. Keep R14, R15 and R16 separate. Require an independent pre-opening decision before activation and separately authorized outside readback afterwards. The accountable owner and independent reviewers have not signed this candidate.

**Expiry** — Reassess the affected evidence whenever candidate code, mapping, domain binding, packaging, integration pin, offer, permissions, runtime or operational authority changes. Retain the prior failure and link the new result by case ID, profile, date and revision. This report grants no approval.
