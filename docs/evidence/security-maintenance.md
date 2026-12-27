# Local security maintenance · 27 December 2026 UTC

[Phase 06](../roadmap/current.md#engineering-tasks) · [Recovery rehearsal](../runbooks/cx33-production.md#recovery-sequence) · [Application checkout](../reference/contracts.md#application-checkout-v1) · [Reader limits](../reference/public-updates.md#reader-capacity)

## Scope and decisions

The starting point was the development worktree based on `8a450a2`, including pending recovery, access, upload, coupon and CI changes. This record describes the combined candidate. It grants no authority for hosted customer operations, sending, provisioning, settlement or deployment. Keep F06-06 open.

| Boundary | Required behavior | Local evidence |
| --- | --- | --- |
| Reader and edge | Charge cold work before each file read. Preserve per-host sharing and recheck the current generation. Require the address supplied by the trusted Unix-socket gateway. Saturation returns 429 with retry guidance. | [Reader cases](../../tests/release-api.test.ts) and [continuity exercise](../../tests/continuity-benchmark.mjs) |
| Customer operations | Protect the first submitted address through edits. Allow the owner to withdraw an unpaid order and authorized staff to close it. Keep a seven-day exclusive approval deadline from order creation. Retain immutable references and exclude closed unmatched transfers from campaign capacity. | [Payment cases](../../tests/release-payment.test.ts) |
| Identity and data | Check federation status and scope, isolate local factors from linked accounts, preserve active backup codes on session termination and bound pending sign-ins. Validate private files, request sizes and deadlines. | [Account cases](../../tests/release-accounts.test.ts), [federation](../../tests/release-restricted.test.ts) and [safeguards](../../tests/release-safeguards.test.ts) |
| Restore | Check schema, memberships, original ownership, reviewed admissions and transfers. Verify companion stores independently. Validate event fields during restore. On the writer connection protect existing events against updates and deletion during the 400-day retention period. | [Recovery checks](../../tests/release-hardening.test.ts) and [Docker rehearsal](../../infra/release/check-recovery.sh) |
| Notifications | Observe delivery after dispatch within the producer retention window. Preserve delivery evidence without issuing a second submission. Maintain independent anonymous one-click withdrawal. | [Worker cases](../../tests/release-hodeconnect.test.ts) and [integration handoff](../integrations/hodeconnect.md) |

The seven-day deadline is an engineering choice for isolated operations. Finance must confirm the cutoff, late-credit process and bank details before taking funds. Approved and waived orders keep their entitlement path. The original five-minute coupon reservation remains absolute while active. A new reservation after expiry remains possible.

## Observed locally

- Typecheck, lint and 957 tests passed. The separate monthly replay processed 43,200 minutes. The reader suite passed 21 cases with 256 MiB V8 old space, including 64 synthetic hosts using weighted files and controlled reads. This verifies admission and recovery behavior. It does not measure peak heap for a live host population.
- In-process continuity exercised two hosts with a cold read, 1,200 steady reads and 600 burst reads. All succeeded. The benchmark also recorded 110 new observations and 990 duplicate receipts.
- The pilot and held shared profiles passed isolated Docker installation, startup, checkpoint and rollback exercises. The pilot included Caddy TLS, reader continuity, withdrawal and recovery. System services and remote backup infrastructure were simulated.
- The UI, customer and release browser checks passed, including 18 static pages and 175 accessibility scans. The monitoring bundles built. Workflow, shell and Python syntax checks passed.
- Both isolated REST v2 pairings passed the login, 30 bilingual deliveries and five additional M4f scenario groups. The pinned producer was `5380b20ad756aad5bf9e99445b99a0d989e9ae8f`. The second disposable copy selected merge `ca590d1bd5b85bb3225db1ea682255959bd359ed`. Both product contracts had SHA-256 `910e986c465db221a78cb42680043b0cac8d5ab6aaabe4d472336a6b06013488`. No producer or permanent revision pin changed.
- Earlier checks exposed a validator credential ownership mismatch, incomplete synthetic principal records and a missing gateway address on a direct socket fixture. The final fixtures use private validator credentials, registered owners and synthetic gateway metadata. An early federation limit counted completed attempts. The final limit counts outstanding attempts only.

## Acceptance and reversal

The release owner must verify the exact reviewed revision in CI and qualify the real service manager, gateway, isolation, provider, monitoring and independent backup custody. Reconcile the owner register and withdrawal evidence from outside the restored media. Local writer guards cannot authenticate an entire independently modified backup. Keep audit access restricted. Metrics still needs privileged access to private sockets and the checkpoint receipt. Confirm filesystem isolation on the host and review a dedicated service identity before extending that access. Verify package provenance and any tighter browser policy against the deployed environment.

For a reversal, hold writes and effects, keep independent reading and withdrawal available, and preserve order references, close decisions, late evidence and the current backups. No new persistent schema version is required. An older writer can miscount released campaign capacity and lose the new ownership and closure checks. Reconcile first and correct forward after new decisions. Rehearse any earlier build only against matching isolated pre-change copies. Preserve the original data key and reconcile any newly upgraded password records before changing the reference runtime.
