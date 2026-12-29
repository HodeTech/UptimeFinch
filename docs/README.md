# Documentation map

**For everyone joining UptimeFinch.** Which document controls a question? Start with the relevant path below. Each link points to the maintained definition or evidence. [Product brief](product/brief.md) · [Glossary](glossary.md) · [Repository](../README.md)

**Turkish user guides.** [Customer onboarding and management](guides/customer-tr.md) · [Panel settings](guides/customer-workspace-tr.md#panel-tercihleri) · [Customer panel evidence](evidence/customer-panel.md) · [Service monitoring and API](guides/customer-monitoring-tr.md) · [Admin operations](guides/admin-tr.md). The signed-in Admin guide follows the current menu in English and Turkish. Keep the [shared topics](../src/release/admin-guide-content.json) in sync with the offline copy via `npm run docs:admin`. See [review and verification](evidence/portal-guides.md).

**Start here.** [Current work and six phases](roadmap/current.md) · [Completed work](roadmap/completed-works.md) · [Deferred findings](roadmap/deferred-tasks.md) · [Release acceptance](roadmap/current.md#acceptance-register)

**Shared CX33 preparation.** [Latest measurements and acceptance status](evidence/phase06-execution.md) · [ADR-20](decisions/20-shared-cx33-preparation.md) · [Two deliveries, four reviews and local evidence](evidence/phase06-preparation.md) · [Clean held placement and recovery](runbooks/shared-cx33.md) · [Independent bulletin and readback](runbooks/independent-bulletin.md)

**Application checkout.** [ADR-22](decisions/22-application-transfers.md) · [Contract](reference/contracts.md#application-checkout-v1) · [Workforce review](reviews/portal-experience.md#application-checkout-and-workforce-menus) · [Recovery](runbooks/cx33-production.md#application-checkout-rehearsal)

**Development · 30 December 2026, Istanbul.** [PR 10 review decisions, Sonar follow-up and verification](evidence/pr-10-remediation.md).

**Master `9b3ad52` · 28 December 2026, Istanbul.** [PR 9 merge and verification](evidence/pr-9-remediation.md#merge-and-verification) · [HodeConnect pairing](evidence/hodeconnect-m4f.md#reviewed-product-contract) · [Security and recovery](evidence/security-maintenance.md#second-rehearsal) · [PR 8](evidence/pr-8-remediation.md#merge-and-verification) · [Portal experience](reviews/portal-experience.md)

**Service monitoring.** [Readiness and traffic collection](runbooks/service-monitoring.md) · [ADR-21](decisions/21-service-monitoring.md) · [Local verification and limits](evidence/service-monitoring.md)

**Packaged pilot.** [Feature inventory in Turkish](reviews/product-capabilities-tr.md) · [Delivery and review history](evidence/master-release.md) · [CX33 deployment, recovery and Relavium walkthrough](runbooks/cx33-production.md) · [Capacity and budget](research/cx33-production.md)

**Email delivery.** [Owner direction](reviews/owner.md#hodeconnect-integration) · [HodeConnect REST v2 delivery form](integrations/hodeconnect.md) · [M4f evidence and remaining gates](evidence/hodeconnect-m4f.md)

**Commercial operations without collection.** [PR 7 merge and checks](evidence/phase05-commerce.md#merge-and-verification) · [Scope and reviews](evidence/phase05-commerce.md#scope-and-reviews) · [PR 7 corrections](evidence/pr-7-remediation.md) · [ADR-19](decisions/19-zero-charge-agreements.md) · [Internal contract](reference/contracts.md#commercial-operations-v1) · [Permissions](reference/access.md#commercial-access) · [Coupon and recovery rehearsal](runbooks/cx33-production.md#commercial-rehearsal)

**Customer and support operations.** [PR 6 merge and checks](evidence/phase04-operations.md#merge-and-verification) · [Scope and reviews](evidence/phase04-operations.md#scope-and-reviews) · [PR 6 corrections](evidence/pr-6-remediation.md) · [ADR-18](decisions/18-customer-operations.md) · [Account and SSO limits](reference/access.md#customer-operations) · [Application import](reference/onboarding-manifest.md#customer-import-contract) · [Recovery rehearsal](runbooks/cx33-production.md#customer-operations-rehearsal)

**Branding and publishing.** [Website, portals and four reader themes](evidence/appearance-themes.md) · [Offline theme previews and service history](reviews/theme-preview.md) · [PR 5 merge and checks](evidence/phase03-publishing.md#merge-and-verification) · [Scope and reviews](evidence/phase03-publishing.md) · [Decision and limits](decisions/17-branding-and-editorial.md) · [Publish and recover](runbooks/incident.md#reviewed-publishing-in-the-local-package) · [Editorial command](reference/contracts.md#editorial-command) · [Storage compatibility](runbooks/cx33-production.md#appearance-and-publishing-compatibility)

**Monitoring and history.** [PR 4 merge and checks](evidence/pr-4-remediation.md#merge-and-verification) · [Local checks and rollout limits](evidence/phase02-monitoring.md) · [Scoped evidence and public revisions](decisions/16-monitoring-and-reader.md) · [Source draft](reference/onboarding-manifest.md#existing-page-source-draft) · [Status and polling](reference/public-updates.md)

**Visitor subscriptions.** [PR 3 merge and checks](evidence/pr-3-remediation.md#merge-and-verification) · [Local verification](evidence/phase01-subscriptions.md) · [ADR-15](decisions/15-subscriber-delivery.md) · [Interface and quotas](reference/delivery.md#release-package) · [Delivery and restoration](runbooks/delivery.md)

**Engineering.** [Local A1–A5 evidence](evidence/production-evidence.md) · [Original IDs in the current plan](roadmap/current.md#traceability) · [Runtime proposal](decisions/13-production-runtime.md) · [First writer](decisions/14-cx33-release.md) · [Operating budgets](architecture/operations.md)

## Evidence legend

| Label | How to read it |
| --- | --- |
| **Owner decision** | Explicit direction recorded in the [decision register](reviews/owner.md). A change needs owner disposition. |
| **Verified source fact** | Dated observation of a named public or local reference. This describes the source, not operational validation. |
| **Recommendation** | Proposed behavior or design. Unless otherwise marked, requirements, rules, procedures, tasks and ADRs are recommendations. |
| **Planning assumption** | An illustrative workload, fixture, threshold, estimate, staffing model or unconfirmed service access. Test before reliance. |
| **Open question** | An unresolved choice or missing evidence, with a decision point in the register or [review](reviews/review.md). |

## Reading paths

| Reader | Start and continue |
| --- | --- |
| Portal lead | [Handoff](integrations/relavium.md) → [v1](reference/contracts.md) → [M1](reference/measurement.md) → [examples](reference/examples.md) → [joint gates](evidence/verification.md#portal-supplement-h) |
| Product and design | [Brief](product/brief.md) → [PRD](product/requirements.md) → [page and editor](product/experience.md) → [status experience review](reviews/status-experience.md) → [classroom](integrations/learnstack.md) |
| Owner and buyer | [Market](research/market.md) → [source audit](research/source.md) → [selection](research/selection.md) → [prices](research/cost.md) → [decisions](reviews/owner.md) |
| Customer experience | [Plan to activation](product/customer-journey.md) → [Turkish prototype](product/portal-preview.html) → [Portal roles and screens](product/portal-workspaces.md) → [Trial decision](decisions/11-customer-applications-and-trials.md) → [Billing and provider handoff](product/billing-lifecycle.md) |
| Commercial product lead | [Commercial product proposal](product/commercialization.md) → [competitor evidence](research/commercial-market.md) → [hosting costs](research/commercial-costs.md) → [commercial readiness roadmap](roadmap/current.md#acceptance-register) |
| Customer onboarding and platform | [Customer request runbook](runbooks/commercial-onboarding.md) → [administration standard](product/commercial-operations.md) → [commercial deployment](architecture/commercial-deployment.md) → [run the commercial portals locally](runbooks/local-commercial.md) |
| Platform and privacy | [Boundaries](architecture/overview.md) → [vendor constraints](architecture/technology.md) → [records](architecture/data.md) → [permissions](reference/access.md) → [ADR index](decisions/README.md) |
| UAT reviewer | [Corrective actions and retest](evidence/uat-2026-12-29/remediation.md) · [Action plan](evidence/uat-2026-12-29/remediation-plan.md) · [29 December MVP report](evidence/uat-2026-12-29/report.md) · [Plan](evidence/uat-2026-12-29/plan.md) · [Scenario results](evidence/uat-2026-12-29/results.md) · [Earlier test journeys](runbooks/helsinki-uat.md) → [Verified release](reviews/helsinki-uat-2026-12-20.md) → [Current checklist](roadmap/current.md#acceptance-register) |
| Relavium operator | [Customer walkthrough](runbooks/cx33-production.md#4-relavium-walkthrough) → [Helsinki CX33 hosting review](reviews/relavium-hosting.md) → [Portal handoff](integrations/relavium.md) → [Site loss and recovery](runbooks/continuity.md) |
| Responder | [Incident](runbooks/incident.md) → [state transitions](reference/states.md) → [coverage and recovery](runbooks/continuity.md) → [objectives](architecture/operations.md) |
| Messaging owner | [Enrollment and delivery](reference/delivery.md) → [delayed notifications](runbooks/delivery.md) → [incident record](templates/incident.md) |
| Delivery lead | [Phases](roadmap/current.md#delivery-phases) → [implementation and review](roadmap/current.md#implementation-and-review) → [acceptance register](roadmap/current.md#acceptance-register) → [case matrix](evidence/verification.md) → [release](runbooks/release.md) |
| Contributor | [Standards](standards/README.md) → [workflows](../AGENTS.md) → [implementation plan](roadmap/current.md#implementation-and-review) → [local evidence](evidence/implementation-evidence.md) → [change record](templates/change.md) → [review findings](reviews/review.md) → [PR 1 fixes and checks](reviews/pr-1-remediation.md) |
| New product | [Shared guide](integrations/onboarding.md) → [integration manifest](reference/onboarding-manifest.md) → [onboarding record](templates/onboarding.md) → [release record](templates/release.md) |
