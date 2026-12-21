# 04 · Customer onboarding, access, licenses and support

[Current plan](current.md) · High · Identity, product, support and operations · [Next phase](phase05-billing-and-commercial-operations.md)

**Outcome.** A new customer can apply from the website, correct an application, verify ownership, create an approved workspace and run it by role. An operator can resolve a request without inheriting customer access.

The release uses [preconfigured accounts](../../src/release/access.ts), [setup review](../../src/release/setup.ts), [roles](../../src/release/navigation.ts) and a [contact inbox](../../src/release/contact.ts). Port tested behavior from the [journey candidate](../evidence/journey-evidence.md) into production workflows. Reuse [F01-01](phase01-subscriptions-and-notifications.md#f01-01--freeze-the-release-baseline-and-page-identity) identifiers, [F02-01](phase02-monitoring-history-and-api.md#f02-01--register-and-approve-sources) verification and [F03-04](phase03-branding-and-publishing.md#f03-04--add-templates-and-publication-approval) publication duties. Start identity and proof design in parallel with phase 01. Keep invitation-only entry available until public signup is qualified.

## Acquisition and activation

### F04-01 · Separate customer and workforce identity

- [ ] Each identity can be enrolled, suspended and recovered without inheriting an unrelated grant.

Compare managed OIDC options against the [identity design](../architecture/production.md#identity-access-and-data-protection) and existing [CX33 controls](../decisions/14-cx33-release.md). Document the chosen issuer, migration and rollback. Use separate clients, origins, sessions and recovery authority. Link accounts by verified issuer and subject with explicit review. Email equality alone cannot transfer ownership. Verify email, QR and same-device authenticator setup, recovery, passkey support, fresh verification and revocation. Keep workforce authentication independent of customer identity.

Qualify device issuance, loss, termination, emergency custody and staff recovery. Preserve current certificate requirements until a reviewed successor applies. Normal staff login never displays a new enrollment secret. Confirm idle and absolute timeouts, resend and attempt budgets, recovery alerts and redaction. Test rotated proofs, expired sessions, staff suspension, cross-portal cookies, a changed issuer and an unavailable identity provider. Preserve emergency publication and subscriber withdrawal.

### F04-02 · Enable self-registration and admin-assisted onboarding

- [ ] Both entry paths create one editable application with the selected plan and language.

Connect all three offer cards and the finder to a fixed signup destination once enabled. Preserve plan and language across account creation, sign-in, MFA, browser back and resume. Request confirmation for changed or unavailable offers. Collect only required customer, product, contact and terms-version data. Allow authorized staff to create a pending customer and send a bounded owner invitation through the admin UI without editing server configuration. Record origin and prevent duplicate customer records.

Use the same [application contract](../reference/onboarding-manifest.md#customer-import-contract) for wizard and JSON. Show plain-language service examples, permitted targets, plan limits, language choices, field-level repair, diff and private preview. Preserve the last valid revision on malformed, duplicate, oversized or conflicting input. Keep proposed hosts separate from actual bindings. Save a reference, decision status, correction reason, next step and notification. Pending users can read and amend their own application only. Validate J01–J05 including direct workspace access denial.

### F04-03 · Review, prove ownership and activate exactly once

- [ ] A verified owner receives one usable workspace and one original trial origin after approval.

Build an assigned, searchable admin queue with evidence dates, proof status, changed fields, check results and approve, return or refuse actions. Use verified organization and platform lineage, domain and alias custody, transfer and dispute evidence. Hold ambiguous matches. Test two unrelated customers on shared hosting and two legitimate products of one customer. A new email, rename, plan switch, transfer, deletion or rollback must never reset a consumed trial.

Bind two distinct authorized reviewers to the same immutable application, ownership proof and verification results. An edit, expired check or revoked reviewer invalidates the decision. Authenticate the [placement handoff](../architecture/tenant-provisioning.md) and recheck authority on every effect. Reserve placement, capacity and trial identity, resume by reference, then commit membership, audit, term and notification outbox once. Use an existing shared service for normal onboarding. Verify both portal readbacks, no per-customer deployment and independent public activation.

Today the first approved page starts the clock. Implement the [target start at usable private readiness](../decisions/11-customer-applications-and-trials.md) before automated admissions. Fix the original T and cap at T + 360 hours. Failed preparation and review time consume nothing. Never restart existing terms during migration. Exercise concurrent reviewers, exhausted capacity, a lost receipt, two workers, partial restoration and an unavailable neighbor. Compare J04–J07 with distinct applicant and reviewer participants.

## Team and restricted audiences

### F04-04 · Manage invitations and roles

- [ ] Concurrent invitations respect the seat limit and revocation is effective on queued work.

Provide send, resend, accept, decline, expire, revoke, replace owner and reassign custodian operations. Bind single-use invitations to intended account, tenant, page, role, issuer and expiration. Count the owner and pending reservations once within the shared seat pool. Show capacity before submission. Release reservations on expiry and enforce the last seat atomically. Separate page roles, billing authority, customer support access and platform duties. Authenticate internal calls and re-evaluate queued work against current grants.

Bootstrap Launch within three seats. Allow private preview while duties are empty and require staffed coverage for public opening. Test competing invites, removal of the last required publisher, cross-page access, mixed roles, stale jobs and revoked exports. Enforce checks on direct routes, list totals, search, files and service calls as well as navigation.

### F04-05 · Implement enterprise SSO and private status pages

- [ ] A revoked private viewer loses every read path while public pages remain usable.

Qualify Scale SAML with an enterprise identity administrator. Verify domain control, metadata changes, role mappings, certificate rollover, sign-out, revocation and recovery before enforcing SSO. Test an identity change and an outage without bypassing staff access controls. Keep a separately governed emergency operator path. Distinguish customer staff from viewers.

Plan one restricted page within the Scale allowance, subject to offer approval. Give its reader a separate authenticated origin and explicit audience membership, expiry, reviewed export and withdrawal. Exclude private content from public snapshots, indexes, caches, feeds, public bulletin, public subscriber jobs and unauthenticated previews. Check links, page titles, redirects, error responses, revoked sessions and restored copies with two tenants. A failed private access check stays closed. Record a customer use case and privacy review before opening R15.

## License, help and exit

### F04-06 · Operate the customer portfolio

- [ ] Portfolio data, deadlines and bounded term corrections match the permission matrix.

Give owners and authorized staff paged views of trial time, commercial term, sponsorship, plan, usage, DNS, publication, approaching expiry, closed accounts and payment exceptions. Explain the effective date, reason and next action. Require independent approval and audit for bounded trial corrections. Shortening or restoring within the original unexpired cap cannot issue a second trial. Keep campaign days, sponsorship and paid time separate. Deduplicate reminders. Connect financial status via the phase 05 contract. Exercise exact expiry, daylight changes, restored history, downgrade conflicts and stale approvals.

### F04-07 · Resolve support cases across both portals

- [ ] The customer and support operator can resolve a case without exposing internal notes.

Preserve the rate-limited, text-only contact form and topic routing. Add verified customer cases with references, reply threads, assignee, queue age, response target, escalation, waiting reason, closure and reopening. Distinguish unverified inbound inquiries from authenticated requests. Never link history on unverified email alone. Separate internal notes and customer replies in storage, templates, notifications and exports. Gate assistance by purpose, customer, duration and actor. Record the end of access and keep an audit trail.

Agree business hours, Team priority, Scale agreements, escalation and backup staffing with operations. Extend the bilingual guide with tutorials, examples, error recovery and links to permitted actions. Test high-volume filters, overdue cases, delayed replies, role changes, private note exclusion and a support operator unable to see financial fields. Measure list budgets and resolution times.

### F04-08 · Migrate, export and leave safely

- [ ] A customer can reverse an import and leave without restoring stale access or consent.

Preview scoped history mappings, source provenance, incompatible data and quota impact. Apply approved editorial history to the active timeline once with a reversible batch ID. Keep imported material out of measured minutes and notifications. Validate subscriber consent transfer separately. Missing evidence cannot create a subscription. Require ownership recovery, fresh authorization, audited one-use exports, expiry and deletion review. On cancellation or retirement revoke grants, retire host and credentials, purge projections and verify no stale alias. Preserve required withdrawal, suppression and consumed-trial evidence. Repeat J14 after partial failure and recovery.

## Exit and reversal

Run [J01–J12 and J14](../evidence/verification.md#commercial-journey-cases) with two organizations, independent staff and a second reader. Rehearse one applicant, a returning customer, a restricted viewer, a support operator and a revoked publisher. Verify exact duty separation in each interface. Apply the [common checks](current.md#implementation-and-review). Repeat provider-dependent cases in phase 06.

On failure disable the affected entry or integration, keep application references, restore reviewed access configuration, revoke suspect sessions and reconcile placement, consent and license history before retrying. Never fall back from a private page to a public copy.

**Trace.** A1.3–A1.4, A2.1–A2.3, A3.1–A3.3 · R02, R09, R11, R15 · P1-HOST, P2-PROOF, P3-TRANSPORT, P3-REVIEW, P4-CONTROL, P4-USABILITY, P5-OPS, P5-EXIT.
