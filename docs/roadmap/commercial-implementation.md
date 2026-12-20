# Commercial implementation and review plan

**Local delivery scope · 2026-12-20.** The owner authorized continuing the commercial engineering on `development`. Use the [commercial checklist](commercial-readiness.md#delivery-phases) for phase acceptance. Local commands use synthetic identities, events and recipients. Hosted resources, billing, real integrations and public activation keep their separate release approvals.

## Documentation review

| Reviewed sources | Implementation consequence |
| --- | --- |
| [Pilot plan](implementation-plan.md), [pilot tasks](tasks.md), [release matrix](verification.md), [owner decisions](../reviews/owner.md) | Preserve all completed pilot entry points. Keep local acceptance and hosted obligations distinct. |
| [ADR-05](../decisions/05-portable-reference-runtime.md), [ADR-09](../decisions/09-shared-tenant-provisioning.md), [placement workflow](../architecture/tenant-provisioning.md), [hosting](../architecture/commercial-deployment.md), [capacity](../reviews/hetzner-capacity.md) | Exercise allocation and resumption in SQLite. Staging and production continue to require distinct provider placement and credentials. Existing ADRs already define the provider decision and the local reference boundary. |
| [Manifest](../reference/onboarding-manifest.md), [onboarding](../integrations/onboarding.md), [contracts](../reference/contracts.md), [Relavium](../integrations/relavium.md), [LearnStack](../integrations/learnstack.md) | Preserve manifest v1 and producer receipts. Use the same validation at every new manifest input. Keep registration, credential issue and public activation explicit. |
| [Portals](../architecture/commercial-portals.md), [ADR-06](../decisions/06-independent-staff-identity.md), [access](../reference/access.md), [operations](../product/commercial-operations.md), [experience](../product/commercial-experience.md) | Separate workforce and customer trust. Show current scope, blocked actions and a next step. Preserve keyboard access, fallback language and private no-store responses. |
| [Assurance](../architecture/commercial-assurance.md), [consent](../reference/delivery.md), [continuity](../runbooks/continuity.md), [offers](../product/commercialization.md), [onboarding runbook](../runbooks/commercial-onboarding.md) | Preserve independent read and withdrawal during faults. Billing, sponsorship, publication and sends require independent authority. Capture safe and scoped evidence. |

## Delivery steps

| Step | Local delivery | Prove before moving on |
| --- | --- | --- |
| 1 · Placement and recovery | Durable capacity, scope and hostname reservation, retryable initialization and first safe snapshot. | Restart after a partial setup. Deny wrong scope and conflicting intent. Keep the existing reader serving its own page. |
| 2 · Portal setup | Separate entry points and authorization boundaries. Provide actionable staging and manifest workflows and carry forward the existing publication UI. | Verify role, cookie and origin boundaries and primary journeys in both languages on narrow and wide screens. |
| 3 · Sponsor and paid lifecycle | Local entitlement, usage and reconciliation behavior, scoped migration and remaining synthetic checks that support the sponsored and paid gates. | Demonstrate no charge for the sponsored plans, deterministic replay and safe hold behavior for delivery, billing and withdrawal. |

Each step starts with a tested implementation commit and two independent review rounds. Commit verified findings between rounds and after the second round when changes are needed. Record checks and remaining external evidence in the checklist. Verify production on the approved target runtime and independently licensed or provisioned services through the [release procedure](../runbooks/release.md).
