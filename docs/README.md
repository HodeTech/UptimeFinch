# Documentation map

**For everyone joining UptimeFinch.** Which document controls a question? Start with the relevant path below. Each link points to the maintained definition or evidence. [Product brief](product/brief.md) · [Glossary](glossary.md) · [Repository](../README.md)

For the latest implementation use [P1–P7 progress](roadmap/README.md), the [local journey runbook](runbooks/journey.md) and [observed results](roadmap/journey-evidence.md). The [interface review](reviews/portal-experience.md) covers both versions of the site and the private portals. The installed Helsinki test is tracked independently.

**Production engineering** · [Progress, evidence and open work](roadmap/production-evidence.md) → [A1–A5 delivery sequence](roadmap/production-architecture.md) → [runtime decision proposal](decisions/13-production-runtime.md) → [target architecture](architecture/production.md) → [operating budgets](architecture/operations.md) → [19 open commercial requirements](roadmap/production-architecture.md#commercial-traceability).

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
| Portal lead | [Handoff](integrations/relavium.md) → [v1](reference/contracts.md) → [M1](reference/measurement.md) → [examples](reference/examples.md) → [joint gates](roadmap/verification.md#portal-supplement-h) |
| Product and design | [Brief](product/brief.md) → [PRD](product/requirements.md) → [page and editor](product/experience.md) → [status experience review](reviews/status-experience.md) → [classroom](integrations/learnstack.md) |
| Owner and buyer | [Market](research/market.md) → [source audit](research/source.md) → [selection](research/selection.md) → [prices](research/cost.md) → [decisions](reviews/owner.md) |
| Customer experience | [Plan to activation](product/customer-journey.md) → [Turkish prototype](product/portal-preview.html) → [Portal roles and screens](product/portal-workspaces.md) → [Trial decision](decisions/11-customer-applications-and-trials.md) → [Billing and provider handoff](product/billing-lifecycle.md) |
| Commercial product lead | [Commercial product proposal](product/commercialization.md) → [competitor evidence](research/commercial-market.md) → [hosting costs](research/commercial-costs.md) → [commercial readiness roadmap](roadmap/commercial-readiness.md) |
| Customer onboarding and platform | [Customer request runbook](runbooks/commercial-onboarding.md) → [administration standard](product/commercial-operations.md) → [commercial deployment](architecture/commercial-deployment.md) → [run the commercial portals locally](runbooks/local-commercial.md) |
| Platform and privacy | [Boundaries](architecture/overview.md) → [vendor constraints](architecture/technology.md) → [records](architecture/data.md) → [permissions](reference/access.md) → [ADR index](decisions/README.md) |
| UAT reviewer | [Test journeys](runbooks/helsinki-uat.md) → [Verified release](reviews/helsinki-uat-2026-12-20.md) → [Current checklist](roadmap/README.md#current-delivery-checklist) |
| Relavium operator | [Test addresses and availability](runbooks/helsinki-preview.md#test-addresses) → [Manual test publication](runbooks/helsinki-preview.md#publish-to-helsinki-test) → [Helsinki CX33 hosting review](reviews/relavium-hosting.md) → [Portal handoff](integrations/relavium.md) → [site loss and recovery](runbooks/continuity.md) |
| Responder | [Incident](runbooks/incident.md) → [state transitions](reference/states.md) → [coverage and recovery](runbooks/continuity.md) → [objectives](architecture/operations.md) |
| Messaging owner | [Enrollment and delivery](reference/delivery.md) → [delayed notifications](runbooks/delivery.md) → [incident record](templates/incident.md) |
| Delivery lead | [Phases and effort](roadmap/README.md) → [implementation plan](roadmap/implementation-plan.md) → [tasks](roadmap/tasks.md) → [risk register](roadmap/risks.md) → [evidence matrix](roadmap/verification.md) → [release](runbooks/release.md) |
| Contributor | [Standards](standards/README.md) → [workflows](../AGENTS.md) → [implementation plan](roadmap/implementation-plan.md) → [local evidence](roadmap/implementation-evidence.md) → [change record](templates/change.md) → [review findings](reviews/review.md) → [PR 1 fixes and checks](reviews/pr-1-remediation.md) |
| New product | [Shared guide](integrations/onboarding.md) → [integration manifest](reference/onboarding-manifest.md) → [onboarding record](templates/onboarding.md) → [release record](templates/release.md) |
