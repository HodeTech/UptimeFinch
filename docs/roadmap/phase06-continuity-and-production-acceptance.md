# 06 · Continuity, recovery and production acceptance

[Current plan](current.md) · Critical · Platform, reliability, privacy, finance and release owners

**Outcome.** Customers can read and operators can communicate during an outage. A lost writer, credential or provider can be recovered safely. Each audience and offer has its own evidence, accountable owner and reversal decision.

Start runtime comparison, issuer evaluation, sender eligibility, custody, capacity sampling and independent bulletin design alongside phase 01. Use phase 01–05 outputs for the integrated candidate. Follow the [evidence register](../../src/journey/qualification.ts) in order. It checks submitted evidence and cannot authorize release. The [verification matrix](../evidence/verification.md) defines R, H and J cases. Record separate decisions for the private candidate, each sponsor, provider, paid pilot and general availability.

## Platform work that starts early

### F06-01 · Choose the runtime from measurements

- [ ] The runtime decision cites comparable hosted evidence, residual risk, budget and custody.

Use [ADR-14](../decisions/14-cx33-release.md) for the bounded first writer. Keep [ADR-13](../decisions/13-production-runtime.md) proposed until the owner reviews the [hosted comparison](../runbooks/production-comparison.md). Freeze revisions, region, volume, cost ceiling, quota, retention and staffing. Compare managed edge/D1 and portable Node/PostgreSQL against the SQLite baseline. Do not infer a managed service result from an emulator. Repeat activation contention, stale approval, replay, neighboring publication, cold reads, backup, isolated restore and provider loss with identical inputs.

Measure latency distributions, correctness, contention, queue lag, resource peaks, data residency, support labor, incremental and allocated costs, backup and standby. Separate the historic pilot assumption from the commercial budget. Review processors, license obligations and replacement options before adopting dependencies. Record a dated owner decision, rejected alternatives, scope and triggers for reconsideration. Hold permanent migration if the comparison is incomplete.

### F06-02 · Integrate the chosen store, deployment and recovery boundaries

- [ ] An isolated deployment, upgrade and reversal preserve every tenant’s authoritative records.

Separate use cases from HTML and persistence. Deliver typed schemas, migrations, bounded connections, scoped permissions, durable outbox leases, backpressure and reviewed service credentials. If PostgreSQL is selected compare Kysely with direct SQL, test row policies, reused connections and separate environment databases. If edge wins, document atomicity and recovery before implementing the adapter. Require the same invariants on each selected store.

Test a clean installation, old and new code during migration, interrupted schema change, counts, query plans, locks, writer freeze, rollback before writes and reconciliation after writes. Use duplicate aliases, denied grants, isolated export and restore. Reconcile consumed trials, campaign history, delivery, ownership, publication and financial receipts against independent records before lifting holds.

Separate staging and production identities, networks, secrets, data, build authority and limits. For shared CX33 staging, measure a 72-hour baseline and 72 hours of co-tenancy. Check CPU steal, memory, disk latency, backups, restart, upgrade and neighboring latency against the [shared-host protocol](../runbooks/shared-journey.md). Its fixture allowance cannot size production or PostgreSQL. Use isolated infrastructure for destructive recovery and load exercises. Verify operator authority, host inventory, alert routes, deployment switch, clean immutable artifact, restricted receiver, schema checks, readback and rollback under the [Master procedure](../runbooks/cx33-production.md). Keep test identities and fixture data outside production.

Before changing shared DNS or Caddy, identify all affected sites, verify owner authorization and capture a reversal for each. Prepare the real mail domain, two distinct staff devices, a separate backup destination and operator access. Confirm production checks on the reviewed Master SHA, test an interrupted activation and remove holds only after external readback.

### F06-03 · Deliver independent public reads

- [ ] Two outside observers verify correct binding, expiry, transfer and withdrawal.

Verify customer host ownership, approval list, DNS, TLS issuance, renewal and transfer. Bind host generation to site, locale, public data and expiry. Use atomic or conditional object publication and bounded cache revalidation. Verify cross-host denial, expired and corrupt state, last good data within validity only, purge on withdrawal and safe reassignment. Check HTML, status API and feed from two outside networks with JavaScript disabled where applicable. Retire and rebind a host without exposing old content or accepting old proofs. Validate two actual observer locations and independent intake credentials.

### F06-04 · Publish an independent backup status page

- [ ] An independent operator publishes, corrects and withdraws a bulletin during primary loss.

Arrange a separately discoverable address, DNS, hosting, credentials, recovery factors, publishing authority and watchdog. Document unavoidable common dependencies. Give two trained operators a minimal, accessible multilingual bulletin workflow with verified scope, last update time, next check, expiry and audit. Exclude private audiences, account data and unreviewed copies. Preannounce the route before relying on it. Never direct users to a dead or cross-tenant fallback.

Lose the product, writer, primary reader, identity, DNS and mail individually and in approved combinations. Use two independent networks to verify emergency publication, correction, retirement, expiry and return to primary. A second process on the same server cannot cover host loss. Keep verified withdrawal and deletion reachable while commercial systems are down. Use the [continuity procedure](../runbooks/continuity.md).

### F06-05 · Prove diagnostics, backup, load and recovery

- [ ] A timed recovery and load report demonstrates the agreed operating envelope.

Correlate request, job, publication revision, deployment and provider references across redacted logs, metrics and timed traces. Cover queue age, failed projection, missing observations, sender uncertainty, expiry, exhausted capacity, failed backup and stalled maintenance. Assign a responder, secondary alert route and remediation link per alarm. Verify an outside heartbeat and confirm an operator can locate a fault without exposing payloads or credentials.

Encrypt off-site backups under independent custody, test rotation, retention, checkpoint age and point-in-time recovery where available. Restore one tenant in quarantine while another publishes. Replay current withdrawals, deletions, role changes, trial and payment records before permitting new effects. Exercise overload and loss against the [operating targets](../architecture/operations.md). Record failures as misses and keep unresolved sends held.

Compare steady load, 10× intake for five minutes, slot reordering, 20 concurrent starts per observer, 120 public reads/s sustained and short 1,200/s bursts. Proposed targets include reader TTFB p95 under 200 ms, portal reads under 250 ms and writes under 500 ms, publication p95 within 60 seconds over at least 20 rehearsals, emergency bulletin within 15 minutes, checkpoint age within one hour and core restore within four hours. Measure reachability, freshness, opt-out and dispatch latency separately. Compare 99.9% correct monthly reader responses, 99% of daily slots visible within 210 seconds and 95% of eligible mail submitted within five minutes against actual observations. These are qualification hypotheses.

## Ordered release decisions

### F06-06 · Hosted qualification

- [ ] Release owners accept scoped hosted evidence and document any held effects.

Pin the exact candidate and scope. Repeat J01–J14 including simulated J13 and separate zero-charge accounts. Collect R01–R12, actual tenant isolation, two external readers, ASVS Level 2 evidence, processor and residency review, retention and deletion, credential rotation, strong workforce MFA, non-exportable device custody and emergency access. Qualify account and subscriber senders independently with authorized recipients, authenticated feedback, suppression, retry uncertainty and recovery. Include an actual owner transfer, failed DNS, assisted exit, restored deletion history and verified job transport.

Observe applicants, reviewers, publishers, support and finance on the hosted build. Test both portal languages with at least five representative participants per language. Aim for four of five unaided completions and at most 15 minutes active basic setup time. Record waiting, errors, assistance and any unsafe outcome separately. Include real screen readers, keyboard, zoom, mobile, Safari, Firefox, Chromium, impaired network and all visitor locales. Check the [experience measures](../product/commercial-experience.md#quality-measures-and-release-evidence), large queues and field-level permissions.

Collect paired producer evidence with [F06-07](phase06-continuity-and-production-acceptance.md#f06-07--relavium-first) preparation before signing the hosted decision. The hosted register uses R12 for the candidate decision. The subsequent `relavium-opening` receipt covers outside readback. Do not require a public opening to authorize itself. Record the pending readback explicitly. Confirm planned rollback, staffing, cost and coverage before any sponsor activation.

### F06-07 · Relavium first

- [ ] The first sponsor has a verified public readback and a reviewed operating period.

Approve a funded zero-charge Scale agreement and named duty coverage. Pair actual Portal exporter and consumer releases with the [integration map](../integrations/relavium.md), M1 policy, approved labels and target list. Confirm the website marker or keep it manual. Verify gateway, family, catalog, billing, media, unsupported keys and BYOK independently. No paid inference or synchronous product dependency. Compare H1 attribution, H2 streams/families, H3 intake and H4 load at P10-02. Exercise H5 combined loss and H6 reverse outage at P10-03. Match H7 interface, accessibility and isolation at P10-04.

Obtain separate authorization for `status.relavium.ai`. Portal controls its own P10-05 checkout and P10-06 release. Verify primary and fallback reads after opening without an artificial incident or unsolicited notice. Finish R12 with real readback. At P10-07 reconcile actual coverage, missed slots, false alarms, cost, support time, incident quality, publication and delivery latency, provider errors, recipient frequency and withdrawal time. Hold expansion on any material discrepancy.

### F06-08 · LearnStack second

- [ ] R13 and J15 have independent evidence from the second sponsor.

Require the first-period Relavium review and an independent funded agreement. Obtain education owner and privacy approval for the [coarse cohort](../integrations/learnstack.md). Prove a classroom join disruption while the unaffected cohort, enrollment and playback stay correct. Withhold small or identifying samples as unknown. Verify no school or learner detail in public data, logs or mail. Have an education operator onboard, withdraw, restore and retire through the common workflow. Record elapsed effort, core changes and cross-tenant negatives. Complete R13 on the approved restricted scope before seeking separate LearnStack opening authority. Verify the live readback and review the education operating period. Complete J15 only after both sponsor reviews.

### F06-09 · Provider sandbox and external reconciliation

- [ ] Provider documents and settlement match the ledger through failure and rollback.

After J15 and the owner’s [provider handoff](../product/billing-lifecycle.md#provider-handoff), connect the selected sandbox. Confirm seller, markets, currency, terms, tax review, support, prices and trial eligibility. Verify authentication, checkout or invoice, callbacks, documents, settlement, renewals, failed collection, retry, credits, refunds, disputes, cancellation, restore and processor migration. Compare provider statement, invoice, ledger and access. Close P5-FINANCE and P7-PROVIDER separately. An unresolved outcome holds collection.

### F06-10 · Limited paid Team pilot

- [ ] An authorized paying customer completes J16 and finance verifies actual contribution.

Require explicit authority, eligible customer and confirmed pricing. Verify voluntary conversion, actual receipt, settlement, renewal, recovery, cancellation and support under J16. Compare acquisition, contribution, retention, support cost and usage with the [commercial hypotheses](../product/commercialization.md). Confirm the customer can exit. Record the decision and corrective actions before widening.

### F06-11 · Approve each offer and decide extensions

- [ ] A recorded decision exists for each offer and remaining extension.

Obtain separate Launch, Team and Scale decisions. Validate all three trial routes, actual limits, site claims, calculator, indexing, localized terms, privacy, support coverage, production sign-in and public signup destinations. Check negotiated Scale SSO, private reader, audit exports, sender, region and recovery obligations before selling them. Test real customer comprehension of the offer. Stop unsupported claims and new sales for the affected plan.

Record a disposition for remaining R15/R16 options with a named buyer, measured cost, maintenance owner and privacy review. Review webhook/chat destination verification, revocation and replay, public embeds using the same projection, deeper reporting, performance charts with sample disclosure, SCIM, private runners, RUM, on-call orchestration, reseller branding and per-school or per-account dashboards. These discovery decisions do not delay the requested feed, branding, SSO or private-page engineering. Add approved extensions as scoped work before promising them.

## Exit and reversal

Check [all 19 acceptance rows](current.md#acceptance-register) and the [release procedure](../runbooks/release.md). Capture revision, independent reviewer, approved effect, audience, expiry, limits, rollback owner and evidence for every decision. Repeat stale or affected checks after a change. No promotion follows automatically.

Stop affected writes, jobs, sales or delivery on disclosure, false health, lost scope, stale evidence, unverified consent, cost overrun or unavailable duty coverage. Preserve unaffected tenants, independent publishing, privacy actions and earned rights. Restore the compatible reader and map, reconcile external receipts, review with accountable owners and retest before resumption.

**Trace.** A1.1–A1.4, A2.1–A2.3, A3.1–A3.3, A4.1–A4.4, A5.1–A5.4 · J01–J16, R01–R16, H1–H7. [Common checks](current.md#implementation-and-review)
