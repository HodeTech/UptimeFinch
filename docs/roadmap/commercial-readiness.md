# Roadmap to a commercial UptimeFinch release

**Status snapshot · 2026-12-20.** [PR #1](https://github.com/HodeTech/UptimeFinch/pull/1) merged. The [Helsinki release](../reviews/helsinki-uat-2026-12-20.md) is ready for [owner UAT](../runbooks/helsinki-uat.md). Start at the [roadmap overview](README.md). This file owns the release checklist. The [commercial evidence record](commercial-implementation.md#local-review-evidence) tracks five reviewed local deliveries. Production and paid acceptance remain open. The initial commercial milestone is an assisted, paid **Team** design-partner release after the two sponsored pilots. [Owner direction](../reviews/owner.md#commercial-product-direction--2026-12-20) · [Proposed offer](../product/commercialization.md)

## Work packages

Track platform foundation in Phase 1 and tenant setup and administration in Phase 2. Phase 3 contains production consent and delivery, internal entitlements and the two sponsored pilots. Phase 4 contains paid billing, partner migration and sales readiness. Use the [experience standard](../product/commercial-experience.md), [management workflow](../product/commercial-operations.md) and [assurance checks](../architecture/commercial-assurance.md) as acceptance references. The [quality review](../reviews/commercial-quality.md) records what has already been demonstrated locally.

## Delivery phases

Qualify the hosted Phase 1 candidate before Phase 3. Phase 2 local portal workflows and Phase 4 billing fixtures already exercise the shared contracts. Successful sponsored pilots and a separate release decision gate paid activation. Hosted provider changes, real data, billing and public opening follow the [release approvals](verification.md).

Use the checklists below for progress. Record **In progress** once execution begins and **Complete** once the exit evidence is linked. Record **Blocked** with the missing dependency and accountable role. A check mark needs the evidence appropriate to the scope. For example, locally rehearsing DNS proof can close a fixture test, while production DNS requires an observed bound host and certificate. Use the [release record](../templates/release.md) for hosted acceptance.

### Phase 1 · Shared platform foundation

**In progress · Private test foundation deployed.** SQLite placement, versioned host reservations, retry and retirement fences, independent local reads and separate workforce sessions have test evidence. Hosted adapter selection, resource inventory and real recovery under load are the next acceptance work. [Shared tenant provisioning](../architecture/tenant-provisioning.md) · [Hosting design](../architecture/commercial-deployment.md) · [Commercial assurance](../architecture/commercial-assurance.md) · [Cost model](../research/commercial-costs.md)

- [ ] Qualify edge hosting first. Compare the portable candidate against the same replay, regional placement, database and capacity cases. Confirm approved provider scope, cost, staging and production separation, and real resource limits.
- [x] Implement shared registry, per-environment placement, capacity slots and audited retry in the [portable runtime](commercial-implementation.md#local-review-evidence). Upgrade the two [Helsinki test stores](../reviews/helsinki-uat-2026-12-20.md#after-activation).
- [ ] Verify scoped jobs, capacity inventory, production migrations and retry after partial setup under representative hosted load.
- [x] Separate workforce and customer stores and services. Verify [private test sign-in and MFA](../reviews/helsinki-uat-2026-12-20.md#after-activation) for both portals.
- [ ] Qualify production identity, host-only sessions, strong MFA and independent recovery. Scope secrets, services and operations and record the applicable ASVS evidence.
- [ ] Qualify independent public read and bulletin paths, versioned host bindings and snapshot expiry. Rehearse writer or identity loss, backup restore, rollback and load isolation.

**Exit evidence.** Two synthetic organizations use separate stores and pages on one release. Adding the second needs only resource and configuration changes. Retry, wrong-scope and stale reads behave safely. Another tenant can read and publish under load. Both independent public paths and recovery are verified on the approved target configuration.

### Phase 2 · Customer and back-office setup

**In progress · Owner UAT pending.** Two isolated portals support independent workspace approval, manifest drafts, same-workspace synthetic receipts, hostname and bulletin review, customer names, bilingual groups and incident links. Full hosted enrollment, reviewed ongoing manifest changes, producer rotation UI, partner-facing localization and representative assistive-technology trials remain open. [Portal design](../architecture/commercial-portals.md) · [Commercial operations](../product/commercial-operations.md) · [Relavium walkthrough](../runbooks/commercial-onboarding.md#relavium-example)

- [x] Deploy the two [test portals](../reviews/helsinki-uat-2026-12-20.md#after-activation). Read the existing ready placement, integration setup, appearance, transfer and plan after the upgrade.
- [ ] Complete [two-person UAT](../runbooks/helsinki-uat.md#rehearse-a-new-workspace). Verify ownership, scoped invitations, tenant context, support controls, audit and queue recovery on the production candidate.
- [ ] Deliver guided setup to the first private signal. Use the same manifest validator for CLI and UI, and show reviewable differences, scoped credential issue and rotation, draft recovery and DNS/TLS status with concrete next actions.
- [x] Add [controlled branding, service groups and public incident links](commercial-implementation.md#local-review-evidence). Check the English and Turkish overview and 30/90-day history on the [hosted reader](../reviews/helsinki-uat-2026-12-20.md#after-activation).
- [ ] Verify publication from both customer workspaces to their own bound readers, including stable links after corrections, accessible unknown states and approved branding.
- [ ] Add bilingual incident and maintenance templates, readable incident titles and audience-aware preview and approval. Display draft, public, held and sent states separately, including recovery from concurrent changes.
- [ ] Rehearse failed validation, retried DNS, revoked access and withdrawn aliases with both products. Verify keyboard, screen reader, language and mobile journeys, comprehension and active setup time against the experience standard.

**Exit evidence.** A customer owner can complete a private preview and a correctly scoped incident rehearsal. The back office can resume one stalled setup with its audit reference. The other workspace stays isolated and readable.

### Phase 3 · Sponsored production pilots

**Hosted activation blocked · Local sponsorship and capacity demonstrated.** Both anchor fixtures have separate zero-charge Scale agreements. Existing synthetic consent, withdrawal and publication continue under billing and capacity holds. The release owner, platform, privacy and product teams still need to qualify the hosted target, partner evidence, sender and restoration. [Pilot verification](verification.md) · [Sponsorship offer](../product/commercialization.md#internal-hodetech-campaign) · [Delivery rules](../reference/delivery.md)

- [x] Exercise versioned entitlements, usage limits and separate zero-charge Scale agreements in the [local sponsorship rehearsal](commercial-implementation.md#local-review-evidence).
- [ ] Approve production sponsorship terms, activate separate metered agreements and reconcile each product's actual usage and funding owner.
- [ ] Verify production DNS/TLS, outside reads, distinct observers and approved producer signals. Qualify Relavium first with paired Portal evidence and an assigned publisher and alternate. Qualify LearnStack with approved aggregate classroom scope, privacy suppression and unrelated healthy controls.
- [ ] Qualify real sender and provider feedback, component consent, scoped enrollment, preference, withdrawal, basic delivery reporting and controlled exports. Reconcile uncertain sends and show their state in both appropriate portals. Keep real sending independently authorized.
- [ ] Exercise isolated restore and retirement, including existing unsubscribe and deletion access. Verify independent publication and fallback under writer, identity or product loss.
- [ ] Record authorized opening readback and one operating-period review with usage, cost, user experience, coverage, false alarms, publication and delivery latency, support and incident quality.

**Exit evidence.** Both hosted customers have separate verified scope and zero-charge entitlements. Each completes approved publication and continuity exercises. Retention and opt-out survive recovery. Captured operating evidence supports the paid pilot decision.

### Phase 4 · Paid pilot and wider release

**Paid activation blocked · Local lifecycle and transfer preview demonstrated.** The local Team fixture reconciles delayed and repeated events, grace, downgrade and closure. Transfer exports and previews reviewed public fields. The seller and finance owner still need to approve a processor and terms. Vendor import application, payment and provider-accepted usage, and paid pilot evidence remain open. [Offer and pricing tests](../product/commercialization.md#unit-economics-and-pricing-tests) · [Onboarding and migration](../runbooks/commercial-onboarding.md#workflow-and-completion-criteria) · [Competitive priorities](../reviews/commercial-quality.md#competitive-priorities)

- [x] Rehearse the [Team billing lifecycle and public transfer preview](commercial-implementation.md#local-review-evidence). Check [bilingual draft offers and contact pages](../../website/README.md) locally.
- [ ] Verify seller, markets, processor terms, support and approved offer. Implement checkout or invoicing and reconciliation of late or duplicate provider events. Show plan, usage and renewal, and rehearse payment failure, downgrade and cancellation.
- [ ] Deliver guided, previewable import of approved public components and incidents and a scoped export. Verify consent before importing subscriptions. Keep agreed public and withdrawal paths usable through downgrade or retirement.
- [ ] Run a bounded paid Team pilot. Observe activation, support, cancellation, audit, restoration and unit economics. Qualify a wider release with truthful package comparison, published support and contract scope, actual performance and representative accessibility evidence.
- [ ] Qualify optional expansion increments only with buyer evidence. Apply R14 to a public feed and assess one monitored integration or reviewed destination first. Use operating cost and demand for embeds, new channels and further branding.

**Exit evidence.** The paid lifecycle reconciles correctly, safe migration and rollback are exercised, and the release decision uses actual cost, support and published product commitments. Self-serve Launch and advanced Scale capabilities retain separate qualification.

## Feature order

| Priority | Features | Decision rule |
| --- | --- | --- |
| **Before first paid Team activation · Phases 1–4** | Independent reader and bulletin, verified domains and live observations, separate portals, MFA and role controls, guided setup and manifest, branded accessible public pages, durable incident links and templates, planned maintenance, scoped verified email, basic delivery and audit records, assisted import/export, billing, retention and cancellation. | A customer can rehearse every contracted flow and reverse the change safely. Required accessibility, trust and commercial evidence pass. Each workspace remains within its scope during another workspace's failure or surge. |
| **Expansion with buyer evidence · Phase 4** | Public feed after R14, lightweight public embed, one monitored integration or reviewed destination, deeper reports and branding. | Use the same sanitized state and generation as the public reader. Keep embeds optional in the product. Validate ownership, scope, revocation, egress, queues and replay for push channels. Benchmark adoption and cost before widening. |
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

Initial uncommitted planning range in person-days: production foundation 18–30, tenant setup 12–20, delivery/privacy 10–18, plans/billing 12–20, internal qualification 12–22, external design partners 6–12, sales/review 4–8. Total **74–130**, or **89–156** with a rounded 20% reserve. At eight focused person-days per week across two generalists this is **12–20 weeks of effort capacity**, before procurement, customer feedback, approval waits or the operating-period observation window. No headcount, budget or calendar launch date is committed. Advanced Scale qualification requires its own estimate. The [original pilot estimates](README.md#original-pilot-estimates) provide the historical comparison.

Resolve the following before spending or opening:

| Decision | Accountable role and evidence |
| --- | --- |
| Seller, initial countries, invoice and checkout model | Owner and finance select the contracting entity, supported markets and payment flow, with the appropriate review of tax, refund and terms obligations. |
| Hosting, monitors, custody and sender | Platform and operations present target-runtime replay, cost and restore checks, suitable data placement, sender eligibility and verified duty coverage. |
| Retention, exports, education boundary and processor terms | Privacy and product owners record approved retention, suppression and deletion, processors and contact and cohort limits. |
| Package limits, support and internal subsidy | Product and finance approve package revision, expected contribution, reserved capacity and the separate HodeTech funding owner. |
| Public or paid release | HodeTech release owner confirms evidence, consent and billing controls and separately authorizes each opening. Both product owners accept their own readiness. |
