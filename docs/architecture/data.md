# Ownership, transactions and retention

**For data and reliability engineers.** Where does authority live? HodeTech is the first organization. A product environment is the isolation unit and a page is an audience. Use regional product stores with a small restricted registry. Next [permissions](../reference/access.md).

## Conceptual relationships

```mermaid
erDiagram
    ORGANIZATION ||--o{ PRODUCT : owns
    PRODUCT ||--o{ ENVIRONMENT : separates
    ENVIRONMENT ||--o{ MEMBERSHIP : authorizes
    ENVIRONMENT ||--o{ PAGE : publishes
    PAGE ||--o{ DOMAIN : verifies
    PAGE ||--o{ PAGE_ITEM : groups
    COMPONENT ||--o{ PAGE_ITEM : projects
    ENVIRONMENT ||--o{ COMPONENT : defines
    COMPONENT ||--o{ DEPENDENCY : requires
    COMPONENT ||--o{ MONITOR : observes
    MONITOR ||--o{ OBSERVATION : records
    COMPONENT ||--o{ INDICATOR : summarizes
```

A page item is a component assignment with localized label, ordering and group key. A group is a presentation hierarchy stored with the page revision, with no independent permissions. A dependency also points to a required component in the same environment. Reject cycles and unknown endpoints. A monitor includes passive series as well as active targets. Location, operation and private route mappings are versioned metadata.

```mermaid
erDiagram
    ENVIRONMENT ||--o{ INCIDENT : investigates
    INCIDENT o|--o{ REPORT : informs
    PAGE ||--o{ REPORT : displays
    PAGE ||--o{ MAINTENANCE : schedules
    REPORT o|--o{ UPDATE : appends
    MAINTENANCE o|--o{ UPDATE : appends
    PAGE ||--o{ SUBSCRIPTION : scopes
    SUBSCRIPTION ||--o{ DELIVERY : receives
    UPDATE ||--o{ DELIVERY : targets
    ENVIRONMENT ||--o{ AUDIT : preserves
```

Each update belongs to exactly one report or maintenance record. Store impacted item keys and their version. A shared case can inform two page-specific reports after separate review. A subscription combines contact, current scope and immutable consent generations per page. No shared person directory. Event receipts, projection cursors and outbox entries are operational records within the same scope.

## Keys and writes

The [proposed PostgreSQL boundaries](production.md#postgresql-and-tenant-boundaries) preserve these units of work. [Trial activation](production.md#activation-and-recovery) keeps its authoritative commit in management and reconciles independent recovery evidence.

Use immutable opaque IDs and monotonically increasing integer versions. Include organization, product and environment in every relation and access check, plus page for page-owned records. A public key is a separate stable alias unique per page. Never reuse retired keys. An active hostname is globally unique after canonicalization. An actor can have multiple independent role grants with page restrictions and expiry.

| Unit of work | Atomic boundary and recovery |
| --- | --- |
| Registry | Reserve canonical hostname, proof version and binding generation globally. Page activation requires matching local generation and deployed reader. Intermediate states deny access. No distributed commit. |
| Environment intake | Unique producer event ID and semantic revision per [contract](../reference/contracts.md), payload digest and pending pointer in one batch. After a lost receipt retry the same key. |
| Evaluation | Claim one ordered cursor per partition by expiring lease and increasing fence. Commit results, aggregate deltas, case references and projection request only against the current fence and source revision. Retry contention from fresh state. |
| History | Unique indicator by scope, component, interval, method and edition. A correction replaces a minute in the new edition, recomputes affected days and publishes a diff. Never increment totals on redelivery. |
| Editorial | Compare expected version and active grant at write time. Append update, audit and pending projection together. Conditional writes share a unique winning command ID so a losing edit creates no jobs. |
| Subscriber | Unique address lookup digest per page, consent version and current suppression. Revocation atomically cancels eligibility. A sender checks independent global suppression too. Failure to check blocks sending. |
| Delivery | Unique intent in [delivery rules](../reference/delivery.md). Lease, attempt state and audit update together. A network call follows commit. A pre-send marker with ambiguous outcome needs reconciliation on crash. |

One store per product environment eases export, isolation and restore but increases binding management. Separate global registry and suppression checks from public reading. Use a narrow suppression check returning only allow or deny to delivery. A central outage stops affected delivery, never reading. Partition by product before pursuing shared database economies.

## Retention proposal

| Record | Window and disposition |
| --- | --- |
| Raw observations, receipt digests, minute diagnostics | Seven days. Compact closed UTC days to per-scope totals and gap counts, keep versioned corrections. Limit exact replay to retained events. |
| Day aggregates, approved public reports, maintenance and correction versions | 400 days, public rolling 90 days. Review archival or removal on retirement. Count actual partial days explicitly. |
| Private case and operational audit | Case evidence 90 days after close. Restricted actor, decision, grant and access records 400 days, with personal fields minimized. |
| Pending verification, contact and consent | Challenge 24 hours. Remove expired pending rows within seven days. Active encrypted address until withdrawal. Block immediately, purge live address within seven days. Retain minimized proof 90 days subject to review. |
| Applicant and trial records | Keep enrollment challenges separate from subscriber verification. Minimize drafts and raw proof after adjudication. Protect [eligibility records](../decisions/11-customer-applications-and-trials.md#identify-the-platform-once) across closure and restore. Require privacy-approved retention and erasure windows before real collection. |
| Billing and support | Separate financial history, restricted diagnostic references and private case notes from public projections. Agree retention by seller, record type and market before live processing. Restrict access after closure. [Billing lifecycle](../product/billing-lifecycle.md) |
| Delivery records, suppression and backups | Delivery metadata 30 days. Keep restricted keyed suppression markers only as needed for complaints and opt-out, review every 90 days. Seven daily archive sets plus hourly changes since last checkpoint. Provider recovery may retain deleted data up to 30 days. |

Approval depends on privacy review of lawful basis, geography, provider retention, deletion windows and any required preservation. Do not restore deleted contacts from archives. Keep a separate restricted removal log beyond the recovery horizon and reconcile before reactivation. If current consent cannot be reconstructed after loss, require new verification. [Restore plan](../runbooks/continuity.md) verifies this.

The original local HodeTech fixtures can hold multiple products in one review organization. The commercial pilots provision Relavium and LearnStack as separate sponsored customer organizations with distinct ownership, access, usage, export and retention records. [Commercial sponsorship](../product/commercialization.md#internal-hodetech-campaign) · [Tenant provisioning](tenant-provisioning.md)

A LearnStack school is an application tenant. Keep school and student identities in LearnStack. Prefer approved deployment aggregates with disclosure review and suppression for small cohorts. A future customer-managed audience requires its own scope, access, capacity, export and contractual deletion checks before external use. [Commercial privacy checks](commercial-assurance.md#privacy-lifecycle)

## Release store · Phase 02

**22 December 2026 UTC · [ADR-16](../decisions/16-monitoring-and-reader.md) · [Rehearsal](../evidence/pr-4-remediation.md).** The local single writer uses the following SQLite boundaries. Counts describe keys or batch ceilings. They do not establish a production capacity.

| Owner and data | Cardinality and indexes | Retention and failure behavior |
| --- | --- | --- |
| Integrations · sources | One open interval per page, binding and service, unique active series. `source_slot` and `source_series` select the historical map. `source_version` preserves the last version per service. | Sweep up to 500 per table each minute. Keep commands for 90 days, pending work and referenced drafts until released. Remove eligible drafts after 90 days and ended intervals after 400 days only when evidence, dependencies and pending work permit. |
| Operations · portal | `monitoring_rate` indexes actor, route and time. One accepted attempt per submission after session and CSRF checks. | Rolling minute, 120 per actor per route. Remove up to 4,096 expired attempts each minute. |
| Integrations · intake | Per producer, series, slot and revision. `observation_slot`, `observation_expiry`, `run_registration` and `run_expiry` cover replay and cleanup. Two regions produce 86,400 initial probe samples per 30-day target. | Seven days for raw receipts and runner history. Every five seconds, exclude pinned slots before selecting up to 4,096 expired receipts. Keep intake holds and alarms visible. |
| Reliability · M1 | One pinned graph per binding and minute. `m1_slot_expiry` and `m1_day_range` bound replay and the two daily editions. At most 90 × 51 displayed day rows. | Seven days of exact comparison, up to 400 days of daily sums. A pass selects up to 120 minutes and 250 observed day keys with their revised partners. Retain dirty work until resolved. |
| Operations · response | `one_investigation` separates service, series and symptom. `case_deadline` locates due escalations. `missing_runner` deduplicates per slot. One coordinator per child generation. | Open cases retain evidence. Sweep closed editions, obsolete links, independent signals and commands in batches up to 500 after 90 days. |
| Communications · publication | `archive_state` holds the last state per binding and service. `archive_window` covers at most 512 visible reports. Each possible exposure has a fence per page, binding and sequence. | Replay at most 1,024 positions. Public visibility is 90 days by default. Review for compaction at 400 days in batches of 100. Preserve active impact and body-free withdrawal barriers. Reconcile journal v3 independently before any restored projection. |

See [migration fingerprints and recovery](../runbooks/cx33-production.md#fingerprints-for-isolated-comparison). The cleanup gauges count time beyond the seven-day threshold for the oldest observation and minute. An alarm does not authorize dropping evidence.
