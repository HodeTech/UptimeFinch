# Requirement and evidence matrix

**Acceptance cases · 2026-12-21.** Use the [current register](../roadmap/current.md#acceptance-register) for progress and the [release record](../templates/release.md) for decisions. R01–R12 cover the public pilot. R13 covers second-product adoption. The original [requirement definitions](../product/requirements.md), [decision index](../decisions/README.md), [pilot register](pilot-register.md) and [local results](implementation-evidence.md) retain their scope. J, R and H identifiers are stable across the six delivery phases.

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

## Expanded scope

| Case | Required demonstration | Failure control |
| --- | --- | --- |
| R14 · [F02-06](../roadmap/phase02-monitoring-history-and-api.md#visitor-history-and-integrations) | A named polling client reads approved JSON and resumes the feed across a correction and withdrawal. | Wrong host, private pages, expired projections and stale validators cannot expose data. |
| R15 · [F04-05](../roadmap/phase04-customer-and-support-operations.md#team-and-restricted-audiences) | Two enterprises exercise SSO, restricted audience membership, authorized export and revocation. | No private content reaches public caches, feeds, bulletin or unintended viewers. Require independent destination proof and revocation before any webhook or chat expansion. |
| R16 · [F06-11](../roadmap/phase06-continuity-and-production-acceptance.md#ordered-release-decisions) | Record a buyer and cost decision for comparative performance charts. If accepted, show sample populations, coverage and missing points. | Reject misleading comparisons, unapproved data or unverified comprehension. Review branding separately under [F03-01](../roadmap/phase03-branding-and-publishing.md#identity-and-display). |

**R14 held · 22 December 2026 UTC.** The [local client](../../src/release/reader-data/api-client.ts) exercised [replacement, correction and deletion](phase02-monitoring.md#observed-results) against the release reader at `80de2fa`. Integrations must record a named external consumer, its revision and evidence of the [cache and withdrawal behavior](../reference/public-updates.md#expiry-and-retry) before opening R14.

R14–R16 remain separate from the 19 original acceptance IDs. Record new capability evidence in the relevant phase and [offer review](../roadmap/phase06-continuity-and-production-acceptance.md#ordered-release-decisions). A passing historical checklist cannot certify a new feature.

## Portal supplement H

Use the [v0.2 mapping](../integrations/relavium.md) with the latest Portal register. H1–H4 require R03, R05, R06 and R12 comparisons in ST-05-01. H5–H6 require R02, R08, R10 and R12 in the same task. H7 uses R01 and R05–R11 in ST-05-02 and ST-05-03. Include raw redacted stimuli, expected and actual consumer results, unaffected controls and rollback. A missing paired revision blocks that gate. No new Portal dependencies for earlier simulator work.

## Commercial journey cases

Use [A1–A5 traceability](../roadmap/current.md#traceability) to locate planned work against each commercial outcome. Apply the [operating budgets](../architecture/operations.md#production-performance-budgets) to the actual hosted build, preserving the separate J15 and J16 decisions.

**Acceptance scenarios · 2026-12-20.** See [local results, controls and evidence limits](journey-evidence.md). The [acceptance register](../roadmap/current.md#acceptance-register) references these IDs. Preserve the original pilot requirements above. A design walkthrough, a local automated test and observed hosted acceptance are different evidence. Record candidate, environment, actor, locale, initial state, exact action, expected and observed result, side effects, unrelated control and rollback for each case. No J case is closed by the [prototype](../product/portal-preview.html).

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

The P numbers in this matrix are the original case groups. Use synthetic organizations, a fixed test clock, explicit sender holds and a local observer or test double for engineering. Obtain separate authority for each external effect. Evaluate the [experience criteria](../product/commercial-experience.md#quality-measures-and-release-evidence) on the whole journey. Include at least five participants per language, target four of five unaided on key tasks and measure a basic setup against the 15-minute active-time hypothesis. Record all unsafe actions for correction even when the average passes.
