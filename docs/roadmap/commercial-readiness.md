# Roadmap to a commercial UptimeFinch release

**2026-12-20 · Local journey candidate implemented through billing and exit. Hosted and paid acceptance open.** [PR #1](https://github.com/HodeTech/UptimeFinch/pull/1) and the [Helsinki release](../reviews/helsinki-uat-2026-12-20.md) are the baseline. [Start here](README.md) for the summary. This file owns the active checklist. [Owner direction](../reviews/owner.md#customer-journey-and-trials) · [Design review](../reviews/customer-journey.md) · [Acceptance cases](verification.md#commercial-journey-cases)

**Engineering progress · 2026-12-21.** The [A1–A5 evidence record](production-evidence.md) covers local implementation, repeatable checks and the next external decisions. All 19 acceptance rows remain open. The [cross-reference](production-architecture.md#commercial-traceability) maps the stable IDs on the 19 open rows below to engineering deliverables. Preserve those IDs when a row closes. Record acceptance here with its evidence and scope.

The [production release log](master-release.md) tracks the latest implementation. Customer intake, role-based contact, manual publication, workspace controls, a first-month quote and separate service grants are available in the release candidate. Hosted proof, real delivery, billing and acceptance remain tracked below.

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

See [dated evidence by J case](journey-evidence.md) and [exercise the candidate](../runbooks/journey.md). A checked local row records synthetic implementation or a named rehearsal. Open rows retain the work required for complete acceptance. The current deployment does not automatically include this candidate.

Accept outcomes in order from P1 through P7. Start target-runtime, identity, privacy, DNS, sender, accessibility and payment-provider discovery in P1. Independent environment or vendor lead time need not block local fixture work. No public opening follows automatically from a phase. Record **In progress** when execution begins, **Blocked** with owner and missing evidence and **Complete** only with dated scope-appropriate results. Use the [release template](../templates/release.md) for hosted decisions.

### P1 · Website and verified accounts

**Local candidate · Product, identity and platform.** [Signup design](../product/customer-journey.md#site-and-signup) · [Access](../reference/access.md) · [Hosting options](../architecture/commercial-deployment.md)

- [x] Deploy separate customer and workforce sign-in and MFA to [private test](../reviews/helsinki-uat-2026-12-20.md#after-activation). Verify existing placement, setup, appearance, transfer and plan views.
- [x] Document the journey and [locally verify the bilingual plan previews](../reviews/customer-journey.md#local-evidence). Keep the current private-test boundary visible.
- [x] Generate TypeScript LCOV in CI and keep the PR artifact. Pin an optional project scanner and [triage the available sample](journey-evidence.md#runtime-comparison-and-quality-follow-up).
- [ ] **P1-UAT** · Record [owner UAT](../runbooks/helsinki-uat.md) in both languages, including independent approval, first enrollment, isolation and incident preview. Confirm remote LCOV ingestion and triage all [258 baseline maintenance findings](../reviews/helsinki-uat-2026-12-20.md#release-identity) against the new analysis.
- [x] Record the [portable rehearsal and target runtime comparison](journey-evidence.md#runtime-comparison-and-quality-follow-up), dependency inventory, origin boundaries and separate test mail custody.
- [ ] **P1-HOST** · Run the same replay, concurrency, restore, residency, cost and capacity cases on approved hosted edge and portable infrastructure. Approve workforce identity and recovery custody.
- [x] Build EN/TR plan handoff, returning-user intent, local email code, QR and manual enrollment, session rotation, applicant recovery and restricted applicant access. Exercise sink failures. Keep workforce login separate.

**Exit · J01–J02.** An applicant can select any plan and securely reach only their own draft context on a test origin. Expired verification and interrupted signup recover without duplicate accounts. No trial, payment or workspace is issued.

### P2 · Guided setup and eligibility

**Local candidate · Product and integration · Requires P1 applicant sessions.** [Wizard](../product/customer-journey.md#setup-wizard) · [Import](../reference/onboarding-manifest.md#customer-import-contract) · [ADR-11](../decisions/11-customer-applications-and-trials.md)

- [x] Implement the four-stage wizard, scoped v1 import, size and cross-field validation, plan limits, saved revisions, comparison and private EN/TR preview. Preserve proposed hostnames separately from staging and local placement.
- [x] Match synthetic customer and platform lineages with alias custody, require proof, hold ambiguous requests and fence restored or consumed claims. Keep the original 360-hour maximum.
- [ ] **P2-PROOF** · Approve real ownership and transfer evidence, disputed matches, data minimization and deletion before processing actual customers.
- [x] Submit via durable outbox, provide application-only access through review and test edit, correction, resubmission, version checks and notification intents.

**Exit · J03–J05.** Guided and imported setups produce the same authorized candidate. A rejected file keeps the old draft. An email change cannot obtain a second claim. No network checks run from a form.

### P3 · Review and activation

**Local candidate · Workforce and platform · Requires P2 frozen revisions.** [Review screen](../product/portal-workspaces.md#review-and-automatic-checks) · [Handoff](../decisions/11-customer-applications-and-trials.md#handoff-and-concurrency) · [Provisioning](../architecture/tenant-provisioning.md)

- [x] Reuse the [local registry, per-environment placement, reservations, independent approval and retry](commercial-implementation.md#local-review-evidence). Both private test stores were upgraded.
- [x] Connect submissions to the searchable local workforce queue with assignment, comparisons, expiry of evidence, correction, refusal, independent approval and recovery.
- [ ] **P3-TRANSPORT** · Validate the authenticated cross-service transport, isolated external check workers, verified targets and both portal readbacks before hosted use.
- [x] Resume by reference, activate the verified owner at usable private readiness, retain the nomination for independent team review and queue the account notice. Hold publication, DNS, actual intake and mail separately.
- [x] Rehearse stale decisions, lost acknowledgments, withdrawn grants, exhausted placement, repeat activation and two organizations.
- [ ] **P3-REVIEW** · Confirm proof, outcome and remediation copy with both applicant and workforce participants in the hosted candidate.

**Exit · J04–J07.** One application reaches one reviewed workspace and one eligible trial. A correction stops the old approval. A temporary failure consumes no trial time before readiness.

### P4 · Customer operations

**Local candidate · Customer product, integration and communications · Requires P3 activated membership.** [Workspace](../product/portal-workspaces.md#management-portal) · [Experience](../product/commercial-experience.md) · [Delivery](../reference/delivery.md)

- [x] Reuse [branding, groups, incident links](commercial-implementation.md#local-review-evidence) and [hosted EN/TR overview and 30/90-day history](../reviews/helsinki-uat-2026-12-20.md#after-activation).
- [x] Add role-filtered workspaces, independent invitations and grants, seat reservations, default language, approved branding and manifest labels, local credentials, first-minute fixture receipts and separate bulletin custody.
- [ ] **P4-CONTROL** · Qualify privileged customer recovery, custom domain proof, DNS/TLS, runner custody and monitored target changes with their real authorities.
- [x] Add private drafts, single and multi-service bilingual updates, reusable Team and Scale text, schedule fields, independent publication, correction, audience selection, sender holds, consent, withdrawal, uncertain delivery handling and reviewed exports.
- [ ] **P4-INCIDENT** · Observe participants handling incidents and maintenance across multiple services in both languages. Verify real preference delivery and recovery.
- [x] Verify two independently bound dynamic local readers, checkpoint recovery, separate locale choices, first-publication hold after expiry and withdrawal. Run browser layout and keyboard checks.
- [ ] **P4-USABILITY** · Verify both management workspaces against a separate hosted dynamic candidate under slow network, failed DNS, withdrawal and real assistive technology. Helsinki remains a fixed export.

**Exit · J08–J10.** A Launch team can establish the required roles within three seats, rehearse and correct an incident on the intended page and observe scoped delivery with a sink. A second customer remains unaffected.

### P5 · Customer portfolio and billing operations

**Local candidate · Operations, finance and support · Requires P3 terms and P4 permissions.** [Admin screens](../product/portal-workspaces.md#admin-portal) · [Billing](../product/billing-lifecycle.md) · [Migration](../runbooks/commercial-onboarding.md#migration-and-handoff)

- [x] Reuse [local sponsored Scale agreements, quota checks, Team lifecycle and public transfer preview](commercial-implementation.md#local-review-evidence).
- [x] Deliver scoped customer and license lists, deadlines, bounded dual-approved adjustments, closed accounts, failure filters, case assignment, internal notes, customer replies and audit views.
- [ ] **P5-OPS** · Qualify operational assistance, support response targets, accessible high-volume queues and field controls for actual jobs and reports.
- [x] Rehearse scoped quotes, plan capacity, sponsor metering, failed renewals, grace, refund, dispute, cancellation, retry, reconciliation and historical and estimated amounts with a simulator.
- [ ] **P5-FINANCE** · Verify external settlement reconciliation, invoice documents, retry and migration policies when the provider integration is available.
- [x] Apply and reverse a scoped public-history archive, reject incompatible imports, gate one-use exports, recheck capacity on plan changes, retire private and published pages and retain deletion reviews.
- [ ] **P5-EXIT** · Validate customer migration into the active timeline, separate subscriber consent transfer, ownership recovery, assisted exit and reversal using approved external data handling.

**Exit · J07 and J11–J14.** Finance reconciles a failed renewal while support resolves a separate case without financial access. A billing event cannot republish a retired page. Provider selection is unnecessary for the provider-independent exit. Keep P5-FINANCE open through the sponsored pilots and verify the external results with P7-PROVIDER before charging.

### P6 · Hosted qualification and sponsored pilots

**External gates open · Platform, privacy, release and product owners · Requires P1–P5 candidate.** [Verification](verification.md) · [Assurance](../architecture/commercial-assurance.md) · [Sponsorship](../product/commercialization.md#internal-hodetech-campaign)

- [x] Add a [revision-bound evidence register](../runbooks/journey.md#quality-and-release-evidence), rehearse both fixture manifests and verify local rollback with external effects held.
- [ ] **P6-RUNTIME** · Qualify the selected runtime, approved cost, quotas, regional placement, independent staging and production, scoped jobs, migration and partial retry under load. Demonstrate neighboring reads and publication during a burst and isolated restore. Qualify production issuers, strong workforce MFA, recovery, scoped service credentials and ASVS evidence.
- [ ] **P6-CONTINUITY** · Verify independent reader and bulletin, expired snapshots, two observers, domain control, DNS/TLS, outside reads, writer and identity loss, rollback, recovery and host retirement. Validate both languages, keyboard, representative screen readers, comprehension, load and active setup time.
- [ ] **P6-PRIVACY** · Approve privacy, account sender and subscriber sender separately. Qualify real consent, enrollment, preferences, suppression, verified withdrawal, delivery feedback, ambiguous sends, accepted usage, export and deletion across restore. Keep live sends separately authorized.
- [ ] **P6-RELAVIUM** · Obtain approved zero-charge Scale sponsorships, assign funding owners and meter separately. Qualify **Relavium first** with actual paired Portal revisions, H1–H7, R01–R12, named duty coverage and separate opening readback. Record first-period usage, cost, support, false alarms, publication and delivery latency before proceeding.
- [ ] **P6-LEARNSTACK** · Then qualify **LearnStack** against R13 with approved classroom aggregates, suppression, independent product owners, unaffected controls, retirement and restore. Record operating results and the paid pilot recommendation.

**Exit · J15, R01–R13 and H1–H7.** Both sponsors have independent evidence and approved operational scope. No paid activation until separately authorized.

### P7 · Payment provider and paid release

**Provider pending · Owner, finance, integration and release · Requires P5 adapter contract and P6 acceptance for collection.** [Provider handoff](../product/billing-lifecycle.md#provider-handoff) · [Pricing tests](../product/commercialization.md#unit-economics-and-pricing-tests)

- [x] Implement the provider-independent checkout interface, fixture financial events and ordered release holds. Keep seller details open.
- [ ] **P7-PROVIDER** · Confirm seller, markets, tax, currency, processor, terms, support, price revisions and approved trial availability. Map sandbox checkout or invoices, authentication, callbacks, settlements, disputes, refunds and cancellation. Verify real integration behavior, migration rehearsal and rollback in sandbox before collection.
- [ ] **P7-TEAM** · Obtain approval for an assisted paid Team pilot. Test explicit conversion, renewal, recovery, cancellation, customer support, receipt and restoration. Measure actual contribution, support burden, acquisition and retention against the pricing hypotheses.
- [ ] **P7-ROLLOUT** · Qualify wider availability by offer. Confirm website claims, localized terms and privacy, indexing, support and production sign-in. Change preview actions to the matching management signup destination only after end-to-end readback. Verify all three trials and separate paid Launch and Scale readiness.
- [x] Record [pilot deferrals and review triggers for R14–R16](journey-evidence.md#expansion-decisions) using the current evidence and feature order.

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
