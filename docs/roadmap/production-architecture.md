# Production engineering plan · A1–A5

**2026-12-21 · In progress · 0 of 5 phase exits met.** See [current delivery and remaining work by ID](production-evidence.md). This is the engineering sequence for the [proposed architecture](../architecture/production.md). The existing [P1–P7 checklist](commercial-readiness.md#delivery-phases) remains the single record of commercial acceptance. Existing local capabilities and the private Helsinki service retain their recorded scope.

## Start here

**Next engineering decision.** A1.1 has a [repeatable local workload](../runbooks/production-comparison.md). Compare the authorized hosted candidates before selecting a runtime or migrating. Review the existing CX33 for [private staging](../runbooks/shared-journey.md) in parallel with owner UAT and provider evaluation. The local identity, portal and operations changes are reversible while selection remains open.

| Phase | Accountable lead | Required input | Deliverable | State |
| --- | --- | --- | --- | --- |
| [A1](#a1-foundation) | Platform | Baseline, approved comparison scope and cost ceiling for hosted work | Runtime decision, scoped stores, reliable jobs and reversible migration | In progress |
| [A2](#a2-identity-and-security) | Identity and security | A1 identity, scope and transaction contracts | Verified access, recovery and service authority | In progress |
| [A3](#a3-application-and-experience) | Product engineering | A1 domain interfaces and A2 access rules | Maintainable portals, website handoff and accessible workflows | In progress |
| [A4](#a4-production-infrastructure) | Reliability | A1–A3 integrated candidate, approved environments and providers | Independent public delivery, verified operations and restore | In progress |
| [A5](#a5-commercial-qualification) | Release owner | A4 evidence for hosted acceptance. Seller and provider inputs for A5.3. | Separate sponsor, payment and wider release decisions | Blocked · missing hosted evidence and approvals |

A1–A5 organize engineering work. P1–P7 organize product outcomes. Teams can gather evidence for more than one outcome in a phase. Follow the P1 → P7 dependencies, including the provider-independent P5 exit, the [J cases](verification.md#commercial-journey-cases) and applicable R and H checks. The mapping below prevents one successful rehearsal from closing unrelated work. The numbers within each phase group related changes into one review scope by default.

## A1 Foundation

**Objective.** Make shared operations predictable under concurrent writes, failures and restore. Preserve the local SQLite baseline while comparing candidates. See [ADR-13](../decisions/13-production-runtime.md).

| Work | What to deliver | Required demonstration |
| --- | --- | --- |
| A1.1 | Pin revisions, fixture volumes, duty coverage, region, quotas and monthly budget. Track owner UAT, remote coverage import and maintenance triage separately. Use the [benchmark protocol](../architecture/operations.md#comparison-method). Compare portable Node/PostgreSQL with the existing edge proposal using the same inputs. Include normal traffic, incident bursts, restore, provider outage and operating labor. | Publish comparable latency, cost, contention, recovery, data location and failure results for both approved candidates. Record why the selected option meets each mandatory condition. |
| A1.2 | Separate use cases from HTML and persistence. Implement the selected adapter, schema migrations, connection bounds and scoped permissions. For PostgreSQL, validate Kysely against direct SQL, generated types, per-environment databases and RLS on shared rows. | Run real database integration tests. Reuse the same page alias in two organizations. Exercise absent or expired grants, pooled connection reuse, conflicting edits, export boundaries and independent restoration. |
| A1.3 | Deliver one private activation from frozen revision to membership, term, audit and outbox. Include a protected trial reservation, idempotent placement, durable jobs, expiring leases, replay and capacity controls. | Competing workers, duplicate approvals, lost responses, interrupted commits and restored history leave one eligible activation with the original T. No trial starts on failed preparation. A large replay preserves the neighboring tenant’s current publication. |
| A1.4 | Rehearse a staged data transition, compatibility window, failed migration, writer freeze and rollback. Capture scope counts, query plans, locks and effect receipts. | Demonstrate both rollback before writes and reconciliation after writes. Test a clean installation with no production data. |

**Exit.** Platform, reliability and owners record a runtime disposition, transaction boundaries, load and cost baseline, migration evidence and unresolved risks. Apply the same invariant tests if the edge route wins, with a revised adapter decision before A1.2. Defer permanent conversion while selection is unresolved. Keep the current writer and private test release available for comparison.

## A2 Identity and security

**Objective.** Prove who can act, for which tenant, on which resource, for how long. Use the [access model](../reference/access.md), [commercial controls](../architecture/commercial-assurance.md) and [identity proposal](../architecture/production.md#identity-access-and-data-protection).

| Work | What to deliver | Required demonstration |
| --- | --- | --- |
| A2.1 | Evaluate managed OIDC providers, separate origins and clients, verified email, enrollment, MFA, passkeys, privileged recovery and session revocation. Establish a scoped identity migration process. | Same email with a different issuer or subject cannot silently inherit membership. Test signup, account linking, factor loss, suspended users, staff recovery, issuer outage and emergency access. |
| A2.2 | Centralize resource permissions, role and seat checks, field filtering, fresh verification, trial limits and separation of duties. Authenticate service messages and recheck current approval evidence before effects. | Exercise applicant, customer, workforce, subscriber and service identities. Revoke a grant while queued. Test direct requests, list counts, private notes, downloads and edits following approval. Confirm that users cannot approve their own requests. |
| A2.3 | Document processor and data flows, retention, deletion, logging, secret handling and rotation. Qualify browser, API, workload and runner controls against the ASVS Level 2 matrix. | Security and privacy owners review traceable evidence, exceptions and response procedures. Prove denial outside verified targets, redaction through failure paths, credential rotation and independent recovery. |

**Exit.** Require issuer and recovery approval for the intended scope. Record unresolved provider or privacy work as blocked with an owner. Keep privileged operations closed if identity proof fails. Revoke affected sessions and revert to the last qualified issuer configuration. Synthetic credentials remain confined to isolated tests.

## A3 Application and experience

**Objective.** Give customers and staff a coherent journey with a shared component system and maintainable business boundaries. Keep the [visual baseline](../reviews/portal-experience.md), [portal responsibilities](../product/portal-workspaces.md) and [billing lifecycle](../product/billing-lifecycle.md).

| Work | What to deliver | Required demonstration |
| --- | --- | --- |
| A3.1 | Extract domain operations and typed view data by workflow. Add shared SSR components, translations, field guidance, validation, consistent errors and versioned HTTP descriptions. Preserve static site performance and all three plan handoffs. | Compare old and new outcomes for the same fixtures. Check keyboard, zoom, scripts disabled, slow networks, locale switching, form recovery, browser navigation, error and empty states. |
| A3.2 | Integrate registration, wizard and JSON parity, preview, application correction, scoped workforce evidence, independent approval and private readiness. Expose deadlines, missing evidence and next actions by role. | J01–J07 include failed validation preserving the old draft, changed domains, repeated submissions, stale decisions, a 360-hour cap and an application under review with no workspace authority. |
| A3.3 | Cover seats, settings, sources, multilingual incidents, maintenance, consent, finance, support, trial management, migration and exit. Retain provider-independent billing and assisted reconciliation tools. | J08–J14 include mixed roles, expiry, corrections, support visibility, opt-out, export and failure during exit. Validate larger queues, paging, query budgets and permitted emergency actions. |

**Exit.** Obtain a workflow-by-workflow regression record including EN/TR, [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/) target, mobile and desktop, real browsers, privacy and [task completion criteria](../product/commercial-experience.md#quality-measures-and-release-evidence). Repeat representative participant and assistive technology tests on the hosted candidate. If a new screen fails, route back to the compatible view with the same authorization and revision checks. Keep public signup and delivery controls unchanged.

## A4 Production infrastructure

**Objective.** Show that traffic spikes, failed dependencies and maintenance cannot silently make a status report incorrect. Use [deployment sequencing](../architecture/commercial-deployment.md#platform-release-sequence), [operating targets](../architecture/operations.md) and the [continuity runbook](../runbooks/continuity.md).

| Work | What to deliver | Required demonstration |
| --- | --- | --- |
| A4.1 | Define separate dynamic staging and production identities, storage, secrets, networks, service limits, verified builds, CI checks and rollback. Measure shared staging impact and the approved production sizing candidate. | Compare a measured baseline with 72 hours of co-tenancy. Exercise backup, bursts, replay and upgrades together. Record memory, CPU steal, storage latency, restart behavior, quotas and cost. |
| A4.2 | Qualify domain ownership and transfer, DNS/TLS lifecycle, two isolated runners, signed intake, evaluation, object storage, conditional snapshot publication, CDN expiry and the independent bulletin. | Verify from two outside networks. Lose product, writer, issuer and reader separately. Check expired observations, host retirement, domain reuse, multilingual updates, cache behavior and independent emergency publication. |
| A4.3 | Integrate separate account and subscriber senders, provider feedback, consent, suppression, usage metering and reconciliation. Keep test and live authority separate. | Simulate and then qualify authorized handoffs, ambiguous acceptance, opt-out during retry and restored deletion history. Record sender-specific approvals independently. |
| A4.4 | Add structured telemetry, alerts, independent watchdogs, encrypted off-site backups, point-in-time recovery where supported, isolated restoration and deployment rehearsals. | Meet the proposed latency and recovery objectives under load. Restore one environment without changing its neighbor. Keep sends and writes held on unreconciled records. Record duty coverage, runbooks and a tested return path. |

**Exit.** Attach measured results by build, region and provider. Document failed hypotheses, corrective changes and retests. Reject an undersized host or shared failure domain that cannot meet the approved envelope. Revert the affected release or stop its workers, preserve bounded public reading and invoke independent publishing as needed.

## A5 Commercial qualification

**Objective.** Establish independent evidence for each audience. The [release template](../templates/release.md) records scope, owner, evidence, date, limits and reversal. Each opening requires its own authority.

| Work | Dependencies and outcome | Hold or reversal |
| --- | --- | --- |
| A5.1 | Repeat applicable J01–J14 on the hosted candidate, including provider-independent J13 and a zero-charge sponsor. Verify R01–R12, sender decisions, recovery, privacy, duty coverage, support and operating cost. | Keep the affected capability private. A local test count or successful staging deployment cannot establish live acceptance. |
| A5.2 | Obtain funded zero-charge Scale approval for Relavium and establish H1–H7 on paired Portal revisions. Open only the authorized scope, read back and review the first period. Qualify LearnStack separately under R13 with its own sponsorship, classroom safeguards, control cohort, retirement and restore. Review its first period before completing J15. | Pause expansion on unexpected cost, lost coverage, disclosure, restoration failure or unresolved delivery. Preserve other tenants and account-free withdrawal. |
| A5.3 | With P6 accepted and seller and provider inputs available, qualify sandbox checkout or invoices, authenticated callbacks, reconciliation, renewal, failed collection, cancellation, disputes, refunds, receipts and restoration. Supply P5-FINANCE and P7-PROVIDER evidence. | Reconcile uncertain financial outcomes against the provider before retry. Keep collection disabled while approval or evidence is missing. |
| A5.4 | After P6 acceptance and A5.3, seek approval for a limited paid Team pilot under J16. Review actual contribution, support, renewals, recovery, terms, privacy, indexing, signup destinations and support capacity. Qualify Launch and Scale separately before wider availability. | Stop new signups or collection for the affected offer. Preserve entitlements already earned, withdrawal and incident continuity. Keep [R14–R16](journey-evidence.md#expansion-decisions) conditional. |

**Sequencing detail.** Start provider discovery in P1. Prepare the contract, simulator and test cases in A3.3. P5-FINANCE stays open for external reconciliation while the two zero-charge sponsors proceed on provider-independent evidence. Preserve the [evidence register order](../runbooks/journey.md#quality-and-release-evidence) of hosted qualification, Relavium, LearnStack, sandbox, paid Team and wider availability. A sandbox pass cannot authorize collection.

**Exit.** Require a dated disposition for each intended audience and offer, with its evidence, limits, accountable owner and tested reversal. Keep unapproved offers closed and any pending acceptance rows open. Requalify affected decisions when evidence expires or the approved scope changes. Completing A5 cannot authorize unrelated expansion.

## Commercial traceability

The 19 IDs below identify the remaining rows as of 2026-12-21. Update state and acceptance evidence only in [commercial readiness](commercial-readiness.md#delivery-phases). A phase may contribute to several outcomes. A missing external decision blocks the relevant effect and any dependent acceptance.

| Existing phase | Open row IDs and contributing work | Verification |
| --- | --- | --- |
| [P1](commercial-readiness.md#p1--website-and-verified-accounts) | **P1-UAT** → owner UAT and remote quality review alongside A1.1. **P1-HOST** → A1.1 and A2.1 | J01–J02 |
| [P2](commercial-readiness.md#p2--guided-setup-and-eligibility) | **P2-PROOF** → A1.3, A2.3, A3.2 | J03–J05 |
| [P3](commercial-readiness.md#p3--review-and-activation) | **P3-TRANSPORT** → A2.2, A4.2. **P3-REVIEW** → A3.2, A5.1 | J04–J07 |
| [P4](commercial-readiness.md#p4--customer-operations) | **P4-CONTROL** → A2.1, A4.2. **P4-INCIDENT** → A3.3, A4.3, A5.1. **P4-USABILITY** → A3.1, A4.1, A5.1 | J08–J10 |
| [P5](commercial-readiness.md#p5--customer-portfolio-and-billing-operations) | **P5-OPS** → A2.2, A3.3, A5.1. **P5-FINANCE** → A3.3, A5.3. **P5-EXIT** → A1.4, A2.3, A3.3, A4.4 | J07, J11–J14 |
| [P6](commercial-readiness.md#p6--hosted-qualification-and-sponsored-pilots) | **P6-RUNTIME** → A1, A2, A4.1, A4.4. **P6-CONTINUITY** → A3, A4.2, A4.4. **P6-PRIVACY** → A2.3, A4.3, A4.4. **P6-RELAVIUM** and **P6-LEARNSTACK** → A5.1–A5.2 | J15, R01–R13, H1–H7 |
| [P7](commercial-readiness.md#p7--payment-provider-and-paid-release) | **P7-PROVIDER** → A5.3. **P7-TEAM** and **P7-ROLLOUT** → A5.4 | J16 |

## Review and evidence

Continue on `development` with cohesive, reversible changes. The [review log](production-evidence.md#review-history) covers the current delivery. Use two fresh independent review rounds per delivered change set as requested by the owner. Review the implementation, verify and fix findings, then repeat on the corrected revision. Record exact revisions, commands, successful and failed cases, outstanding authorities and rollback evidence. Split a phase when a separately reversible change or external decision requires it.

Use [change records](../templates/change.md) for engineering evidence and [release records](../templates/release.md) for scope decisions. Track engineering progress as Planned, In progress, Blocked with an owner and reason, or Complete with dated evidence. Never convert technical success into a release authorization.

### Documentation review · 2026-12-21 UTC

- **Scope.** Platform, product and reliability share this plan for the [owner’s architecture request](../reviews/owner.md#production-architecture-planning). It preserves the [original pilot tasks](tasks.md) and gives each outstanding commercial requirement a stable reference.
- **Baseline.** The working revision is `6e43b00`. The [local interface review](../reviews/portal-experience.md#verification) through `2010ec3` recorded 197 application tests and 12 website tests. The [last recorded private deployment](../reviews/helsinki-uat-2026-12-20.md) used `ec6216f`. These observations cover earlier builds. Hosted comparison, independent recovery, privacy and cost results for the proposed design remain unverified.
- **Comparison.** Reviewed the edge and portable proposals against the same tenant, activation, publication and restore requirements. See [A1.1 local results](production-evidence.md#local-comparison) for the follow-up. The [proposed budgets](../architecture/operations.md#production-performance-budgets) preserve the existing service targets. All 19 outstanding commercial requirements retain their text and acceptance state.
- **Disposition.** ADR-13 remains proposed. Platform and reliability own the missing comparison evidence. The product owner decides the runtime after review. Rejecting the proposal leaves the existing writer and reader unchanged. Revise the plan and mapping before a different implementation proceeds.
