# Phase model review · 21 December 2026 UTC

[Current work](../roadmap/current.md) · [Verification matrix](verification.md) · [Contract review format](../templates/change.md) · [Release record](../templates/release.md)

> **Historical snapshot.** Counts and starting tasks below describe the pre-implementation review. [Current work](../roadmap/current.md#where-we-stand) records phase 01 merged at 5/5, phase 02 at 6/6 locally and F03-01 next. Hosted sender approval remains open.

**Disposition at the time.** Start [F01-01](../roadmap/phase01-subscriptions-and-notifications.md#f01-01--freeze-the-release-baseline-and-page-identity) on the reviewed pilot baseline. Identity discovery and runtime comparison can start alongside it. All 40 engineering outcomes remain open. All 19 external decisions remain open. Retain the existing private pilot. No public opening, live mail or collection is approved by this review.

## Scope and evidence

The reviewed code and original six-phase plan were at `273c9f326b8bf6b5cd478831b69d70a772077e3e` on `development`. This review covers the revised instructions, dependency order, compatibility, numerical examples and available synthetic checks. It changes planning documents only. Actual producer revisions, hosted candidate, observation periods and external receipts remain unverified.

| Local check | Observed result | Limit |
| --- | --- | --- |
| `npm run --silent qualify:local` on the clean baseline | 271 tests passed. H1–H7 passed locally for `local-qualification-one`, `review-map-one`, M1. | All seven joint results remain unverified. The reference harness cannot authorize a deployment. |
| `npm run --silent rehearse:observe` | Six displayed minutes were degraded, degraded, unknown, degraded, degraded, operational. One impact case, one runner case and zero public notices. | Synthetic clock and local reader. No external monitor was run. |
| `npm run --silent onboarding:check -- --rehearse fixtures/onboarding/relavium.json fixtures/onboarding/learnstack.json` | Two local pages, 22 stored observations, 22 duplicate receipts and zero sends. | Neither real exporter nor a hosted wizard was exercised. |
| `npm run --silent rehearse:education` | Four tests passed. | Education owner, privacy approval and R13 remain outstanding. |
| Dependency and link audit | Six phase files, 40 unique ordered items, 40 open checkboxes, 40 verification cases, 69 prerequisite links and 86 test references to 30 distinct files. No cycle or disconnected work. | The linked tests provide starting coverage. Each new operation still needs its own regression and packaged verification. |
| Register audit | 95 unique observations assigned once each to 19 decisions. Three negative variants per observation held the corresponding decision in all 285 cases. | Synthetic in-memory checks only. No approval record was stored. |

Reconciled the original 25 ST items, 18 A items, J01–J16, R01–R16, H1–H7 and P1–P7 decision IDs against the [completed register](../roadmap/completed-works.md), [engineering evidence](production-evidence.md), [verification matrix](verification.md) and [offline implementation](../../src/journey/qualification.ts). The first three independent inputs are F01-01, F04-01 and F06-01. F06-11 depends transitively on all other 39 tasks. Supplier discovery is possible before integration sign-off.

## Findings and corrections to the plan

The actions in this table are implementation requirements. The documentation corrections do not add the proposed production capabilities.

| Impact | Finding | Required action and owner |
| --- | --- | --- |
| Release blocker | [Writer holds](../../src/release/writer.ts) block POST. A withdrawal submitted to that process alone could fail during recovery. | [F01-03](../roadmap/phase01-subscriptions-and-notifications.md#f01-03--preferences-unsubscribe-and-deletion) and F06-04 · Messaging and Privacy must provide durable independent removal and reconcile before sending. |
| Release blocker | A queue timestamp does not prove when an announcement became visible. Rebuilding a snapshot can repeat an old notice. | [F01-01](../roadmap/phase01-subscriptions-and-notifications.md#f01-01--freeze-the-release-baseline-and-page-identity) through F01-05 · Messaging must bind consent to the first confirmed publication sequence, handle a crash after replacement and reconcile ambiguous acceptance. |
| Compatibility | [Manual settings](../../src/release/publication.ts) and the [integration manifest](../reference/onboarding-manifest.md) have different version types, size, depth, labels, language and ownership fields. | [F04-02](../roadmap/phase04-customer-and-support-operations.md#f04-02--enable-self-registration-and-admin-assisted-onboarding) · Product must keep separate parsers, normalize equivalent candidates and preserve the last valid draft on rejection. |
| Release blocker | The [existing validator](../../src/release/validate.ts) checks grants against the current owner and fixed trial formula. A transfer or adjustment could yield an unrestorable backup. | [F04-03](../roadmap/phase04-customer-and-support-operations.md#f04-03--review-prove-ownership-and-activate-exactly-once) and F04-06 · Identity must migrate stable lineage and historical beneficiary and prove restore before writing new terms. Finance extends the validation in phase 05. |
| Release blocker | [Publication](../../src/release/publication.ts) currently removes a snapshot at term expiry. Payment failure could prematurely interrupt incident communication. | F04-06 and [F05-04](../roadmap/phase05-billing-and-commercial-operations.md#f05-04--deliver-customer-and-finance-screens) · Operations and Finance must distinguish commercial restrictions, grace and host retirement. Keep host proof, privacy and withdrawal checks active. |
| Compatibility | Five visitor locales and existing 1,500-character messages exceed aspects of the current [v1 read and editorial formats](../reference/contracts.md). The latest-30 list alone cannot identify every active incident. | [F02-06](../roadmap/phase02-monitoring-history-and-api.md#f02-06--ship-the-public-json-api-and-revision-feed) and [F03-03](../roadmap/phase03-branding-and-publishing.md#f03-03--maintain-a-multi-service-incident-timeline) · Integrations must check language and active-set limits, stage translations, separate history and version incompatible changes. |
| Delivery | The proposed 1 MiB logo exceeds the [current edge limit](../../infra/release/uptimefinch.caddy). | [F03-01](../roadmap/phase03-branding-and-publishing.md#f03-01--publish-customer-branding) · Product and Platform must limit the exception to the authenticated asset route and verify unchanged contact protections. |
| Commercial | The pilot uses domain-based allowances. The [commercial proposal](../product/commercialization.md) also describes shared organization limits and bilingual pages. | [F05-01](../roadmap/phase05-billing-and-commercial-operations.md#f05-01--approve-and-version-the-catalog) · Finance and Product must freeze the funded scope, five-language support, pooling, price revision, feature gates and unchanged existing rights. |
| Recovery | The [hourly timer](../../infra/release/uf-backup.timer) adds up to 90 seconds of jitter before upload. It cannot alone demonstrate a 60-minute recovery point. | [F06-05](../roadmap/phase06-continuity-and-production-acceptance.md#f06-05--prove-diagnostics-backup-load-and-recovery) · Reliability must budget capture and transport time and measure actual age of a restorable remote copy, including a missed run. |
| Acceptance | R12 spans the opening decision and later public readback. The provider sandbox follows both sponsor reviews. R14–R16 sit outside the automatic checklist. | [F06-06 through F06-11](../roadmap/phase06-continuity-and-production-acceptance.md#ordered-release-decisions) · Release owners must retain separate opening receipts, require J15 before sandbox, include processor migration in both finance decisions and record expanded-scope decisions explicitly. |

## Compatibility and recovery review

| Producer → consumer | Version treatment | Required paired test before cutover |
| --- | --- | --- |
| Wizard / file → application | Retain numeric manual v1 and string manifest 1.0 side by side. | Same inputs and settings give the same candidate. Missing, duplicate, extra or oversized fields leave the saved draft and external request count unchanged. |
| Regional runner / exporter → M1 | Preserve the 1.0 wire shape and minute units. A changed map needs explicit historical and active authority. | New and duplicate examples passed locally. Pair real releases on valid, absent, conflicting, revoked, corrected and late inputs. Check independent product operation during consumer loss. |
| Editorial workflow → reader and subscriber | Preserve compatible v1 fields. Use a separate versioned revision feed. Require compatible copy or a successor for wider status payloads. | Compare old HTML and new projections on the same active set. Check expired health, manual-only services, withdrawal after a correction and reassigned host. No stale body or unwanted mail. |
| Management / Admin → placement and financial rights | Migrate the legacy schema by verified lineage. Preserve existing term, promotion and trial history. | Replay placement after lost acknowledgement. Restore a transferred owner, sponsored platform, expired trial and conflicting payment with no duplicated right or charge. |

All new paired tests in the last column remain pending implementation. Deploy compatible readers and validators before writers. Enable effects one scope at a time. On scope mismatch, false health, exposure, uncertain delivery or inconsistent money, hold the affected operation, preserve withdrawals and unrelated tenants, then follow the [migration and reversal sequence](../roadmap/current.md#migration-and-rollback-sequence). Resume only after receipt reconciliation and approved external readback.

## Calculation review

- November 2026 has 43,200 expected UTC minutes. With 10 gateway and 40 route minutes down, five overlapping minutes give 45 down and 99.896% observed availability. Without overlap the result is 50 down and 99.884%. With 10 down and 50 unknown there are 43,150 known minutes, 99.884% coverage and 99.977% observed availability. Bounds of 99.861% and 99.977% leave the 99.9% objective indeterminate. Compare the [M1 cases](../roadmap/phase02-monitoring-history-and-api.md#compatibility-and-reference-results).
- Six checks in two regions plus ten streams give 22 expected events per minute and 950,400 per 30 days. Each extra two-region target adds 86,400 events before retries. Include the storage, evaluation and network delta in the hosted comparison.
- Private readiness on 10 January 2027 at 09:00 UTC yields an exclusive end on 25 January at 09:00 UTC. A 25% first-month reduction of 5,900 minor units yields 4,425. Separately a capture of 5,900 less 1,000 refunded and 200 fees gives 4,700. These figures test the calculations only.

## Acceptance review and remaining decisions

The [register](../../src/journey/qualification.ts) orders hosted (52), Relavium (11), LearnStack (6), sandbox (16), Team (3) and availability (7). For the audit, generate `register(sha)` in memory, set distinct synthetic owner and reviewer, ascending observations before the fixed check time, future expiries and unique references. Run `assess` on that array. For each row omit it, fail it and expire it exactly at the check time in separate runs. Verify the owning decision remains held. Discard the fixtures after the run.

- Removing `account-sender` held P6-PRIVACY and later stages. Missing `education-period` held J15 and the sandbox. Missing `provider-migration` held P5-FINANCE and P7-PROVIDER while leaving the two earlier sponsor stages unaffected. Withholding Scale held broader availability.
- A wrong revision, wrong evidence source, duplicate gate or identical owner and reviewer was rejected. Early checkout and an out-of-order J15 held dependent decisions. Complete synthetic input yielded only `awaiting independent verification`. Opening, live mail and collection remained held throughout.
- No external hosting comparison, real issuer, device, domain, sender, provider, restore, staffed rehearsal, live UAT or independent customer review was performed. The [decision owners and required inputs](../roadmap/phase06-continuity-and-production-acceptance.md#evidence-and-decision-owners) must provide these for the chosen release. A qualified operator must witness the independent readback. A dated release record must cover each effect.
