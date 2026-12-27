# Commercial deployment and hosting

**Proposed · 2026-12-20.** Qualify a shared hosted platform for UptimeFinch and provision isolated customer environments within it. The current [portable reference](../decisions/05-portable-reference-runtime.md) uses loopback, SQLite and synthetic delivery. The procedures below describe the production candidate and its acceptance. Use the [budget model](../research/commercial-costs.md) for sizing and the [release record](../templates/release.md) for approval.

**2026-12-21 comparison.** [ADR-13](../decisions/13-production-runtime.md) proposes the portable writer as the preferred candidate for [A1](../roadmap/phase06-continuity-and-production-acceptance.md#platform-work-that-starts-early). Compare the edge topology below with [the portable design](production.md) under the same constraints. Include the single-writer pilot and redundant portable configurations as separate cost and recovery cases.

## Hosting topology

Customers can share the UptimeFinch platform while their product servers remain independent of it. The [Helsinki CX33 review](../reviews/relavium-hosting.md) documents the installed private synthetic preview and a possible future product-side integration. Keep the hosted platform and its recovery paths available through loss of that origin.

```mermaid
flowchart LR
    C[Customer services] -->|Async minute aggregates| I[Private intake]
    A[Regional runner A] -->|Probe result| I
    B[Regional runner B] -->|Probe result| I
    I --> D[(Scoped evidence and jobs)]
    U[Customer workspace] -->|Approved updates| D
    D --> X[Evaluator and publisher]
    X --> R[Independent public reader]
    R --> V[Visitor]
    X --> M[Scoped email worker]
    P[Separate publisher and custody] --> F[Fallback bulletin on another provider]
    F --> V
    W[Outside checks] --> R
    W --> F
```

| Surface | Edge candidate | Ownership and failure boundary |
| --- | --- | --- |
| Public page and current JSON | Dedicated read Worker with published host bindings and sanitized R2 snapshots | Resolve the verified host and generation before serving content. Keep expiry in the reader. The public path uses no staff session, private registry write, payment provider, sender or product dependency. Use a separate status deployment under the UptimeFinch control plane. |
| Staff, intake, evaluation and publication | Separate Worker entry points and grants, D1 environment stores and a restricted registry. Schedule evaluation and projection per approved scope. | Keep durable receipts, bounded work and monotonic projections. Recheck active writer, map and audience on every relevant request or queued effect. Validate actual database distribution, connection fan-out, provider limits and backlog behavior. A hot customer gets a reviewed shard or dedicated footprint. |
| Probe fleet | One or more pairs of independently operated small Linux runners. Price DigitalOcean and Lightsail as candidates with different networks and locations. | Pin each authorized target, registration and region identity. Qualify actual placement, clock, probe cutoff, safe egress and overload. Runners only deliver probe facts. |
| Subscriber and delivery services | Separate management links, queues, suppression checks and authenticated [HodeConnect delivery events](../integrations/hodeconnect.md) after migration | Scope contact data, sender identity and usage per environment or approved tenant. Resolve current consent at handoff. Validate sender and production quotas, reconciliation and revocation during staging. Hold uncertain sends and keep public reading and withdrawal available. |
| Emergency publication and encrypted recovery | Independent account, credentials, DNS zone, private S3 origin and CloudFront for bulletins. Store separately protected recovery artifacts under approved custody. | Give each page its own fallback hostname and publication grant. Several approved hostnames can share an independent recovery distribution after host and cache isolation pass. Outsider checks exercise main and fallback without the normal staff issuer. Keep archive and emergency publishing privileges distinct. |
| Identity, billing and support | Independent staff identity and recovery path. Hosted checkout or controlled invoicing, separate from request processing. Platform console with scoped staff access. | Verify provider and staff custody separately. Revenue status controls commercial provisioning through entitlements. It has no synchronous effect on product requests or public availability. |

The portable alternative uses redundant Node application and worker instances, managed PostgreSQL with standby and a static public serving path, while retaining outside runners, separate email and fallback. Treat a target design as accepted after paired evidence on timing, isolation, contention, restore, cost and operations. [Existing architecture](overview.md) · [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) · [Managed PostgreSQL](https://docs.digitalocean.com/products/databases/postgresql/details/pricing/)

HodeTech operates the platform once. An ordinary customer receives scoped organization, environment, storage, workloads, page bindings and quotas through the setup workflow. There is no per-request application deployment. Quote a dedicated footprint only when approved placement, scale or isolation requirements justify a separate deployment and duty plan.

## Environments and versioning

| Environment | Configuration and data | Promotion evidence |
| --- | --- | --- |
| Developer and change preview | Disposable local stores, synthetic fixtures, no external egress or real contact data. Keep the normal runtime and boundary tests. | Schema, manifest, old and new client compatibility, denied scope and reproducible artifacts. |
| Staging | Separately authorized accounts or projects, hosts, databases, release identities, callbacks, runner credentials, recovery copies and billing sandbox. Use a sink and separately approved test endpoints and recipients. | Build from the exact candidate artifact. Rehearse integration, billing states, sender feedback, approved proof, two languages, unknown coverage, restoration and rollback. |
| Production | Reviewed regions and provider agreements. Separate admin, intake, subscriber, billing, public and fallback routes. Tenant stores and host generations are scoped and audited. | Named release owner and independent reviewer, verified candidates and manifests, spend approval, backup checkpoint, outside reads and rollback record. |

Keep provider resource definitions, routing policy, schema migrations, runtime references and change evidence in version control. Store secret references there and issue values through the selected secret store. Use environment-specific deployment identities and grant the minimum resource access. Preview infrastructure changes with a read-only plan. Apply the reviewed plan with the matching environment and approved artifact. Treat customer manifest apply as a separate, scoped control operation with an expected active revision and approval.

For the first edge cohort, qualify a bounded set of worker shards with a reviewed environment-to-database binding map. Adding a tenant can require an automated binding configuration rollout using the same approved artifact. Read back the new binding on the target shard before marking it active in the registry. Treat it as provisioning work in the onboarding queue. Keep account-level management credentials in the provisioning service. Workers versions include bindings and compatibility settings, while provider storage has its own lifecycle. Pin the configuration and archive incompatible prior states before a change. Reprice any dynamic routing product before adopting it. [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/#d1-databases) · [Workers versions and deployments](https://developers.cloudflare.com/workers/versions-and-deployments/)

## Platform release sequence

1. **Prepare.** Pin code, schema, infrastructure and policy revisions. Confirm allowed deployment regions, provider eligibility, budget ceiling, recovery custody and support hours. Check changes in Terraform or equivalent tooling. Record storage migration target, routing/tail-risk, active tenant versions and reversal path.
2. **Prove in staging.** Build a reproducible artifact, run contract and two-product isolation tests, replay late and duplicate evidence, exercise D1 transaction shape or portable database concurrency and review the cost counters. Rehearse the effect of faulty output, identity outage, queue delay, failed provider acknowledgement and a stale DNS binding. Verify fallback without the primary.
3. **Promote compatibly.** Introduce additive storage changes and deploy a reader that can consume both published versions. Run the evaluator and projector in shadow against staged or approved mirrored evidence until safe. Promote one opted-in scope, with notifications held. Verify its page and exact binding, evidence age, fallback and update behavior from independent locations. Include at least the operating review window required by the [release procedure](../runbooks/release.md).
4. **Enable effects separately.** Enable remaining approved writers in phases. Open third-party mail, billing and public routes for authorized scopes after their own readback, consent and quota checks. Record the activated revisions. Watch denied accesses, queue age, cache misses, cost/limits and outside status. Pause expansion at the first unqualified scope.
5. **Rollback or recover.** Hold new effects and fence incompatible jobs. Read from the previous compatible main projection where still authorized and keep its age visible. Use the independent bulletin when the main cannot be trusted. Reconcile delivery receipts, new withdrawals, grants and host generations before resuming. Restore in a new isolated scope and verify privacy and permission state before considering promotion. [Continuity](../runbooks/continuity.md)

## Per-customer domains and credentials

Start with a platform preview address and a distinct approved public subdomain from the customer, such as `status.example.com`. The customer retains control of their zone. Collect an approved manifest, allocate scope and create a draft hostname binding on the UptimeFinch SaaS zone. Request and verify the product's scoped ownership proof. Show the exact DNS records with platform and provider status. Complete certificate and hostname validation before customer cutover where possible. For Cloudflare for SaaS, verify active hostname, active TLS and DNS pointing to the approved target before production traffic. Request further qualification for apex, another CDN, provider-managed aliases or transfer from an existing tenant. [Hostname validation](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/domain-support/hostname-validation/) · [Domain lifecycle](../integrations/onboarding.md#domain-state-and-transfer)

Give the customer an independent fallback address before cutover and verify its host scope. Confirm main and fallback from two locations using fresh reads and the correct generation. Keep the former provider serving until an authorized transition has succeeded. Rotation, offboarding and transfer remove old routing, purge generation-scoped cache and retain valid privacy operations. For a failed cutover, restore a still-verified previous binding or publish on the independent bulletin. Prefer a simple customer subdomain in standard plans. Require a quote for dedicated networks, accounts, residency or custom fallback custody.

## Cost and operating gates

Use the [commercial workload cases](../research/commercial-costs.md#pooled-workload) and [existing operating limits](operations.md#capacity-and-alarms) to qualify per-tenant fan-out, writes, connection peaks and busy-hour reads. Measure warm and cold public responses, region misses, projection and sender lag, mail complaints, billing reconciliation, restore and support effort. Establish observed quota consumption as early as staging. Treat 70% of storage or sustained run capacity as a review trigger. Record estimates and actual charge data separately and review spend when the forecast exceeds the approved envelope.

The target runtime decision requires a matched held-send rehearsal and proper hosted acceptance. Production evidence must show correct reads during service and staff-identity loss, no cross-tenant reads or effects, preserved withdrawal, sufficiently fresh evidence, and predictable cost during a correlated incident. External operations and approval remain with the named owners. Follow the [customer onboarding workflow](../runbooks/commercial-onboarding.md) for each activation.
