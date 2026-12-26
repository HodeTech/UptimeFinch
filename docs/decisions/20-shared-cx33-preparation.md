# ADR-20 · Shared CX33 preparation and independent publication

**24 December 2026, Istanbul · Accepted for local engineering only.** Decision owner Cemil ILIK requested the [zero-incremental-cost preparation](../reviews/owner.md#shared-cx33-preparation). Start from `fdedd86` on development. [Phase 06](../roadmap/phase06-continuity-and-production-acceptance.md) retains the hosted acceptance decisions.

## Context and choice

Use the existing Helsinki CX33 envelope for a clean, held installation. Keep [ADR-14](14-cx33-release.md)'s Node, SQLite WAL, single writer, anonymous reader, independent withdrawal journal and Caddy boundaries. Retain the separate customer ledger and restricted store. A shared host can fail with Relavium. Another process or hostname cannot cover that loss. The [prior incident](../reviews/relavium-hosting.md) and [capacity review](../research/cx33-production.md) preclude a continuity claim based on a shared machine.

The incremental spending ceiling is zero. No new VM, backup subscription, DNS service, hosted database, external runner or provider. Record allocated resources separately. Keep [ADR-13](13-production-runtime.md) proposed. PostgreSQL adds maintenance and memory, and a D1 emulator cannot establish a hosted result. Reconsider placement if the host lacks headroom, write contention misses deadlines, recovery exceeds four hours or the shared outage risk is unacceptable. Measure 72 hours before an authorized bounded trial and 72 hours of co-tenancy before steady operation. Reserve two vCPUs, 2 GiB of RAM and 20 GiB of disk while leaving 25% memory and disk available for the host. Protect neighbours during backup as well as normal service.

## Boundaries

- Prepare a distinct shared configuration. Start with empty private and public stores, an empty host list and no preloaded customers, grants, observations or statements. Require independent ledger initialization and an operator hold. Treat existing state as an upgrade or restore, never a seed. Never erase it to make initialization pass.
- Keep the existing invitation pilot and its account settings intact. The new placement must work in maintenance without mail credentials. In shared maintenance do not register, authenticate, accept contact data or send while the [email hold](../integrations/hodeconnect.md) applies. Preserve withdrawal and deletion during the hold. Keep staff device checks, email proof, authenticator requirements, role scopes and two approvals. No test inbox, bypass, replica login, implicit sale or public signup. Keep private SSO, synthetic diagnostics, test recipients, payment and real sponsorship closed. A missing dependency stays visible.
- Publish only scoped, unexpired, reviewed information. A separate emergency operator may prepare a bounded public bulletin for an independently controlled origin with revision, replacement, withdrawal and explicit return to primary. Its custodian controls the separate host, identity, offline approvals and expiry. With no approved origin the external route stays unadvertised. Never copy platform state, private pages or credentials to the fallback. The existing status API and measurement rules are unchanged.
- Capture only UptimeFinch host material. Preserve the independent journals across restores. Measure upload and independently verified recovery separately. A missing, stale or future checkpoint cannot justify lifting a hold. A local test cannot establish an off-site recovery time.

## Verification and reversal

[Review disposition and measurements](../evidence/phase06-preparation.md) · [Placement procedure](../runbooks/shared-cx33.md) · [Independent custody and witness](../runbooks/independent-bulletin.md). Preserve the accepted revision and digest outside bulletin restores. Use the signed archive to catch up under the same generation.

Check clean starts, mismatched modes, denied effects, both languages, narrow screens, unrelated tenants, publication loss, expired content, missing backup evidence, overload and ordered evidence. Keep fixtures in isolated tests. The [release owner](../runbooks/release.md) needs the exact candidate, independent reviewer, scope, cost, operator coverage, backup custody and a rollback plan before authorizing a hosted trial. Independently verify readback after activation before lifting holds or completing R12. An unavailable external path holds the corresponding gate.

On mismatch keep writes and dispatch held, retain the previous release and independent records, withdraw invalid content, verify the neighbouring site and reconcile newer receipts in quarantine. Restore only compatible bundles and inventories. A failed fallback, missing owner approval or host budget breach stops promotion. No live change follows this decision.
