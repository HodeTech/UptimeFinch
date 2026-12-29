# Owner decision brief

**For the HodeTech owner · 2026-12-19.** What needs a ruling before production work begins? Keep the independent shared product. Test the edge option against a portable alternative before procurement. The 2026-12-19 delegation below authorizes local reference implementation and synthetic review evidence only. See [cost](../research/cost.md), [effort](../evidence/pilot-register.md#original-pilot-estimates), [implementation plan](../roadmap/current.md#implementation-and-review) and [review](review.md).

## Owner decisions already in force

- HodeTech builds and owns UptimeFinch for multiple products. Relavium first at `status.relavium.ai`, LearnStack as the second design case. Separate product audiences and branding. No external commercial approval.
- Public reading, external observation and authorized communications must survive primary Relavium site or identity loss. No product runtime may depend on UptimeFinch.
- The internal monthly gateway objective is 99.9%. Supplier-only failure affects its route. Gateway loss affects the gateway and dependent routes. Overlap counts once per route. No per-route target or contractual promise. Portal decisions 75–76 reserve separately quoted optional enterprise terms after validation.
- $15/month is a pilot planning baseline for status, monitoring and notifications. Paid inference is separate. Ownership of additional brand domains is unknown.
- **Implementation delegation · 2026-12-19.** The owner delegated decision-making and implementation authority for all planned tasks ST-00-01 through ST-06-03 on the repository `development` branch. The delegation covers local source code, tests, synthetic fixtures, documentation and review evidence. External provisioning, paid services, live probes, real notices, real personal data, public deployment and opening still require separate authorization. See the [implementation plan](../roadmap/current.md#implementation-and-review).

## Email delivery · 22 December 2026

The product was named HodeMail at this decision. The [26 December direction](#hodeconnect-integration) records the change to HodeConnect and the later local work. The decision was recorded at 2026-12-21 22:17 UTC, corresponding to 2026-12-22 01:17 in Istanbul. References to 22 December for this decision use Istanbul time.

The owner selected HodeTech’s HodeMail as the future email service and paused email work pending its readiness. Migrate existing Resend account and operational mail when work resumes. Use HodeMail for subscriber delivery as well. Keep the current installation unchanged and subscriber traffic limited to offline qualification. Other work and PR review can proceed. The [migration handoff](../integrations/hodeconnect.md) records the dependencies. This direction grants no authority for purchase, provisioning, live traffic or production cutover.

## Open questions and recommended defaults

Production acceptance of every recommendation below still awaits disposition; the local build dispositions below adapt or defer them for synthetic implementation. [Architecture records](../decisions/README.md) remain Proposed unless marked Accepted with dated evidence. The service owner should record acceptance, amendment or rejection with date and evidence.

| Decision | Recommended default | Alternative and impact | Latest decision point |
| --- | --- | --- | --- |
| D01 · Authority and staffing | Approve qualification only, two generalists plus reviewers. Assign lead and backup publisher. | One engineer extends readiness to about 23–36 weeks. No staffed fallback blocks opening. | Scope before ST-00-01, coverage before ST-05-03 |
| D02 · Hosting and spend | The original $13.23/month edge estimate excludes HodeMail. Reprice delivery and reapprove any forecast above $15. | Portable $26.23 pilot gives more database control. Managed probes raise monthly cost. | Before provisioning or ST-01-01 |
| D03 · Independent identity and host | Verify controlled zone, existing independent multifactor issuer and preannounced provider bulletin with separate factors. | New identity seats, owned fallback zone or paid distribution need quotes and independent recovery proof. | Before ST-01-03 and host work ST-04-04 |
| D04 · Contract and visibility | Adopt v1 after fixture review, manual website until marker approved, HTML history and minimal current API, publish only cleared family keys. | Sixth check and machine-readable history add validation. At one minute a sixth target adds 86,400 events/month, still under modeled allowances. | P01-03 fixture agreement, final projection before P10-04 |
| D05 · Measurement | Test M1 with two votes, minimum 20 eligible outcomes and visible gaps. Hold public numeric claims until approved. | More locations or longer aggregation could improve coverage at additional cost or slower detection. | Test baseline ST-00-03, operational choice P10-02 |
| D06 · Inference | Keep paid checks off. | Approve a separately capped six-hour sample only after route permission and meter proof. Residual quiet models otherwise remain unknown. | Before any paid check |
| D07 · Privacy and retention | Obtain specialist review of processors, transfers, consent, minors, suppression, retention and archive removal. Use synthetic data meanwhile. | Region-limited hosting or a narrower audience changes architecture, costs and launch scope. | Before real data or ST-04-02 production use |
| D08 · Notices and operations | Verified component email, reviewed EN/TR copy, explicit escalation hours and tested recovery hypotheses. | Fewer channels or different coverage needs a revised pilot scope and Portal alignment. A new mail provider needs replay tests. | Before ST-04-03 provider approval and ST-05-03 |
| D09 · Source reuse | Own core logic. Use external contracts and vetted libraries, no fork by default. | Gatus may reduce probe maintenance after qualification. Modified third-party software needs license and distribution review. | Before dependency selection or distribution |
| D10 · Expansion | Prove a shared classroom cohort and retain school privacy. Keep external SaaS deferred. | Private institutional pages or paid organizations require audience, operational and commercial redesign. | Before ST-06-02 or any commercial commitment |

## Implementation dispositions · 2026-12-19

Under the delegation above, these are local build dispositions that adapt or defer the recommended defaults for synthetic implementation only. Each row states its deviation; production acceptance still requires the named owners and external evidence.

| Decision | Disposition for this build | Evidence or remaining external gate |
| --- | --- | --- |
| D01 · Authority and staffing | A single implementation role executes ST-00-01 to ST-06-03; production duty coverage remains unassigned. | [Implementation plan](../roadmap/current.md#implementation-and-review); real coverage still blocks opening. |
| D02 · Hosting and spend | Follow the portable reference runtime in [ADR-05](../decisions/05-portable-reference-runtime.md). No cloud provisioning or spend. | Local tests only; provider pricing and quotas remain unverified. |
| D03 · Identity and host | Use local independent staff issuer and recovery path from [ADR-06](../decisions/06-independent-staff-identity.md) and synthetic DNS proofs following [onboarding](../integrations/onboarding.md) and [ADR-05](../decisions/05-portable-reference-runtime.md). | External issuer, zone control and provider bulletin remain blocked. |
| D04 · Contract and visibility | Implement v1 fixtures and contract routes. Keep public numeric claims behind the versioned, dual-controlled page approval in [ADR-07](../decisions/07-public-numeric-approval.md), off by default. | Fixture tests in the reference suite; Portal paired approval remains external. |
| D05 · Measurement | Implement M1 observed and revised editions, gaps, inherited failure and display recovery. | Deterministic vectors and drill evidence; operational method acceptance remains external. |
| D06 · Inference | Keep paid checks off and absent from the reference service. | No paid provider calls or credentials. |
| D07 · Privacy and retention | Use synthetic data only; implement minimised fields, retention jobs and removal evidence. | Specialist privacy review precedes real data. |
| D08 · Notices and operations | Use a local mail sink and synthetic recipients; no real messages. | Provider approval, quotas and real escalation hours remain external. |
| D09 · Source reuse | Own the core logic; use vetted runtime libraries without forks. | Versions and licenses recorded in the [dependency manifest](../architecture/dependencies.md); local evidence in the [evidence register](../evidence/implementation-evidence.md). |
| D10 · Expansion | Exercise LearnStack through a synthetic isolated environment and privacy-gated exporter. | Real classroom cohort and commercial terms remain deferred. |

No decision here executes a deployment, live probe, message to a real person or Portal change.

## Commercial implementation disposition · 2026-12-20

The owner directed implementation on `development` with local fixture evidence and two independent review rounds per step. The [commercial implementation record](../evidence/commercial-implementation.md) lists the delivered behavior and verification. Production placement, real processing, purchasing, payment collection and opening retain their separate approvals.

## Commercial product direction · 2026-12-20

HodeTech requested preparation of UptimeFinch for sale as a commercial product. Relavium and LearnStack are the first HodeTech customers, each with the highest package at no charge under an internal campaign. Apply a consistent integration, activation and administration standard to sponsored and paid customers.

This direction authorizes product research and a commercial proposal. The price points, plan limits, commercial workspace design, budget and delivery sequencing remain proposals for review. Procurement, payment collection, production processing and opening retain separate owner approvals. The earlier pilot dispositions still describe their original scope. Follow the [commercial proposal](../product/commercialization.md) and [readiness roadmap](../roadmap/current.md#acceptance-register).

The [commercial cost review](../research/commercial-costs.md) estimates a broader hosted footprint above the pilot allowance in D02. Review a separately approved commercial budget and a qualified deployment before buying resources.

## Private test environment · 2026-12-20

The owner authorized installing the Helsinki reader and temporary DNS with password-protected HTTPS. The production status decision and independent service requirements remain in force. This authorization covers synthetic preview use only.

**Historical setup.** The follow-up covered separate test hostnames and passwords. The independent reader was reachable and customer management and workforce administration were reserved behind authenticated 503 responses. The [Helsinki runbook](../runbooks/helsinki-preview.md) records the historical setup and required candidate readback. See [PR 1](pr-1-remediation.md#outstanding-acceptance) before any release.

**Current scope.** After merging PR #1, the owner authorized deployment to the existing Helsinki test environment for user acceptance testing. [All three test services](helsinki-uat-2026-12-20.md) were upgraded with synthetic data. [UAT](../runbooks/helsinki-uat.md) remains with the owner. The decision leaves production DNS, publication, billing and delivery gates unchanged.

## Product name · 2026-12-20

The owner selected **UptimeFinch** for the product, repository and local checkout. The application uses the new environment prefix, browser session names, service headers and format identifiers. The owner confirmed there are no archives or existing records to migrate, so the renamed build starts with fresh test data and accounts. The owner registered `uptimefinch.com` and authorized the three password-protected [Helsinki test hostnames](../runbooks/helsinki-preview.md). Production activation remains separate.

## Customer journey and trials

**Owner direction · 2026-12-20.** Design the journey from plan selection to management signup, verified email, authenticator QR enrollment, guided or validated JSON setup, automatic workforce review and role-scoped operation. Before approval customers may correct only their own application. Include role-controlled customer, payment, trial, license, support, language and incident workflows. Every plan offers a single trial of at most 15 days per customer and platform, including across email changes. The owner will supply payment provider details later.

The [journey](../product/customer-journey.md), [decision proposal](../decisions/11-customer-applications-and-trials.md) and [delivery sequence](../roadmap/current.md#delivery-phases) distinguish that direction from proposed implementation details such as starting the clock at usable workspace readiness and correcting dates inside the original cap. The existing no-charge sponsorships remain separate. This design does not open live registration, processing, service checks, publication or payments.

**Implementation delegation · 2026-12-20.** The owner requested execution of P1–P7 and other open roadmap work on `development`, delegated engineering decisions and requested two independent review rounds per delivery before PR review. [ADR-12](../decisions/12-journey-candidate.md) records the isolated implementation. [Evidence and outstanding gates](../evidence/journey-evidence.md) distinguish the implemented candidate from deployed services and externally witnessed approvals. No seller, hosted opening, charge, provider, actual personal-data processing or owner UAT outcome is inferred.

## Phase 04 engineering delegation

**23 December 2026, Istanbul · Cemil ILIK.** The Phase 04 request delegated implementation choices and synthetic review on `development`. [ADR-18](../decisions/18-customer-operations.md) records the engineering disposition under that delegation, dated 22 December UTC. The [local checks](../evidence/phase04-operations.md#observed-checks) and [PR 6 follow-up](../evidence/pr-6-remediation.md) support that limited disposition. The owner merged [PR 6](../evidence/phase04-operations.md#merge-and-verification) on 23 December 2026. Commercial terms, hosted identity, deployment and public opening still require separate approval. The [email hold](#email-delivery--22-december-2026) continues.

## Production architecture planning

**Owner direction · 2026-12-21.** Prioritize performance, security, maintainability and efficient use of infrastructure. Justify each new dependency against UptimeFinch’s workload, recovery needs and operating cost. Document the analysis and organize the work into development phases. This request is limited to documentation.

[ADR-13](../decisions/13-production-runtime.md) proposes the technical direction. The [current engineering map](../roadmap/current.md#traceability) relates A1–A5 to the [P1–P7 acceptance IDs](../roadmap/current.md#acceptance-register). The engineering preference for a portable writer, managed identity and a typed query layer remains subject to comparison and acceptance. No release, purchase, migration or execution decision was made by this request.

## Production engineering implementation

**Owner direction · 2026-12-21.** The follow-up request authorizes A1–A5 implementation on `development` with delegated engineering choices and two fresh review rounds per step. The owner asked whether the existing CX33 can cover test workloads. The [staging plan](../runbooks/shared-journey.md) makes reuse conditional on host eligibility, measured headroom and co-tenant impact. No additional machine was purchased. No change to hosted services, provider selection, production data, live sends, charging or public release follows from the [local results](../evidence/production-evidence.md).

## Phase 05 without payment

**23 December 2026 · Cemil ILIK.** Implement [Phase 05](../roadmap/phase05-billing-and-commercial-operations.md) on `development` without taking payment or connecting a payment provider. HodeTech products including Relavium and LearnStack can enter a private coupon for free service. [ADR-19](../decisions/19-zero-charge-agreements.md) records the local implementation boundary. The owner merged [PR 7](../evidence/phase05-commerce.md#merge-and-verification) on 23 December 2026. Live grants, rollout and email delivery remain separate.

## Application transfers

**25 December 2026, Istanbul · Cemil ILIK.** Keep new applications available with a coupon field at checkout. Show the selected package price and take the application at its agreed total. Offer bank transfer or SWIFT only. A positive balance waits for confirmation by finance or admin. A full discount bypasses that confirmation. Keep a later card integration possible. Review each workforce menu. [ADR-22](../decisions/22-application-transfers.md) records the implementation choices. The [earlier Phase 05 decision](#phase-05-without-payment) describes the merged baseline. This change authorizes local engineering and synthetic verification. Hosted opening, sending mail and moving funds remain separate decisions.

## Shared CX33 preparation

**24 December 2026, Istanbul · Cemil ILIK.** Prepare the website, all portals and continuity tooling on development for the existing shared CX33 at zero incremental spend. Exclude demo and test data from production. [ADR-20](../decisions/20-shared-cx33-preparation.md) records the delegated engineering choices. Preserve the existing pilot, email hold and no-payment scope. This request prepares a candidate. Host access, provisioning, public activation, live observations, real data and commercial acceptance require separate authority.

## Service monitoring and portal experience

**25 December 2026, Istanbul · Cemil ILIK.** Extend service-level HTTP and HTTPS monitoring, certificate and response timing, incident detection and recovery, traffic statistics and uptime history. Support configuration and connection feedback during application and management. Review the website, support, status, team and platform journeys for clear, accessible use. [ADR-21](../decisions/21-service-monitoring.md) and [PR 8 verification](../evidence/pr-8-remediation.md) record the implementation. The shared placement remains empty and held. No authorization for additional spend, real delivery, customer data, live probes, deployment or opening follows from this request.

### Read-only CX33 measurements

**26 December 2026, Istanbul · Cemil ILIK.** The owner confirmed the existing shared target, supplied its private operating guide and authorized read-only capacity measurement and inspection of the existing installation. [F06-01 field notes](../evidence/phase06-execution.md#external-evidence-and-next-actions) distinguish this observation from a qualified baseline. No installation, service change, load trial or new spending was authorized. Keep connection material and raw results outside Git.

## HodeConnect integration

**26 December 2026, Istanbul · Cemil ILIK.** Resume local email engineering and template preparation for UptimeFinch under the product name **HodeConnect**. This supersedes the engineering pause in the [22 December decision](#email-delivery--22-december-2026). Preserve existing installed settings. Private provisioning, live traffic, provider qualification, sibling changes and cutover remain separate. See [ADR-23](../decisions/23-hodeconnect.md).

**27 December 2026, Istanbul · Cemil ILIK.** Replace the retired HodeConnect API with REST v2. Review the integration guides, existing email flows, delivery form and tests with independent agents. The [local results](../evidence/hodeconnect.md) cover UptimeFinch on development. Hosted access, provider approval, spending and real messages remain outside this change.

**27 December 2026, Istanbul · Cemil ILIK.** Adapt UptimeFinch on development to HodeConnect M4f at `3d31831`. Verify against the pinned producer with synthetic recipients only and two independent review rounds. Keep existing sender choices, provider evidence requirements and the subscriber hold. No sibling changes, hosted connection, external delivery, deployment or publication. See the [local decision](../decisions/24-hodeconnect-m4f.md) and [qualification record](../evidence/hodeconnect-m4f.md).

## Local design and UAT scope

**29 December 2026, Istanbul · Local work.** The [design record](../evidence/appearance-themes.md) reports concept 16 for the website and portals and concepts 12, 16, 17 and 24 for reader choices. The record is the source for those numbers. The [earlier guide checkpoint](../evidence/portal-guides.md) predates the selection.

The owner requested an end-to-end MVP review, a corrective action plan and local implementation of the [six findings](../evidence/uat-2026-12-29/remediation-plan.md). The subsequent [offline preview](theme-preview.md) request covers service-specific 30 and 90 day views, incidents, planned work and optional percentages. These requests authorize local work and synthetic checks only. [Numeric approval](../decisions/07-public-numeric-approval.md), participant acceptance, live delivery, deployment and public opening remain separate decisions.
