# ADR-13 · Production runtime and operating boundaries

**Proposed · 2026-12-21 · Platform lead**

[Owner direction](../reviews/owner.md#production-architecture-planning) · [Detailed design](../architecture/production.md) · [Delivery plan](../roadmap/production-architecture.md)

## Decision to make

Which parts of UptimeFinch need independent failure boundaries, and which can share a small deployment? Optimize for correct public information during outages, tenant privacy, consistent commercial decisions, response time and the work required to run and change the service. Count provider charges, engineering time, on-call work and recovery effort.

Use a **modular TypeScript application with a small set of independently runnable processes**. Prefer the portable Node.js and PostgreSQL option for the first production comparison. Keep static marketing, independently served status pages, external observations and emergency publishing outside the private application’s failure path. Provision a new customer through configuration and scoped data on the shared release.

The [existing edge proposal](01-independent-hosting.md) and [ADR-09](09-shared-tenant-provisioning.md) prioritize Workers and D1. This proposal changes the engineering preference while retaining the P1 comparison of both candidates. Keep the existing per-environment isolation, placement limits and verified publication rules on either route. The earlier proposals stand pending a dated selection. No provider, budget, deployment or migration has been approved here.

## Why this fits the current product

The [reference](05-portable-reference-runtime.md) and [journey candidate](12-journey-candidate.md) already use Node, Hono, direct SQL, local files and distinct customer and workforce identities. The [two-sponsor model](../reviews/hetzner-capacity.md) predicts 22 observations per minute. That average alone does not justify a distributed database, a broker or a rewrite.

There is a stronger reason to change the production write path. [Database initialization](../../src/db/database.ts) enables WAL. The [application service](../../src/journey/applications.ts) attaches a separate history file and writes trial use, term, membership and readiness during activation. SQLite documents a [host-crash limitation for commits to attached files in WAL mode](https://www.sqlite.org/lang_attach.html). The existing reconciliation can hold mismatches. This is a design constraint, with no observed data loss claimed.

Keep all authoritative activation effects in one PostgreSQL database transaction. Retain an independent, restricted history for restore checks. A second database write cannot extend the first commit’s atomicity. Require a durable reservation outside the restore boundary before activation and reconcile it against the committed result before releasing or reusing capacity. [Activation and recovery](../architecture/production.md#activation-and-recovery) describes both crash cases.

## Technology choices

| Concern | Proposed default | Decision rationale and reversal trigger |
| --- | --- | --- |
| Application | Supported Node.js LTS, strict TypeScript, Hono and explicit module ownership | Reuse the tested domain and HTTP behavior. Qualify the supported runtime, dependencies and rollback build before each release. Extract a service only for an observed scaling, access or failure boundary. |
| Storage | PostgreSQL with separate administrative and customer databases and one operating database per product environment | One cluster per deployment stage can initially host several databases. Limit connection pools, migration fan-out and recovery scope. Move a constrained environment to separate capacity if isolation, residency, contention or recovery requires it. |
| Query layer | Evaluate Kysely for common typed queries, keep parameterized SQL for complex plans and use ordered SQL migrations | Compare one approval transaction and one historical query against driver-only SQL. Keep the simpler approach if generated types, review quality and query plans show no benefit. Avoid adopting multiple ORMs. |
| Identity | Managed OIDC with separate workforce and customer trust settings, local server sessions and application-owned permissions | Compare recovery, factor policy, provider outage behavior, data location, cost per user, portability and support. Keep [local authentication](06-independent-staff-identity.md) for synthetic use. A self-operated issuer needs a staffed maintenance case. |
| Rendering | Static bilingual site, server-rendered portal components using Hono JSX, small interactive enhancements | Replace copied templates incrementally. Require measurable task or interaction benefits before adopting a client framework, a SPA or a second web runtime. |
| Asynchronous work | PostgreSQL outbox, durable jobs, bounded workers and scheduled wake-ups | Keep the job beside its source transaction. Introduce a broker only after a measured queue or isolation limit persists under tuned batching and bounded concurrency. |
| Reading | Versioned objects in S3-compatible storage behind an independent reader and CDN | Protect database capacity from visitor spikes. Verify object versioning, conditional publication, cache expiry and host withdrawal on the chosen service. An independent bulletin covers reader loss. |
| Operations | Caddy and systemd for portable hosts, a reproducible release artifact, managed mail and payment interfaces | Limit the number of services to patch. Price provider dependence, recovery and staffing alongside VM cost. Containers remain useful for reproducible verification. |

[Kysely](https://www.kysely.dev/) provides query typing and [Hono JSX](https://hono.dev/docs/guides/jsx) supports server rendering. Neither choice supplies runtime validation or production evidence. Source scope for this record is 2026-12-21. Pin actual package versions, review licenses and update the [dependency manifest](../architecture/dependencies.md) at adoption.

## Alternatives and cost controls

- **Edge write path.** Compare Workers, D1 per environment, R2 and scheduled queues against the portable candidate. Measure binding capacity, transaction and retry semantics, scoped restoration, incident latency, region and bill. A winning edge result needs its own storage and recovery design before implementation. Retain the independent reader on either path.
- **Keep SQLite for the service.** It minimizes operational work and remains useful for the reference. A production proposal would need a single-file authority for activation, explicit recovery fencing, measured writer concurrency and independently verified backup semantics. Maintaining two permanent production persistence implementations adds migration and test cost.
- **One deployment per customer or many microservices.** Both add credentials, upgrades, network failure modes and recovery work. Demand evidence for a dedicated placement or separately scaled function. Kubernetes and a service mesh require an operating need and a named team to maintain them.
- **Specialized infrastructure.** Start with bounded HTTP caching, relational indexes, precomputed rollups, searchable structured logs and PostgreSQL jobs. Consider Redis for a measured shared hot path, RabbitMQ or Kafka for required throughput or replay semantics, Elasticsearch for search limits, and TimescaleDB or ClickHouse for sustained analytical pressure. First establish the bottleneck, price the alternative and show a material improvement on the same workload. Keep the existing HTTP/JSON contracts unless a demonstrated consumer need warrants GraphQL.

## First implementation scope · 2026-12-21

The owner requested implementation on `development`. Use a disposable comparison before committing hosted data or selecting a writer. [Local qualification](../runbooks/production-comparison.md) exercises both candidates with synthetic records. The journey retains the SQLite adapter and checks restored terms against their reservation and application, including on an activation retry. A missing pair or inconsistent identity holds reconciliation.

The design review preserved the [trial invariant](11-customer-applications-and-trials.md), the independent history requirement and the separate [P5 and P7 decisions](../roadmap/commercial-readiness.md#p5--customer-portfolio-and-billing-operations). The comparison models the transfer of authority after proof and approval. It cannot supply those approvals or the regional results. Revisit permanent conversion after hosted measurement.

## Acceptance and reversal

The platform lead presents the same workload, fault cases, storage guarantees and fully loaded monthly cost for both candidates. Reliability reviews restore and continuity. Security and privacy review identity, data isolation, provider processing and recovery. The product owner records the approved budget, residual risks and selected runtime in a dated decision linked from [P1](../roadmap/commercial-readiness.md#p1--website-and-verified-accounts). A single control-plane host shares a failure domain with its local database. Obtain explicit acceptance of the measured interruption or qualify standby capacity.

Until selection, limit implementation proposals to reversible comparisons. Keep the existing test services intact. If either approach misses a mandatory isolation, correctness, recovery or cost condition, hold that option and record the smallest corrective change. If neither qualifies, keep the private test scope. After selection, follow the [migration and rollback procedure](../architecture/production.md#migration-and-rollback) and require separate [commercial release evidence](../roadmap/verification.md).
