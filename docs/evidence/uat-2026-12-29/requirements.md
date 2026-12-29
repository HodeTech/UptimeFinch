# Phase vectors and release gates

[Plan](plan.md) · Exact scenarios from the roadmap at 5db667a. Each vector is a test input and expected result. The linked phase provides role, recovery and fixture detail. Review the actual evidence before assigning status. Local simulations cannot close the 11 external outcomes.

### F01-01 · Freeze the release baseline and page identity

[Source](../../roadmap/phase01-subscriptions-and-notifications.md) · Rename Web to Site while an old report is queued. The service key remains unchanged. Recreate Web under a new key. Old consent does not match. Interrupt projection after file replacement and before dirty-flag cleanup. Read back the same generation and revision before recording one receipt.

### F01-02 · Enroll and verify

[Source](../../roadmap/phase01-subscriptions-and-notifications.md) · Two confirmations contend for the last slot. Exactly one transitions to active. Replay either proof, open a scanner GET and switch language. None adds a second enrollment or repeats a challenge.

### F01-03 · Preferences, unsubscribe and deletion

[Source](../../roadmap/phase01-subscriptions-and-notifications.md) · Sequence 51 is published, a subscriber joins at 51, then 52 is published. Only 52 is eligible. Cancel before handoff, rejoin and repeat the old removal. Generation two remains intact and no queued notice from generation one is sent.

### F01-04 · Freeze the audience and run the delivery worker

[Source](../../roadmap/phase01-subscriptions-and-notifications.md) · A single recipient matches two affected services. Replay the projection twice and stop between submission and acknowledgement. Expect one intent, one reserved unit and an uncertain result. A later confirmed receipt releases the hold without another send.

### F01-05 · Provider feedback, quotas and reconciliation

[Source](../../roadmap/phase01-subscriptions-and-notifications.md) · At 1,499 accepted Launch emails reserve the last allowance. A parallel reservation waits. A definitive refusal releases the unit. A duplicate acceptance increments usage once. Reconcile a delayed month-end receipt to the authoritative acceptance period. Preserve unresolved reservations across the boundary until a reviewed adjustment.

### F02-01 · Register and approve sources

[Source](../../roadmap/phase02-monitoring-history-and-api.md) · At Launch capacity replace one of three targets at minute T. The old producer is valid before T only. Two parallel additions cannot exceed three. A target edit clears previous proof and produces no public vote.

### F02-02 · Operate two independent observers and authenticated intake

[Source](../../roadmap/phase02-monitoring-history-and-api.md) · Repeat the exact probe from the [wire examples](../../reference/contracts.md#private-observation-submission), then change its body under the same ID and withdraw its grant. Expect stored, duplicate, conflict and finally a denial. Check response codes, stored rows, cursor and audit.

### F02-03 · Integrate M1 and reproduce the month

[Source](../../roadmap/phase02-monitoring-history-and-api.md) · Replay the [November 2026 inputs](../../../tests/release-metrics-month.ts) using both event order and reversed receipt order with fixed receipt timestamps. At N=20, one failure degrades and 16 failures give raw down. A complete zero bucket proves collection only. At t+120s include the receipt. Compare an independent run with receipt at t+121s. That evidence affects revised history only. Reject unseen revisions after t+24h.

### F02-04 · Detect automatically and notify the right people

[Source](../../roadmap/phase02-monitoring-history-and-api.md) · Process down, down, unknown, unknown and three clean slots. Expect one impact case and one distinct coverage case, each with its original generation. Clean evidence enables review. It never resolves a report or sends visitor mail automatically.

### F02-05 · Build history and incident archive

[Source](../../roadmap/phase02-monitoring-history-and-api.md) · With 95 measured days and 100 editorial days stored internally, Launch exposes at most 90 of each. A scoped removal cannot reappear in older cursors. Verify that redacted timeline pages stay redacted after restoring and reprojecting.

### F02-06 · Ship the public JSON API and revision feed

[Source](../../roadmap/phase02-monitoring-history-and-api.md) · Fetch through sequence 40, correct the report at 41 and withdraw it at 42. Resume from 40. Discard superseded text across every page, replay the removal and advance through 42 without exposing the withdrawn body. A new host generation cannot use the old cursor or get 304 from its validator. Test no-store missing projections, private hosts, unavailable translations and stale conditional requests.

### F03-01 · Publish customer branding

[Source](../../roadmap/phase03-branding-and-publishing.md) · Reject an over-limit file without changing the active asset. Restore a previous theme while a newer variant is cached. A removed private logo must not be reachable through a public asset URL. Compare 320 px and 1360 px renders with descriptive alt text or an empty alt when the visible title duplicates it.

### F03-02 · Improve the visitor journey and language controls

[Source](../../roadmap/phase03-branding-and-publishing.md) · TR and DE are active. Add ES, leave one scheduled message blank and try to select FR as primary. Reject both unsafe changes and keep the live revision. Complete ES, choose ES, publish and verify HTML attributes, language links, feed and subscription copy.

### F03-03 · Maintain a multi-service incident timeline

[Source](../../roadmap/phase03-branding-and-publishing.md) · Editor A publishes while editor B saves from the old revision. A replay by A returns the first result. B receives a conflict retaining their text and starts a new reviewed revision. Revoke A before replay and require denial. A delayed projection cannot notify from a superseded body.

### F03-04 · Add templates and publication approval

[Source](../../roadmap/phase03-branding-and-publishing.md) · Review a two-service template, edit one translation, then attempt to publish the previous candidate. Expect a new preview and approval. A revoked approver, a downgraded plan or a changed service set cannot silently bypass review.

### F03-05 · Schedule maintenance

[Source](../../roadmap/phase03-branding-and-publishing.md) · Schedule [10:00,11:00) UTC, replace it with [12:00,13:00), then resume at 13:05. Ignore old jobs, show awaiting verification and send no stale start. Completion uses a new approval. Include one ambiguous and one nonexistent local time in UI tests.

### F04-01 · Separate customer and workforce identity

[Source](../../roadmap/phase04-customer-and-support-operations.md) · Use identical email across two issuers and both portals. Only the explicitly linked subject reaches the workspace. Terminate the session during an open approval and reject the final action. A failed issuer cannot silently fall back to email matching.

### F04-02 · Enable self-registration and admin-assisted onboarding

[Source](../../roadmap/phase04-customer-and-support-operations.md) · For all three plans in EN/TR, compare wizard and manifest digests, imported 240-character labels, 65,536 and 65,537 bytes and a bad duplicate key. An invalid document leaves the previous draft untouched. Repeating submit creates one review task and one customer receipt.

### F04-03 · Review, prove ownership and activate exactly once

[Source](../../roadmap/phase04-customer-and-support-operations.md) · On 2027-01-10 at 09:00 UTC private access becomes usable after five days under review. Hard end is 2027-01-25 at 09:00 UTC. Replaying the approval or changing the email cannot change either instant. Verify no public host and no consumed term after an interrupted private preview.

### F04-04 · Manage invitations and roles

[Source](../../roadmap/phase04-customer-and-support-operations.md) · On Launch with two occupied seats, issue two concurrent invitations for different people. Exactly one reserves the remaining seat. Accept twice, revoke while queued, and try to remove the final required custodian. Verify seat count, grant version and audit history.

### F04-05 · Implement enterprise SSO and private status pages

[Source](../../roadmap/phase04-customer-and-support-operations.md) · Exercise two synthetic organizations, same email and different issuers. Remove a viewer while a report is open, then request the page, direct attachment and export again. All three deny access. Include logout, identity outage and certificate rollover. Add new SAML cases since the available OIDC tests cannot prove SAML behavior.

### F04-06 · Operate the customer portfolio

[Source](../../roadmap/phase04-customer-and-support-operations.md) · Shorten a live 360-hour term by one day and restore that day under separate approvals. Reject the next second above the cap, changes at expiry and a second confirmation. A previously queued reminder for the shortened term is discarded.

### F04-07 · Resolve support cases across both portals

[Source](../../roadmap/phase04-customer-and-support-operations.md) · Open a contact, prove ownership and create a linked case. Insert a private note between two customer replies. Check transcript, result counts, search, notification, audit and export under both roles. Reassign during reply and reject the previous owner's stale action.

### F04-08 · Migrate, export and leave safely

[Source](../../roadmap/phase04-customer-and-support-operations.md) · Import twice, modify one imported report, then reverse. Untouched rows disappear once, the edited row is held and no measured slot changes. Restore from before cancellation. The independent retirement record denies the old hostname and preserves unsubscribe rights.

### F05-01 · Approve and version the catalog

[Source](../../roadmap/phase05-billing-and-commercial-operations.md) · A Team policy at USD 59.00 yields 5,900 minor units per month. Two pages on that platform share one 10-seat pool. A fourth page exceeds Team even if a previously cached calculator suggests it. Show a new quote without applying a charge.

### F05-02 · Govern campaigns and funded access

[Source](../../roadmap/phase05-billing-and-commercial-operations.md) · A proposed 25% Team concession reduces the first 5,900-unit base by 1,475 to 4,425 before taxes. Retry confirmation at the same reference, then quote the next month. Expect one redemption and an undiscounted next base. A sponsored customer sees zero due and no checkout.

### F05-03 · Reconcile synthetic events

[Source](../../roadmap/phase05-billing-and-commercial-operations.md) · Receive paid before checkout return and a later duplicate callback after the customer cancels renewal. One invoice and one confirmed period remain. An unknown merchant, different amount, duplicate ID with different content or unrelated scope creates no grant. Use the simulator here. Repeat against the selected sandbox in F06-09.

### F05-04 · Deliver customer and finance screens

[Source](../../roadmap/phase05-billing-and-commercial-operations.md) · Issue a renewal failure, repeated recovery and partial credit. The customer and finance views agree on the simulated adjustments. Both show no scheduled payment (`scheduledPayment: null`). Support can reference the case but cannot infer the amount from filters, totals, downloads or error copy. Existing incident and withdrawal routes stay reachable.

### F05-05 · Measure cost and rehearse financial recovery

[Source](../../roadmap/phase05-billing-and-commercial-operations.md) · For a synthetic USD capture of 5,900, a 1,000 refund and 200 fees, expect a 4,700 payout absent other movements. Simulate a 4,600 payout. Hold the unexplained 100 for reconciliation and retain customer rights. Restore and replay the same batch without another adjustment.

### F06-01 · Choose the runtime from measurements

[Source](../../roadmap/phase06-continuity-and-production-acceptance.md) · At six targets, two observers and ten streams expect 22 observations per minute, 31,680 per day and 950,400 per 30 days before duplicates. A faster run missing a receipt or changing another tenant's response fails. Report unavailable hosted results as unknown.

### F06-02 · Integrate the chosen store, deployment and recovery boundaries

[Source](../../roadmap/phase06-continuity-and-production-acceptance.md) · Exercise clean initialization, missing state, failed migration before writes, interrupted restart, a lost promotion acknowledgement and a rollback after writes. Verify the deployment switch, approved SHA and both dispatch actor checks in the workflow. Only a reviewed Master package may be promoted. Capture every write hold and its explicit release.

### F06-03 · Deliver independent public reads

[Source](../../roadmap/phase06-continuity-and-production-acceptance.md) · Resolve two pages with the same alias under different hosts. Send conditional reads carrying the previous host's validator after reassignment. Expect only the new tenant or a safe refusal. Repeat while the writer is down and while evidence expires.

### F06-04 · Publish an independent backup status page

[Source](../../roadmap/phase06-continuity-and-production-acceptance.md) · Declare loss at 10:00 UTC. Verify primary unavailability and the bulletin from both networks by 10:15. Repeat under issuer loss. Restore the primary without overwriting a newer emergency correction. Record actual times, authority and deltas.

### F06-05 · Prove diagnostics, backup, load and recovery

[Source](../../roadmap/phase06-continuity-and-production-acceptance.md) · Stop the writer and lose one checkpoint. Alarm on age of the last verified usable copy. Restore to a clean isolated target with publication and sends held. Verify role revocation, consent, deletion, domain, grants, financial receipts, per-scope checksums and a healthy neighbor. Measure core restoration separately from resuming external effects.

### F06-06 · Hosted qualification

[Source](../../roadmap/phase06-continuity-and-production-acceptance.md) · Remove the account-sender observation while leaving subscriber evidence present. P6-PRIVACY and downstream decisions stay held. Restore it with an expired or different-revision observation. The checklist must still reject the evidence. Never rely on the offline status alone.

### F06-07 · Relavium first

[Source](../../roadmap/phase06-continuity-and-production-acceptance.md) · Run 50, 150 and 300 stream scenarios and one absent gateway. A family-only loss leaves the gateway and unrelated family available. Remove UptimeFinch and verify dispatch, checkout and account-free BYOK are unchanged. Obtain a distinct public readback only after opening authority.

### F06-08 · LearnStack second

[Source](../../roadmap/phase06-continuity-and-production-acceptance.md) · Hold one cohort because its sample is small or concentrated. Preserve unknown for that cohort, enrollment and playback controls and unaffected sponsor health. A missing education-period record prevents J15 and subsequent sandbox acceptance.

### F06-09 · Provider sandbox and external reconciliation

[Source](../../roadmap/phase06-continuity-and-production-acceptance.md) · Replay a settlement following a timeout. Reconcile the same invoice once, then drop the migration evidence. Both finance and provider decisions must remain held, without invalidating completed sponsor evidence.

### F06-10 · Limited paid Team pilot

[Source](../../roadmap/phase06-continuity-and-production-acceptance.md) · Compare expected and actual renewal totals and timing. A duplicate callback, unverified cancellation or unexplained discrepancy prevents expansion. Keep existing customers' withdrawal and support access during reconciliation.

### F06-11 · Approve each offer and decide extensions

[Source](../../roadmap/phase06-continuity-and-production-acceptance.md) · Disable one offer or withhold Scale privacy evidence. That offer stays unavailable and unverified claims disappear. The combined availability decision stays held. Earlier approved pilot operations remain scoped to their own decision.

## Acceptance checkpoints

[Verbatim detailed controls](../verification.md) govern each R and J ID. [Supplement H](../../integrations/relavium.md) needs paired revisions and independent approval. Each group below names a local comparison only.

| IDs | Case groups to compare | Remaining decision |
| --- | --- | --- |
| R01, R02 | V01–03, I, C, D, E | Outside read, independent duty and sign-in |
| R03, R04, R05, R06 | M, O01–03 | Method, attribution and paired producer |
| R07, R08, R09 | E, V, W10 | Timeline, provider and accessibility participants |
| R10, R11, R12, R13 | C, O, V11 | Two networks, restored scopes, sponsor and post-activation evidence |
| R14, R15, R16 | V06–07, C12–13, O08 | Named polling client, two enterprises, chart cost and comprehension |
| H1, H2, H3, H4 | M03–06, O01–02, O07 | Attribution, streams, handoff, capacity |
| H5, H6, H7 | O02, O04–05, V | Combined loss, reverse outage, paired public experience |
| J01, J02, J03 | W, I, A01–03 | Signup, authenticators and import |
| J04, J05, J06, J07 | A04–12, D08, M01–03 | Proof, transfer, review, placement and term |
| J08, J09, J10 | C01–13, M, E, V | Access, monitoring, publishing, delivery |
| J11, J12, J13, J14 | C14–15, D | Support, finance, migration and exit |
| J15, J16 | O08–09 | Hosted sponsors, sandbox then paid Team |

## Original decision register

[Required observations and responsibilities](../../roadmap/current.md#acceptance-register) apply individually. Preserve the recorded state. No approval is requested from the offline checklist.

| ID | Prior state | Input still required at planning |
| --- | --- | --- |
| P1-UAT | Blocked | [PR 9 and Master quality gates](../../evidence/pr-9-remediation.md#merge-and-verification) passed. PR LCOV verified at 95.74%. Confirm [coverage import on Master](../../runbooks/journey.md#quality-and-release-evidence), triage the 501 Master findings at `9b3ad52` and the [PR 6](../../evidence/phase04-operations.md#merge-and-verification) and [PR 7](../../evidence/phase05-commerce.md#merge-and-verification) carryovers, and record owner UAT on the intended release. |
| P1-HOST | Open | Comparable hosted runtime results, identity recovery and J01–J02 |
| P2-PROOF | Open | Ownership, transfer, minimization and J03–J05 |
| P3-TRANSPORT | Open | Authenticated handoff, isolated workers and outside observers |
| P3-REVIEW | Open | Participant remediation and activation J06–J07 |
| P4-CONTROL | Open | Real domain custody, privileged recovery, grants and J08–J09 |
| P4-INCIDENT | Blocked | [HodeConnect subscriber delivery](../../integrations/hodeconnect.md#qualification-and-reversal) pending. Repeat J10 with multi-service maintenance, publication and confirmed preferences. |
| P4-USABILITY | Open | Hosted EN/TR participants, degraded paths and assistive technology |
| P5-OPS | Open | Authorized portfolios, support and provider-independent J11–J13 |
| P5-FINANCE | Open | External invoice documents, settlement and reconciliation |
| P5-EXIT | Open | Assisted migration, ownership recovery, consent transfer and exit J14 |
| P6-RUNTIME | In progress | Staging impact, reversal, assurance, isolation, cost and R02/R11/R12 |
| P6-CONTINUITY | In progress | Independent reader, bulletin, duty coverage and R01/R03–R07/R09/R10 |
| P6-PRIVACY | Blocked | [HodeConnect sender evidence](../../integrations/hodeconnect.md#qualification-and-reversal) pending. Review processor approval, both senders and R08. |
| P6-RELAVIUM | Open | Funded Scale, actual paired revisions, H1–H7, opening and first period |
| P6-LEARNSTACK | Open | Separate funding, approved cohort, R13, opening, first period and J15 |
| P7-PROVIDER | Open | Seller and provider contract, authoritative sandbox lifecycle and rollback |
| P7-TEAM | Open | Paid authority, J16 and actual economics |
| P7-ROLLOUT | Open | Per-offer qualification, terms, support, signup and trial readbacks |
