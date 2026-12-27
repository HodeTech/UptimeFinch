# ADR-24 · HodeConnect M4f scope and evidence ownership

**27 December 2026 · Accepted for local engineering.** Decision owner Cemil ILIK. [Direction](../reviews/owner.md#hodeconnect-integration) · [Local acceptance](../evidence/hodeconnect-m4f.md) · [Previous transport](23-hodeconnect.md). Hosted consolidation, sender activation and changing the subscriber receipt contract remain unapproved.

## Context

HodeConnect M4f can publish several sender profiles and addresses in a single application. Grants, the event stream, policy, quota, stops, retention and visibility of message data operate at application scope. Selecting a profile in a request cannot isolate readers. A delivery fact may arrive after an event with no new revision. Provider, product and HodeConnect acknowledgements have different meanings.

## Decisions

- Preserve the existing four distinct scopes. Keep credentials, event ownership, cancellations, suppression, pending operations and replay history on their original scope. A change of application can expose all member messages to every reader and change the effect of a bounce. No automatic migration.
- Permit explicitly configured sharing within a single trust and retention boundary. Every member names the same member as `eventOwner`. Fail closed on incomplete ownership or different endpoints, policy or environment. Schedule one poll and one evidence reader for the scope. Member controls share the owner's single-right credentials. Each member selects its own write identity and exact sender. Member drain, write pacing and operational counts stay local to the member. A scope stop reaches every member. Stronger existing cross-profile complaint protections survive.
- Seal optional, approved direct kind and edition with the intent. Reject ambiguous senders or unsupported authorization. Authorization must still hold after validation. Preserve the existing form of any sealed job. Reconcile against the original receipt before reusing its immutable request and key.
- Track independent evidence by job and generation. A delivery timestamp can establish delivery without changing the revision projection. A delivery effect is counted once across both paths. Keep provider acceptance, delivery and a cancellation request independent. Preserve unknown outcomes and protective stops. Separate control work from new sends so a delayed call cannot block an urgent cancellation.
- Keep [ADR-15](15-subscriber-delivery.md) in force. One-click headers and UTC evidence are necessary but insufficient. An independent provider identity binds usage and feedback to the original receipt. No mapping from HodeConnect IDs, clock substitution, subscriber adapter activation or new billing.

## Product contract amendment · 27 December 2026 UTC

The [PR 7 candidate comparison](../evidence/hodeconnect-m4f.md#reviewed-product-contract) confirms stricter REST v2 field rules under the existing API version. Pin the producer commit and the product OpenAPI file digest together. Reject ambiguous sender identities and malformed or extended responses for closed objects. Preserve the existing scopes, direct editions, absolute deadlines and encrypted retries. No store migration or change to the subscriber decision follows from this amendment.

## Consequences

Schema v25 is additive. Index per-profile work, evidence due dates and short-lived cursor digests. Verify the [ordered fingerprints](../runbooks/cx33-production.md#fingerprints-for-isolated-comparison) against the matched release. Follow [reconciliation and reversal](../integrations/hodeconnect.md#qualification-and-reversal). Quarantine restores and protect the original independent evidence. Reopen only with a fresh poll and signed review. A mixed-visibility group must remain separate. The [acceptance matrix](../evidence/hodeconnect-m4f.md) records both decisions.
