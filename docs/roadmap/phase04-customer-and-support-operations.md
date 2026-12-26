# 04 · Customer onboarding, access, licenses and support

[Current plan](current.md) · High · Identity, product, support and operations · [Next phase](phase05-billing-and-commercial-operations.md)

**Outcome.** A new customer can apply from the website, correct an application, verify ownership, create an approved workspace and run it by role. An operator can resolve a request without inheriting customer access.

**Complete and merged · 8/8 · 23 December 2026 UTC.** [PR 6](../evidence/phase04-operations.md#merge-and-verification) merged F04-01 through F04-08 into Master at `e1bb87d`. [Two deliveries and four reviews](../evidence/phase04-operations.md#scope-and-reviews) and [PR corrections](../evidence/pr-6-remediation.md) cover the [ADR-18 engineering scope](../decisions/18-customer-operations.md). The installed pilot remains invitation-only. Public signup, hosted identity, R15, participant exercises and provider acceptance require separate decisions. The [email hold](../integrations/hodeconnect.md) remains in force.

The installed pilot uses [preconfigured accounts](../../src/release/access.ts), [setup review](../../src/release/setup.ts), [roles](../../src/release/navigation.ts) and a [contact inbox](../../src/release/contact.ts). The [journey candidate](../evidence/journey-evidence.md) remains a separate reference. Reuse [F01-01](phase01-subscriptions-and-notifications.md#f01-01--freeze-the-release-baseline-and-page-identity) identifiers, [F02-01](phase02-monitoring-history-and-api.md#f02-01--register-and-approve-sources) verification and [F03-04](phase03-branding-and-publishing.md#f03-04--add-templates-and-publication-approval) publication duties.

## Engineering contract

Use [shared conventions](current.md#technical-conventions). Extend [access](../../src/release/access.ts), [setup](../../src/release/setup.ts), [workspace](../../src/release/workspaces.ts), [contact](../../src/release/contact.ts), [help](../../src/release/help.ts) and [navigation](../../src/release/navigation.ts) with typed operations shared by SSR forms and services. Keep [application](../../src/journey/applications.ts), [identity](../../src/journey/identity.ts) and [workforce](../../src/journey/review.ts) fixture code outside the production entry points.

### Proposed grant matrix

Resolve actor, tenant, resource, action, visible fields and required assurance on the server. Enforce the same decision in the query, command, export and async completion. Missing grants deny by default. Do not reuse the current `operations` role for unrestricted finance, trial adjustment or support access.

| Actor | Permitted scope | Required denial or extra decision |
| --- | --- | --- |
| Applicant | Own draft, status, correction and receipt | No membership, publication, billing or other applicant lookup |
| Owner / authorized team manager | Own team, settings and allowed plan actions | Cannot accept an invitation for another account or bypass review |
| Responder / publisher / viewer | Draft and acknowledge / approve and publish / read | No implicit financial access. No self-approval when independent approval is required. |
| Reviewer / operator | Assigned evidence and decisions / approved platform metadata | No private customer content or payment details by default |
| Trial manager / promotion manager | Bounded term proposal / scoped campaign | Independent trial confirmation. Neither can create money or alter T. |
| Customer billing / workforce finance | Own agreement / assigned financial scope | No private support notes or publication through payment rights |
| Support / privacy / auditor | Assigned thread / approved subject request / redacted event history | Expiring purpose-bound grants. No bulk contact or credential disclosure. |
| Restricted reader | Active audience and exact private page | No management rights or public projection |

### User actions and authority

| Surface and operation | Required input and precondition | Response, retry and next action |
| --- | --- | --- |
| Website → Management · start or resume | Offer key and locale from an allowed list. Resolve the catalog server-side. | Explain changes before continuing. Resume the verified account’s application or open a new private draft. Preserve plan and locale through challenges. |
| Management · preview, save and submit | Applicant, draft ID, revision, validated input, proof references and terms. Separate mutable draft from the immutable submitted candidate. | Return private diff and field errors. Submit once and show reference, time, pending status and edit action. Show no workspace actions until activation. |
| Admin · inspect and decide | Assigned queue item, exact candidate, redacted diagnostics, recommendation, fresh approver and expiry. | Show stale, blocked, returned and declined distinctly. Return reasons to the applicant. Editing invalidates pending checks and votes. Retry placement by original ID. |
| Management · staff and permissions | Active platform, invitation recipient, explicit page roles, seat reservation and current grant revision. | Show used and reserved seats and duty gaps. On conflict refresh counts and preserve safe input. Deny privileged actions on a revoked session. |
| Admin · term change | Current unexpired version, requested deadline, reason, before/after preview and distinct confirmation. | Show local and UTC deadline and customer receipt. A stale proposal requires review again. |
| Management / Admin · support | Case ID, version, actor, allowed visibility and text. Internal notes are a separate staff operation. | Confirm recipient before reply. A concurrent reassignment refreshes the case without leaking internal text. |

Use the [access proposal](../reference/access.md) as the initial acceptance fixture for 15-minute idle and eight-hour absolute sessions. Exercise expiry exactly at each boundary and require fresh verification on sensitive actions. Confirm the final issuer and timeout policy before activation. Keep emergency recovery and ordinary enrollment separate.

### Wizard and import boundary

The current [manual settings validator](../../src/release/publication.ts) accepts numeric `version: 1`, eight keys, single-line service labels up to 64 and a separate 32,768-byte JSON path with depth five. The [integration manifest](../reference/onboarding-manifest.md) uses string `version: "1.0"`, scoped IDs, labels up to 240, dependencies, sources and owners. Both must remain distinguishable.

1. Retain the manual import unchanged. Add an explicit manifest action using the [pure parser](../../src/integrations/manifest.ts) shared with the onboarding CLI. Accept one strict UTF-8 manifest up to 65,536 bytes and depth 16. Stream the raw JSON with appropriate request authentication or use a bounded multipart form for no-script access. Avoid multiplying bytes through URL encoding. Check proxy and decoded limits independently.
2. Normalize wizard and **equivalent** manifest into one application revision. Keep plan, copy for the enabled visitor languages, primary locale and theme in separately validated settings. The v1 EN/TR manifest is an integration input, never a substitute for reviewed visitor translations. Keep immutable IDs through import. For manual-only legacy pages require a reviewed mapping before converting. Never guess keys from labels or shorten customer text to fit.
3. Validate the application’s assigned staging identifiers, proof, organization, host reservation, independent fallback, component limit and graphed dependencies. Return bounded errors by field path with no raw document. Preview is read-only. Save by current version and compare the entire digest again on submit, approval and apply.

## Acquisition and activation

### F04-01 · Separate customer and workforce identity

- [x] Each identity can be enrolled, suspended and recovered without inheriting an unrelated grant.

**Integration inputs** Pilot baseline · **Regression starting point** [staff-identity](../../tests/staff-identity.test.ts) · [portal-federation](../../tests/portal-federation.test.ts)

Add a unique issuer/subject link per trust realm with explicit account migration evidence and revision. Associate sessions with realm, actor, assurance time, grant version and expiry. Store factor enrollment and recovery separately. Add sign-out, terminate sessions, reverify and administrator-assisted recovery actions. Preserve the first-host staff certificate and existing local access until a qualified cutover.

Compare managed OIDC options against the [identity design](../architecture/production.md#identity-access-and-data-protection) and existing [CX33 controls](../decisions/14-cx33-release.md). Document the chosen issuer, migration and rollback. Use separate clients, origins, sessions and recovery authority. Link accounts by verified issuer and subject with explicit review. Email equality alone cannot transfer ownership. Verify email, QR and same-device authenticator setup, recovery, passkey support, fresh verification and revocation. Keep workforce authentication independent of customer identity.

Qualify device issuance, loss, termination, emergency custody and staff recovery. Preserve current certificate requirements until a reviewed successor applies. Normal staff login never displays a new enrollment secret. Confirm idle and absolute timeouts, resend and attempt budgets, recovery alerts and redaction. Test rotated proofs, expired sessions, staff suspension, cross-portal cookies, a changed issuer and an unavailable identity provider. Preserve emergency publication and subscriber withdrawal.

**Verification case.** Use identical email across two issuers and both portals. Only the explicitly linked subject reaches the workspace. Terminate the session during an open approval and reject the final action. A failed issuer cannot silently fall back to email matching.

### F04-02 · Enable self-registration and admin-assisted onboarding

- [x] Both entry paths create one editable application with the selected plan and language.

**Integration inputs** [F04-01](#f04-01--separate-customer-and-workforce-identity), [F02-01](phase02-monitoring-history-and-api.md#f02-01--register-and-approve-sources) · **Regression starting point** [journey](../../tests/journey.test.ts) · [release-experience](../../tests/release-experience.test.ts) · [onboarding](../../tests/onboarding.test.ts)

Separate `application(id, applicant, offerRevision, state, revision)`, immutable candidate inputs and reviewed ownership references from `pages`. Capture terms version, locale and accepted instant. The stored states are `draft`, `submitted`, `changes`, `declined`, `preparing` and `ready`. Approval records the approver and reservation on the task and moves the application to `preparing`. A corrected submission appends a revision, invalidates prior authority and records a task replacement in the same transaction. The consumer applies the replacement once and rejects older revisions. Admin-assisted creation uses the same owner verification. Before public launch, keep the site invite action available behind the existing admissions policy.

Connect all three offer cards and the finder to a fixed signup destination once enabled. Preserve plan and language across account creation, sign-in, MFA, browser back and resume. Request confirmation for changed or unavailable offers. Collect only required customer, product, contact and terms-version data. Allow authorized staff to create a pending customer and send a bounded owner invitation through the admin UI without editing server configuration. Record origin and prevent duplicate customer records.

Use the same [application contract](../reference/onboarding-manifest.md#customer-import-contract) for wizard and JSON. Show plain-language service examples, permitted targets, plan limits, language choices, field-level repair, diff and private preview. Preserve the last valid revision on malformed, duplicate, oversized or conflicting input. Keep proposed hosts separate from actual bindings. Save a reference, decision status, correction reason, next step and notification. Pending users can read and amend their own application only. Validate J01–J05 including direct workspace access denial.

**Verification case.** For all three plans in EN/TR, compare wizard and manifest digests, imported 240-character labels, 65,536 and 65,537 bytes and a bad duplicate key. An invalid document leaves the previous draft untouched. Repeating submit creates one review task and one customer receipt.

### F04-03 · Review, prove ownership and activate exactly once

- [x] A verified owner receives one usable workspace and one original trial origin after approval.

**Integration inputs** [F04-02](#f04-02--enable-self-registration-and-admin-assisted-onboarding), [F02-02](phase02-monitoring-history-and-api.md#f02-02--operate-two-independent-observers-and-authenticated-intake) · **Regression starting point** [placement](../../tests/placement.test.ts) · [journey-safeguards](../../tests/journey-safeguards.test.ts) · [release-workspace](../../tests/release-workspace.test.ts)

Create one reservation per canonical customer and product lineage with an immutable operation ID, expected application revision, proof version and expiry. After a reviewer recommendation, a distinct approver commits the decision receipt and moves the exact revision to preparing. An authenticated placement receipt must match owner, scope, reservation and reviewed digest. Confirm private readback before the transaction that consumes the reservation, creates the baseline grant, fixes T and persists the activation receipt. Public binding is a separate action. Retry a lost response by ID. Revoke incomplete placement if the owning decision changes.

Build an assigned, searchable admin queue with evidence dates, proof status, changed fields, check results and approve, return or refuse actions. Use verified organization and platform lineage, domain and alias custody, transfer and dispute evidence. Hold ambiguous matches. Test two unrelated customers on shared hosting and two legitimate products of one customer. A new email, rename, plan switch, transfer, deletion or rollback must never reset a consumed trial.

Bind two distinct authorized reviewers to the same immutable application, ownership proof and verification results. An edit, expired check or revoked reviewer invalidates the decision. Authenticate the [placement handoff](../architecture/tenant-provisioning.md) and recheck authority on every effect. Reserve placement, capacity and trial identity, resume by reference, then commit membership, audit, term and notification outbox once. Use an existing shared service for normal onboarding. Verify both portal readbacks, no per-customer deployment and independent public activation.

Before a new grant, owner transfer or term correction, extend [restore validation](../../src/release/validate.ts) and the schema. Backfill canonical platform IDs, legacy owner and promotion attribution, original T, cap and consumed-trial claims. Preserve original beneficiaries on transfer even where the current owner changes. Compare counts across merges and reject ambiguous aliases. Restore one legacy grant before and after transfer with the new validator. Retain legacy checks for older archives. Test that both verified identities resolve to the same consumed lineage without leaking either account.

The installed pilot starts at the first approved page. New applications use [usable private readiness](../decisions/11-customer-applications-and-trials.md). Fix the original T and cap at T + 360 hours. Failed preparation and review time consume nothing. Never restart existing terms during migration. Exercise concurrent reviewers, exhausted capacity, a lost receipt, two workers, partial restoration and an unavailable neighbor. Compare J04–J07 with distinct applicant and reviewer participants.

**Verification case.** On 2027-01-10 at 09:00 UTC private access becomes usable after five days under review. Hard end is 2027-01-25 at 09:00 UTC. Replaying the approval or changing the email cannot change either instant. Verify no public host and no consumed term after an interrupted private preview.

## Team and restricted audiences

### F04-04 · Manage invitations and roles

- [x] Concurrent invitations respect the seat limit and revocation is effective on queued work.

**Integration inputs** [F04-03](#f04-03--review-prove-ownership-and-activate-exactly-once) · **Regression starting point** [journey-operations](../../tests/journey-operations.test.ts) · [release-workspace](../../tests/release-workspace.test.ts)

Store invitation generation, purpose, intended verified account, role set, expiry, state and reservation ID. Serialize capacity by the plan pool, counting distinct principals or pending recipients plus the owner. Replace the seat reservation with membership in one conditional write. A resend invalidates the earlier generation. Resolve roles independently of the selected page's navigation.

Provide send, resend, accept, decline, expire, revoke, replace owner and reassign custodian operations. Bind single-use invitations to intended account, tenant, page, role, issuer and expiration. Count the owner and pending reservations once within the shared seat pool. Show capacity before submission. Release reservations on expiry and enforce the last seat atomically. Separate page roles, billing authority, customer support access and platform duties. Authenticate internal calls and re-evaluate queued work against current grants.

Bootstrap Launch within three seats. Allow private preview while duties are empty and require staffed coverage for public opening. Test competing invites, removal of the last required publisher, cross-page access, mixed roles, stale jobs and revoked exports. Enforce checks on direct routes, list totals, search, files and service calls as well as navigation.

**Verification case.** On Launch with two occupied seats, issue two concurrent invitations for different people. Exactly one reserves the remaining seat. Accept twice, revoke while queued, and try to remove the final required custodian. Verify seat count, grant version and audit history.

### F04-05 · Implement enterprise SSO and private status pages

- [x] A revoked private viewer loses every read path while public pages remain usable.

**Integration inputs** [F04-04](#f04-04--manage-invitations-and-roles), [F03-04](phase03-branding-and-publishing.md#f03-04--add-templates-and-publication-approval) · **Regression starting point** [portal-federation](../../tests/portal-federation.test.ts) · [commercial-portals](../../tests/commercial-portals.test.ts)

Define separate organization SSO configuration, issuer and subject links, private audience grants and session revocation generation. Use a maintained federation adapter with explicit issuer, audience, destination and request correlation. Review enterprise library and metadata approval before adoption. Keep private assets and reports on a separate authenticated origin and store with no shared cache. Require a new reviewed binding for visibility changes. A failed conversion must leave private content inaccessible publicly.

Qualify Scale SAML with an enterprise identity administrator. Verify domain control, metadata changes, role mappings, certificate rollover, sign-out, revocation and recovery before enforcing SSO. Test an identity change and an outage without bypassing staff access controls. Keep a separately governed emergency operator path. Distinguish customer staff from viewers.

Plan one restricted page within the Scale allowance, subject to offer approval. Give its reader a separate authenticated origin and explicit audience membership, expiry, reviewed export and withdrawal. Exclude private content from public snapshots, indexes, caches, feeds, public bulletin, public subscriber jobs and unauthenticated previews. Check links, page titles, redirects, error responses, revoked sessions and restored copies with two tenants. A failed private access check stays closed. Record a customer use case and privacy review before opening R15. Obtain evidence from two authorized enterprise participants for SSO, restricted membership, allowed export and subsequent revocation. Keep R15 open until then.

**Verification case.** Exercise two synthetic organizations, same email and different issuers. Remove a viewer while a report is open, then request the page, direct attachment and export again. All three deny access. Include logout, identity outage and certificate rollover. Add new SAML cases since the available OIDC tests cannot prove SAML behavior.

## License, help and exit

### F04-06 · Operate the customer portfolio

- [x] Portfolio data, deadlines and bounded term corrections match the permission matrix.

**Integration inputs** [F04-03](#f04-03--review-prove-ownership-and-activate-exactly-once), [F04-04](#f04-04--manage-invitations-and-roles) · **Regression starting point** [journey-operations](../../tests/journey-operations.test.ts) · [release-workspace](../../tests/release-workspace.test.ts)

Track `termId, originT, hardEnd, effectiveEnd, kind, version`. Separate commercial expiry from authorized public retirement before enabling term corrections. During grace recheck host proof and keep withdrawal accessible. Never extend an expired or disputed host claim. Use half-open UTC validity. Model trial adjustments as reviewed append-only decisions with reason and before/after values. Keep campaign and sponsor grants distinct. Index renewal queues by status, next action, ID. Schedule reminders by term, effective revision and milestone. Recheck at dispatch. Use the current pilot’s contract until F05-01 supplies the versioned agreement. Require the F04-03 migration and validator for bounded effective dates before permitting corrections. Validate `T < effectiveEnd ≤ hardEnd`, fresh independent approval and a currently active term at commit. Reconcile pending reminders on restore.

Give owners and authorized staff paged views of trial time, commercial term, sponsorship, plan, usage, DNS, publication, approaching expiry, closed accounts and payment exceptions. Explain the effective date, reason and next action. Require independent approval and audit for bounded trial corrections. Shortening or restoring within the original unexpired cap cannot issue a second trial. Keep campaign days, sponsorship and paid time separate. Deduplicate reminders. Connect financial status via the phase 05 contract. Exercise exact expiry, daylight changes, restored history, downgrade conflicts and stale approvals.

**Verification case.** Shorten a live 360-hour term by one day and restore that day under separate approvals. Reject the next second above the cap, changes at expiry and a second confirmation. A previously queued reminder for the shortened term is discarded.

### F04-07 · Resolve support cases across both portals

- [x] The customer and support operator can resolve a case without exposing internal notes.

**Integration inputs** [F04-04](#f04-04--manage-invitations-and-roles) · **Regression starting point** [release-contact](../../tests/release-contact.test.ts) · [journey-operations](../../tests/journey-operations.test.ts)

Keep anonymous `contacts` separate from verified `cases`. Create explicit verified linkage only after authorization. Append public replies and internal notes with different visibility types. A customer projection selects public entries before pagination. Define assignment, case version, response target, pause reason and next action. Use stable cursor ordering by due time and ID. Notify with a reference and authenticated link only. Store the agreed response calendar with each entitlement.

Preserve the rate-limited, text-only contact form and topic routing. Add verified customer cases with references, reply threads, assignee, queue age, response target, escalation, waiting reason, closure and reopening. Distinguish unverified inbound inquiries from authenticated requests. Never link history on unverified email alone. Separate internal notes and customer replies in storage, templates, notifications and exports. Gate assistance by purpose, customer, duration and actor. Record the end of access and keep an audit trail.

Agree business hours, Team priority, Scale agreements, escalation and backup staffing with operations. Extend the bilingual guide with tutorials, examples, error recovery and links to permitted actions. Test high-volume filters, overdue cases, delayed replies, role changes, private note exclusion and a support operator unable to see financial fields. Measure list budgets and resolution times.

**Verification case.** Open a contact, prove ownership and create a linked case. Insert a private note between two customer replies. Check transcript, result counts, search, notification, audit and export under both roles. Reassign during reply and reject the previous owner's stale action.

### F04-08 · Migrate, export and leave safely

- [x] A customer can reverse an import and leave without restoring stale access or consent.

**Integration inputs** [F04-05](#f04-05--implement-enterprise-sso-and-private-status-pages), [F04-06](#f04-06--operate-the-customer-portfolio), [F04-07](#f04-07--resolve-support-cases-across-both-portals), [F03-05](phase03-branding-and-publishing.md#f03-05--schedule-maintenance), [F01-03](phase01-subscriptions-and-notifications.md#f01-03--preferences-unsubscribe-and-deletion) · **Regression starting point** [journey-operations](../../tests/journey-operations.test.ts) · [commercial-agreements](../../tests/commercial-agreements.test.ts)

Use a staged batch keyed by scope, source, digest and external record ID. Store import mapping, evidence, row errors and the generated report IDs. Apply as historical revisions with notification disabled. Reverse only unchanged imported rows. Hold later edits for manual reconciliation. Bind export grants to scope, file digest, actor, expiry and one redemption. Record retirement fences before host withdrawal, secret revocation, retention processing and final receipt.

Preview scoped history mappings, source provenance, incompatible data and quota impact. Apply approved editorial history to the active timeline once with a reversible batch ID. Keep imported material out of measured minutes and notifications. Validate subscriber consent transfer separately. Missing evidence cannot create a subscription. Require ownership recovery, fresh authorization, audited one-use exports, expiry and deletion review. On cancellation or retirement revoke grants, retire host and credentials, purge projections and verify no stale alias. Preserve required withdrawal, suppression and consumed-trial evidence. Repeat J14 after partial failure and recovery.

**Verification case.** Import twice, modify one imported report, then reverse. Untouched rows disappear once, the edited row is held and no measured slot changes. Restore from before cancellation. The independent retirement record denies the old hostname and preserves unsubscribe rights.

## Exit and reversal

Run [J01–J12 and J14](../evidence/verification.md#commercial-journey-cases) with two organizations, independent staff and a second reader. Rehearse one applicant, a returning customer, a restricted viewer, a support operator and a revoked publisher. Verify exact duty separation in each interface. Apply the [common checks](current.md#implementation-and-review). Repeat provider-dependent cases in phase 06.

On failure disable the affected entry or integration, keep application references, restore reviewed access configuration, revoke suspect sessions and reconcile placement, consent and license history before retrying. Never fall back from a private page to a public copy.

**Trace.** A1.3–A1.4, A2.1–A2.3, A3.1–A3.3 · R02, R09, R11, R15 · P1-HOST, P2-PROOF, P3-TRANSPORT, P3-REVIEW, P4-CONTROL, P4-USABILITY, P5-OPS, P5-EXIT.
