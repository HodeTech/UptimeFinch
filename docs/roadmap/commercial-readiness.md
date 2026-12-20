# Roadmap to a commercial UptimeFinch release

**2026-12-20 · Design recorded, implementation pending for the new journey.** [PR #1](https://github.com/HodeTech/UptimeFinch/pull/1) and the [Helsinki release](../reviews/helsinki-uat-2026-12-20.md) are the baseline. [Start here](README.md) for the summary. This file owns the active checklist. [Owner direction](../reviews/owner.md#customer-journey-and-trials) · [Design review](../reviews/customer-journey.md) · [Acceptance cases](verification.md#commercial-journey-cases)

## Work packages

Use seven customer outcomes in order. Each phase reuses tested capabilities. Do not reopen the [25 pilot tasks](tasks.md) or [five commercial deliveries](commercial-implementation.md#local-review-evidence). An existing fixture provides a starting point, never an automatic production pass. Retain current UAT while the new path is gated. Build with isolated fixtures before provider access. Keep site signup links disabled outside an authorized test until the complete downstream path is ready.

| Previous outstanding work | Current home |
| --- | --- |
| Owner UAT, Sonar coverage and maintenance triage | P1, with regression cases in P2–P5 |
| Former Phase 1 · runtime, identity, shared capacity, independence and recovery | P1 comparison and trust design, P3 placement, P6 hosted qualification |
| Former Phase 2 · portals, setup, signals, publishing, accessibility | P1–P4, P5 support and field controls, P6 representative qualification |
| Former Phase 3 · live signals, consent and sponsored pilots | P4 workflow, P5 metering, P6 acceptance with R01–R13 and H1–H7 |
| Former Phase 4 · billing, migration, exit, paid pilot and conditional expansion | P5 provider-independent lifecycle, P7 provider and release, R14–R16 decisions |

## Delivery phases

Execute P1 → P2 → P3 → P4 → P5 → P6 → P7. Start target-runtime, identity, privacy, DNS, sender, accessibility and payment-provider discovery in P1. Independent environment or vendor lead time need not block local fixture work. No public opening follows automatically from a phase. Record **In progress** when execution begins, **Blocked** with owner and missing evidence and **Complete** only with dated scope-appropriate results. Use the [release template](../templates/release.md) for hosted decisions.

### P1 · Website and verified accounts

**Next · Product, identity and platform.** [Signup design](../product/customer-journey.md#site-and-signup) · [Access](../reference/access.md) · [Hosting options](../architecture/commercial-deployment.md)

- [x] Deploy separate customer and workforce sign-in and MFA to [private test](../reviews/helsinki-uat-2026-12-20.md#after-activation). Verify existing placement, setup, appearance, transfer and plan views.
- [x] Document the journey and [locally verify the bilingual plan previews](../reviews/customer-journey.md#local-evidence). Keep the current private-test boundary visible.
- [ ] Record [owner UAT](../runbooks/helsinki-uat.md) on both languages, independent approval, first enrollment, isolation and incident preview. Turn friction into reproducible acceptance tests. Import Node coverage into SonarCloud, triage the [258 baseline maintenance items](../reviews/helsinki-uat-2026-12-20.md#release-identity) by risk and frequency and resolve release blockers.
- [ ] Compare edge first with portable on the same replay, region, transaction, restore, cost and capacity cases. Record the candidate, environment boundaries, dependency inventory, approval owners and open qualification work. Design identity, mail and recovery custody before enabling a real account.
- [ ] Build shared accessible EN/TR controls, plan and locale handoff, returning-user path, email challenge, QR/manual authenticator enrollment, session rotation, recovery and restricted applicant access. Test account-message failures with a sink. Keep privileged workforce authentication separate.

**Exit · J01–J02.** An applicant can select any plan and securely reach only their own draft context on a test origin. Expired verification and interrupted signup recover without duplicate accounts. No trial, payment or workspace is issued.

### P2 · Guided setup and eligibility

**Planned · Product and integration · Requires P1 applicant sessions.** [Wizard](../product/customer-journey.md#setup-wizard) · [Import](../reference/onboarding-manifest.md#customer-import-contract) · [ADR-11](../decisions/11-customer-applications-and-trials.md)

- [ ] Create revisioned applications, wizard, scoped v1 template, single-file import, cross-field errors, plan limits, normalized diff, private EN/TR preview and draft recovery. Separate requested production settings from staging scope.
- [ ] Implement customer and platform matching, alias history, ownership proof, ambiguous-match review, claim uniqueness, the 360-hour invariant and restore fences. Review data minimization and deletion before real matching.
- [ ] Submit to a durable outbox. Implement application-only read, edit, correction and resubmission with version checks and localized receipts. Test against a queue double before linking the two portals.

**Exit · J03–J05.** Guided and imported setups produce the same authorized candidate. A rejected file keeps the old draft. An email change cannot obtain a second claim. No network checks run from a form.

### P3 · Review and activation

**Planned · Workforce and platform · Requires P2 frozen revisions.** [Review screen](../product/portal-workspaces.md#review-and-automatic-checks) · [Handoff](../decisions/11-customer-applications-and-trials.md#handoff-and-concurrency) · [Provisioning](../architecture/tenant-provisioning.md)

- [x] Reuse the [local registry, per-environment placement, reservations, independent approval and retry](commercial-implementation.md#local-review-evidence). Both private test stores were upgraded.
- [ ] Connect management submissions to a scoped inbox. Add searchable queues, assignments, redacted diffs, safe check evidence, correction, refusal, independent approval, stale decision protection and recovery. Qualify authorized checks with isolated observers and synthetic targets first.
- [ ] Resume placement by reference, bind verified initial owners, record approved nominations and unresolved duties, commit commercial start at usable private readiness and deliver account notifications. Keep DNS, live signals, publication and real sends separately held.
- [ ] Show verified, pending and failed outcomes on both sides. Rehearse lost acknowledgments, superseded revisions, capacity exhaustion, revoked review authority and duplicate activation across two organizations.

**Exit · J04–J07.** One application reaches one reviewed workspace and one eligible trial. A correction stops the old approval. A temporary failure consumes no trial time before readiness.

### P4 · Customer operations

**Planned · Customer product, integration and communications · Requires P3 activated membership.** [Workspace](../product/portal-workspaces.md#management-portal) · [Experience](../product/commercial-experience.md) · [Delivery](../reference/delivery.md)

- [x] Reuse [branding, groups, incident links](commercial-implementation.md#local-review-evidence) and [hosted EN/TR overview and 30/90-day history](../reviews/helsinki-uat-2026-12-20.md#after-activation).
- [ ] Deliver role-specific daily work, invitations, seat reservations, grant review and recovery. Support locale defaults, fallback, brand preview, versions, DNS/TLS, bulletin, authorized manifest updates, first private signal and credential rotation.
- [ ] Complete EN/TR workflows for incidents, planned maintenance, titles, templates, preview, audience, approvals, correction history, conflicts and distinct publication and delivery outcomes. Show scoped subscriber and sender health, consent, preferences, export review and opt-out.
- [ ] Verify both management workspaces publishing to their own bound test readers. Use a separate dynamic test candidate. The current Helsinki export is fixed. Check long names, unknown intervals, failed DNS, withdrawal, keyboard, mobile, slow network and language switching.

**Exit · J08–J10.** A Launch team can establish the required roles within three seats, rehearse and correct an incident on the intended page and observe scoped delivery with a sink. A second customer remains unaffected.

### P5 · Customer portfolio and billing operations

**Planned · Operations, finance and support · Requires P3 terms and P4 permissions.** [Admin screens](../product/portal-workspaces.md#admin-portal) · [Billing](../product/billing-lifecycle.md) · [Migration](../runbooks/commercial-onboarding.md#migration-and-handoff)

- [x] Reuse [local sponsored Scale agreements, quota checks, Team lifecycle and public transfer preview](commercial-implementation.md#local-review-evidence).
- [ ] Deliver the permission-filtered customer directory, trial and license calendar, audited bounded adjustments, closed accounts, support queues and replies, time-limited assistance and audit. Enforce field access on totals, searches, exports and jobs.
- [ ] Build the provider-independent agreement, usage, invoices, current and forecast amounts, payment history, grace, retries, cancellation and correction ledgers with a simulator. Rehearse usage reconciliation, provider outage and term expiry. Show the correct customer and finance views.
- [ ] Deliver reviewed import apply for public components, incidents and maintenance with provenance and idempotency, separate subscriber consent review, scoped exports, downgrade, offboarding and rollback. Preserve legitimate public, recovery, deletion and withdrawal access.

**Exit · J07 and J11–J14.** Finance reconciles a failed renewal while support resolves a separate case without financial access. A billing event cannot republish a retired page. Provider selection is unnecessary for this phase.

### P6 · Hosted qualification and sponsored pilots

**External gates open · Platform, privacy, release and product owners · Requires P1–P5 candidate.** [Verification](verification.md) · [Assurance](../architecture/commercial-assurance.md) · [Sponsorship](../product/commercialization.md#internal-hodetech-campaign)

- [ ] Qualify the selected runtime, approved cost, quotas, regional placement, independent staging and production, scoped jobs, migration and partial retry under load. Demonstrate neighboring reads and publication during a burst and isolated restore. Qualify production issuers, strong workforce MFA, recovery, scoped service credentials and ASVS evidence.
- [ ] Verify independent reader and bulletin, expired snapshots, two observers, domain control, DNS/TLS, outside reads, writer and identity loss, rollback, recovery and host retirement. Validate both languages, keyboard, representative screen readers, comprehension, load and active setup time.
- [ ] Approve privacy, account sender and subscriber sender separately. Qualify real consent, enrollment, preferences, suppression, verified withdrawal, delivery feedback, ambiguous sends, accepted usage, export and deletion across restore. Keep live sends separately authorized.
- [ ] Obtain approved zero-charge Scale sponsorships, assign funding owners and meter separately. Qualify **Relavium first** with actual paired Portal revisions, H1–H7, R01–R12, named duty coverage and separate opening readback. Record first-period usage, cost, support, false alarms, publication and delivery latency before proceeding.
- [ ] Then qualify **LearnStack** against R13 with approved classroom aggregates, suppression, independent product owners, unaffected controls, retirement and restore. Record operating results and the paid pilot recommendation.

**Exit · J15, R01–R13 and H1–H7.** Both sponsors have independent evidence and approved operational scope. No paid activation until separately authorized.

### P7 · Payment provider and paid release

**Provider pending · Owner, finance, integration and release · Requires P5 adapter contract and P6 acceptance for collection.** [Provider handoff](../product/billing-lifecycle.md#provider-handoff) · [Pricing tests](../product/commercialization.md#unit-economics-and-pricing-tests)

- [ ] Confirm seller, markets, tax, currency, processor, terms, support, price revisions and approved trial availability. Map sandbox checkout or invoices, authentication, callbacks, settlements, disputes, refunds and cancellation. Verify real integration behavior, migration rehearsal and rollback in sandbox before collection.
- [ ] Obtain approval for an assisted paid Team pilot. Test explicit conversion, renewal, recovery, cancellation, customer support, receipt and restoration. Measure actual contribution, support burden, acquisition and retention against the pricing hypotheses.
- [ ] Qualify wider availability by offer. Confirm website claims, localized terms and privacy, indexing, support and production sign-in. Change preview actions to the matching management signup destination only after end-to-end readback. Verify all three trials and separate paid Launch and Scale readiness.
- [ ] Record an adopt, defer or reject decision with evidence for R14 feeds, R15 restricted audiences and channels, R16 performance charts, embeds, connectors, richer branding and advanced Scale features. Keep buyer-dependent extensions outside the required paid pilot scope.

**Exit · J16.** A named owner records the release audience, evidence, financial reconciliation, operating limits and rollback. No automatic general availability.

## Feature order

| Priority | Features | Decision rule |
| --- | --- | --- |
| **Before first paid Team activation · P1–P7** | Independent reader and bulletin, verified domains and live observations, separate portals, MFA and role controls, guided setup and manifest, branded accessible public pages, durable incident links and templates, planned maintenance, scoped verified email, basic delivery and audit records, assisted import/export, billing, retention and cancellation. | A customer can rehearse every contracted flow and reverse the change safely. Required accessibility, trust and commercial evidence pass. Each workspace remains within its scope during another workspace's failure or surge. |
| **Expansion with buyer evidence · P7** | Public feed after R14, lightweight public embed, one monitored integration or reviewed destination, deeper reports and branding. | Use the same sanitized state and generation as the public reader. Keep embeds optional in the product. Validate ownership, scope, revocation, egress, queues and replay for push channels. Benchmark adoption and cost before widening. |
| **Scale qualification** | Staff SAML, separate private reader and audiences, richer audit export, optional sender or data-region controls, negotiated recovery and support. | Qualify restricted access, logout and cache separation, private exports, and operational obligations independently. Keep enterprise commitments conditional on actual capacity and custody. |
| **Discovery only** | SCIM, private-location runners, public performance charts, full on-call orchestration, RUM, white-label reseller mode, per-school or per-account dashboards. | Revisit when named buyers have a use case and willingness to fund the work. Require architecture, privacy, policy and cost review before change. |

## What can be reused

| Surface | Demonstrated in the reference | Required to serve paying customers |
| --- | --- | --- |
| Public page | EN/TR status, 90/30-day strips, service detail, history filters, maintenance, independent fallback and v1 current-state JSON. Local browser flows pass. | Supported production reader, verified global hostname binding and certificate renewal, customer branding and component configuration, representative accessibility and localized journeys. Baseline discovery should confirm which reports customers need to export. |
| Monitoring and intake | M1 evaluates registered probe votes and aggregate outcomes. Synthetic scope, replays, late evidence and withdrawal are tested. | Two independently operated live runners, safe target validation and egress, actual Portal and classroom emitters, quotas and fairness under a noisy customer, active health and cost monitoring. |
| Integration setup | Strict JSON manifest, local registration rehearsal with two product fixtures and a third generic product, duplicates and wrong-scope cases in the test suite. | Customer-owned draft, plan-aware validation, scope and credential approval, immutable revision, drift and apply controls, ownership proofs, production authorization and safe rollback. |
| Customer management portal | A dedicated local entry point supports scoped MFA, enrollment and recovery, manifest drafts, staged evidence, appearance, public-data transfer, plan usage and the existing publishing and delivery controls. | Hosted identity, guided producer rotation and reviewed manifest apply, provider delivery visibility, complete EN/TR operator journeys and representative accessibility acceptance. |
| HodeTech back office | A separate local process and workforce registry support an audited approval and resume queue. Customer and workforce sessions are denied on the other portal. | Hosted workforce identity and recovery, scoped operational credentials, production reconciliations and purpose-bound support workflows. |
| Subscriber lifecycle | Synthetic page and service consent, verification, preference, opt-out, deletion, send intents, hold and retry reconciliation. Runtime uses a local mail sink and synthetic addresses. | Approved real email handling, provider adapter, verified sender and feedback, opt-out priority, staffing and abuse drills, processor review, secure contact import/export with proof and implemented retention procedures. |
| Billing and support | Local catalog, zero-charge sponsor agreements, fixture billing reconciliation, quotas and an organization plan view. | Authorized payment adapter and processor, provider-accepted email ledger, contractual period and support workflows, approved checkout or invoicing, actual cost and paid pilot evidence. |
| Continuity | Synthetic isolated stores, restore, loss and rollback rehearsals. | Qualified hosted deployment, independent reader and bulletin, separately authenticated operators, actual recovery under load and durable consent evidence across restore. |

## Release and rollback criteria

Before expanding the audience, require the baseline [pilot gates](verification.md) and the commercial additions below:

- **Integration and isolation.** Test two organizations using duplicate page aliases, Turkish and English with untranslated-copy fallback, wrong bindings and rotated grants, stale configuration and billing scoped to an unrelated organization. Verify probe ownership, callback provenance, resource limits, disabled keys, host claims and imported contacts. Review actual Portal and LearnStack versions, map and evidence before attributing live results.
- **Product and accessibility.** Run complete EN/TR public and staff journeys with representative operators, keyboard and screen-reader users. Confirm error repair, privacy requests, scheduled maintenance, partial impact, explicit unknown coverage and access without product sign-in. Browser checks of the local reference are smoke evidence.
- **Capacity and cost.** Exercise the [operating load cases](../architecture/operations.md#capacity-and-alarms) and validate end-to-end limits with the proposed plan envelopes and bursts. Measure tenant-specific backpressure, time to publish, oldest due delivery, provider certainty, cold read behavior, recovery and cost per workspace. Use observed charge records and support time. Keep missing checks visible.
- **Continuity, consent and billing.** Fail the primary publisher path during an incident, keep fallback working, restore a checkpoint with independent revocation and removal records, and test billing and mail provider outages. Preserve existing incident reading, alternate publishing and withdrawal. Reconcile any uncertain deliveries before repeating them. Review tax and terms with the responsible seller and finance owner before collection.

Hold activation on unauthorized disclosure, false healthy state, unresolved consent or ownership evidence, absent duty coverage, a mismatched candidate or an unqualified provider. Roll back to the prior compatible reader and approved map, pause incompatible emitters and hold uncertain sends. Preserve public updates and the independent opt-out and deletion routes. Reconcile billing corrections within the billing system. Assign a release owner and alternates and record authority separately for each environment and each effect. Use the [release procedure](../runbooks/release.md).

| Commercial risk | Earliest signal | Response and owner |
| --- | --- | --- |
| Incident load spikes intake, page reads and outbound mail at once | Per-organization queue age, delayed projection, retries or increasing provider refusals | Reliability isolates the workload and protects publication and opt-out. Delivery pauses uncertain work and reconciles the intended audience. |
| A customer tier quietly costs more than it earns | Support time or provider cost falls outside the capacity scenario | Finance and product narrow future limits or reprice with notice. Preserve contractual service and review the transition for existing customers. |
| Customers choose a low-cost monitoring tool instead | Demo recipients cannot name a problem solved by scoped evidence or independent publication | Product validates the buyer and use case before acquisition spend. Reduce the sales scope if buyers only need basic checks. |
| A support or migration operation crosses tenant or consent scope | Unmatched owner, unexpected export result, unknown suppression status or missing evidence | Security and privacy staff hold the operation and verify scope. Prevent replay and require a reviewed recovery. |
| A supplier outage interrupts critical publishing or source data | Independent read or recovery drill exposes a shared dependency | Platform verifies the alternate publisher and fallback provider. Preserve unknown time and rerun the drill before activation. |

## Effort and decisions

**Historical four-phase estimate.** The figures below predate self-registration, verified platform matching, the application queue, full portfolio and support screens and the payment ledger. Re-estimate P1–P7 after the P1 runtime and user-flow review, separating vendor and operating-period waits.

Original uncommitted planning range in person-days — production foundation 18–30, tenant setup 12–20, delivery/privacy 10–18, plans/billing 12–20, internal qualification 12–22, external design partners 6–12, sales/review 4–8. Total **74–130**, or **89–156** with a rounded 20% reserve. At eight focused person-days per week across two generalists this is **12–20 weeks of effort capacity**, before procurement, customer feedback, approval waits or the operating-period observation window. No headcount, budget or calendar launch date is committed. Advanced Scale qualification requires its own estimate. The [original pilot estimates](README.md#original-pilot-estimates) provide the historical comparison.

Resolve the following before spending or opening:

| Decision | Accountable role and evidence |
| --- | --- |
| Seller, initial countries, invoice and checkout model | Owner and finance select the contracting entity, supported markets and payment flow, with the appropriate review of tax, refund and terms obligations. |
| Hosting, monitors, custody and sender | Platform and operations present target-runtime replay, cost and restore checks, suitable data placement, sender eligibility and verified duty coverage. |
| Retention, exports, education boundary and processor terms | Privacy and product owners record approved retention, suppression and deletion, processors and contact and cohort limits. |
| Package limits, support and internal subsidy | Product and finance approve package revision, expected contribution, reserved capacity and the separate HodeTech funding owner. |
| Public or paid release | HodeTech release owner confirms evidence, consent and billing controls and separately authorizes each opening. Both product owners accept their own readiness. |
