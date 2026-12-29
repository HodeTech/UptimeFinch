# HodeConnect M4f · UptimeFinch delivery and acceptance record

**27 December 2026 UTC · [F06-02](../roadmap/current.md#engineering-tasks) · Local synthetic qualification only.** [Owner direction](../reviews/owner.md#hodeconnect-integration) · [ADR-24](../decisions/24-hodeconnect-m4f.md) · [Delivery form and triggers](../integrations/hodeconnect.md) · [Earlier evidence](hodeconnect.md)

## UptimeFinch merge check

**27 December 2026 UTC.** [Master `9b3ad52`](pr-9-remediation.md#merge-and-verification) passed `npm run check:hodeconnect -- ../HodeConnect` in clean sibling copies. The producer was `5380b20` with Git tree `4e6b76311e6babcd0f3c9439ff00136411653380`. The OpenAPI digest below matched before running the test. Workforce sign-in, all 30 samples and five additional groups passed. This result applies only to that pair. A different producer revision requires a new source, digest and pairing check.

## Reviewed product contract

**27 December 2026 UTC · HodeConnect PR 7.** Local tests paired UptimeFinch `37686ff6c327a0f314e3e63f7daaceb70d8c0c11` against HodeConnect `5380b20ad756aad5bf9e99445b99a0d989e9ae8f`. The SHA-256 of the committed `contracts/v2.openapi.json` bytes is `910e986c465db221a78cb42680043b0cac8d5ab6aaabe4d472336a6b06013488`. Both match the requested candidate. The sibling was at `99c036ac54e08cb0ff3130dd7778b33ae7422323` with the same product digest and unchanged messaging code. Its staff and test changes were outside this qualification. The [harness](../../scripts/check-hodeconnect.mjs) checks the exact commit and the product file in its selected archive. A full archive digest cannot identify that subset.

| Comparison with the original M4f pair | Result |
| --- | --- |
| [Sender discovery](../../src/release/hodeconnect/catalog.ts) and [content](../../src/release/hodeconnect/content.ts) | Preserve exact profile, address, class and locale. Reject invalid sender syntax, case-duplicate identities on one profile, unsafe single-line headers and out-of-range validity. The recipient and sender grammars differ |
| [Client](../../src/release/hodeconnect/client.ts) | Reject extra fields on closed objects including validation and cancellation results. Retain the original key, bytes and absolute expiry on uncertain acceptance. The product uses one recipient and no template catalog cursor |
| [Content](../../tests/release-hodeconnect-content.test.ts) and [wire](../../tests/release-hodeconnect-wire.test.ts) tests | Before the fixes, four expanded checks failed as expected. The corrected targeted suite passed 94/94 with `node --disable-warning=ExperimentalWarning --import tsx --test tests/release-hodeconnect*.test.ts` (exit 0). UptimeFinch schema, template copy and configured senders are unchanged |
| [Paired check](../../scripts/check-hodeconnect.mjs) | Verified recipient-only percent syntax, numeric final domain label rejection, invalid locale, line separator, missing expiry and duplicate recipient refusal. With copies disabled the grant check returns 403 first. The producer suite also verifies 422 for duplicate international and ASCII domain forms with copies enabled |

**Observed commands.** macOS, Node 22.23.1, npm 10.9.8, pnpm 12.18.0, offline installs, separate clean sibling copies, disposable PostgreSQL 18 migrations 001–013 with restricted roles, loopback mTLS and synthetic sink only. Each row reports its own exit code.

| Run | Exit | Evidence |
| --- | --- | --- |
| `npm run check:hodeconnect -- ../HodeConnect` with UptimeFinch `c83d352` and producer `5380b20` | 1 expected | Old commit pin refused the new checkout before build |
| Same command in a disposable copy with only the commit pin updated | 1 expected | Old OpenAPI digest stopped the offline build before database setup |
| Same command with `37686ff` and `5380b20` | 0 | Turkish workforce sign-in and 30/30 TR/EN samples (6 accounts, 6 alerts, 2 billing, 16 operations). Five extra sink handoffs, 36 total. Same-address grant restrictions, scope isolation, lost responses, replay, dispatch cancellation, conflicting evidence, warn/enforce/off, day-eight and day-33 retention passed. One-click GET was inert and two anonymous form POSTs produced one withdrawal |
| `npm run check` with `37686ff` | 0 | TypeScript, Oxlint and 934/934 tests, zero skips. Includes 410 reconciliation and lower revisions after restore with independently deduplicated delivery effects |
| `pnpm verify` in an isolated `5380b20` archive | 0 | Producer checks 295/295 and 10/10, zero skips |
| `npm run check:hodeconnect -- ../HodeConnect` with `c83d352` and `3d31831` in separate clean copies | 0 | The original pair still passes login, 30/30 and the M4f cases. This checks local rollback compatibility only |

**Disposition.** Use the reviewed pair for local work. On any merge SHA change, compare source changes and verify the committed product digest independently before updating both pins and repeating the paired check. On mismatch stop the upgrade. For a local reversal use the original pair together. Preserve existing job ownership and reconcile uncertain work under its original scope before resuming. See the [reversal procedure](../integrations/hodeconnect.md#qualification-and-reversal) and [remaining hosted gates](#hosted-acceptance-remains-closed). Production approval remains with Cemil ILIK.

## Original M4f qualification

HodeTech/UptimeFinch `development` starts at `4db8880207c6a0fda5395f62e5f047ebc296fcf8`. The previous HodeConnect pin was `7937775cd39571388b7abdc15ee44fdae268b1ed`. Use the HodeConnect archive at `3d318314961e6823193362546b8082c391443c13` for the original results below, including `docs/integrations/README.md`, the linked guides and acceptance form, ADR 0020, M4f step 6, `contracts/v2.openapi.json` and the integration, contract and messaging tests. OpenAPI SHA-256 `12be93e7d30f95e460d43f186c764a755900e35f1edeb3140cd13913e61318eb`. If the merge SHA changes, compare both source and contract and repeat the exercise. Ordinary CI has no required sibling dependency.

## Delivery matrix

All scopes have the prefix `hodetech/uptimefinch/`. Local applications end in `/development`. **W** is `messages.write`, **E** is `events.read`, **R** is `messages.read` for lookup, status and delivery, and **C** is `messages.cancel`. Each uses a separate single-right bearer with the expected scope. The lab binds a workload certificate per application and uses that binding for each grant. Each direct kind below supports optional classification with decimal string version `"2"`. Managed template publication, translation and fallback are inapplicable. See the [per-kind data, identity, authority and deadline rules](../integrations/hodeconnect.md#workflows-and-content) and [preview generator](../../scripts/hodeconnect-templates.mjs).

| Application / environment | Profile, class and exact sender | Grants and event owner | Direct type and version | Withdrawal and rollback | Required administrator inputs |
| --- | --- | --- | --- | --- | --- |
| accounts / development | accounts · identity · `accounts@uptimefinch.example.org` | W E R C · accounts | sign-in-code, verify-account, recover-access · 2 | Superseded or expired challenge, revoked authority. Drain accounts and reconcile on the same route | Identity sender, code policy, four grants, approved pairs |
| alerts / development | alerts · notification · `alerts@uptimefinch.example.org` | W E R C · alerts | monitor-change · 2 | Recheck measurement, grant and preference. Drain alerts | Notification sender, staff authority, four grants, pair |
| billing / development | billing · transactional · `billing@uptimefinch.example.org` | W E R C · billing | renewal-reminder · 2 | Changed term, milestone or owner. Drain billing | Transactional sender, four grants, pair, quota |
| operations / development | operations · transactional · `operations@uptimefinch.example.org` | W E R C · operations | owner-invite, application-received, application-decision, workspace-ready, team-invite, support-reply, term-correction, staff-inquiry · 2 | Recheck object, revision and recipient. Drain operations | Transactional sender, four grants, pairs and volume |
| combined / development · isolated exercise | billing and operations · transactional · same synthetic billing address | Multi-profile W for catalog coverage, operations-only W, E R C via billing · billing | Same catalog, support-reply · 2 advertised | Drain one member, preserve shared reader and stops. Hold both for scope review | Explicit common owner, policy, visibility, retention and quota |
| neighbor / development · isolated exercise | alerts · notification · synthetic alerts address | W E R C · alerts | monitor-change · 2 and single-recipient synthetic unsubscribe, no subscriber billing | Durable anonymous withdrawal. No subscriber cutover | Approved HTTPS origin. Real provider receipt ID, feedback and signed headers still pending |
| Separate applications / staging | Four matching profiles and classes · exact bindings pending | W E R C per scope · respective profile | As above, actual pairs pending | Hold, reconcile original jobs, isolate rehearsal | Infrastructure and Identity to record private peer, DNS, trust, policy, panel proof and rotation |
| Separate applications / production | Four matching profiles and classes · exact bindings pending | W E R C per scope · respective profile | As above, publication approval pending | Keep existing settings. Named rollback owner and separate decision for new work required | Platform and Finance to approve bindings, sender, quota, cost and first cohort. Operations to name duty channel and deputy |

**Existing applications.** Keep all four separate. Identity, staff alerts, financial notices and customer support have different audiences and independent stop requirements. The installed pilot and shared maintenance settings stay unchanged.

**Consolidation.** The lab demonstrates a billing and operations application with a single event owner. Sharing in a hosted environment requires an approved common access, visibility, incident response, retention, suppression and quota boundary. Hold the original application, inventory every key and receipt, reconcile and drain under separate cancellation approval. Preserve original readers and credentials through disposition. Never copy pending jobs, cursors, keys or cancellation barriers to a new application. A distinct application can accept the same key independently. Reversal follows the [signed procedure](../integrations/hodeconnect.md#qualification-and-reversal) under the original scope.

## Local evidence

Node 22.23.1 on macOS, offline pnpm 12.18.0, disposable PostgreSQL 18 via a local Docker socket, temporary certificates and a loopback sink. The baseline had 62 passing targeted tests. Updating only the producer pin and digest reproduced the accounts failure. Applying 001–013 in order and separating the migrator from the runtime restored Turkish login and all 30 cases. The [paired harness](../../scripts/check-hodeconnect.mjs) verifies the ordered file set, API privileges including cancellation and delivery reads and stream updates, plus the contract digest. Producer SQL stays in PostgreSQL. UptimeFinch retains its own SQLite schema with [migration 25](../../src/release/hodeconnect/schema.ts). The original direct content and separate rights remain compatible. Classification is opt-in for newly sealed jobs. Delivery reads add bounded, indexed work but no new paid sends.

- The original set covers accounts 6, alerts 6, billing 2 and operations 16. The separate Turkish workforce sign-in checks the sealed outbox, sink, feed and second factor.
- [Additional paired cases](../../scripts/m4f-pair.mjs) account for five synthetic handoffs. One operations reply and one alert exercise scope isolation, two classified operations replies exercise quota and one Turkish subscriber notification exercises withdrawal. Lost acceptance with lookup and identical retry gives exactly one handoff. Lost cancellation gives zero. Independent applications can use the same key and pause separately. The quota exercise checks two admissions and two deliveries across warn, enforce and positive-revision off. Policy revision 1 remains independent of quota. The product login worker uses local ceilings of 600 per minute and 50 per recipient per hour. Additional paired cases invoke the REST client directly. Product scheduler tests check pacing and role isolation separately.
- A dispatch race, contradictory feedback, unchanged revision with late evidence, expiry, day-eight event loss and day-33 receipt removal are checked separately. A 404 never authorizes a new key. Product tests cover atomic pages, stale readers, duplicate and conflicting events, lower restored revisions, replay, isolated profile drain and independent controls.
- [Subscriber exercise](../../scripts/m4f-subscriber.mjs) uses individual visibility and a permitted URL, missing permission and forbidden URL controls, two generated MIME headers, inert GET and duplicate anonymous POST. Only a synthetic sink receives mail. The independent subscriber ledger still requires a genuine provider ID and acceptance time.

## Verified revisions and independent review

UptimeFinch `539c07c4baa264aafbe2bb59d97f9dcc690ee6a2` introduced the integration and fixtures. Three independent reviewers per round examined the code and tests. Each round used new reviewers. The final paired and package runs used `28e7d22b4b6111da5dfac73422a92312b215d10e`. This evidence update changes documentation only.

| Round | Fix commit | Verified corrections |
| --- | --- | --- |
| 1 | `bbb35415ca39e6eb2c43106fbbb66f0f1c6f9869` | Recheck permission after validation, refuse unauthorized replays, recover stalled lookup and cancellation, preserve rate limits, profile counters and legacy replay history, detect cursor cycles and index pending work |
| 2 | `28e7d22b4b6111da5dfac73422a92312b215d10e` | Require fresh reader authority after restart, honor expired grants and long waits, check earlier uncertain jobs before submission, isolate restoration from stale cancellation evidence, reject conflicting revisions before side effects and retain the sealed classification after erasure. Clarify staff inbox states in TR and EN |

## Verification log

This log is the original M4f run. The later [reviewed product contract](#reviewed-product-contract) and [Master pairing](#uptimefinch-merge-check) have their own revisions and counts.

Run from the UptimeFinch root with npm 10.9.8 unless otherwise specified. Each command in a row has the indicated exit code. Counts from overlapping test selections are separate observations. Paired sink counts are per clean run.

| Command or check | Exit | Observation |
| --- | --- | --- |
| `git -C ../HodeConnect rev-parse HEAD`, `shasum -a 256 ../HodeConnect/contracts/v2.openapi.json`, `git -C ../HodeConnect status --porcelain` | 0 | Exact candidate and digest above, clean sibling |
| `node --disable-warning=ExperimentalWarning --import tsx --test tests/release-hodeconnect*.test.ts` | 0 | Baseline 62/62. Final 93/93 with zero skips |
| `npm run check:hodeconnect -- ../HodeConnect` | 0 | After schema and role repair, Turkish sign-in plus 30/30. Final 36 sink handoffs including sign-in, the same 30 and five further handoffs. Lost acceptance produced one copy and lost cancellation produced none |
| `npm run check` | 0 | TypeScript, Oxlint and 933/933 application tests with zero skips |
| `npm run coverage` | 0 | 933/933. Mapped 65,087 of 68,014 lines across 289 files (95.70%) |
| `npm run mail:templates`, `shasum -a 256 -c artifacts/review9/preview35.sha`, offline Chromium inspection | 0 | Direct JSON, subscriber samples and HTML match the local prior checksums. Verified all 13 classification mappings. All 51 previews fit 320 and 1024 px with details open and no axe violations |
| `npm run check:customer`, `npm run check:ui`, `node website/build.mjs`, `node --test website/check.mjs`, `npm run check:release` | 0 | Customer and staff journeys 2/2. Launch, Team and Scale in English and Turkish at 320 and 1280 px. Website 19/19. Release pages 18/18, 175 accessibility scans, contact, sign-in and inbox journeys |
| `npm run check:shared`, `npm run build:production`, `bash infra/release/verify.sh production` | 0 | Local package verification in isolated containers. First boot, missing state refusal, incompatible rollback, restore and paused retry exercised. No remote activation |
| `shellcheck infra/release/*.sh`, `actionlint`, `git diff --check`, `promtool check rules` on `infra/release/alerts.yml` | 0 | Workflow and shell checks, patch whitespace and 20 alert rules. Local Prometheus v3.0.1 image with networking disabled |
| `npm run test:month`, `npm run bench:continuity`, `npm run bench:archive` | 0 | Monthly metrics, continuity and 10,000-incident archive exercises |
| `npm run qualify:local`, `npm run compare:local`, `npm run build:monitor`, `npm run build:capacity`, `npm run build:emergency` | 0 | Local qualification and builds only. No shared-host measurement |
| `npm run rehearse:education`, `npm run onboarding:check -- --rehearse fixtures/onboarding/{relavium,learnstack}.json` | 0 | Four education checks and two synthetic onboarding fixtures |
| `node --disable-warning=ExperimentalWarning --import tsx --test tests/release-contract-docs.test.ts`, local Markdown link check | 0 | 2/2 contract documentation checks. Verified 1,139 local references including 512 anchors in or to changed files |
| In an isolated archive of the pinned producer, `pnpm install --offline --frozen-lockfile --ignore-scripts`, `pnpm verify` | 0 | Producer contract, docs, build, integration and script checks. 286/286 and 10/10, zero skips. Used the producer's existing Python environment read-only with bytecode writes disabled |

**Earlier nonzero results.** The pin-only paired run exited 1 at accounts with schema 012. The first expanded focused suite exited 1 (62/64) on reused fixture identities and a stale metrics expectation. The corrected suite passed 64/64. Intermediate type checks exited 2 for an unused import and an unfinished checkpoint fixture type. The first full check exited 1 (911/912) until the append-only SQLite v25 fingerprint was recorded and verified (912/912). A restricted-writer paired assertion exited 1 because a changed body yielded a conflict. Replay of the exact body now tests grant refusal independently. The first two producer verification attempts exited 1 on missing Python schema tooling and a temporary PostgreSQL startup timeout respectively. All were rerun successfully.

**Changed files.** The 54 paths below cover the client diff from `4db8880` through both reviews and include this record. Paths in each row are relative to the indicated directory.

| Directory | Files |
| --- | --- |
| `.` | `CONTRIBUTING.md` |
| `docs` | `README.md` |
| `docs/architecture` | `data.md` |
| `docs/decisions` | `23-hodeconnect.md`, `24-hodeconnect-m4f.md`, `README.md` |
| `docs/evidence` | `hodeconnect-m4f.md`, `hodeconnect.md` |
| `docs/integrations` | `hodeconnect.md` |
| `docs/reference` | `delivery.md` |
| `docs/reviews` | `owner.md` |
| `docs/roadmap` | `current.md`, `phase01-subscriptions-and-notifications.md`, `phase06-continuity-and-production-acceptance.md` |
| `docs/runbooks` | `cx33-production.md`, `delivery.md` |
| `infra/release` | `alerts.yml`, `check-recovery.sh`, `recover.py`, `snapshot.py` |
| `scripts` | `check-hodeconnect.mjs`, `check-production.mjs`, `check-shared.mjs`, `hodeconnect-templates.mjs`, `m4f-pair.mjs`, `m4f-subscriber.mjs`, `reconcile-hodeconnect.mjs` |
| `src/release` | `access.ts`, `contact.ts`, `core.ts`, `diagnostics.ts`, `telemetry.ts`, `validate.ts`, `writer.ts` |
| `src/release/hodeconnect` | `catalog.ts`, `client.ts`, `content.ts`, `feed.ts`, `intent.ts`, `monitor.ts`, `proof.ts`, `schema.ts`, `worker.ts` |
| `src/release/subscribers` | `consent.ts`, `journal.ts`, `ledger.ts`, `routes.ts`, `worker.ts` |
| `tests` | `release-contact.test.ts`, `release-contract-docs.test.ts`, `release-hodeconnect-checkpoint.test.ts`, `release-hodeconnect-wire.test.ts`, `release-hodeconnect.test.ts`, `release-subscriptions.test.ts` |

## Hosted acceptance remains closed

Infrastructure must qualify private DNS, route, peer, trust bundle, panel receipts per current identity, renewal and revocation. Platform must qualify provider binding, API and worker generation changes, timeout alarms, feedback, recovery, independent provider receipts and DKIM coverage of both headers. Identity and Privacy must approve content, consent and sender controls. Operations must exercise missing telemetry, external escalation and channel recovery. Finance must approve actual volumes, rates, quota and cost limits. Cemil ILIK must authorize a cohort, start, observation window and rollback lead separately. Linux host service and credential checks, hosted CI and SonarCloud were outside the local exercise. No hosted credentials, provider traffic, production probe, deployment, paid service or subscriber accounting was used.
