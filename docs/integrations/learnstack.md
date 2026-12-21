# LearnStack · a classroom a learner cannot join

**For education product and service owners · Proposed second integration.** Can a learner distinguish a live-room problem from lost enrollment? Give joining its own observation, keep learning resources separate and report a safe location cohort only. Start with [shared v1](../reference/contracts.md). No other integration is a prerequisite for understanding this example.

## Evidence and boundaries

Read-only LearnStack revision `730ee8a8e0d7` on 2026-12-19. The following are source facts about its design and stated readiness, not independent deployment verification.

| LearnStack source under `docs/architecture/` | Consequence for a proposed integration |
| --- | --- |
| `01-platform-vision.md`, `05-mvp-scope.md` and the roadmap's proposed Phase 09a | A learner can plan to book and attend a one-to-one lesson. Institution-branded sites coexist with the proposed marketplace. A working foundation does not prove a live classroom deployment. |
| `03-module-boundaries.md`, `07-in-app-live-classroom.md` and `16-media-pipeline.md` | The product controls entry and attendance. A classroom provider handles real-time media, with LiveKit OSS the design default. Uploaded lesson media and optional recordings have a separate storage path. Keep authorization, join, live media and playback distinct. |
| `09-tenant-isolation.md` and `28-platform-tenant-organization.md` | A tenant may contain organizations. Resolve private scope inside LearnStack before aggregation. Export no institution, class, participant or organization identifiers. |
| `12-localization.md`, `22-custom-domains.md` redirect to `27-custom-domain-tls.md` and `24-learnstack-hub.md` | Support language tags and branded experiences. Hub owns tenant domain administration. Status uses its own binding and does not call Hub to resolve audiences or content. |
| `25-deployment-models.md` | Development and SaaS have foundation wiring. Dedicated and connected or disconnected self-hosted variants are future boundaries. No assumption of online access or regional footprint. |

## Page configuration

Illustrative shared deployment with approved coarse regions A and B. No production hostname. One page in English and Turkish titled “LearnStack service status”. Order lesson impact and next update, joining by region, learning access, maintenance, history and email preferences. A learner can choose just joining in A. Do not infer location from an enrollment record.

| Group → components | Proposed evidence | Disclosure |
| --- | --- | --- |
| Access → Sign-in entry, Enrollment access | Two outside entry checks and separate aggregate of authorized enrollment reads | Distinguish reachability and actual access. Exclude ordinary access refusals. |
| Learning → Lesson content, Media playback | Public synthetic sample page and fixture asset, authorized playback completion aggregate | No private lesson, signed link or recording used as a probe. |
| Classroom → Join A, Join B, Live media | Region-specific admission-to-connected outcomes and separate connectivity reports | A token issued is insufficient. A successful join does not prove uninterrupted audio. |
| Follow-up → Recording processing | Manual impact report when feature enabled | Recording backlog cannot mark all live lessons down. |

The five added outside monitor targets in the cost example can be a login marker, safe enrollment-service readiness, sample page, sample asset and classroom signaling readiness. Readiness remains an entry indicator. The traffic series, not those markers, determine the outcome rows. Only activate available capabilities.

## Proposed producer agreement

Build a LearnStack-owned background exporter from permitted aggregate events. For each admitted join, count one completed connection only on confirmed room entry within a proposed 30 seconds. Use first terminal outcome, classify explicit early exit as cancel, known platform error as service, provider refusal as throttle when proven and missed deadline as timeout. Loss of collection is incomplete. Bind `join-a` and `join-b` to separate series and active map revisions. A reconnect is a new join only after a new authorized join operation. Do not transfer room credentials, device data or attendance. Store detailed traces only under LearnStack policy.

A proposed privacy gate requires at least five contributing institutions per published location bucket and no institution contributing over half, checked inside LearnStack before export. Withhold small groups entirely and expose a coverage gap. Review with privacy staff, since even these thresholds cannot guarantee anonymity. A single school issue stays with verified private support. If needed a publisher can report “Some classrooms are affected” without naming a location. No school-specific subscriptions or external links derived from tenant domains.

## Isolated timeline

All times UTC. Start healthy. Both cohorts meet the privacy gate. Each minute has 40 eligible joins per region. Enrollment and lesson content each return 30 successes per minute throughout.

| Slot or action | Calculation and visible experience |
| --- | --- |
| 09:00 and 09:01 | A records 36 service failures and four completions each minute. B records 40 completions. Two 90% failure slots make Join A down by 09:03. The page is degraded. |
| 09:03 | A responder checks access grants and media independently. The education publisher approves “Joining live lessons in Region A is disrupted. Enrollment and lesson content remain available. Next update by 09:30 UTC.” Only matching classroom or page subscribers receive it. |
| 09:02–09:04 slots finalized by 09:06 | Each cohort completes 40 of 40. M1 clears the display on the third clean minute. Two lost A minutes remain in history. At 09:07 the responder verifies independent entry and the publisher resolves. |
| Privacy or export failure instead | Withdraw the affected bucket. Show “Classroom status unknown” with last qualified time, retain the notice and keep classroom traffic independent. |

## What changes for product two

1. An education operator submits an [onboarding manifest](../reference/onboarding-manifest.md) for the environment, bilingual keys, page and approved hosts. The [local example](../../fixtures/onboarding/learnstack.json) registers these settings for rehearsal. Assign separate classroom responder and education publisher grants through [onboarding](onboarding.md).
2. The LearnStack team owns the **new** internal join outcome and privacy suppression agreement, optional safe fixture endpoints and exporter. No Hub contract, shared evaluator branch or new v1 field is required. M1 already accepts per-series outcomes and missing buckets.
3. Replay both cohorts, a small cohort, simultaneous identical aliases in another product, a revoked exporter and disconnected deployment. Verify zero cross-product notices. Rehearse retirement. Hold external publication until classroom capability, owner approval and evidence exist.
4. A future private school page would require authenticated audiences, contractual ownership and a new privacy design. Treat it as new product scope. Do not add an institution identifier to v1.

## Local handoff · 2026-12-19

Rechecked LearnStack `730ee8a8e0d7` read-only, including the Phase 08c admission and provider callback design, Phase 09a scope, module boundaries, media, tenant ownership and EN/TR localization. The classroom, provider rollout, consent for education reporting and deployment cohort still need accountable LearnStack owners and evidence.

`npm run rehearse:education` exercises the local adapter and retirement proof. `npm run seed -- education` prepares a fresh disposable two-product runtime with the same public page alias on separate hosts, EN/TR copy and separate staff and bulletin custody. The education exporter records each admitted join operation before it can accept a terminal outcome. Token issuance contributes nothing. A confirmed connection within 30 seconds completes the join. During complete collection, an admitted join with no terminal outcome by its deadline contributes a timeout. Recording stays manual and never votes for join or playback. The two fixture runners check only the sign-in entry.

The source gate withholds the full affected series-minute when collection is incomplete, fewer than five institutions supply eligible outcomes or one contributes more than half. It applies to all education traffic in this fixture. Missing buckets remain unknown. No institution or operation identifier enters the v1 envelope, receipt identity or UptimeFinch store. The proposed guard still needs privacy review before processing actual classroom data. LearnStack owns any future mapping from authenticated callbacks and playback events to these internal outcomes.

Use the [first-period review](../roadmap/phase06-continuity-and-production-acceptance.md#ordered-release-decisions) and [scope-specific retirement procedure](onboarding.md#local-retirement-rehearsal) before widening the audience. The evaluator and public v1 required no product-specific change.
