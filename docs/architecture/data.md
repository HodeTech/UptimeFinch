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
| Communications · publication | `archive_state` holds the last state per binding and service. `archive_window` covers at most 512 visible reports. Each possible exposure has a fence per page, binding and sequence. | Replay at most 1,024 positions. Public visibility is 90 days by default. Review for compaction at 400 days in batches of 100. Preserve active impact and body-free withdrawal barriers. The original release used journal v3. Reconcile the matching independent journal before any restored projection, including v4 for the current writer. |

See [migration fingerprints and recovery](../runbooks/cx33-production.md#fingerprints-for-isolated-comparison). The cleanup gauges count time beyond the seven-day threshold for the oldest observation and minute. An alarm does not authorize dropping evidence.

## Release store · Phase 03

**22 December 2026 UTC · [ADR-17](../decisions/17-branding-and-editorial.md) · [Change record](../evidence/phase03-publishing.md).** The new tables belong to the package writer except for the independent removal journal. Keep deployment under the [compatibility procedure](../runbooks/cx33-production.md#appearance-and-publishing-compatibility).

| Owner and boundary | Cardinality, lookup and retention |
| --- | --- |
| Product · v10 [appearance](../../src/release/branding/schema.ts) | Owner and platform scope immutable derived raster pairs. Current and previous revisions per scope support reversal. One private preview per page expires in 30 minutes. Indexed cleanup reclaims expired previews and unreferenced assets. The visible appearance changes at readback. |
| Product · v10 [language set](../../src/release/branding/locale-schema.ts) | Draft and live revisions are separate within a page claim. Record an explicit hold per affected subscriber generation. Keep the cutoff after a new choice. Brand and locale receipts have a 90-day retry window. |
| Communications · v11 [review](../../src/release/editorial/engine-schema.ts) | One claim-bound report, one immutable copy per revision and one decision per operation version. Page and report indexes support private history. A rate-limit attempt expires after a minute and command receipts after 90 days. Keep operator-only text private. Withdrawal clears the copy and reasons, retaining opaque decision metadata. |
| Communications · v11 [publication](../../src/release/editorial/bridge-schema.ts) | One indexed head per notice. Each approved revision has its own sequence. A separate readback records visible editions even when several arrive together. One allocation cutoff per preference version is removed with that preference. Earlier versions inherit their visibility boundary before any reviewed events exist. |
| Communications · v11 [scheduled work](../../src/release/editorial/calendar-schema.ts) | Up to 50 templates per page, with immutable revisions. One job per scheduled or active window. Index ready jobs by state, due time, page, binding and report. Replacement and withdrawal remove stale jobs atomically. Keep open reports through the archive retention review. |
| Product · v12 [locale rollback](../../src/release/branding/locale-schema.ts) | Keep at most one previous applied language set with its labels in the claim. Restore it only to a private draft. Drop the previous copy on rebind. |
| Communications · v12 [retirement and retention](../../src/release/editorial/retirement-schema.ts) | Record one retirement per affected old claim. Clear current report heads, cancel drafts and stop outstanding jobs and unsent work. Earlier retired claims have unknown job and template counts. Index unpublished revisions by last decision time. Erase their private copy and reasons after 90 days in batches of 100, keeping decision metadata. Published history follows the archive policy. |
| Privacy · [journal v4](../../src/release/subscribers/journal.ts) | A unique partial index associates the private workflow with a restriction in its original page and binding. Manual records keep a null workflow. Preserve protective records independently of platform backups. No report body enters this store. |

The writer stores at most 80 front-page items in the 4 MiB root. It streams historical revisions in indexed order, writes separate claim-bound blocks of up to 12 editions and verifies the referenced files before admitting delivery. Restriction replay removes dependent copies, including drafts in checkpoints older than the public anchor. The [retention proposal](#retention-proposal) and privacy review still apply before any real-data use.

## Release store · Phase 04

**23 December 2026 UTC · [ADR-18](../decisions/18-customer-operations.md) · [Merge evidence](../evidence/phase04-operations.md#merge-and-verification).** The writer merged into Master at `e1bb87d` appends platform migrations v13 and v14. Earlier SQL and subscriber journal v4 remain fixed. [Offline validation](../../src/release/validate.ts) checks each recognized prefix from v12 through v20 in the PR 8 candidate against its own schema. It applies the [commercial checks](#commercial-records) from v15 onward.

| Owner and store | Unit and indexes | Retention and replay |
| --- | --- | --- |
| Identity · v13 | One state per principal, per-session assurance, issuer links by realm and subject, custody decisions by generation. Team reservations are indexed by issuer, target, domain and expiry. | Preserve confirmed decisions, expire challenges and invalidate live sessions on custody changes. A staff SAML pin in v14 belongs to one reviewed link revision. |
| Product · v13 | One live application per applicant, immutable submissions per revision, one workspace per placement. Unique pending product and lineage reservations. One term and original trial per domain, one attribution per grant. | Owner changes preserve the original T and historical beneficiary. Stop on missing lineage, grant basis mismatch or an incompatible transfer chain. |
| Operations · v14 | Term queue by UTC deadline and domain. Immutable proposals and decisions. Deduplicated reminders. One closure receipt and review date per retired domain. | Review retained records after 30 days. Keep the independent claim and retirement evidence. A date alone never authorizes destruction. |
| Support · v14 | Case lists by domain or customer, due time and ID. Separate encrypted notes and replies. One active assignment per case. | Bound assistance to 30 minutes. Clean expired grants and process closed or archived cases after 90 days in bounded batches. |
| Product and Privacy · v14 | Batches indexed by scope, source and digest with per-row mappings. Separate consent assessment. Range-bound one-use export records. | Drop staged bodies on completion or expiry. Retain mapping and edits for selective reversal. Keep imports inside the existing archive policy. No subscriber enrollment is inferred. |
| Identity · v14 and independent private data | One active private binding per Scale pool, an optional pending replacement and up to 100 live audience grants. The separate encrypted content store records withdrawals. | Hold bindings in quarantine. Never reconstruct audience authority from a public projection or restore the private store alongside an old platform copy. |

The team queue exposes expired requests for 90 days after expiry. The writer removes up to 200 old, unaccepted requests and their votes per pass once all replay receipts have aged out. Preserve accepted requests, their approvals and receipts proving membership, removal or transfer. Never prune referenced authority.

The [customer ledger](../../src/release/operations/continuity.ts) is distinct from the [subscriber journal](../../src/release/subscribers/journal.ts). It carries the platform witness, monotonic revision, consumed domain and lineage, activation receipt, product fingerprint and retirement fence. The [rehearsal](../runbooks/cx33-production.md#customer-operations-rehearsal) specifies file handling. Final retention authority for real applications, consent and customer records remains with Privacy before opening.

## Commercial records

**23 December 2026 UTC · [ADR-19](../decisions/19-zero-charge-agreements.md) · [Merge evidence](../evidence/phase05-commerce.md#merge-and-verification).** Master `f2869b2` adds platform v15 through v18 and retains independent journal v4. The sole writer commits commercial facts alongside the platform agreement. Independent ledger continuity fences recovery. Keep the withdrawal journal and restricted content outside platform restores. [Fingerprints](../runbooks/cx33-production.md#fingerprints-for-isolated-comparison) · [Read and write contract](../reference/contracts.md#commercial-operations-v1).

| Owner and migration | Durable authority | Recovery and retention |
| --- | --- | --- |
| Product and Finance · [v15](../../src/release/commerce/schema.ts) | Domain and version identify immutable estimates and sponsored terms. Capture the actor, original owner, transfer sequence, lineage, term and catalog snapshot. Keep a keyed code digest, reservation deadline and immutable grant receipt. | Invalidate open offers and previews on recovery. Preserve accepted terms, renewal stops, recipients and every inactive gap. |
| Finance · [v16](../../src/release/commerce/finance-schema.ts) | One ordered synthetic stream per acknowledged quote. Unique source and movement IDs, applied totals, separate exceptions, statement reviews, term requests and cost snapshots. | Recompute entries in order. Keep unmatched evidence as a digest outside domain queues. Preserve the domain and month of each cost projection. |
| Finance · [v17](../../src/release/commerce/finance-schema.ts) | Alias references, successive assignments, exception dispositions, agreement basis for new term requests and monotonic cost history. | Keep prior rows. Requests lacking a known basis remain historical. Authorized adjustments append evidence. Use the accepted message ledger for late monthly deltas. |
| Finance and Operations · [v18](../../src/release/commerce/integrity.ts) | Seal pre-upgrade references once. Bind new assignments to account generation. Record one digest and assignment cutoff per consumed recovery approval. | Preserve earlier fingerprints. Reject missing references and conflicting benefits. Index hold expiry and approval events. Only the writer can consume a reviewed approval against the independent ledger. |

Use domain and version indexes for estimates and requests, domain and issue time for statement pagination, and the partial live-offer index for the single usable pending offer. An estimate has at most one acceptance and one period with up to 1,000 event ordinals. Resolve exceptions by quote and time and assignments by quote, version and sequence. Cost revisions page by domain and sequence, including same-time writes. One accepted sponsored interval has at most one stop decision.

Access follows [the current role and scope](../reference/access.md#commercial-access) even when the underlying transaction predates a transfer. Preserve team acceptance evidence needed for validation beyond the 90-day command retry window. Treat the complete commercial store as restricted. Set retention, redaction and lawful deletion rules before collecting actual commercial records. No customer payment data, real invoice or payment provider secret belongs in these tables.

## Application orders · platform v20

[Checkout v1](../reference/contracts.md#application-checkout-v1) joins [application revisions](../../src/release/admissions/payment-schema.ts) to the first accepted order for that application. Migration seals earlier submissions in `admission_legacy`. `admission_discount` reserves capacity until expiry. The original `campaign_uses` view counts all historical grants and orders. For capacity, [allocation checks](../../src/release/admissions/reservations.ts), the workforce list and recovery count grants and orders together, excluding closed transfers without a settlement. Keep a confirmed or waived discount allocated through subsequent application decisions. The immutable `admission_order` records integer cents, campaign, terms, reference and method. `admission_settlement` retains a unique keyed bank movement digest and confirmation evidence. `admission_period` ties the original trial end to the funded deadline. New commercial records advance the independent revision fence. [Offline validation](../../src/release/admissions/validate.ts) checks the sealed records, submission scope, campaign limits and periods. [Recovery](../runbooks/cx33-production.md#application-checkout-rehearsal) removes temporary holds. Keep this data out of public projections.

## Private monitoring requests · platform v19

**25 December 2026, Istanbul · [ADR-21](../decisions/21-service-monitoring.md).** [Migration 19](../../src/release/monitoring/request-schema.ts) adds the private `monitor_request` table and the partial `monitor_pending` index. A preference is scoped to page, binding, service key, owner and request version. It contains a public endpoint and predicate or an aggregate traffic series and region, a correction category and update time. A cleared payload keeps its version for conflict detection. A preference has no authority to run a check or publish a result.

Binding zero is temporary for a pending pilot page. Opening maps service labels to stable keys and clears the temporary rows. Rebinding, retirement of a service, owner replacement or leaving active state clears obsolete requests. Active registrations and pending changes share the pool quota. A replacement reserves its new kind while a different old kind is still active. Check [restore validation](../../src/release/monitoring/requests.ts) and the [ordered fingerprints](../runbooks/cx33-production.md#fingerprints-for-isolated-comparison) before starting a writer. Preserve an earlier store for recovery. Never reopen a v19 store with a v18 writer.

## Transactional mail · platform v21–v25

[ADR-23](../decisions/23-hodeconnect.md) · [Writer schema](../../src/release/hodeconnect/schema.ts) · [Reconciliation](../integrations/hodeconnect.md#qualification-and-reversal)

Only the writer holds these records. v21 adds scoped outbox, cursor, pending event and recipient stop tables. v22 distinguishes historical rows, seals new keys, records direct-content editions and maps one submission to its initial selection and recipient message. v23 separates retry budgets and identifies connected challenges. v24 separates cancellation from status backoff, adds a recipient stop index and records cumulative admissions and unique delivered messages. Migration initializes these counters from surviving v2 rows. Retention cannot reduce them. A restored checkpoint still needs independent usage comparison. The independent withdrawal journal stays at v4.

[ADR-24](../decisions/24-hodeconnect-m4f.md) adds v25. The outbox retains a classification flag alongside the kind and edition after encrypted content is erased. Messaging owns one `hc_profile` row per scope and purpose for write and lookup backoff, credential lifetime and cumulative counters. Backfill a legacy scope when its surviving work identifies one purpose. For a scope without surviving jobs seed the original counters once on registration of a single configured owner. Preserve original scope totals independently. Index pending reconciliation, active jobs and per-recipient attempts by scope and purpose. Store one `hc_proof` per tracked job, indexed by scope and next evidence read, cascading on job removal. Its generation guards independent UTC facts against stale reads. `hc_event.fingerprint` detects conflicting repeat identities. `hc_cursor` indexes keyed cursor digests and ages them out after eight days. Recovery clears cursor history and volatile proof before re-reading the authoritative generation. Durable recipient stops and unique delivery effects survive.

Messaging owns one feed row per configured scope, one outbox row per recipient and business intent, one event row per scope, generation and event ID, and at most one stop per scope and recipient. A complaint or suppression applies to the same keyed recipient across transactional profiles. Bounces stay scoped. The store secret anchors these hashes and cannot be replaced in place. The business identity spans scope transitions. A duplicate in a new scope holds that feed for investigation. Unique scope indexes prevent reuse of a submission or key. Partial indexes cover active jobs, unmatched events and restore reviews. Series and recipient-time indexes bound predecessor and hourly budget lookups. The contact index contains an opaque keyed reference.

A business decision and its single-recipient intent commit together. Remove encrypted content after an authoritative result or definitive stop. An ambiguous payload can survive until one day past expiry. Keep its protected lookup key for reconciliation. Erase authority when no longer needed. Processed events age out after eight days and settled jobs after 33 days past both expiry and the last change, under a healthy live feed. Unmatched events, unknown outcomes, reviews and suppressions require separate disposition. Check restores against current consent and independent records before opening. The reader, public site and subscriber ledger consume none of this payload.

## Operational audit · Platform v26

[Decision](../decisions/25-audit-and-backup-trust.md) · [Contract](../reference/contracts.md#internal-audit-and-checkpoint-contract).

Platform v26 rebuilds the private event stream in sequence order, preserving the two lookup indexes and editorial retirement trigger. Legacy references are retained without inferred tenant attribution. New writes record the activity scope and outcome. The application can attach a keyed tenant identifier and an opaque page and binding from the authoritative command context. Global and account-only events have no implied tenant. Do not expose this stream through tenant export or reader APIs.

The single `event_state` row stores the expired floor, its prior stamp, the current head, its stamp and an authentication tag. Appending updates this row transactionally. Startup and recovery replay in sequence order with bounded memory. Reserve space for a second copy of the events table, replacement indexes and the transaction log during migration. Measure migration and restart latency on a representative private copy before authorizing installation. A successful restore also needs an independently authenticated [inventory](../runbooks/cx33-production.md#signed-inventory).
