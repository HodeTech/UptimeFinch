# ADR-10 · Private placement channel for the two test portals

**Proposed · 2026-12-20 · Platform owner.** This records the local implementation of [ADR-09](09-shared-tenant-provisioning.md). Production adapter acceptance remains open.

## Decision

The management process owns the customer registry, SQLite environment files, suppression state and public projections. The workforce process owns a separate staff registry and setup queue. Give each process its own private directory, service account, primary group, environment file and master key. Management receives the back-office hostname solely to reserve it. Workforce startup rejects inherited customer storage and key settings.

The [Unix socket adapter](../../src/services/placement.ts) accepts a stable reference and a local manifest. The workforce application requests validation before saving a proposal, checks the second operator against that proposal and requests placement. Management validates again, rejects reserved names and calls the same resumable placement operation used by the fixtures. A caller can request validation, request placement or read a placement state. It receives only the result, capacity slot or state. Keep the workforce decision record and customer placement reference together for reconciliation. Retry the same reference after an interruption.

On Linux only management may replace the socket. The service group may traverse the socket directory and connect. The two processes have no shared writable SQLite files. A single-user laptop can exercise the protocol but cannot prove Unix isolation.

## Trade-offs and limits

Giving both UIDs write access to the shared SQLite registry would let the workforce process modify unrelated customer state. A read-only copy would require a separate writer and reconciliation protocol. The socket introduces a local dependency for new placements. On failure, leave the setup pending and keep existing public reads independent.

The endpoint trusts the local workforce service to enforce human approvals. Production needs its own authenticated service authority, independently verifiable approval evidence, capacity limits, operational monitoring and provider isolation tests. The [test installation](../runbooks/helsinki-commercial.md) supplies no public intake endpoint or customer-domain activation. The [PR review record](../reviews/pr-1-remediation.md) distinguishes local process tests from hosted acceptance.
