# HodeConnect REST v2 · Qualification and opening decision

**27 December 2026 UTC · UptimeFinch development · F06-02**

[Delivery form](../integrations/hodeconnect.md) · [Version and compatibility decision](../decisions/23-hodeconnect.md) · [Owner direction](../reviews/owner.md#hodeconnect-integration) · [Open acceptance work](../roadmap/current.md#acceptance-register)

**Hold hosted opening.** The local integration and synthetic exercise passed. The shared CX33 stays in maintenance. Preserve the installed pilot and subscriber delivery hold. See [PR 9 review and verification](pr-9-remediation.md) for the subsequent findings, including the failed SonarCloud gate at `d180c58` and passing reassessment at `6f03b2c`. Earlier Master results apply only to their own revision.

The following observations belong to the earlier producer. See the [M4f qualification](hodeconnect-m4f.md) for the successor contract and its remaining gates.

## Revisions and independent review

- Baseline UptimeFinch `596a2a4`. HodeConnect `7937775cd39571388b7abdc15ee44fdae268b1ed`, `docs/integrations/README.md`, 14 linked guides and `contracts/v2.openapi.json` 2.0.0. The paired check extracts this revision into a temporary directory and builds offline with local PostgreSQL 18 and a synthetic sink. No private routing, user data or external provider required.
- Implementation `ae1f18f` added the [client](../../src/release/hodeconnect/client.ts), [durable intent](../../src/release/hodeconnect/intent.ts), [worker](../../src/release/hodeconnect/worker.ts), [events](../../src/release/hodeconnect/feed.ts), [business checks](../../src/release/hodeconnect/operations.ts), [content](../../src/release/hodeconnect/templates.json), portal commands and diagnostics. The previous request format and publication inputs were removed. Legacy rows remain readable for migration and isolated validation.
- Three independent reviews covered the contract, queue and recovery, and product permissions. Fix `d2c7f81` separated submission and control budgets and corrected late receipts, individual retired-job review, credentials, invitations and alert eligibility.
- Three fresh reviews reproduced further cases. Fix `5865133` addressed cancellation after event denial, key lookup after cursor loss, definitive rejections during restore, earlier-generation complaints, account and staff changes, duplicate forms, signed-out navigation and cancellation response bounds. Test-only changes `49ecb69` and `db7e233` added team, support, term correction and independent mutual TLS client tests.
- A separate reviewer created the [paired exercise](../../scripts/check-hodeconnect.mjs). It ran again after fixes. Independent handoff review corrected the account alert threshold and clarified outstanding periodic cost reconciliation.

## Acceptance evidence

| Stage | Status and owner on 27 December |
| --- | --- |
| Adapter and retry | Messaging passed four development scopes with four single-right identities each. Policy 1 matched. Quota off at revision 0 |
| Identity, content, expiry, cancellation and interruption | Identity and Messaging exercised wrong environment, trust root, grant, scope, profile, copy, deadline and policy |
| Event replay, competing readers, 410 and generation | Messaging passed [worker tests](../../tests/release-hodeconnect.test.ts) for stale consumers, atomic cursors and restoration |
| DNS, mutual TLS, discovery and panel from the product network | Infrastructure and HodeConnect still need the private peer, trust bundle, route, DNS, grants and panel receipts. Only local mutual TLS was exercised |
| Rotation, revocation, pause and reversal | Identity and Release passed local denial, restart, pause, migration and archive reversal. Hosted rotation remains open |
| Provider, consent, feedback and recovery | Platform and Privacy still need subscriber one-click headers, provider acceptance ID and UTC timestamp, independent feedback and recovery |
| Missing telemetry and independent escalation | Operations checked local rules and application signals. Prove live routing, acknowledgement and recovery independently |
| First controlled audience | Closed pending owner selection of audience, approved cost, observation window, start, rollback owner and secondary channel |

## Original local results

These results predate the PR 9 remediation. Node 22.23.1, 27 December 2026 UTC. The sign-in case exercised the complete product path. Thirty other cases exercised client, service and recipient output. Portal tests exercised business decisions independently.

| Check | Original observation |
| --- | --- |
| `npm run check:hodeconnect -- ../HodeConnect` | 31 synthetic deliveries and negative contract checks passed. Requires cached PostgreSQL 18, local Docker, OpenSSL, pnpm and a populated offline store |
| Temporary HodeConnect copy with `pnpm test:integration` | 7/7 passed. The first attempt used an incompatible system Python. Dependency links were repaired offline from the lockfile and the exercise completed with Python 3.15 on a separate copy. The sibling checkout stayed clean |
| `npm run mail:templates`, Chromium and axe | 26 transactional previews and 25 subscriber samples. No automated violations or horizontal overflow at 320 and 1024 pixels. Real mail clients remain unverified |
| `npm run check` | Typecheck, lint and 862/862 tests passed in 24.5 seconds of test time |
| `npm run coverage` | 862/862 passed. Mapped application lines 63,824 of 66,783 (95.57%). HodeConnect lines 96.13%. Paired command ran separately |
| `npm run check:ui`, `npm run check:customer`, `npm run check:release` | Passed both languages, three plans, narrow and wide layouts, 18 static pages, 100% and 200% text and 173 accessibility scans. Covered contact, email, second factor, inbox and sign-out |
| `npm run test:month` | 43,200 minutes including missing, overlapping, coverage and late data checks |
| `promtool test rules alerts.test.yml` | Local Prometheus 3.0.1 rule tests passed |
| `npm run build:production` and `bash infra/release/verify.sh production` | `5865133` passed isolated installation, interruption, quarantine, version mismatch and rollback |
| `npm run build:shared` and `bash infra/release/verify.sh shared` | `5865133` passed empty installation, maintenance and checkpoint checks |

The example configuration passed application validation. All 13 transactional rows had two languages. The 18 platform fingerprints for v6–v23 matched the ordered migrations of that revision.

Platform and Infrastructure must supply separate environment and grant records before any [private qualification and reversal](../integrations/hodeconnect.md#qualification-and-reversal).
