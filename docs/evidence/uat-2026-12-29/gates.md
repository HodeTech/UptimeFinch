# Acceptance decisions and remaining evidence

[Release record](report.md) · [Scenario results](results.md) · [Planned phase vectors](requirements.md) · [Original owners and status](../../roadmap/current.md#acceptance-register)

## Phase comparison

**29 December 2026 UTC · [Baseline results](results.md) at `5db667a`.** Each linked failure below was retested locally against the [correction set](remediation.md#revisions-and-reproducibility) recorded in `cef4cd4`. Independent decisions and external holds remain open.

The 40 rows below locate the nearest exercised controls. F01–05 are a comparison against shipped engineering, including cases spread over several isolated tests. Treat each as evidence only for the observations listed. A different sample size, ordering or separate fixture does not certify an exact replay of every example. The 97 local dispositions are in the scenario register. F06-01 through F06-11 each remain **held** for external acceptance. The earlier engineering history is unchanged.

Evidence keys are [Reader](reader.md), [Customer](customer.md), [Workforce](workforce.md), [Website](website.md), [Execution](execution.md) and [test ordinals](checks.md).

### Subscriptions

| Phase | Cases | Evidence | Scope and exception |
| --- | --- | --- | --- |
| F01-01 | C05, V12 | Reader | Rename, projection interruption, one receipt and a new unmatched service. |
| F01-02 | V08–09 | Reader | 249 of 250 filled, two contenders yielded one remaining activation. |
| F01-03 | V10–11 | Reader | Sequence 51 excluded, 52 eligible. Removal and rejoin separated two generations. |
| F01-04 | V12 | Reader | One intent for two services. Uncertain submission reconciled without retrying delivery. |
| F01-05 | V13 | Reader | Last slot at 1,499. December usage reached 1,500, January zero. |
### Monitoring and history

| Phase | Cases | Evidence | Scope and exception |
| --- | --- | --- | --- |
| F02-01 | M01–02 | Workforce, Reader, 755–779 | Target cutover, proof removal and parallel attempts checked in separate source fixtures. |
| F02-02 | M03 | 457–459, 580–589, 633–652 | Scope, replay, conflicting content and revocation via local producers. No real observers. |
| F02-03 | M04–06 | Execution, 128–177 | Inclusive cutoff and revisions in fixtures. November totals independently matched. Ordered and reversed input batches agreed over all 43,200 minutes. |
| F02-04 | M05, M07 | Workforce | Two failed, two absent and three clean minutes. Separate cases, no visitor message. |
| F02-05 | V04–05 | Execution, Reader, 705–707 | Retention caps and correction passed. Withdrawn timeline stayed unavailable on both parts after restore. |
| F02-06 | V06–07 | Reader, 707–709 | Correction, removal resume, expired validator and reassignment. External client held separately. |
### Brand and editorial

| Phase | Cases | Evidence | Scope and exception |
| --- | --- | --- | --- |
| F03-01 | C06–07 | Customer, Website, 305–312 | Oversize rejection, previous branding, asset removal and four designs. Upgrade order applies. |
| F03-02 | C08 | Customer, Reader, 590–597 | Incomplete names refused. Spanish primary in three plans. Language support differs by surface. |
| F03-03 | E02, E04 | Website, 400–409, 891 | Concurrent review, stale editor and revocation fixtures alongside real browser approval. |
| F03-04 | E03–04 | 400–409, 868–870, 892–898 | Template and approval invalidations. Independent publisher verified in Team. |
| F03-05 | E06 | Website, 607–616 | Ambiguous and missing local hours exercised in two language sessions. Separate clock and rescheduling controls. |
### Identity and operations

| Phase | Cases | Evidence | Scope and exception |
| --- | --- | --- | --- |
| F04-01 | I01–08, D02 | Customer, Workforce, 224–236 | Offline issuers, independent subjects, outage, suspended and renewed sessions. |
| F04-02 | A01–03, C04 | Customer | **Baseline fail · `5db667a`**. [UAT-02](remediation.md#uat-02) and [UAT-03](remediation.md#uat-03). Byte and label boundaries passed. Pilot guide and application parity needed correction. |
| F04-03 | A07–12, D08 | Workforce, 247–257 | One settlement, review and placement. Test 255 distinguishes the 360-hour trial from later commercial coverage. |
| F04-04 | C09–11, D05 | Customer, Workforce, 849–867 | Reservation and vote controls passed. **Baseline fail · `5db667a`** on invitation disclosure, [UAT-04](remediation.md#uat-04). |
| F04-05 | I07, C12–13 | Reader, Customer, Workforce | **Baseline fail · `5db667a`**. [UAT-01](remediation.md#uat-01). SAML entry and owner revocation controls passed. Native forms blocked. |
| F04-06 | D07–08 | Workforce, 683–687 | 360 to 336 then 360 hours. Excess second, expiry and reminder checks. |
| F04-07 | D03, D09–10 | Workforce, 833–848 | Verified link, private note, handoff, filtered transcript, old assignee denied. |
| F04-08 | C14–15, V11 | Customer, Workforce, 694–700 | Reversal, exit and restore. Two pre-closure restores also exercised withdrawal and neighboring access. |
### Commerce

| Phase | Cases | Evidence | Scope and exception |
| --- | --- | --- | --- |
| F05-01 | W03–05, D13 | Execution, Website, 78 | Two pages shared ten seats, fourth page blocked. Finder and quote checked separately without a stale browser cache. |
| F05-02 | A04–06, D11–13 | Workforce, 337–362 | 4,425 discounted Team estimate. Separate Scale terms, zero collection. First-month rules in 350. |
| F05-03 | D14 | Execution, 70, 76, 344–371 | Replay after cancellation left one period in the reference simulator. No provider checkout in the package. |
| F05-04 | D13–14 | Workforce, 835–848 | **Baseline fail · `5db667a`** on displayed zone, [UAT-05](remediation.md#uat-05). No scheduled debit. Distinct staff and customer statements. |
| F05-05 | D15 | Execution, Workforce, 348 | A difference of 100 survived full replay after restore. Correction balanced it once. |
### Continuity and production

| Phase | Cases | Evidence | Scope and exception |
| --- | --- | --- | --- |
| F06-01 | O07 | Execution | Three local stores. Compressed 22/minute mix. Obtain uninterrupted baseline, matched staging comparison and cost. |
| F06-02 | O05–06 | Execution | Package, workflow and rollback checks. Need independent promotion decision and hosted restoration. |
| F06-03 | V01, V06–07 | Reader, 194, 707–709 | Same alias separation, expired data and writer loss local. Verify actual outside reads. |
| F06-04 | O04 | Reader, Execution | Corrected fallback survived local primary restore. Measure outside recovery with independent custodians. |
| F06-05 | O05, O07 | Execution, Workforce | Local alarms, restoration and neighbor. Verify actual recovery, capacity, service personnel and delayed dispatch. |
| F06-06 | O08–09 | Execution, 90–94 | Empty evidence denied. Local issues and quality, participant, processor, identity and sender review remain. |
| F06-07 | O01–02 | Execution | All H simulations. Need funded Scale, paired revisions, H1–H7, opening and in-service period. |
| F06-08 | O03 | Execution, 55, 119 | Synthetic cohort rules. Need separate funding, approval, opening, operating period and J15. |
| F06-09 | D14–15, O08 | Workforce, Execution | Ledger only. Require real sandbox decisions, migration and external reconciliation. |
| F06-10 | D14, O08 | Workforce | No paid pilot. Require authority, J16 and actual economics. |
| F06-11 | W05, W10, O08 | Website, 94 | Eight hold combinations. Demo reflow failed at `5db667a` in [UAT-06](remediation.md#uat-06). Require explicit offer agreements, support, trial and outside readback. |

## External evidence inventory

On 29 December 2026 at development `5db667a` the lead ran `npm run journey:evidence -- --summary` with **no external evidence supplied**. Exit 2 is the expected hold. The 95 missing items below describe the empty-input control. This run did not search private or hosted records. It does not invalidate past evidence. All 19 decisions remained held by this check. The project register separately tracks 14 open, two in progress and three blocked.

### Hosted · 52 outstanding

F06-01 (2), F06-02 (3), F06-03 (5), F06-04 (2), F06-05 (4), F06-06 (36)

| Decision | Required evidence absent from this run |
| --- | --- |
| P1-UAT | owner-uat, quality-import, maintenance-triage |
| P1-HOST | runtime-comparison, identity-recovery, J01, J02 |
| P2-PROOF | ownership-transfer, J03, J04, J05 |
| P3-TRANSPORT | transport, observers |
| P3-REVIEW | remediation, J06, J07 |
| P4-CONTROL | custom-host, J08, J09 |
| P4-INCIDENT | incident-delivery, J10 |
| P4-USABILITY | workspace-usability, participant-en, participant-tr |
| P5-OPS | operational-support, J11, J12, J13 |
| P5-EXIT | migration-exit, J14 |
| P6-RUNTIME | staging-impact, deployment-reversal, assurance-review, isolation-restore, region-cost, R02, R11, R12 |
| P6-CONTINUITY | independent-bulletin, duty-coverage, R01, R03, R04, R05, R06, R07, R09, R10 |
| P6-PRIVACY | privacy, account-sender, subscriber-sender, R08 |

### Relavium · 11 outstanding

F06-07 (11)

| Decision | Required evidence absent from this run |
| --- | --- |
| P6-RELAVIUM | H1, H2, H3, H4, H5, H6, H7, scale-relavium, paired-revisions, relavium-opening, first-period |

### Learnstack · 6 outstanding

F06-08 (6)

| Decision | Required evidence absent from this run |
| --- | --- |
| P6-LEARNSTACK | R13, scale-learnstack, classroom-approval, learnstack-opening, education-period, J15 |

### Sandbox · 16 outstanding

F06-09 (16)

| Decision | Required evidence absent from this run |
| --- | --- |
| P5-FINANCE | invoice-documents, settlement, reconciliation |
| P7-PROVIDER | seller, terms-tax, provider, price-revision, checkout, verified-callbacks, renewal, failed-collection, retry-recovery, refund-dispute, cancellation-rollback, financial-restore, provider-migration |

### Team · 3 outstanding

F06-10 (3)

| Decision | Required evidence absent from this run |
| --- | --- |
| P7-TEAM | pilot-authority, J16, unit-economics |

### Availability · 7 outstanding

F06-11 (7)

| Decision | Required evidence absent from this run |
| --- | --- |
| P7-ROLLOUT | offer-launch, offer-team, offer-scale, localized-terms, support-capacity, trial-readback, site-readback |

See the [required outcomes](requirements.md#acceptance-checkpoints) and [independent acceptance criteria](../verification.md) before interpreting the stage counts. J01–J14 have local comparisons only. J15 requires the hosted candidate and J16 the authorized paid sequence. All H results are local simulations and joint evidence is unverified. R01–R13 remain unaccepted here. The following three controls require separate scope decisions and are excluded from the 95 items.

| Separate control | Comparison and decision |
| --- | --- |
| R14 | A local polling client resumed after removal. Integrations must record a named external consumer and compatibility review. |
| R15 | Two synthetic organizations exercised private access. [UAT-01](remediation.md#uat-01) failed at `5db667a`. Local retests passed. Identity and Release must verify C12–13 in the intended environment and obtain two enterprise decisions. |
| R16 | Comparative charts remain a proposal. Product needs a buyer, cost and comprehension decision before making comparison claims. |

Opening, live mail, collection and each plan’s rollout and sales remained held. The provider-migration item is also a prerequisite for P5-FINANCE and is counted once under P7-PROVIDER. No pre-activation observation substitutes for an authorized post-activation read. Follow [the ordered roadmap](../../roadmap/phase06-continuity-and-production-acceptance.md) and [the participant protocol](participants.md).
