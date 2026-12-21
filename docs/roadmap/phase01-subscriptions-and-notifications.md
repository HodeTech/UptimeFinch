# 01 · Subscriptions and notifications

[Current plan](current.md) · Critical · Messaging, privacy and product · [Next phase](phase02-monitoring-history-and-api.md)

**Outcome.** A visitor can follow a whole page or selected services, confirm their address, receive one appropriate update and stop future deliveries without an account. A publisher can explain the outcome for each event without seeing the subscriber list.

**Starting point.** The packaged [reader](../../src/release/public.ts) displays manual updates. [Account mail](../../src/release/mail.ts) handles access and operations. The separate [consent](../../src/services/consent.ts), [delivery](../../src/services/delivery.ts) and [suppression](../../src/services/suppression.ts) implementations supply reusable behavior and tests. Integrate production paths through [the release build](../../scripts/package-release.mjs). Keep local identities, sinks and fixtures outside it.

## Entry and shared contracts

### F01-01 · Freeze the release baseline and page identity

- [ ] A service rename preserves consent, and a replacement or failed projection cannot trigger mail.

Record the reviewed SHA, applied schema, plan version and current site claims. Include the unpromoted S5/S6 experience in the next development PR. Check hosted CI and actual LCOV ingestion on that SHA, reconcile the 258 historical maintenance findings against the complete current report, and record owner UAT separately. Run EN/TR first enrollment, real QR scan, two-person review, cross-tenant denial and incident preview on the approved build. Preserve the current installation until its successor passes.

Give pages, services and publication events immutable identifiers scoped to customer, environment and binding generation. Migrate existing names with a dry-run mapping and collision report. Renaming a service preserves a subscription. Deleting and recreating it cannot inherit subscribers. Add a typed, versioned publication event shared by manual posts and future incident workflows. Write the event with the publication transaction, then release delivery only after the correct revision is readable. A rejected or abandoned projection produces no mail. Compare output with the current manual reader before enabling enrollment.

Keep the implementation independent of hosted access. Track outstanding owner UAT and hosted quality evidence against P1-UAT, even after the local work passes.

In parallel start the hosted comparison and custody work in [06](phase06-continuity-and-production-acceptance.md), identity discovery in [04](phase04-customer-and-support-operations.md) and seller discovery in [05](phase05-billing-and-commercial-operations.md). Record owners and provider lead times. Re-estimate the six phases after the comparison and UAT. Separate engineering, supplier waits, field trials and the two observation periods.

## Visitor controls

### F01-02 · Enroll and verify

- [ ] Only a confirmed, unexpired proof for the intended page activates one enrollment.

Add a keyboard-accessible Subscribe action, selected service summary, incident and maintenance choices, language, stated purpose, terms version and confirmation screen. Support all enabled visitor languages and no-script forms. Keep page-wide consent explicit. Expand groups into the visible keys at confirmation. New keys require fresh consent unless page-wide. Retain the caller’s choices on validation failure and return one generic result for new, existing and suppressed addresses.

Persist pending and confirmed generations, policy, scope, proof expiry and timestamps under the [enrollment rules](../reference/delivery.md#enrollment). Use the controlled mail-link origin and a current page binding. Keep proofs, addresses and recipient data out of caches, logs, analytics and locale links. Test simultaneous duplicates, expired and replaced proofs, inactive hosts, mixed-case lookup, exhausted capacity and the challenge limits. A link preview cannot activate an address.

### F01-03 · Preferences, unsubscribe and deletion

- [ ] A withdrawal remains effective across retries, domain reuse and backup recovery.

Reverify a new destination or wider scope. Apply reductions immediately. Provide a readable preferences page and a deliberate unsubscribe POST for both the browser and mail clients. Repeated removal is safe. A previous enrollment’s link cannot cancel a newer enrollment. Provide a scoped deletion request, staff resolution trail, minimized suppression record and restore fence. Test removal during a retry, after account closure, during billing or login outages and after restoring an older checkpoint. Keep withdrawal available when new subscriptions are paused.

## Delivery and operations

### F01-04 · Freeze the audience and run the delivery worker

- [ ] An approved revision queues one eligible notice per matching enrollment and channel.

Combine reviewed service scope with consent at publication. Exclude later joiners. Deduplicate overlapping page and service matches. Key work by page, enrollment generation, event revision and channel. A translation shares the event identity. Use bounded batches, per-tenant fairness, checkpoints and expiring leases. Recheck current consent, suppression, binding, recipient language, authority and freshness immediately before submission. Include product, stage, time, direct report link, preferences and withdrawal in each message.

Follow the [delivery ledger](../reference/delivery.md#delivery-ledger) for retry, staleness and ordering. Show projected, queued, submitted, confirmed, withheld, failed and uncertain outcomes separately in the publisher view. Require explicit audience approval. Edits, monitoring samples and historical replay never send by themselves. Verify duplicate workers, crash before and after handoff, removal of one affected service and a correction after resolution.

### F01-05 · Provider feedback, quotas and reconciliation

- [ ] Usage and feedback reconcile after provider failure, without duplicate sends.

Isolate account and subscriber senders, credentials, rates, queues and kill switches. Authenticate callbacks, match receipts and deduplicate out-of-order events. Quarantine unmatched outcomes. Apply hard-bounce and complaint suppression across the sending identity without exposing other tenants. Hold uncertain submissions until reconciliation. Require independent approval to abandon an unresolved intent. Keep proof of deletion and suppression outside the restored data under review.

Reserve capacity before verification or notice handoff. Count unique provider acceptances once, release definitive refusals and retain uncertain reservations. Bound verified enrollments and monthly volume using the [proposed plan limits](current.md#offer-boundaries). Show usage, remaining capacity, reset date, oldest pending job and remedy to the authorized operator. Exercise the last slot concurrently, month rollover, feedback delay and one noisy tenant. Keep account login and withdrawal available. Export accepted usage to phase 05 without recipient details.

## Exit and reversal

Run the [common checks](current.md#implementation-and-review) with two tenants sharing a service name. Enroll A for Web only and B for all services. Verify one matching notice per eligible enrollment, no API-only notice to A, no duplicate correction and no resumed delivery after withdrawal and recovery. Compare the rendered message, recipient-set difference, usage ledger and redacted receipts. Exercise [delivery recovery](../runbooks/delivery.md).

Local exit requires a packaged end-to-end path with controlled transport. Leave actual provider traffic held until separate privacy and sender acceptance in phase 06. On mismatch stop the affected sender and new enrollment, reconcile outstanding leases and retain the public reader, withdrawal and deletion routes.

**Trace.** A1.3, A2.3, A3.1, A4.3 · J10, J14 · R08, R11 · P1-UAT, P4-INCIDENT, P6-PRIVACY. [Evidence matrix](../evidence/verification.md)
