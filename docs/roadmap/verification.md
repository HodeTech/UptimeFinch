# Requirement and evidence matrix

**For testers and release owners.** What blocks release? R01–R12 block the public pilot, R13 blocks second-product adoption and R14–R16 are deferred. The [local evidence register](implementation-evidence.md) covers synthetic checks for R01–R13. The matrix below records the outstanding production and paired acceptance evidence. Use [requirement meanings](../product/requirements.md), [decision index](../decisions/README.md) and [register](tasks.md).

**Current status · 2026-12-20.** The original local reference and [Helsinki test deployment](../reviews/helsinki-uat-2026-12-20.md) are complete. [Owner UAT](../runbooks/helsinki-uat.md), production acceptance for R01–R12 and live LearnStack acceptance for R13 remain pending. The [commercial checklist](commercial-readiness.md#delivery-phases) tracks the work needed to produce that evidence and the additional gates before charging.

| Requirement | Decision and detailed rule | Tasks | Evidence required for acceptance |
| --- | --- | --- | --- |
| R01 | ADR-01 · [read](../reference/contracts.md#public-read) | ST-01-02 | Two-region cold and expired reads, no-script screenshot and wrong-host denial |
| R02 | ADR-03 · [permissions](../reference/access.md) | ST-01-01, ST-01-03, ST-01-04 | Scoped grants, independent sign-in, denied publish and concurrent edit history |
| R03 | ADR-02 · [M1](../reference/measurement.md) | ST-00-03, ST-02-01, ST-02-02 | Slot receipts, one-region fault, stale reading and actual recovery times |
| R04 | ADR-03 · [cases](../reference/states.md) | ST-02-03 | Duplicate and missing signals leave one case per symptom and no send |
| R05 | ADR-04 · [producer](../integrations/relavium.md) | ST-03-01, ST-03-02, ST-03-03 | Matched mapping and fixture results, healthy companion family, unsupported media hidden |
| R06 | ADR-02 · [vectors](../reference/examples.md) | ST-00-03, ST-02-02, ST-05-01 | Independently computed month, union and gap values, scoped reader comparison |
| R07 | ADR-03 · [lifecycle](../reference/states.md) | ST-04-01, ST-05-02 | Approved timeline, late correction, timezone crossover, empty prelaunch history |
| R08 | ADR-03 · [mail](../reference/delivery.md) | ST-04-02, ST-04-03 | Verification, recipient set diff, provider event, suppression and ambiguous-receipt ledger |
| R09 | ADR-04 · [journeys](../product/experience.md) | ST-04-01, ST-05-02 | EN/TR comprehension, keyboard and screen-reader findings and corrections |
| R10 | ADR-01 · [loss](../runbooks/continuity.md) | ST-00-02, ST-04-04, ST-04-05, ST-05-01 | Two addresses, host renewal and transfer, outside alarms, recovery window and bulletin audit |
| R11 | ADR-04 · [ownership](../architecture/data.md) | ST-01-01, ST-04-05, ST-05-02 | Paired negative tests, restored deletion and rejected cross-page tasks |
| R12 | ADR-01 · [release](../runbooks/release.md) | ST-00-01, ST-05-01, ST-05-03, ST-05-04 | Cost and capacity, inverse outage, candidate decision then separately authorized public readback |
| R13 | ADR-04 · [classroom](../integrations/learnstack.md) | ST-06-01, ST-06-02, ST-06-03 | Private cohort rehearsal, isolation, core delta and retirement report |

R12 includes two checkpoints. ST-05-03 gates the opening decision. ST-05-04 supplies post-activation evidence before declaring the pilot open. Do not require a public result before authorization.

## Portal supplement H

Use the [v0.2 mapping](../integrations/relavium.md) with the latest Portal register. H1–H4 require R03, R05, R06 and R12 comparisons in ST-05-01. H5–H6 require R02, R08, R10 and R12 in the same task. H7 uses R01 and R05–R11 in ST-05-02 and ST-05-03. Include raw redacted stimuli, expected and actual consumer results, unaffected controls and rollback. A missing paired revision blocks that gate. No new Portal dependencies for earlier simulator work.

## Commercial journey cases

Use [A1–A5 traceability](production-architecture.md#commercial-traceability) to locate planned work against each commercial outcome. Apply the [operating budgets](../architecture/operations.md#production-performance-budgets) to the actual hosted build, preserving the separate J15 and J16 decisions.

**Acceptance scenarios · 2026-12-20.** See [local results, controls and evidence limits](journey-evidence.md). The [delivery phases](commercial-readiness.md#delivery-phases) reference these IDs. Preserve the original pilot requirements above. A design walkthrough, a local automated test and observed hosted acceptance are different evidence. Record candidate, environment, actor, locale, initial state, exact action, expected and observed result, side effects, unrelated control and rollback for each case. No J case is closed by the [prototype](../product/portal-preview.html).

| ID · phase | Required demonstration | Failure control |
| --- | --- | --- |
| J01 · P1 | All three plans and both languages survive signup, sign-in and resume. Returning users find their existing request. | Unknown or changed offer requires confirmation. An arbitrary destination or amount has no authority. |
| J02 · P1 | Verify email and complete Google Authenticator QR and same-device enrollment. Exercise sign-out, recovery and independent privileged custody. | Reissued or expired proofs cannot complete enrollment. No workspace access before approval. No secret in logs or shared caches. |
| J03 · P2 | Wizard and scoped v1 import give the same revision, comparison and mobile preview. | Run every [import boundary](../reference/onboarding-manifest.md#customer-import-contract). A rejected upload keeps the saved draft and makes zero outbound calls. |
| J04 · P2/P3 | Prove distinct products within one customer and distinct legitimate customers under a shared provider. | Race two emails, change domains, switch plan, recreate an account, transfer ownership and restore a backup. At most one active or consumed grant per platform lineage. Hold unverifiable cases. |
| J05 · P2/P3 | Submit once, track the reference, request changes, edit and resubmit. Reconcile a delayed task. | A repeated click yields one current task. An old revision loses its approval. A pending applicant cannot access business operations through any route. |
| J06 · P3 | Review a manual service, an authorized HTTPS check and a staged aggregate source. Verify independent approval and interrupted placement. | Unverified target, expired check or revoked reviewer stops the affected action. A diagnostic never changes public health or triggers a notice. |
| J07 · P3/P5 | At T grant one 360-hour trial. Recheck immediately before and at expiry, with timezone and daylight changes. Shorten and restore within cap by two authorized actors. | Review and provisioning delays use zero time. Reject a later end, expired restoration, duplicate reminder, automatic debit or a sponsor reset. |
| J08 · P4 | A single applicant can preview privately with unfilled duties. Public activation requires staffed roles. Count owners and pending invitations once. Bootstrap Launch, then invite, grant, revoke and reassign custodians with required quorum. | Race two last-seat invitations, revoke during acceptance and attempt a stale privileged job. No self-approval or loss of required coverage. |
| J09 · P4 | Change page language and appearance, verify a staged source, rotate a credential and bind each page to the correct test reader. | Wrong organization, stale diff or disputed alias blocks apply. A neighboring page remains correct. |
| J10 · P4 | Draft an update for multiple services, localize, approve, publish, correct and resolve. Schedule maintenance across time zones. Track private, projected and delivery states. | Concurrent edits preserve text. Unreviewed translations, withdrawn recipients, uncertain sends and duplicate submits cause no extra exposure. |
| J11 · P5 | Portfolio, finance, support and audit roles see correct authorized lists, counts, term dates and fields. | Search, sorting, filters, downloads and direct access cannot reveal unauthorized amounts, ticket bodies, credentials or other customers. |
| J12 · P5 | Track customer reply, internal note, assignment, escalation, resolution and reopening across both portals. | Internal-only details never reach a customer notice. Expired support access ends immediately. |
| J13 · P5 | Reconcile synthetic invoice, past payment, estimate, failure, grace, reversal and recovery. Verify separate zero-charge sponsor usage. | Reordered events and missed acknowledgments cause no duplicate entitlement, reopened account or service-state change. |
| J14 · P5 | Preview, apply and reverse a scoped import. Export approved content. Downgrade and retire with opt-out and deletion working. | Reject unsupported consent and stale mappings. Replay does not duplicate imported incidents or restore retired access. |
| J15 · P6 | Re-run applicable J01–J14 against the approved hosted candidate. Verify actual R01–R13 and H1–H7 evidence, capacity and loss exercises. | No hosted pass from a fixed reader, fake delivery receipt, local recovery or browser automation alone. |
| J16 · P7 | Sandbox then authorized paid pilot. Match quote, provider event, invoice, settlement, renewal, cancellation and actual operating costs. | Uncertain callbacks, provider outage and disputes route to finance. No actual charge from a redirect, trial expiry or replay. |

For P1–P5, use synthetic organizations, a fixed test clock, explicit sender holds and a local observer or test double. For P6–P7, obtain the separate authorities for each real effect. Evaluate the [experience criteria](../product/commercial-experience.md#quality-measures-and-release-evidence) on the whole journey. Include at least five participants per language, target four of five unaided on key tasks and measure a basic setup against the 15-minute active-time hypothesis. Record all unsafe actions for correction even when the average passes.
