# Independent status architecture

**For engineers and incident leads.** What must survive a product outage? Run status outside the primary product site. Serve a bounded public projection separately from mutation and keep a second publication path. [Selection](../research/selection.md) compares alternatives. [Continuity](../runbooks/continuity.md) explains failure response.

For the hosted commercial candidate, use the [deployment and hosting plan](commercial-deployment.md) and [commercial cost review](../research/commercial-costs.md).

[ADR-13](../decisions/13-production-runtime.md) proposes a portable writer for comparison with the edge design below. The [production design](production.md) retains independent public reading and emergency publication across both options.

**Mail direction · 22 December 2026.** [HodeMail](../integrations/hodemail.md) is the planned service for account and subscriber mail. Integration is paused. The diagrams show the proposed boundary. The [current release](../reference/delivery.md#release-package) retains its existing transports.

## Context

```mermaid
flowchart LR
    C[Product clients] --> P[Product services]
    P -->|Asynchronous aggregates| I[Private intake]
    A[Runner A] -->|Bounded check| P
    B[Runner B] -->|Bounded check| P
    A --> I
    B --> I
    I --> E[UptimeFinch evaluator]
    O[Authorized staff] --> W[Editorial control]
    W --> S[Publication]
    E --> S
    S --> R[Public reader]
    S --> Q[Delivery workers]
    Q --> M[HodeMail planned]
    V[Visitor] --> R
    O --> F[Emergency bulletin]
    V --> F
```

Product clients have no call to UptimeFinch in their service path. Runners check only registered destinations. Staff own narrative and notice timing. A lost exporter reduces evidence. It never blocks users.

## Proposed deployment

```mermaid
flowchart TB
    subgraph Outside["Outside the product site"]
        A[Frankfurt runner]
        B[New York runner]
        G[Grafana public probes]
    end
    subgraph Edge["Dedicated Cloudflare account"]
        X[Intake Worker] --> D[(D1 per product environment)]
        T[Cron evaluator and projector] <--> D
        H[Staff Worker] --> D
        T --> R[(R2 page snapshots)]
        R --> U[Public Worker]
        T --> Q[Queues]
        Q --> L[Delivery Worker]
        L <--> D
    end
    A --> X
    B --> X
    Id[Independent staff identity] --> H
    L --> HM[HodeMail planned]
    HM -->|Delivery events| L
    T --> Z[Encrypted archive]
    Pub[Recovery publisher] --> F[Private S3 origin and CloudFront]
    G --> U
    G --> F
```

Deploy independently versioned readers, intake, staff/subscriber endpoints and jobs. The public reader can access only its page's sanitized bucket and host mapping. Subscription submissions route to a separate tightly scoped handler. Jobs can share an artifact while retaining separate grants. Split production bindings from staging, including queues, object stores, callback identities and backups. No product database login. A scoped consumer reads HodeMail events and reconciles delivery independently of the public reader. Keep the public reader and consent handler on separate routes with distinct bindings. The recovery publisher has no permission to alter archive or production state.

## Write and publish

```mermaid
sequenceDiagram
    participant P as Producer
    participant I as Intake
    participant D as Primary store
    participant J as Evaluator and projector
    participant S as Snapshot store
    participant Q as Delivery
    P->>I: Submit registered observation
    I->>D: Commit evidence and pending cursor
    D-->>I: Committed
    I-->>P: Durable receipt
    J->>D: Claim closed slots in order
    J->>D: Commit indicators and scoped projection revision
    Note over D,J: Approved editorial versions also request projection
    J->>S: Conditionally publish newer revision
    S-->>J: Read back revision and digest
    J->>D: Confirm publication and release approved intents
    J->>Q: Enqueue pending opaque IDs
    Q->>D: Claim and verify current consent
```

Use one monotonic projection revision per page. Re-read the complete page model at that revision. Reject stale writers with conditional object version checks. The object includes bounded current history, approved active notices and both locales. A missing projection job is discoverable by cursor. If a newer object supersedes an unacknowledged notice verify that immutable notice appears in published history before releasing it. A removed notice requires review. Materialize older history as immutable sanitized objects keyed by scope and revision. Deny requests for any history key outside the active public index.

Coalesce evaluation into one snapshot per page-minute, with an immediate path for publisher actions. Target operator-to-public visibility within the [operating objectives](operations.md). A 30-second read cache never extends absolute expiry. Reject oversized pages before activation. Preserve the previous safe snapshot if a build fails. A stale page keeps dated reports, labels uncertainty and points to fallback.

**Portable alternative.** Run the same interfaces as a small application and scheduled worker in a non-Hetzner site, PostgreSQL transactional jobs with leases, and a separate read-only static server receiving versioned atomic file replacements. Keep the external runners, independent identity, fallback, archive and mail adapters. Enforce expiry at the reader even without browser scripting. Preserve idempotency keys and export domain records independently of provider metadata. Switch by shadow evaluation, publication freeze, verified cursor import and host rebind. Never run two sending authorities. The local synthetic reference runtime in [ADR-05](../decisions/05-portable-reference-runtime.md) implements these repository and lease interfaces with SQLite files for review; it does not replace this production path or its second-runtime validation.
