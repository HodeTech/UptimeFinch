# Commercial implementation and review plan

> Historical record. See [current work](../roadmap/current.md) for the latest scope and remaining decisions. Dates, holds and next steps below refer to the recorded revisions.

**Local delivery scope · 2026-12-20.** The owner authorized continuing the commercial engineering on `development`. Use the [commercial checklist](../roadmap/current.md#acceptance-register) for phase acceptance. Local commands use synthetic identities, events and recipients. Hosted resources, billing, real integrations and public activation keep their separate release approvals.

## Documentation review

| Reviewed sources | Implementation consequence |
| --- | --- |
| [Pilot plan](../roadmap/completed-works.md#original-pilot-tasks), [pilot tasks](pilot-register.md), [release matrix](verification.md), [owner decisions](../reviews/owner.md) | Preserve all completed pilot entry points. Keep local acceptance and hosted obligations distinct. |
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
| 4 · Private integration evidence | Attach the first fixture signal to the exact workspace prepared by the back office. Enforce staff and evidence limits on normal entry points. | Verify grant revocation on opening, exclude fixture receipts from M1, preserve neighbors and allow a replacement source at the minute an old source ends. |
| 5 · Page appearance | Scoped customer brand, bilingual grouping and the consistent public signup journey. | Verify concurrent edits, withdrawn services, older snapshots and narrow no-script layouts with long service names. |

Each step starts with a tested implementation commit and two independent review rounds. Commit verified findings between rounds and after the second round when changes are needed. Record checks and remaining external evidence in the checklist. Verify production on the approved target runtime and independently licensed or provisioned services through the [release procedure](../runbooks/release.md).

## Local review evidence

The [merged release](../reviews/helsinki-uat-2026-12-20.md) records `ec6216f`, 160 tests, 15 browser views at two widths and the Helsinki deployment. The five deliveries below are historical.

All five steps ran two review rounds with fresh agents using the session model. The commits below include the implementation, first-round fixes and second-round fixes in order.

| Step | Revisions | Observed result |
| --- | --- | --- |
| Placement | `0b6c502` · `87d4eeb` · `c3ab37a` | Resumed after the private write committed but registry readiness did not. Private setup stayed unpublished. Unrelated bindings, independent retirement fences and missing private stores held safely. |
| Portals | `78f9695` · `6d1849d` · `3fe15b9` | Real loopback processes served separate sign-ins with `no-store`. Synthetic tests denied exchanged sessions, self-review and wrong origin. Enrollment staged custody before commit. The durable approval preceded workspace placement. Initial opening required a matching independent bulletin. |
| Commercial lifecycle | `59843b7` · `284f404` · `e1ca579` | Separate sponsored Scale fixtures had zero recurring charge. Replayed and late terms preserved ordering. Downgrade preserved existing pages and withdrawal. Bounded public export retained correction and maintenance metadata and displayed import previews. |
| Private evidence and limits | `0a498c8` · `81f56b5` · `fe59732` | Same-workspace fixtures wrote and replayed scoped receipts without altering M1 evidence. Opening revoked the fixture grants and retained unknown state without qualifying observations. An unrelated private lock did not need to delay intake. Scheduled source handover avoided double counting. |
| Appearance | `23bf002` · `852c508` · `d659a81` | Branded public and subscription pages, EN/TR groups, localized draft recovery, versioned concurrent edits and unchanged v1 JSON. Expired services could not be selected in presentation settings. |

**Historical pre-rename run.** `d659a81` passed 108 tests and seven local H cases with opening rollback and sends held. The repository browser script then exercised eight views. A wider disposable check was mentioned in an earlier note, but its harness was not retained. Use the [committed browser checks](../../scripts/check-ui.ts) and [current results](../reviews/pr-1-remediation.md#qualification) for reproducible coverage. [Local runbook](../runbooks/local-commercial.md)

Production runtime comparison, actual DNS/TLS, workforce issuer, partner signals, sender, processor and paid activation remain subject to the [commercial checklist](../roadmap/current.md#acceptance-register) and [verification matrix](verification.md). Local transfer prepares a public-data preview and export. A reviewed vendor import apply and consent migration require their own acceptance. Provider-accepted email usage remains open until the real delivery adapter is qualified.
