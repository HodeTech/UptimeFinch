# Production architecture for UptimeFinch

**Design proposal · 2026-12-21.** [ADR-13](../decisions/13-production-runtime.md) explains the preferred portable design and alternatives. [A1–A5](../roadmap/production-architecture.md) defines when to build and verify it. The [commercial checklist](../roadmap/commercial-readiness.md#delivery-phases) owns release acceptance.

## Current baseline and target

At `6e43b00` on `development`, the [application](../../package.json) runs on Node 22, TypeScript and Hono. It uses SQLite and direct SQL without an ORM. The [local customer identity flow](../../src/journey/identity.ts) manages verification, sessions and authenticator enrollment. The [shared primitives](../../src/lib/crypto.ts) use scrypt for passwords and AES-256-GCM for protected factor data. External effects in this rehearsal are synthetic. The [journey](../runbooks/journey.md) runs on loopback. The [last recorded Helsinki release](../reviews/helsinki-uat-2026-12-20.md) is `ec6216f` with a fixed test reader. The newer local portals, the architecture below and the hosted service represent different scopes.

A product outage must leave visitors able to read the last verified information and staff able to communicate through independent channels. Relavium and LearnStack keep their own identities, application traffic and deployment schedules. A failed status service must never block product requests or account-free BYOK.

## Runtime boundaries

```mermaid
flowchart TB
    Visitor --> Site[Static website]
    Visitor --> Reader[Public reader and CDN]
    Reader --> Objects[Approved snapshots and host bindings]
    Visitor --> Bulletin[Independent emergency bulletin]
    Publisher[Independent duty publisher] --> Bulletin
    Customer --> Management[Management portal]
    Staff --> Admin[Workforce portal]
    Admin --> Workforce[(Workforce registry)]
    Admin <-->|Scoped commands and receipts| Management
    Management --> Registry[(Customer registry)]
    Management --> Services[Scoped operating services]
    Product[Product aggregates] --> Intake[Evidence intake]
    Runners[Two external observers] --> Intake
    Intake --> Environment[(Environment store)]
    Services --> Environment
    Subscriber --> Consent[Consent and withdrawal]
    Consent --> Environment
    Workers[Bounded workers] --> Environment
    Workers --> Registry
    Workers -->|Approved projection| Objects
    Workers --> Providers[Mail and billing adapters]
```

The arrows describe authorized interactions. Readers have read-only access to issued public representations. The workers box groups separately scoped jobs. Each job type receives access only to its own source and authorized effects. A publisher cannot use billing or mail credentials. A subscriber action has its own endpoint and remains usable without a product account. The emergency publisher has separate infrastructure, identity, DNS and operational access from the product, writer and primary reader.

Use one repository and one versioned release with separate entry points for management, workforce, worker, reader and runner responsibilities. Share pure domain code. Run independent external observers in distinct networks. The diagram does not imply one VM per box. The website is a static build. A customer joins by reserving capacity and binding a verified host on the shared platform, following the [provisioning design](tenant-provisioning.md).

## Code ownership and maintenance

| Proposed location | Responsibilities |
| --- | --- |
| `src/apps/` | Assemble management, admin, reader and worker entry points with scoped dependencies. Parse inputs, invoke a use case and render a result. Keep runner and emergency credentials outside regular web processes. |
| `src/modules/` | Group identity, organizations, onboarding, domains, subscriptions, entitlements, billing, monitoring, incidents, maintenance, publishing, notifications, support and audit by business responsibility. Each owns its write rules and query boundaries. |
| `src/infrastructure/` | Provide database, jobs, storage, issuer, email, payments and telemetry adapters. Keep external SDKs and failure translation here. |
| `src/ui/` | Share layouts, component markup, form errors, accessibility behavior, tokens and localized copy. Components receive authorized view data. |
| `src/shared/` | Keep small reusable validation, time, error, configuration and identifier primitives. Keep [M1](../reference/measurement.md) deterministic with injected time and versioned inputs. |

These are logical destinations for incremental work. Begin with a page change spanning [the current workspace](../../src/journey/workspace.ts), [page operations](../../src/journey/pages.ts) and their data access. Extract only along real ownership boundaries. Avoid generic repositories, an interface per table and a repository-wide directory move. Keep one authoritative business rule for each decision, including the rights needed to render or execute a command.

Preserve strict TypeScript and unchecked-index checks. Validate untrusted requests at runtime. Keep the [v1 interface](../reference/contracts.md) and [onboarding manifest](../reference/onboarding-manifest.md) versioned, with compatible OpenAPI descriptions for HTTP endpoints, bounded payloads, stable error codes, request references and localized field guidance. Check module cycles, schema drift, contract fixtures, deterministic replay, authorization and query counts in CI. Use an independently reviewed change record for changed data or access boundaries.

## PostgreSQL and tenant boundaries

The three logical areas below can share one cluster within each deployment stage. A database per operating environment preserves the isolation unit in [ADR-09](../decisions/09-shared-tenant-provisioning.md). A shared cluster also shares capacity, outages and physical recovery. Budget connections and migrations across all databases.

| Authority | Durable data and write boundary |
| --- | --- |
| Customer registry | Verified identity links, organizations, grants, applications and revisions, verified platform lineage, hostname reservations, capacity, membership, trial consumption, terms, entitlements, invoices, support, command receipts and audit. Commit related activation effects together. |
| Operating databases | One private database per product environment. Store services, evidence, ordered cursors, incidents, maintenance, history, consent, delivery and projection requests. Bind individual page audiences and revisions inside it. |
| Workforce registry | Workforce identities, scoped capabilities, independent reviews, approval receipts, inbox and audit. Exchange authenticated versioned commands with management. No administrative connection into customer storage. |

Preserve the separate restricted suppression and removal records described in [data ownership](data.md). Keep protected trial recovery evidence outside the primary restore scope. A workforce view of billing or support obtains only the fields authorized for the current case. A read model with missing or stale grants must fail closed.

- Resolve the organization, product, environment and page from trusted grants and bindings. Use scope-appropriate composite foreign keys, uniqueness constraints and revision checks. Canonical hostname reservations are global. Never route a database connection using a client-provided name.
- On shared scoped tables use PostgreSQL [row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) for reads and writes with default denial. Runtime roles cannot own tables, bypass policies or perform migrations. Set verified scope for one transaction and test the same pooled connection across two organizations, including rollback and absent scope. Review narrowly privileged registry and cross-tenant operations separately.
- Maintain explicit per-service and total connection limits with bounded idle pools. Reserve room for restoration and publishing. Index the actual scoped filters, unique operations and time ranges. Capture plans, rows examined, lock waits and write amplification before and after changes. Precompute history from canonical editions. Partition by time only when retention, maintenance or query measurements justify it.
- Use ordered, checksummed SQL migrations and generated types for the selected query layer. Run integration and concurrency tests on real PostgreSQL. Keep the local SQLite reference as a reproducible baseline during transition. [PostgreSQL database boundaries](https://www.postgresql.org/docs/current/ddl-schemas.html) require explicit handoff between databases.

## Activation and recovery

Use [the existing trial rules](../decisions/11-customer-applications-and-trials.md#exactly-one-bounded-trial). An email, a plan change or a renamed domain cannot reset eligibility. Launch, Team and Scale share the same 360-hour cap. Zero-charge sponsor agreements follow a separate funding path.

1. Freeze the normalized application and evidence revision. Commit the review request and outbox entry together. The workforce inbox deduplicates events. A changed application invalidates the prior decision. Verify the two distinct human approvals, their scope, expiry, current authority and digest at execution.
2. Reserve the verified customer–platform pair under a stable operation ID in the registry. Before activation, durably record a matching reservation in independently protected recovery history. A reservation alone grants no access and starts no clock. A conflicting claim or missing history holds the operation.
3. Allocate the private environment idempotently. Read back the intended page, revision and capacity. Keep public access, source admission, sender activation and charging independently controlled.
4. In **one management transaction** recheck the claim, approval, version, capacity and private readiness. Record consumption, owner membership, term start T in UTC, immutable hard end T + 360 hours, initial effective end, ready state, session invalidation, receipt, audit and notification intent. A retried command returns the original result. Prevent a second grant with a unique verified-pair constraint.
5. Confirm the original receipt and start time to independent history through a durable job. Compare both authorities before releasing reservations, admitting new claims for that scope or reopening after restore. Preserve a minimum approved match record and review retention with privacy.

**Failure examples.** If placement stops after reservation, retry the same private allocation without consuming time. If the registry commits and the acknowledgment is lost, recover T from its receipt. If a restore predates that receipt while independent history still has a reservation, quarantine the pair. Reconstruct from verified evidence or escalate to the designated reviewers. Neither elapsed time nor an empty restored table proves eligibility. Test all three cases with concurrent requests.

## Identity, access and data protection

- Use separate managed OpenID Connect clients, audiences, redirect origins, keys and recovery policies for customer and workforce access. Evaluate existing independent issuers first. Compare regional processing, MFA enrollment and recovery, SSO and SAML options, revocation, audit export, availability, cost and migration. Link by validated issuer and subject. Require explicit verified linking before moving an existing account. Follow [OWASP OIDC guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html).
- The issuer handles authentication, verified email, password recovery and factor lifecycle. Offer customer TOTP with a private QR and manual setup option. Require customer MFA and fresh verification for sensitive changes. Require phishing-resistant WebAuthn for workforce and independently controlled privileged recovery. Qualify backup authenticators and loss of the issuer. [NIST authentication guidance](https://pages.nist.gov/800-63-4/sp800-63b.html) distinguishes typed OTP from phishing-resistant verification.
- Keep server-side, revocable sessions, host-only Secure and HttpOnly cookies, rotation and idle and absolute limits. Use a maintained OIDC library with authorization code flow, PKCE, state and nonce validation. Test the cross-site callback separately from the stricter portal session policy. Enforce origin and CSRF checks for mutations. Keep issuer tokens server-side. Use opaque session cookies and short-lived login correlation cookies. Redact authorization callbacks from logs and remove transient parameters from the browser URL after the exchange.
- UptimeFinch owns [roles, field visibility and grants](../product/portal-workspaces.md). Resolve authority and entitlement again on each command, background effect and download. Require independent approval for privileged operations. Keep audit records scoped, protected against modification and free of secrets. An unapproved applicant can only maintain their own application. Visitors can read anonymously and subscribers verify contact ownership separately.
- Use per-service identities, managed secret access, rotation, least network access, CSP, request and rate limits and bounded retries. Only isolated runners may contact verified destinations under an approved egress policy. Revalidate target changes. Never initiate checks from an uploaded document or a browser form. See [OWASP guidance on server-side requests](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html).
- Map relevant [OWASP ASVS 5.0.0](https://owasp.org/www-project-application-security-verification-standard/) Level 2 requirements to test evidence, owners and reviewed exceptions. Record dependency, secret, artifact provenance and configuration checks. Follow [privacy lifecycle controls](commercial-assurance.md#privacy-lifecycle) for minimization, transfers, opt-out, export, deletion and backups. Never include student identities, personal contact details, BYOK keys or private ticket notes in a public projection.

## Durable work and publication

Each authoritative database commits a state change and its outbox or job intent together. Use stable scoped keys for delivery, deduplication and reconciliation. A worker claims a bounded batch with a lease, timeout and monotonically increasing fence. Finish external calls outside the claim transaction and reject completion by an expired owner. Use [SKIP LOCKED](https://www.postgresql.org/docs/current/sql-select.html) for independent queue claims. Preserve one ordered evaluator cursor per partition and contiguous history. A locked minute cannot be skipped in the computed result.

Prioritize live evidence, withdrawal and incident publication over backfill, exports and bulk mail. Limit concurrency per tenant and globally. Apply bounded backoff with jitter, capped attempts, dead-letter review and controlled replay. Recheck authorization, consent, suppression, state and version before effects. Track accepted, delivered, rejected and uncertain separately. A timeout after a provider call requires status reconciliation before retry. Use authenticated, deduplicated payment events and [the finance state machine](../product/billing-lifecycle.md). No timer, invoice or payment may reopen a retired host.

Publish immutable sanitized bilingual snapshots from a committed revision. Switch the active pointer conditionally by host generation and revision. Serve only a verified host and correct locale. Cap cache duration at the lesser of 30 seconds and remaining validity. Apply [the public read contract](../reference/contracts.md#public-read) before returning cached content or a 304. At expiry show unknown observed state and last verified time while retaining approved incident updates. Missing snapshots lead to the safe 503 fallback. Unknown hosts return 404. Revoke old bindings before reuse. A stale CDN response must never override expiry or withdrawal.

## Interface design

Retain static marketing HTML, optimized responsive illustrations, local fonts, deferred small scripts and scoped cache headers. Keep preview, signup and paid availability consistent with the actual release. Share branded, server-rendered layouts and accessible inputs, filters, pagination, tables, alerts, dialogs, status badges, empty and error states, dates and wizard steps. Keep critical submission, review, verification, publication and opt-out reachable by keyboard without client scripts. Supply a server-side alternative for any required enhancement.

Add browser code only where it improves a measured task such as local preview, JSON guidance, filtered lists, draft recovery or a timely incident refresh. Keep optional charts subject to the [R16 decision](../roadmap/journey-evidence.md#expansion-decisions). Validate again on the server. Protect unsaved edits and expose conflicts with the current revision. Preserve the [interface review](../reviews/portal-experience.md) and [interaction criteria](../product/experience.md#interaction-and-localization) across English, Turkish, time zones, 320 px, zoom, slow connections and real assistive technology.

## Hosting, visibility and recovery

Use the [CX33 staging limits and CX23 comparison](../reviews/hetzner-capacity.md) as hypotheses. Keep staging credentials, stores and senders separate from production. Measure 72 hours of shared-host impact before placing additional staging load. Benchmark a dedicated CX23-class writer, PostgreSQL and worker together under ingestion, publication, replay and backup. Prefer a writer independent of Relavium’s hosting provider. A shared provider requires recorded risk acceptance and independent continuity evidence. Scale memory only for measured pressure. Investigate CPU steal and storage latency independently. Price a standby or managed database if recovery or availability fails.

Use structured JSON logs with request and correlation IDs, restricted opaque scope, version, outcome and duration. Redact personal fields and tokens including proxy logs. Bound log retention and metric cardinality. Track latency, errors, CPU, memory, event loop lag, pool saturation, slow queries, lease age, observation lag, snapshot expiry, per-tenant usage, billing discrepancies, mail outcomes and backup age. Externally monitor both public routes and worker heartbeats. Route urgent alerts to an independent on-call channel with a primary and alternate owner. Use [thresholds and actions](operations.md#capacity-and-alarms).

Combine encrypted off-site base backups and continuous WAL archiving for [point-in-time recovery](https://www.postgresql.org/docs/current/continuous-archiving.html) with the [logical checkpoint and removal policy](operations.md#backups-and-releases). Restore a physical backup into an isolated cluster. Extract and reconcile only the permitted scope before any tenant recovery. Preserve neighbors. Compare grants, host generations, consumption history, removals, suppression, pending notices, provider receipts and financial state with current independent evidence. Keep affected writes and external effects held on uncertainty. Prove the emergency bulletin can be updated without the normal writer, product login or issuer.

## Migration and rollback

1. Inventory actual state per stage, classify synthetic data and record approved retention. Start a new production store empty when there is no authorized data to transfer. Never promote disposable accounts, authenticators, test sender records or fixture charges into production.
2. Expand compatible schemas, qualify migrations on copies and compare scoped counts, domain outputs, timestamps, identity links, constraints, consent generations and audit references. Require a rehearsal with a failed import and a reused command ID. Keep sending, billing and public switching disabled.
3. Freeze the affected writer, drain or fence jobs, checkpoint, verify final differences and change one scoped route. Require one active writer, fresh sessions, a readback and a neighboring control. Observe before expanding. Retire old fields only after compatibility and rollback windows pass.
4. Before target writes, restore the previous route after confirming its checkpoint. After target writes, stop new effects, preserve receipts and reconcile deltas through a rehearsed reverse path or forward repair. Never point back to a stale writer. Preserve valid public content and withdraw unsafe bindings. Follow [continuity](../runbooks/continuity.md) and [release review](../runbooks/release.md).

External documentation linked here was reviewed on 2026-12-21 for design constraints. Reconfirm supported versions, processing terms and costs for the actual candidate. The proposal supplies no external operating evidence.
