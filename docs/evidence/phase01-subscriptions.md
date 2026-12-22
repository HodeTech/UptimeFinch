# Phase 01 · Local subscription and delivery review

**21 December 2026 UTC · Local engineering passed. Hosted release on hold.** [Phase contract](../roadmap/phase01-subscriptions-and-notifications.md) · [ADR-15](../decisions/15-subscriber-delivery.md) · [Delivery rules](../reference/delivery.md#release-package) · [Recovery](../runbooks/delivery.md#packaged-recovery)

**Historical baseline.** The [PR 3 merge record](pr-3-remediation.md#merge-and-verification) supersedes these measurements and identifies the merged schemas and outstanding evidence.

## Scope and comparison

Messaging owns publication and delivery. Privacy owns consent and deletion. Product owns the walkthrough. The assignment authorized implementation on `development` and synthetic checks. The baseline was `6b5ea4a33b0fe8b427704ceaa6b67d0d4ca43b5c`. The latest packaged comparison used `a6b4395a3e76fef42bb4f98d883a2c9f7b7785f0`. Additional regression tests at `d15a4711fca8798c87233106cf4c56695256329b` leave the release sources unchanged. The branch includes [S5 and S6](master-release.md#s5--post-merge-experience-review--2026-12-21). The last recorded private CX33 release is Master `87787ee`. Neither that installation nor the earlier Helsinki environment was changed.

| Boundary | Baseline | Candidate and evidence |
| --- | --- | --- |
| Platform schema | v3 `9dd2ea2cc73cc5837d38088c8899722ef6986c20b193579277a3d3db9e20b2d2` | v4 publication identity and v5 subscriber consent. Platform schema fingerprint `6b4accd9ae2aa578909988781661471c12dc13ae6df9d51b505d33a8590276d7`. Independent withdrawal journal v1. These are local fingerprints. |
| Manual producer → reader | Names and a manual activity strip | An internal v1 event carries binding, report, revision, category, scope, approval, order and explicit audience choice. The reader accepts the earlier single-service shape. The writer resolves stable keys to service labels. The new projection adds affected services, alias, binding and an optional subscription link. Old readers cannot be assumed to interpret multi-service snapshots. |
| Reader → subscription origin | No packaged enrollment | Same five visitor languages. A public subscription link appears only with configured, unpaused qualification. No customer host cookies, database access or mail access for the reader. |
| Writer → subscriber gateway | Account and inquiry mail only | Distinct queue, identity, credentials, limits, socket and controls. One billable unit per unique accepted challenge or notice. No provider traffic, invoice or account-mail charge. |
| External consumers | Existing draft v1 and M1 | Unchanged. No sibling edits, new measurement, inferred health, BYOK account requirement or upstream integration. |

The initial offer has no independent catalog version. Pin the unchanged [domain plan](../../src/domain/plans.ts) by SHA-256 `86f000a81340a01b0900bc9f648364bc72f01bf971ef99e971d0dbb2d2804d70` and [site offers](../../website/offers.mjs) by `082addee0c6ab94c7dbf94769febb1b8c88dbbe96797eda0d3f32b5c012d125b`. Launch, Team and Scale present $19, $59 and $199+ monthly estimates, a 15-day trial, 250 / 2,000 / 10,000 verified subscriptions and 1,500 / 10,000 / 60,000 subscriber emails. Invitation-only access and manual reporting remain the published pilot scope. No public promise of automated monitoring, real visitor delivery or paid availability follows from this review.

## Implementation and independent review

Each review round used three independent reviewers. The second round for each step used fresh reviewers. Issues were checked against code and local synthetic observations before correction.

| Scope | Implementation | First review and fixes | Fresh review and fixes |
| --- | --- | --- | --- |
| F01-01 | `2334718` | `767fa41` corrected v3 checkpoint compatibility, authorization changes, DNS gaps, command replay and multi-service resolution. | `9097cef` covered interrupted refresh, original binding, immutable receipts, scoped integrity and bounded history selection. |
| F01-02 through F01-05 | `dee2f3d` | `554a009` corrected journal commit order, stale copies, backlog handling, mixed preferences, provisional recipients, late feedback, proxy fallback and dual quota review. | `7d6d024` protected continuous original consent, long-running reports, retirement cleanup, adjusted reservations, sender continuity, recovery accounting and translated controls. `a6b4395` corrected the guard count for two hosts sharing one Caddy site block. `d15a471` adds translation and retry checks. |

### Local observations

- [Migration and projection](../../tests/release-publication.test.ts) used an empty store and a populated v3 copy. One missing match and one case-fold collision each stopped migration. The clean page mapped two services, kept historical notifications off and preserved its keys across restart. Web → Site retained the key. A new Web acquired another. Identical retries succeeded and changed content under the same ID returned 409. An interrupted file replacement left zero receipts and one pending switch. Reconciliation produced one receipt. A refresh or a translation alone produced no new audience.
- [Enrollment and preferences](../../tests/release-subscriptions.test.ts) exercised replacement, expiry, scanner GET, simultaneous confirmation, a last seat, hidden address limits, 429 network limits, stable envelope spelling, versioned edits and rejoining. A failed journal commit left zero active enrollments. A sender identity change stopped dispatch. Repeating a prior removal left the newer generation intact.
- [Packaged TLS exercise](../../infra/release/check-subscriptions.mjs) used separate owners and platform domains, the same service labels and one synthetic mailbox spelling. Tenant A’s visitor selected Web. Tenant B’s visitor chose the whole page. The first visitor received zero API-only notices. Each received one matching Web plus API update. Repeating B's correction sent one correction. Two verifications plus three notices accounted for five unique accepted units, split 2 and 3. The sink accepted the messages. Inbox delivery was unobserved.
- Separate fixtures checked maintenance-only filtering, missing Turkish copy and recovery after a translation-only edit, withdrawal while leased, an earlier uncertain opening, reapproval after a permission gap and a resolution after 32 days. Only continuous matching consent received the inherited resolution. The two-hour cutoff and UTC rollover used injected clocks. A refusal freed the last Launch unit. An uncertain handoff retained the unit. Delayed and duplicate receipts charged once. Late complaint suppression survived removal of the original intent.
- [Recovery checks](../../infra/release/check-recovery.sh) rejected missing sender control, invalid protected data and unexplained missing reservations. A documented adjustment survived validation. An interrupted preparation retried successfully. Both restored enrollments lost destination and authority. The restored sender remained on hold. A separate test simulated a newer independent handoff than the checkpoint and blocked further dispatch. Independent custody after loss of the entire host remains unverified.
- [Browser checks](../../scripts/check-release.ts) exercised keyboard entry, 320 and 1280 pixel visitor layouts, five languages, enlarged German text, no-script enrollment and confirmation, preferences and deliberate removal. Staff and management workflows used synthetic identities. No personal addresses, proofs, credentials or message payloads are included here.

### Local checks and performance

| Method | Observation |
| --- | --- |
| `npm run check`, `npm run coverage` | Type checking and lint passed. 294 tests including 20 subscriber-specific tests. Local LCOV for loaded, mapped TypeScript modules only covered 26,485 of 28,271 lines in 111 files. |
| `npm run check:release` | 54 automated accessibility scans passed with local Chromium. |
| `npm run check:ui` | EN/TR journeys passed across three plans at 320 and 1280 pixels. |
| `node website/build.mjs` and `node --test website/check.mjs` | 13 site tests passed. |
| `npm run build:production` and `bash infra/release/verify.sh` | Clean archive, isolated Linux processes, local Caddy TLS, customer routes, writer outage, recovery and activation rollback passed. The activation fixture simulates systemd and external readback. |
| Informal observation on Node 22.23.1 and in-memory SQLite, no retained benchmark script or independent reproduction | 100,000 single-service notices, 20 warm calls to `messages`, about 0.15 ms per call. With 10,000 synthetic enrollments, 101 fanout turns including the final empty batch took about 2.7 ms p95 per turn. For 25 successive claims p95 was about 0.69 ms. Selecting the next eligible job by indexed tenant turn reduced mean claim time from about 4.4 to 0.5 ms in this fixture. |

The public reader uses the current service state and the latest 30 notices. Fanout reads up to 100 enrollments with an indexed consent lookup and one insert per eligible member. Follow-ups also look up prior matching permission per candidate. Delivery uses a single leased intent per turn. The local timings exclude disk, transport, representative concurrent tenants and network latency. Hosted [performance budgets](../architecture/operations.md#production-performance-budgets) and paid capacity remain unverified.

## Incident rehearsal

**Private synthetic exercise · Messaging lead and page publisher · 21 December UTC.** A manual Web/API update was projected and acknowledged by the sink. The writer then stopped. The initial fallback returned 502. After correcting proxy failover, the same scenario accepted the withdrawal into the independent journal while the reader returned 200. A separate backlog of 101 removals drained in bounded batches. Journal unavailability returned 503 without a false success. A withdrawal before a refused notice's retry prevented another attempt and left only the accepted verification unit.

Private draft for affected followers, never published or sent. “Email updates may be delayed. Check the status page for the latest report. You can still unsubscribe. We will update this page in 30 minutes.” Use the availability statement only after checking withdrawal. Require the communications owner to approve the audience and localized copy before any live use. The independent bulletin, external observers and actual incident response remain outside this rehearsal.

## Parallel discovery

| Owner and phase | Local input and next decision | Supplier lead time |
| --- | --- | --- |
| Identity, F04-01 | Preserve separate customer and workforce realms. Compare issuer, recovery, session revocation and staff device continuity against the [local baseline](production-evidence.md). | Unverified pending issuer selection and approved access. |
| Finance, F05-01 and F05-03 | Carry the two offer fingerprints and recipient-free usage totals into seller, market, tax and processor review. Resolve estimate versus approved catalog and platform versus organization scope. | Unverified pending seller and processor decisions. |
| Platform and release owner, F06-01–05 | Use [comparison inputs](../runbooks/production-comparison.md), isolated backup validation and the journal gap drill. Obtain comparable hosted workloads, an approved region and independently recoverable journal custody. | Unverified pending provider, budget and recovery target. |

No supplier was contacted or provisioned. Re-estimate after comparison and owner UAT. Separate engineering effort, supplier waits, field trials and both observation periods.

## Disposition and skipped checks

**PR review completed on 22 December. Hold hosting changes and customer dispatch.** The release owner retains activation authority. Use compatible readers and recovery tooling before writer migration. On a wrong audience, missing witness, unaccounted handoff, inconsistent projection or duplicate acceptance, pause the affected sender and new enrollment. Preserve independent removal, deletion and safe reads. Use a compatible corrective writer after new writes. Retain the prior installation and matching recovery artifacts.

Local evidence contributes to A1.3, A2.3, A3.1, A4.3, J10, J14, R08 and R11. All 19 [acceptance decisions](../roadmap/current.md#acceptance-register) remain outstanding. R14 feed, R15 restricted audience and R16 comparative charts retain their [separate decisions](verification.md#expanded-scope).

- **P1-UAT** remains blocked. The [final PR and Master results](pr-3-remediation.md#merge-and-verification) supersede the earlier CI gap. Resolve Master analysis capacity, verify remote LCOV ingestion and reconcile the [historical 258 findings](journey-evidence.md) against the current report. The [S4 result](master-release.md#s4--full-sonarcloud-review-on-pr-2) belongs to a different revision. Product still needs the owner walkthrough on the approved build.
- **P4-INCIDENT and P6-PRIVACY** require scheduled maintenance evidence, separate sender and privacy approval, provider events, domain custody, verified recipients and independent off-host recovery. No live delivery, real data, public probe, supplier account, DNS edit, payment, deployment or opening occurred. No hosted slow-network, assistive technology user study or field observation was performed.
