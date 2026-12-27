# 06 · Continuity, recovery and production acceptance

[Current plan](current.md) · Critical · Platform, reliability, privacy, finance and release owners

**Outcome.** Customers can read and operators can communicate during an outage. A lost writer, credential or provider can be recovered safely. Each audience and offer has its own evidence, accountable owner and reversal decision.

**Local preparation complete and merged · 25 December 2026, Istanbul.** [PR 8](../evidence/pr-8-remediation.md#merge-and-verification) merged into Master at `abb25c7`. [Local preparation and four reviews](../evidence/phase06-preparation.md) cover the authorized work under [ADR-20](../decisions/20-shared-cx33-preparation.md) after the [Phase 05 merge](../evidence/phase05-commerce.md#merge-and-verification). Use the [held placement](../runbooks/shared-cx33.md) and [independent readback procedure](../runbooks/independent-bulletin.md).

**Follow-up merged · 28 December 2026, Istanbul.** [PR 9](../evidence/pr-9-remediation.md#merge-and-verification) merged capacity sampling, alarms, plan controls, HodeConnect REST v2 and recovery changes at `9b3ad52`. [Read-only measurements on 26 December](../evidence/phase06-execution.md#external-evidence-and-next-actions) used a separate collector. Repeat the entire [72-hour baseline](../runbooks/shared-cx33.md#continuous-sampling) with the verified collector for F06-01. A separate 72-hour co-tenancy trial belongs to F06-02 and needs its own authorization.

**0/11 external outcomes accepted.** Start at [F06-01](#f06-01--choose-the-runtime-from-measurements). Compare the hosted options and confirm control of the existing shared CX33, independent backup and on-call coverage within the zero incremental spend limit. Keep F06-09 and paid conversion gated on a separate owner decision to start payment work. Live email remains on hold under the [26 December direction](../reviews/owner.md#hodeconnect-integration). Use phase 01–05 outputs for the integrated candidate. Follow the [evidence register](../../src/journey/qualification.ts) in order. It checks submitted evidence and cannot authorize release. The [verification matrix](../evidence/verification.md) defines R, H and J cases. Record separate decisions for the private candidate, each sponsor, provider, paid pilot and general availability.

## Engineering contract

Use the [shared conventions](current.md#technical-conventions) and [release procedure](../runbooks/release.md). The writer, anonymous reader, independent [withdrawal process](../../src/release/withdrawal.ts) and offline validator are separate entry points. The withdrawal journal stays outside platform restores. A public bulletin needs a separate failure domain. Use the [independent custody model](../runbooks/independent-bulletin.md) and select a separately approved destination under the [continuity runbook](../runbooks/continuity.md). Record changes to custody, data flow or recovery responsibilities before activation.

| Deliverable | Technical starting point | Evidence to retain |
| --- | --- | --- |
| Build and release | [CI workflow](../../.github/workflows/production.yml), [package](../../scripts/package-release.mjs), [archive validation](../../infra/release/archive.py), [activation](../../infra/release/activate.sh) | Git revision, artifact digest, schema fingerprint, gates, operator, timestamps, last compatible version and readback |
| Ingress and authority | [Caddy](../../infra/release/uptimefinch.caddy), [host inventory](../../infra/release/host.py), [admission](../../infra/release/admit.py), [writer](../../src/release/writer.ts), [reader](../../src/release/reader.ts) | Origin and binding map, proof age, generation, certificate expiry, observer result, denied routes |
| Data recovery | [Snapshot](../../infra/release/snapshot.py), [recovery](../../infra/release/recover.py), [validator](../../src/release/validate.ts), [backup schedule](../../infra/release/uf-backup.timer) | Checkpoint time, independent archive confirmation, key custody reference, restoration duration and differences |
| Observability | [Telemetry](../../src/release/telemetry.ts), [gauges](../../src/release/diagnostics.ts), [alert rules](../../infra/release/alerts.yml) | Incident timeline, alarm trigger, routing, acknowledgement and verified recovery |
| Decision | [Evidence validator](../../src/journey/qualification.ts), [release template](../templates/release.md) | Scope, stage, gate, full revision, evidence source, observation, expiry, separate owner and reviewer, opaque reference and disposition |

## Platform work that starts early

### F06-01 · Choose the runtime from measurements

- [ ] The runtime decision cites comparable hosted evidence, residual risk, budget and custody.

**Next decision · Platform and host owner.** Verify the actual installation and rollback path. Independently check the [collector digest for the merge](../evidence/pr-9-remediation.md#merge-and-verification) before taking any measurements. Schedule the baseline to cover peak demand and backups. Review it within six minutes of the final sample. Coordinate the separately authorized trial in advance because it must start within 24 hours of the baseline for a paired comparison. Keep raw observations private.

The two F06-01 records in the [evidence register](../../src/journey/qualification.ts) are `runtime-comparison` and `region-cost`. A baseline alone cannot close either record. Document the matched comparison and the owner's approved region, costs and custody before advancing.

**Integration inputs** [Private pilot](../evidence/master-release.md#current-review) · [Master platform v26, journal v4 and historical fingerprints](../runbooks/cx33-production.md#fingerprints-for-isolated-comparison) · [Sponsored cost assumptions](../evidence/phase05-commerce.md#planning-amounts) · **Regression starting point** [staging-capacity](../../tests/staging-capacity.test.ts) · [placement](../../tests/placement.test.ts)

Use [the comparison protocol](../runbooks/production-comparison.md) and [workload assumptions](../architecture/operations.md#comparison-method). Record fixture hashes, traffic shape, write and read operation counts, attempted and successful samples, p50/p95/p99, queue age, missing slots, locks, RSS, I/O, region, recovery and per-tenant monthly outlay. Use matching regions and repetition counts, and disclose unavoidable differences. Compare cold and warm paths separately.

Use [ADR-14](../decisions/14-cx33-release.md) for the bounded first writer. Keep [ADR-13](../decisions/13-production-runtime.md) proposed until the owner reviews the [hosted comparison](../runbooks/production-comparison.md). Freeze revisions, region, volume, cost ceiling, quota, retention and staffing. Compare managed edge/D1 and portable Node/PostgreSQL against the SQLite baseline. Do not infer a managed service result from an emulator. Repeat activation contention, stale approval, replay, neighboring publication, cold reads, backup, isolated restore and provider loss with identical inputs.

Measure latency distributions, correctness, contention, queue lag, resource peaks, data residency, support labor, incremental and allocated costs, backup and standby. Separate the historic pilot assumption from the commercial budget. Review processors, license obligations and replacement options before adopting dependencies. Record a dated owner decision, rejected alternatives, scope and triggers for reconsideration. Hold permanent migration if the comparison is incomplete.

**Verification case.** At six targets, two observers and ten streams expect 22 observations per minute, 31,680 per day and 950,400 per 30 days before duplicates. A faster run missing a receipt or changing another tenant's response fails. Report unavailable hosted results as unknown.

### F06-02 · Integrate the chosen store, deployment and recovery boundaries

- [ ] An isolated deployment, upgrade and reversal preserve every tenant’s authoritative records.

**Integration inputs** [F06-01](#f06-01--choose-the-runtime-from-measurements) · **Regression starting point** [release-operations](../../tests/release-operations.test.ts) · [staging-capacity](../../tests/staging-capacity.test.ts)

Pin the pre-migration data version, approved schema prefix, package digest and compatibility matrix. Prepare readers before activating new writes. The current writer checks the exact physical schema. A previous binary cannot be assumed safe against a newer migration. Prepare a forward-compatible rollback build or an audited restore and reconciliation before cutover. For a new daemon update its unit, runtime directories, inventory, packaging allowlist, CI, immutable archive and offline validation as one change.

Separate use cases from HTML and persistence. Deliver typed schemas, migrations, bounded connections, scoped permissions, durable outbox leases, backpressure and reviewed service credentials. If PostgreSQL is selected compare Kysely with direct SQL, test row policies, reused connections and separate environment databases. If edge wins, document atomicity and recovery before implementing the adapter. Require the same invariants on each selected store.

Test a clean installation, old and new code during migration, interrupted schema change, counts, query plans, locks, writer freeze, rollback before writes and reconciliation after writes. Use duplicate aliases, denied grants, isolated export and restore. Reconcile consumed trials, campaign history, delivery, ownership, publication and financial receipts against independent records before lifting holds.

Separate staging and production identities, networks, secrets, data, build authority and limits. For shared CX33 staging, measure a 72-hour baseline and 72 hours of co-tenancy. Check CPU steal, memory, disk latency, backups, restart, upgrade and neighboring latency against the [shared-host protocol](../runbooks/shared-journey.md). Its fixture allowance cannot size production or PostgreSQL. Use isolated infrastructure for destructive recovery and load exercises. Verify operator authority, host inventory, alert routes, deployment switch, clean immutable artifact, restricted receiver, schema checks, readback and rollback under the [Master procedure](../runbooks/cx33-production.md). Keep test identities and fixture data outside production.

Before changing shared DNS or Caddy, identify all affected sites, verify owner authorization and capture a reversal for each. Prepare two distinct staff devices, a separate backup destination and operator access. Confirm production checks on the reviewed Master SHA, test an interrupted activation and remove holds only after external readback. Leave mail domain setup on hold.

**Messaging and Identity · 28 December, Istanbul.** [HodeConnect REST v2](../integrations/hodeconnect.md) covers account verification, login, recovery, workforce alerts, service reminders and operational messages. The [paired rehearsal on Master](../evidence/pr-9-remediation.md#merge-and-verification) passed locally with HodeConnect `5380b20`. Recheck the source, product contract digest and paired tests on any new merge commit. Private connectivity, signed subscriber headers, provider receipts, hosted qualification and cutover remain open.

**Verification case.** Exercise clean initialization, missing state, failed migration before writes, interrupted restart, a lost promotion acknowledgement and a rollback after writes. Verify the deployment switch, approved SHA and both dispatch actor checks in the workflow. Only a reviewed Master package may be promoted. Capture every write hold and its explicit release.

### F06-03 · Deliver independent public reads

- [ ] Two outside observers verify correct binding, expiry, transfer and withdrawal.

**Integration inputs** [F01-01](phase01-subscriptions-and-notifications.md#f01-01--freeze-the-release-baseline-and-page-identity), [F02-06](phase02-monitoring-history-and-api.md#f02-06--ship-the-public-json-api-and-revision-feed), [F03-05](phase03-branding-and-publishing.md#f03-05--schedule-maintenance), [F04-05](phase04-customer-and-support-operations.md#f04-05--implement-enterprise-sso-and-private-status-pages) · **Regression starting point** [release-operations](../../tests/release-operations.test.ts) · [release-experience](../../tests/release-experience.test.ts)

Use the [binding worksheet](../runbooks/independent-bulletin.md#binding-worksheet) for page ID, generation, approved hostname, proof revision, next verification, certificate expiry, snapshot digest and observed region. Stop routing a disputed binding before reconfiguration. Remove cached files, verify withdrawal from both networks, then issue a new generation. Reconcile the new host inventory on writer, reader and proxy.

Verify customer host ownership, approval list, DNS, TLS issuance, renewal and transfer. Bind host generation to site, locale, public data and expiry. Use atomic or conditional object publication and bounded cache revalidation. Verify cross-host denial, expired and corrupt state, last good data within validity only, purge on withdrawal and safe reassignment. Check HTML, status API and feed from two outside networks with JavaScript disabled where applicable. Retire and rebind a host without exposing old content or accepting old proofs. Validate two actual observer locations and independent intake credentials.

**Verification case.** Resolve two pages with the same alias under different hosts. Send conditional reads carrying the previous host's validator after reassignment. Expect only the new tenant or a safe refusal. Repeat while the writer is down and while evidence expires.

### F06-04 · Publish an independent backup status page

- [ ] An independent operator publishes, corrects and withdraws a bulletin during primary loss.

**Integration inputs** [F01-03](phase01-subscriptions-and-notifications.md#f01-03--preferences-unsubscribe-and-deletion), [F03-02](phase03-branding-and-publishing.md#f03-02--improve-the-visitor-journey-and-language-controls) · **Regression starting point** [publication](../../tests/publication.test.ts) · [journey-delivery](../../tests/journey-delivery.test.ts)

Qualify the [independently deployable read-only bulletin](../runbooks/independent-bulletin.md) and a separately authenticated publication operation that accepts only reviewed public text, revision, locale, scope, update time and expiry. Record the handover owner and sequence. Require idempotent replacement and a visible return-to-primary decision. Document primary links, alternate discovery and the emergency withdrawal service in operator instructions.

Arrange a separately discoverable address, DNS, hosting, credentials, recovery factors, publishing authority and watchdog. Document unavoidable common dependencies. Give two trained operators a minimal, accessible multilingual bulletin workflow with verified scope, last update time, next check, expiry and audit. Exclude private audiences, account data and unreviewed copies. Preannounce the route before relying on it. Never direct users to a dead or cross-tenant fallback.

Lose the product, writer, primary reader, identity, DNS and mail individually and in approved combinations. Use two independent networks to verify emergency publication, correction, retirement, expiry and return to primary. A second process on the same server cannot cover host loss. Keep verified withdrawal and deletion reachable while commercial systems are down. Use the [continuity procedure](../runbooks/continuity.md).

**Verification case.** Declare loss at 10:00 UTC. Verify primary unavailability and the bulletin from both networks by 10:15. Repeat under issuer loss. Restore the primary without overwriting a newer emergency correction. Record actual times, authority and deltas.

### F06-05 · Prove diagnostics, backup, load and recovery

- [ ] A timed recovery and load report demonstrates the agreed operating envelope.

**Integration inputs** [F06-02](#f06-02--integrate-the-chosen-store-deployment-and-recovery-boundaries), [F06-03](#f06-03--deliver-independent-public-reads), [F06-04](#f06-04--publish-an-independent-backup-status-page), [F04-08](phase04-customer-and-support-operations.md#f04-08--migrate-export-and-leave-safely), [F05-05](phase05-billing-and-commercial-operations.md#f05-05--measure-cost-and-rehearse-financial-recovery) · **Regression starting point** [release-operations](../../tests/release-operations.test.ts) · [delivery-recovery](../../tests/delivery-recovery.test.ts)

Collect timing by fixed route class and worker type, final operation state and build. Keep high-cardinality identifiers in restricted traces only. Reconcile the latest independently restorable checkpoint against the one-hour target. The [half-hourly schedule](../runbooks/shared-cx33.md#interruptions-and-recovery) budgets the checkpoint interval, jitter and upload. Require independent restoration evidence within the remaining margin before claiming the target.

Correlate request, job, publication revision, deployment and provider references across redacted logs, metrics and timed traces. Cover queue age, failed projection, missing observations, sender uncertainty, expiry, exhausted capacity, failed backup and stalled maintenance. Assign a responder, secondary alert route and remediation link per alarm. Verify an outside heartbeat and confirm an operator can locate a fault without exposing payloads or credentials.

Encrypt off-site backups under independent custody, test rotation, retention, checkpoint age and point-in-time recovery where available. Restore one tenant in quarantine while another publishes. Replay current withdrawals, deletions, role changes, trial and payment records before permitting new effects. Exercise overload and loss against the [operating targets](../architecture/operations.md). Record failures as misses and keep unresolved sends held.

Compare steady load, 10× intake for five minutes, slot reordering, 20 concurrent starts per observer, 120 public reads/s sustained and short 1,200/s bursts. Proposed targets include reader TTFB p95 under 200 ms, portal reads p95 under 250 ms and writes p95 under 500 ms, publication p95 within 60 seconds over at least 20 rehearsals, emergency bulletin within 15 minutes, checkpoint age within one hour and core restore within four hours. Measure reachability, freshness, opt-out and dispatch latency separately. Compare 99.9% correct monthly reader responses, 99% of daily slots visible within 210 seconds and 95% of eligible mail submitted within five minutes against actual observations. These are qualification hypotheses.

**Verification case.** Stop the writer and lose one checkpoint. Alarm on age of the last verified usable copy. Restore to a clean isolated target with publication and sends held. Verify role revocation, consent, deletion, domain, grants, financial receipts, per-scope checksums and a healthy neighbor. Measure core restoration separately from resuming external effects.

### Evidence and decision owners

| Decision point | Inputs the owner must supply before the affected action | Work that can proceed while waiting |
| --- | --- | --- |
| Runtime and custody · Platform | Comparable hosted services, approved region and budget, isolated restore target, backup custody, deployment actor and rollback path | Portable contract tests, baseline measurements and archive compatibility |
| Portal and mail · Identity / Messaging / Privacy | Issuer and recovery policy, separate staff devices, domain custody, independent senders, approved recipients, retention and duty coverage | Negative tests, sink delivery, removal journal and private readbacks |
| Sponsor opening · product owners | Named technical and duty owners, funded scope, matching releases and mappings, independent bulletin and agreed observation interval | Joint fixture preparation and private qualification. Agree period length, traffic assumptions and stop criteria before each opening. |
| Provider · Finance | Seller, markets, terms, tax treatment, exact price revision, selected processor and scoped sandbox | Catalog, non-collecting sponsor operations, local ledger scenarios and reconciliation |
| Paid Team and broader sale · release owner | Specific collection authority, reviewed actual contribution, support commitments, customer terms and evidence for each offer | Unpublished site readback, quote comparisons and plan-boundary checks |

Keep these inputs as restricted references on the affected release record. An absent operator, unavailable target or unapproved policy stays visible with an owner, next action and retest date. Do not treat a pending supplier choice as an engineering default.

## Ordered release decisions

### F06-06 · Hosted qualification

- [ ] Release owners accept scoped hosted evidence and document any held effects.

[PR 9 verification](../evidence/pr-9-remediation.md#merge-and-verification) covers the PR quality gate, coverage artifact and isolated recovery. [P1-UAT](current.md#acceptance-register) still requires confirmed coverage import, branch triage and owner acceptance. The [dedicated metrics account and signed inventories](../evidence/security-maintenance.md#second-rehearsal) require independent custody and a witnessed off-host restore before release.

**Integration inputs** [F01-05](phase01-subscriptions-and-notifications.md#f01-05--provider-feedback-quotas-and-reconciliation), [F02-06](phase02-monitoring-history-and-api.md#f02-06--ship-the-public-json-api-and-revision-feed), [F03-05](phase03-branding-and-publishing.md#f03-05--schedule-maintenance), [F04-05](phase04-customer-and-support-operations.md#f04-05--implement-enterprise-sso-and-private-status-pages), [F04-08](phase04-customer-and-support-operations.md#f04-08--migrate-export-and-leave-safely), [F05-05](phase05-billing-and-commercial-operations.md#f05-05--measure-cost-and-rehearse-financial-recovery), [F06-05](#f06-05--prove-diagnostics-backup-load-and-recovery) · **Regression starting point** [journey-qualification](../../tests/journey-qualification.test.ts) · [release-review](../../tests/release-review.test.ts)

**Sender qualification on hold.** Use the [HodeConnect acceptance and reversal cases](../integrations/hodeconnect.md#qualification-and-reversal) when authorized. Repeat J10 and R08 with the approved revisions. Existing Resend evidence and local transport checks cannot qualify either HodeConnect sender.

For the integrated candidate collect the 52 hosted observations. Use the pre-opening R12 disposition here and reserve the real opening receipt for the next stage. For R05 obtain paired evidence in advance without activating the sponsor. Include ownership transfer, tenant support and approved proof for both senders. Verify user outcomes on the dynamic hosted pages.

Pin the exact candidate and scope. Repeat J01–J14 including simulated J13 and separate zero-charge accounts. Collect R01–R11 and the pre-opening part of R12. Check actual tenant isolation, two external readers, ASVS Level 2 evidence, processor and residency review, retention and deletion, credential rotation, strong workforce MFA, non-exportable device custody and emergency access. Qualify account and subscriber senders independently with authorized recipients, authenticated feedback, suppression, retry uncertainty and recovery. Include an actual owner transfer, failed DNS, assisted exit, restored deletion history and verified job transport.

Observe applicants, reviewers, publishers, support and finance on the hosted build. Test both portal languages with at least five representative participants per language. Aim for four of five unaided completions and at most 15 minutes active basic setup time. Record waiting, errors, assistance and any unsafe outcome separately. Include real screen readers, keyboard, zoom, mobile, Safari, Firefox, Chromium, impaired network and all visitor locales. Measure p75 LCP ≤ 2.5 s, INP ≤ 200 ms and CLS ≤ 0.1 per eligible device class. Report missing interactions as unmeasured and keep laboratory and field results separate. Check the [experience measures](../product/commercial-experience.md#quality-measures-and-release-evidence), large queues and field-level permissions.

Collect paired producer evidence with [F06-07](phase06-continuity-and-production-acceptance.md#f06-07--relavium-first) preparation before signing the hosted decision. The hosted register uses R12 for the candidate decision. The subsequent `relavium-opening` receipt covers outside readback. Do not require a public opening to authorize itself. Record the pending readback explicitly. Confirm planned rollback, staffing, cost and coverage before any sponsor activation.

**Verification case.** Remove the account-sender observation while leaving subscriber evidence present. P6-PRIVACY and downstream decisions stay held. Restore it with an expired or different-revision observation. The checklist must still reject the evidence. Never rely on the offline status alone.

### F06-07 · Relavium first

- [ ] The first sponsor has a verified public readback and a reviewed operating period.

**Integration inputs** [F06-06](#f06-06--hosted-qualification) · **Regression starting point** [relavium](../../tests/relavium.test.ts) · [m1-examples](../../tests/m1-examples.test.ts)

Prepare privately with the [Relavium fixture](../../fixtures/onboarding/relavium.json) and approved map. Replace synthetic identifiers with reviewed mappings through a separate handoff. Capture the 11 Relavium observations covering H1–H7, sponsored agreement, paired revisions, opening and first period. Freeze exporter and receiver revisions and compare terminal outcomes by UTC bucket.

Approve a funded zero-charge Scale agreement and named duty coverage. Pair actual Portal exporter and consumer releases with the [integration map](../integrations/relavium.md), M1 policy, approved labels and target list. Confirm the website marker or keep it manual. Verify gateway, family, catalog, billing, media, unsupported keys and BYOK independently. No paid inference or synchronous product dependency. Compare H1 attribution, H2 streams/families, H3 intake and H4 load at P10-02. Exercise H5 combined loss and H6 reverse outage at P10-03. Match H7 interface, accessibility and isolation at P10-04.

Obtain separate authorization for `status.relavium.ai`. Portal controls its own P10-05 checkout and P10-06 release. Verify primary and fallback reads after opening without an artificial incident or unsolicited notice. Finish R12 with real readback. Review errors and cursor age for at least three finalized minutes. At P10-07 reconcile actual coverage, missed slots, false alarms, cost, support time, incident quality, publication and delivery latency, provider errors, recipient frequency and withdrawal time. Hold expansion on any material discrepancy.

**Verification case.** Run 50, 150 and 300 stream scenarios and one absent gateway. A family-only loss leaves the gateway and unrelated family available. Remove UptimeFinch and verify dispatch, checkout and account-free BYOK are unchanged. Obtain a distinct public readback only after opening authority.

### F06-08 · LearnStack second

- [ ] R13 and J15 have independent evidence from the second sponsor.

**Integration inputs** [F06-07](#f06-07--relavium-first) · **Regression starting point** [learnstack](../../tests/learnstack.test.ts) · [onboarding](../../tests/onboarding.test.ts)

Gather six LearnStack observations. Collect R13, sponsorship and classroom permission before the opening receipt, followed by the operating-period result and J15. Keep the [LearnStack fixture](../../fixtures/onboarding/learnstack.json) separate from the actual education approval. Use only approved coarse aggregates with no school or learner identifiers.

Require the first-period Relavium review and an independent funded agreement. Obtain education owner and privacy approval for the [coarse cohort](../integrations/learnstack.md). Prove a classroom join disruption while the unaffected cohort, enrollment and playback stay correct. Withhold small or identifying samples as unknown. Verify no school or learner detail in public data, logs or mail. Have an education operator onboard, withdraw, restore and retire through the common workflow. Record elapsed effort, core changes and cross-tenant negatives. Complete R13 on the approved restricted scope before seeking separate LearnStack opening authority. Verify the live readback and review the education operating period. Complete J15 only after both sponsor reviews.

**Verification case.** Hold one cohort because its sample is small or concentrated. Preserve unknown for that cohort, enrollment and playback controls and unaffected sponsor health. A missing education-period record prevents J15 and subsequent sandbox acceptance.

### F06-09 · Provider sandbox and external reconciliation

- [ ] Provider documents and settlement match the ledger through failure and rollback.

**Integration inputs** [F06-08](#f06-08--learnstack-second), [F05-05](phase05-billing-and-commercial-operations.md#f05-05--measure-cost-and-rehearse-financial-recovery) · **Regression starting point** [journey-qualification](../../tests/journey-qualification.test.ts) · [commercial-agreements](../../tests/commercial-agreements.test.ts)

Use the 16 sandbox gates in their recorded order. Collect seller, terms and tax, provider and price revision before checkout. Link verified callbacks to documents, renewal, failed collection, retry, settlement and refund/dispute. Reconcile, check cancellation rollback, restore financial state and verify provider migration last. Require provider migration for P5-FINANCE as well as P7-PROVIDER.

After J15 and the owner’s [provider handoff](../product/billing-lifecycle.md#provider-handoff), connect the selected sandbox. Confirm seller, markets, currency, terms, tax review, support, prices and trial eligibility. Verify authentication, checkout or invoice, callbacks, documents, settlement, renewals, failed collection, retry, credits, refunds, disputes, cancellation, restore and processor migration. Compare provider statement, invoice, ledger and access. Close P5-FINANCE and P7-PROVIDER separately. An unresolved outcome holds collection.

**Verification case.** Replay a settlement following a timeout. Reconcile the same invoice once, then drop the migration evidence. Both finance and provider decisions must remain held, without invalidating completed sponsor evidence.

### F06-10 · Limited paid Team pilot

- [ ] An authorized paying customer completes J16 and finance verifies actual contribution.

**Integration inputs** [F06-09](#f06-09--provider-sandbox-and-external-reconciliation) · **Regression starting point** [journey-qualification](../../tests/journey-qualification.test.ts) · [journey-operations](../../tests/journey-operations.test.ts)

Collect pilot authority before J16, followed by signed-off unit economics. Record period, approved currency, offer revision, accepted checkout, confirmed settlement, cancellation, refund and support results. Redact all customer and provider identifiers in the shared record. Calculate contribution against measured hosting, sending, settlement costs and operator time.

Require explicit authority, eligible customer and confirmed pricing. Verify voluntary conversion, actual receipt, settlement, renewal, recovery, cancellation and support under J16. Compare acquisition, contribution, retention, support cost and usage with the [commercial hypotheses](../product/commercialization.md). Confirm the customer can exit. Record the decision and corrective actions before widening.

**Verification case.** Compare expected and actual renewal totals and timing. A duplicate callback, unverified cancellation or unexplained discrepancy prevents expansion. Keep existing customers' withdrawal and support access during reconciliation.

### F06-11 · Approve each offer and decide extensions

- [ ] A recorded decision exists for each offer and remaining extension.

**Integration inputs** [F06-10](#f06-10--limited-paid-team-pilot) · **Regression starting point** [journey-qualification](../../tests/journey-qualification.test.ts) · [release-experience](../../tests/release-experience.test.ts)

Collect the seven availability observations. Record each of the three offers, localized terms and support capacity, followed by trial readback and finally the website confirmation. Evaluate all six combinations of public language and offer across calculator, signup, resume and authenticated workspace. Verify eligible and previously used trials. Match the public feature matrix to the actual enabled capabilities.

Obtain separate Launch, Team and Scale decisions. Exercise the [per-plan intake procedure](../runbooks/journey.md#pausing-applications-for-a-plan) for the application build. Validate all three trial routes, actual limits, site claims, calculator, indexing, localized terms, privacy, support coverage, production sign-in and public signup destinations. Check negotiated Scale SSO, private reader, audit exports, sender, region and recovery obligations before selling them. Test real customer comprehension of the offer. Stop unsupported claims and new sales for the affected plan.

Record a disposition for remaining R15/R16 options with a named buyer, measured cost, maintenance owner and privacy review. Review webhook/chat destination verification, revocation and replay, public embeds using the same projection, deeper reporting, performance charts with sample disclosure, SCIM, private runners, RUM, on-call orchestration, reseller branding and per-school or per-account dashboards. These discovery decisions do not delay the requested feed, branding, SSO or private-page engineering. Add approved extensions as scoped work before promising them.

**Verification case.** Disable one offer or withhold Scale privacy evidence. That offer stays unavailable and unverified claims disappear. The combined availability decision stays held. Earlier approved pilot operations remain scoped to their own decision.

## Evidence sequence and execution

A clean worktree is required for summaries, template generation and evaluation. For a task summary run `npm run --silent journey:evidence -- --summary` with an optional evidence path. Each observation is counted once. For a clean candidate generate the template using `npm run --silent journey:evidence -- --template`. Keep restricted receipts outside Git. For an approved record run `npm run --silent journey:evidence -- <path>`. Use source `hosted` for the first three stages, `sandbox` for provider testing and `pilot` for the last two. Record UTC milliseconds. Expired, failed and out-of-order observations hold affected decisions. The offline list contains 95 observations for 19 decisions. R14–R16 require their own [scope decisions](../evidence/verification.md#expanded-scope) outside that list. Record them before offering their features. A changed candidate needs new, revision-bound evidence. Regenerate the template and reconcile the impacted scope. Do not retag previous evidence.

Exit 1 means invalid input. Exit 2 means acceptance is held. Exit 0 still requires independent inspection and a decision by the responsible owner. Verify actual release effects through the [Master procedure](../runbooks/cx33-production.md) and link the witnessed receipt. Never put live credentials in an evidence template.

## Exit and reversal

Check [all 19 acceptance rows](current.md#acceptance-register) and the [release procedure](../runbooks/release.md). Capture revision, independent reviewer, approved effect, audience, expiry, limits, rollback owner and evidence for every decision. Repeat stale or affected checks after a change. No promotion follows automatically.

Stop affected writes, jobs, sales or delivery on disclosure, false health, lost scope, stale evidence, unverified consent, cost overrun or unavailable duty coverage. Preserve unaffected tenants, independent publishing, privacy actions and earned rights. Restore the compatible reader and map, reconcile external receipts, review with accountable owners and retest before resumption.

**Trace.** P6-RUNTIME, P6-RELAVIUM, P6-LEARNSTACK · A1.1–A1.4, A2.1–A2.3, A3.1–A3.3, A4.1–A4.4, A5.1–A5.4 · J01–J16, R01–R16, H1–H7. [Common checks](current.md#implementation-and-review)
