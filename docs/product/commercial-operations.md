# Commercial customer and administration standard

**Proposed · 2026-12-20 · Product, platform and operations.** Apply one onboarding and administration workflow to trial, sponsored and paid organizations. Follow the [customer journey](customer-journey.md) and [role and screen specification](portal-workspaces.md). Use the existing [manifest format](../reference/onboarding-manifest.md), [measurement policy](../reference/measurement.md) and [access boundaries](../reference/access.md) as the starting interfaces. Scope and plan recommendations are in the [commercial proposal](commercialization.md). Follow the [customer request runbook](../runbooks/commercial-onboarding.md) for concrete operating steps. Capabilities described here beyond the local reference are planned.

## Organization, audience and authority

| Layer | Ownership and boundary |
| --- | --- |
| Customer organization and billing account | One organization owns its commercial workspace and entitlements. A billing sponsor is a reference to funding authority. It conveys no data access. Give Relavium and LearnStack separate organizations for the commercial pilot to prove the same isolation expected of unrelated customers. |
| Product and environment | Each product has a reviewed map and a nominated operator. Environments have separate configuration revisions, identities, storage and job scopes. Stage with separate hosts, test mail and separate ownership grants. |
| Page, host and audience | Each page has an explicit scope, host binding generation, eligible component keys and independent bulletin. A public visitor reads only approved page content. An optional private audience requires a separate authentication and authorization policy. |
| Workload and evidence | A probe or exporter has a revocable, narrowly scoped identity. Accept approved signal families and verify the deployed map. Logs contain classified metadata and aggregate counts. Never place secrets or raw customer activity in the manifest, intake events or public history. |

Use the [existing permission matrix](../reference/access.md#permission-matrix) for narrow product roles. Use separate applicant, organization owner and billing roles for commercial access. The owner manages the organizational relationship and membership delegation, the billing administrator sees invoices and plan information, the product operator proposes configuration, the responder investigates and drafts, the communications owner publishes with an explicit page grant, and the privacy reviewer approves authorized export and erasure. Read-only roles see only eligible records. Staff MFA, scoped authorization, audit capture and consent apply across packages.

Keep the HodeTech platform console on a separate administrative surface. Provisioning, metering, support and incident roles require separate scopes. Default support sessions see configuration health and redacted references. Any exceptional access has a reason, time limit, documented approval and audit. An operator must be able to trace who made a change and which customer and revision it affected. Keep emergency publisher credentials and custody independent of both the customer identity system and HodeTech's normal support session.

## Standard customer lifecycle

```mermaid
flowchart LR
    A[Select plan and verify applicant] --> B[Submit configuration for review]
    B --> J[Approve and prepare workspace]
    J --> C[Qualify staging]
    C --> D[Approve and activate]
    D --> E[Operate and review changes]
    E --> F[Export and retire]
    G[Trial or funded agreement] --> B
```

| When | Customer workflow | UptimeFinch control and evidence |
| --- | --- | --- |
| Evaluate | Open a read-only demonstration or begin a verified application. Choose target scenario, expected operators and the candidate package. | Show environment and fixture markers. Bind the organization to a verified accountable owner before staging real targets. Limit signup data to the approved identity and application purpose. Stage unknown hosts privately and route staged messages to the approved sink. |
| Configure | Propose a product and environment in the application. Choose manual coverage, monitored endpoint or aggregate exporter for each component. Use the same setup in the dashboard and CLI. Import or download the versioned JSON manifest. | Use [onboarding validation](../integrations/onboarding.md#integration-procedure). A dry run shows normalized scope, revision, affected components, policy limits and checks still needed. Distinguish a desired change from the active configuration. Pin the review artifact and redact credentials. |
| Review | Submit the verified configuration. Track and correct only the application while awaiting review. | Route the exact revision to independent workforce review. Create the private placement and activate initial membership only after approval. Apply [trial eligibility](../decisions/11-customer-applications-and-trials.md) or separately approved funding. |
| Verify | Complete the second administrator invitation and assign responder, publisher, alternate and privacy reviewer. Prove DNS and fallback custody. Register independent runners or scope an emitter. Send staged outcomes and preview EN/TR content. | Issue write identities after approvals and display secrets only through the approved credential workflow. Check ready, degraded, unknown, retired keys, component subscription, duplicate receipt and wrong-organization denial. Keep provider evidence and approval records tied to version and host generation. |
| Activate | Review the publication preview and who may receive email. Approve the scope, planned date and rollback owner. Verify the public address after activation. | Apply a version-checked, idempotent configuration change. Activate readers before emitters. Confirm main and independent bulletin externally. Activate real sends separately after the sender and consent gates. Keep the last compatible revision for rollback. |
| Operate | Triage evidence, prepare an incident or maintenance, preview by language and approve publication and optional notification. Use independent bulletin on writer or identity loss. | Correlate observed, approved, projected and delivered states through opaque identifiers. Keep observed gaps visible. Deduplicate alert transitions and send intents, recheck consent at handoff, and preserve retries and corrections. |
| Change | Preview a new receiver, revision, target, hostname, plan or approval. Review a migration impact table. | Require an expected revision. Display additions, rebinds, credential rotation, audience effects and withdrawals explicitly. Hold on stale or unverified scope. Review destructive changes separately. Verify both the forward migration and reversal path. |
| Leave | Export eligible configuration and records. Stop renewal or request retirement. Confirm relevant host and retention dates. | Use [retirement](../integrations/onboarding.md#retire). Complete or withdraw public communications, stop new enrollments and send intents, retain valid unsubscribe/deletion links, revoke producers and retire the host. Keep a reconciled deletion and restoration record under the approved retention policy. |

Use one configuration model and validator behind UI, CLI and any future API. A proposed apply operation carries organization and environment, manifest version, active version precondition, candidate reference, idempotency intent and approval evidence. Store the previous compatible configuration. Assign permissions independently. Treat file removal as a proposed change requiring explicit retirement or rollback review. Scheduled operations and queue jobs recheck scope, revision and entitlement when they run. Confirm URL ownership and enforce [safe target and egress controls](../reference/access.md#prevent-cross-product-disclosure) when checks are connected.

**Migration in.** Import approved public labels, historical dates and incidents with scoped stable IDs and an origin note. Preserve the data source and keep time with insufficient coverage unknown. Handle subscribers in a separate disclosure review. Confirm consent provenance, selected components, language, suppression and withdrawal state. Ask for verification when proof cannot be used. A rehearsal sends no real messages and keeps the previous status host compatible until cutover is confirmed.

## Workspace and platform console

Use one branded public page per published status scope, one shared customer management portal and a separate HodeTech back office. The [portal boundaries](../architecture/commercial-portals.md#portal-responsibilities) define the proposed addresses, user journeys and trust boundaries.

Every staff screen shows organization, product and environment at the point of action, plus the active or proposed revision when it matters. Present role-appropriate actions in context. Display missing approval and recovery options where an authorized operator can act. Use plain-language labels, predictable navigation, accessible feedback, keyboard operation and responsive EN/TR layouts. Keep user-facing status and operational errors understandable without exposing provider details. The public reader, subscriber links and staff surfaces have separate access policies.

| Customer workspace section | Daily task and required interaction |
| --- | --- |
| **Overview and setup** | Show last independent read, fallback availability, open cases, observation age, publication lag and mail hold. Guide a new user from blank workspace to verified staging signal. Group missing evidence by responsible role and show the next action. |
| **Integrations** | Compare desired and active manifest, validate changes, show accepted/rejected aggregate events, gaps, runner independence and registration revision. Issue and rotate scoped identities through approval. Display safe error reasons and an opaque diagnostic reference. Keep raw customer payloads and credentials out of routine views. |
| **Pages and domains** | Set bilingual component labels, groups, theme and layout. Preview EN/TR and mobile on the same revision. Track verification, TLS and the fallback address. Invoke a controlled rebind or withdrawal with review. Limit theming to supported fields. |
| **Incidents and maintenance** | Separate investigation from public notices. Draft, preview, inspect impacted services and estimated eligible recipients, approve and publish. Use different badges for draft, approved, awaiting projection, public and delivery outcome. Preserve unsaved wording on conflicts and show the competing revision before approving again. |
| **Subscribers and delivery** | Show per-page audience health, aggregate verification, consent scope, queue state, provider receipts, bounces and suppression. Deny bulk contact access by default. Route a named export, deletion or restore review through a privacy role. Provide controls to hold and reconcile sends during uncertainty. |
| **Team and audit** | Invite staff to exact scopes, request, second-review, apply or revoke privileged grants, review activity by actor and page, and rehearse alternate publishing. Make a grant and a plan feature distinct in the review record. |
| **Plan, usage and billing** | Show current plan, included capacity, observed use and renewal or campaign status. Explain request denials and preview the effect of upgrades or downsizing. Use a hosted payment page when collecting cards. A billing administrator has access to receipts and invoices within the same organization. |

The **platform console** follows a different scope. It contains organization provisioning and holds, approval queues for ownership, campaign and access changes, worker capacity and health by environment, domain and mail reconciliation, restricted support and the audit and restore record. Keep platform incidents and customer-authored notices distinct. Remove privileged actions from self-serve UI by enforcing authorization at the service as well. Do not expose contacts, workload credentials or other customer manifests through platform-wide search.

## Plans, billing and entitlements

Use the [billing contract](billing-lifecycle.md). Version the package catalog and assign each organization trial scope, a subscription or a sponsorship linked to one effective catalog revision. Evaluate billing state, allowed capabilities and limits, customer role grants, verified configuration and production approval independently. Acting on a paid capability requires all relevant checks. Grant publishing authority through the role approval workflow. The public reader serves its approved snapshot independently of billing.

Document these measurement rules and expose counts in the workspace:

- Count active public pages and hostname bindings currently allocated. Count each distinct registered target once for its two standard regions. Count each active aggregate series by environment and region. Report scheduled runs, accepted events and replays separately for cost and abuse control. Count active named staff memberships once, including owners. Reserve one seat per distinct pending invitation until expiry or revocation. Trials and staging have their own bounded capacity.
- Count each verified page-and-address membership once for subscriber capacity. Following two components on the same page still counts as one membership. Count each unique provider-accepted email to one recipient once for email allocation, including confirmation messages. Reconcile ambiguous receipts before retrying. Preserve a separate provider-cost ledger for charges that fall outside customer usage.
- Meter by the contracted billing period. Show warnings at proposed 70%, 85% and 100% usage bands. Reserve notification capacity for verification and urgent, approved updates, with the exact allocation validated in pilots. Show the impact when approval requests exceed capacity. Authorize capacity purchases explicitly. Preserve public publication, verification of live scope, recovery and removal controls when allocation is exhausted. Record unsent intents explicitly and do not replay expired incident mail.

When the organization reaches verified-subscriber capacity, show a temporary enrollment hold to new visitors and preserve existing preference and withdrawal access. Show the workspace operator the limiting metric and the approval path for capacity. Keep incident subscriptions separate from marketing consent and lists.

| Commercial state | Customer behavior and protection |
| --- | --- |
| Trial or sponsored | Apply the trial or sponsored plan limits and gate actual sends and public activation through the same readiness process. Show internal sponsorship as zero charge and keep its expiry or review in audited metadata. |
| Active | Apply the current approved package revision. Apply a paid upgrade after reconciliation and policy checks. Make the effective date and new limits visible. |
| Payment failure and grace | Notify authorized billing contacts and retain existing service within the published grace terms. Show remediation. Keep incident publication and unsubscribe available. Verify provider state before any further restriction. |
| Cancel at term end or downgrade | Preview over-limit resources. Agree which pages, targets or members will continue. Preserve already approved notices, consent and export under the applicable retention terms. Require a reviewed withdrawal plan for anything that stops being served. A billing event cannot delete resources or reuse a hostname. |
| Closing and closed | Keep the independent withdrawal notice and consent removal path as agreed by the qualified procedure. Reconcile exports and authorized deletion, revoke access and close the billing account independently. |

Use a hosted checkout and a provider adapter for external payments when authorized. Stripe provides a subscription lifecycle and customer portal. Paddle offers a merchant-of-record model. Verify seller entity, supported markets, settlement, invoicing, processor terms and applicable tax handling with the responsible finance and privacy owners. Capture immutable provider event identity, authenticate callbacks, deduplicate updates, and reconcile out-of-order facts with the provider before applying entitlement changes. Show pending confirmation on the return page until reconciliation completes. Keep documented plan mappings and an auditable recovery path that can operate with the provider unavailable. [Stripe subscription lifecycle](https://docs.stripe.com/billing/subscriptions/overview) · [Stripe customer portal](https://docs.stripe.com/customer-management) · [Paddle model](https://www.paddle.com/paddle-101)

## Acceptance examples

**New paid workspace.** An owner verifies a staging probe and a versioned manifest. A responder drafts an English and Turkish incident. An authorized publisher previews the affected page and opted-in audience and approves one publication. The main and fallback stay reachable during a modeled identity outage. A repeated projection or notice action produces one intended effect.

**Identity, billing and operator failure.** A user with a Scale entitlement and no publisher grant is refused. A duplicate or late billing callback cannot reopen a retired audience. An expired grant, held sender and revoked subscriber each fail closed in their own operation. Loss of billing or delivery leaves a public incident readable. A restored backup remains held until suppression, host control and revocations are reconciled. Qualify these against the [commercial readiness plan](../roadmap/current.md#acceptance-register) and the existing [release matrix](../evidence/verification.md).
