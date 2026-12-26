# ADR-23 · HodeConnect mail transport

**26 December 2026 · Proposed for cutover, authorized for local engineering.** Cemil ILIK requested [product integration](../reviews/owner.md#hodeconnect-integration) on development. Extend [ADR-14](14-cx33-release.md) while retaining [subscriber controls](15-subscriber-delivery.md) and [shared maintenance](20-shared-cx33-preparation.md).

## Scope

HodeConnect REST v1, 0.7.0 has three closed contracts. Each has a separate application scope, credential set, outbox partition, content pin, stop control and pull cursor. Keep previous work on its original route. Default to the existing configuration. An opted-in purpose never falls through on failure. Independent staff inbox, publication, access verification and consent remain local.

- Use sign-in v1 exclusively for a login with a separate mandatory authenticator. Generate six fresh digits including leading zeroes only for this route. Retain the nonce, server proof, staff device checks, replacement, ten-minute lifetime and tighter attempt budget. Keep eight digits for enrollment, recovery and legacy flows. Require identity review before enabling a different code format outside qualification.
- Use monitor-change v1 for explicitly enrolled on-duty operations staff on the affected domain. Only measured impact and confirmed recovery qualify. Exclude coverage gaps, escalation, dismissal, stale signals and arbitrary customer text. Keep the workforce inbox authoritative.
- Use renewal-reminder v2 for eligible owner milestones in the existing term calendar. State the service end date in UTC, no automatic charge or renewal. Grant changes, competing deadlines or a lost owner cancel pending work.
- Submit separate purpose and language requests for unsupported flows. In particular the subscriber contract requires reviewed content, scoped action links, one-click headers, five languages, sender isolation and provider acceptance evidence. No subscriber action or usage can follow from a HodeConnect queue admission.

## Consequences and reversal

Append platform migration 21. Queue in the business transaction and store the encrypted, immutable submission before any I/O. Keep one opaque key per job across uncertainty and a single consumer per scope. Revalidate authority before sending and cancel obsolete queued messages. Persist page effects and position together. On restore, hold new submissions and reconcile known messages before accepting a new event sequence. A gap needs explicit review. Keep suppression independent of event ordering.

A scoped login produces one message, even when the response is lost. A missing publication, revoked recipient or exhausted credential stops the affected route. Drain and reconcile it before selecting another route for new work. Never downgrade a migrated database in place. See [handoff and verification](../integrations/hodeconnect.md).
