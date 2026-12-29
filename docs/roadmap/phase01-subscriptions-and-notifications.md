# 01 · Subscriptions and notifications

[Current plan](current.md) · Critical · Messaging, privacy and product · [Next phase](phase02-monitoring-history-and-api.md)

**Outcome.** A visitor can follow a whole page or selected services, confirm their address, receive one appropriate update and stop future deliveries without an account. A publisher can explain the outcome for each event without seeing the subscriber list.

**Complete · 5/5 · 22 December 2026 UTC.** All five engineering checks passed with intercepted transport. [PR 3 merged into Master at `d42c9f1`](../evidence/pr-3-remediation.md#merge-and-verification). [Initial verification](../evidence/phase01-subscriptions.md) · [ADR-15](../decisions/15-subscriber-delivery.md) · [Packaged interface](../reference/delivery.md#release-package).

**28 December 2026, Istanbul · External delivery remains paused.** [HodeConnect REST v2](../integrations/hodeconnect.md) covers transactional messages in isolation. [PR 9 verification](../evidence/pr-9-remediation.md#merge-and-verification) on Master included M4f one-click unsubscribe with a synthetic recipient. Real delivery still requires an independent provider ID, DKIM and feedback qualification. P4-INCIDENT and P6-PRIVACY remain blocked. Track P1-UAT in the [acceptance register](current.md#acceptance-register).

**Starting point at `6b5ea4a`.** The packaged [reader](../../src/release/public.ts) displays manual updates. [Account mail](../../src/release/mail.ts) handles access and operations. The separate [consent](../../src/services/consent.ts), [delivery](../../src/services/delivery.ts) and [suppression](../../src/services/suppression.ts) implementations supply reusable behavior and tests. Integrate production paths through [the release build](../../scripts/package-release.mjs). Keep local identities, sinks and fixtures outside it.

## Engineering contract

The following engineering contract records the phase requirements. Follow the [shared conventions](current.md#technical-conventions). Extend [schema migrations](../../src/release/core.ts), [publication](../../src/release/publication.ts), [portal routing](../../src/release/app.ts), [worker scheduling](../../src/release/writer.ts), [edge routes](../../infra/release/uptimefinch.caddy) and [diagnostics](../../src/release/diagnostics.ts). Do not give the anonymous reader database or mail access.

**Request boundary.** Render a link to a controlled, dedicated subscription origin with a public page key and binding generation. Resolve the active tenant and page there, render the form and submit on that same origin. Keep the reader’s custom host free of write cookies. Add the origin to the deploy inventory, proxy, origin checks, CSP, production config validation and smoke tests. Keep subscription writes on the sole writer via a separate surface. For independent removal during writer outages use a separately durable withdrawal journal and stop all dispatch if current suppression cannot be checked. Reconcile the journal before resuming.

| Proposed operation on the subscription origin | Input and successful outcome | Failure handling |
| --- | --- | --- |
| `GET /p/{page}/subscribe` | Resolve generation and show active translated service keys. | Unknown or retired generation gives 404. No address in URL. |
| `POST /p/{page}/requests` | Email, scope mode, explicit keys, event types, locale and policy version. Queue a challenge and display the same receipt for any eligible or ineligible address. | Invalid fields get localized 422. Network-wide limits return 429. Never expose per-address limits. |
| `GET /confirm` then `POST /confirm` | A proof on the landing request produces a private, short-lived confirmation context. Only POST consumes the current challenge. Redirect to a clean receipt. | Expired or replaced proof offers a fresh request without disclosing account state. |
| `POST /preferences`, `POST /unsubscribe`, `POST /deletion` | Bind proof to action and generation. Separate deliberate mail-client removal from browser edits. Return a generic receipt after durable acceptance. | Refuse broader permissions without re-verification. During a hold route removal to the independent journal, never report success before persistence. |

Keep credential-bearing landing requests out of access logs, referrers and shared caches. Use a separate callback route for provider events with provider authentication, body limits and replay controls. Never accept a browser login as callback authority.

### Publication and consent ordering

Use a page-scoped, monotonic publication sequence. Keep the binding generation separate from the sequence. A monitor refresh, regenerated HTML or translation-only edit must never turn an old announcement into a new dispatch. Record the last published sequence at consent confirmation and on a material preference revision. A notice is eligible only for a later publication on the same authorized binding. Narrowing can cancel pending work. Broadening never adds recipients to an already published event.

For a resolution or correction include earlier recipients only while their original matching consent remains active. Deduplicate by current enrollment generation. A recipient who unsubscribed and rejoined has a new generation. Before provider submission, select the last approved copy in the recipient’s enabled language. Missing copy holds that intent with an actionable reason. Record a cancellation that arrives after handoff without promising a recall.

## Entry and shared contracts

### F01-01 · Freeze the release baseline and page identity

- [x] A service rename preserves consent, and a replacement or failed projection cannot trigger mail.

**Integration inputs** Pilot baseline · **Regression starting point** [release-workspace](../../tests/release-workspace.test.ts) · [publication](../../tests/publication.test.ts)

Backfill `service(page, serviceId, publicKey, label, retiredAt)` from `pages.settings.services` and `notices.service`. Allocate once in a migration transaction, retain an explicit legacy map and block unmatched or ambiguous rows. Give host claims a monotonic generation independent of page edits. Create immutable `publication_event(page, eventId, revision, binding, approvedAt, scope, notify)` with unique (page, eventId, revision). Allocate each candidate from the monotonic page sequence and record its current binding generation. On first successful readback commit the projection receipt, advance the page publication sequence and make the event eligible for delivery together. Persist the published sequence per event revision across rebuilds. Serialize the switch and confirmation boundary per page. If the file switched but the receipt is missing, hold new confirmations and dispatch on this page until readback reconciles the exact revision. Introduce a default-off, authorized send choice for the current manual form before the phase 03 editor. Keep customer-facing dispatch disabled until the delivery and sender gates pass. Use a controlled sink for local rehearsal and a separately authorized recipient set for sender qualification. Historical backfill always sets `notify=false`.

The [merge record](../evidence/pr-3-remediation.md#merge-and-verification) identifies the reviewed revision, platform v6 and journal v2. The merge also included S5 and S6. The PR quality gate and Master package validation passed. The [offer limits](current.md#offer-boundaries) remain provisional. Verify remote LCOV ingestion and reconcile the 258 historical maintenance findings with the candidate report under P1-UAT. Run EN/TR first enrollment, real QR scan, two-person review, cross-tenant denial and incident preview on the approved build. Preserve the current installation until its successor passes.

Scope stable page, service and event IDs to the customer and environment. Attach the binding generation to every projection and proof. Migrate existing names with a dry-run mapping and collision report. Renaming a service preserves a subscription. Deleting and recreating it cannot inherit subscribers. Add a typed, versioned publication event shared by manual posts and future incident workflows. Write the event with the publication transaction, then release delivery only after the correct revision is readable. A rejected or abandoned projection produces no mail. Compare output with the current manual reader before enabling enrollment.

The identity migration and projection tests close F01-01. F02-01 can reuse those identities while hosted acceptance is pending.

In parallel start the hosted comparison and custody work in [06](phase06-continuity-and-production-acceptance.md), identity discovery in [04](phase04-customer-and-support-operations.md) and seller discovery in [05](phase05-billing-and-commercial-operations.md). Record owners and provider lead times. Re-estimate the six phases after the comparison and UAT. Separate engineering, supplier waits, field trials and the two observation periods.

**Verification case.** Rename Web to Site while an old report is queued. The service key remains unchanged. Recreate Web under a new key. Old consent does not match. Interrupt projection after file replacement and before dirty-flag cleanup. Read back the same generation and revision before recording one receipt.

## Visitor controls

### F01-02 · Enroll and verify

- [x] Only a confirmed, unexpired proof for the intended page activates one enrollment.

**Integration inputs** [F01-01](#f01-01--freeze-the-release-baseline-and-page-identity) · **Regression starting point** [journey-delivery](../../tests/journey-delivery.test.ts) · [release-contact](../../tests/release-contact.test.ts)

Index the enrollment by page and normalized address lookup. Store the original destination separately under restricted custody. One live proof per page and destination with 24-hour expiry. Limit challenges to three per address/page/day and network submissions to ten per hour. Confirmation consumes proof, assigns generation and saves the page publication sequence as the eligibility boundary in one transaction. Count a verified enrollment once per page against the shared plan allowance.

Add a keyboard-accessible Subscribe action, selected service summary, incident and maintenance choices, language, stated purpose, terms version and confirmation screen. Support all enabled visitor languages and no-script forms. Keep page-wide consent explicit. Expand groups into the visible keys at confirmation. New keys require fresh consent unless page-wide. Retain the caller’s choices on validation failure and return one generic result for new, existing and suppressed addresses.

Persist pending and confirmed generations, policy, scope, proof expiry and timestamps under the [enrollment rules](../reference/delivery.md#enrollment). Use the controlled mail-link origin and a current page binding. Keep proofs, addresses and recipient data out of caches, logs, analytics and locale links. Test simultaneous duplicates, expired and replaced proofs, inactive hosts, mixed-case lookup, exhausted capacity and the challenge limits. A link preview cannot activate an address.

**Verification case.** Two confirmations contend for the last slot. Exactly one transitions to active. Replay either proof, open a scanner GET and switch language. None adds a second enrollment or repeats a challenge.

### F01-03 · Preferences, unsubscribe and deletion

- [x] A withdrawal remains effective across retries, domain reuse and backup recovery.

**Integration inputs** [F01-02](#f01-02--enroll-and-verify) · **Regression starting point** [delivery-recovery](../../tests/delivery-recovery.test.ts) · [journey-safeguards](../../tests/journey-safeguards.test.ts)

Append versioned preference revisions. Store the effective publication sequence, keys, event types and locale. For the normal path append a revocation and cancel outstanding intents before returning success. The [current writer](../../src/release/writer.ts) refuses POST during a hold. Provide an independent, narrowly scoped removal operation that persists the enrollment generation, receipt ID, action and time even during that hold. Show a separate unavailable state if persistence fails. Both paths must check and reconcile the same revocation history. No enrollment or permission expansion through this operation. Use independent withdrawal references so a retired page no longer needs an active binding for removal. Track live deletion and backup reconciliation separately under the [retention proposal](../architecture/data.md#retention-proposal).

Reverify a new destination or wider scope. Apply reductions immediately. Provide a readable preferences page and a deliberate unsubscribe POST for both the browser and mail clients. Repeated removal is safe. A previous enrollment’s link cannot cancel a newer enrollment. Provide a scoped deletion request, staff resolution trail, minimized suppression record and restore fence. Test removal during a retry, after account closure, during billing or login outages and after restoring an older checkpoint. Keep withdrawal available when new subscriptions are paused.

**Verification case.** Sequence 51 is published, a subscriber joins at 51, then 52 is published. Only 52 is eligible. Cancel before handoff, rejoin and repeat the old removal. Generation two remains intact and no queued notice from generation one is sent.

## Delivery and operations

### F01-04 · Freeze the audience and run the delivery worker

- [x] An approved revision queues one eligible notice per matching enrollment and channel.

**Integration inputs** [F01-03](#f01-03--preferences-unsubscribe-and-deletion) · **Regression starting point** [journey-delivery](../../tests/journey-delivery.test.ts) · [delivery-recovery](../../tests/delivery-recovery.test.ts)

Build one `delivery_intent` per publication event revision, enrollment generation and channel. Cursor by event and enrollment ID in batches of 100. Index due work by tenant, state, due time and ID. Commit lease and attempt token before provider I/O. Persist an attempt-start marker before handoff. An expired lease with possible submission becomes uncertain. Advance the report/destination sequence only after a terminal result or approved skip.

Combine reviewed service scope with consent at publication. Exclude later joiners. Deduplicate overlapping page and service matches. Key work by page, enrollment generation, event revision and channel. A translation shares the event identity. Use bounded batches, per-tenant fairness, checkpoints and expiring leases. Recheck current consent, suppression, binding, recipient language, authority and freshness immediately before submission. Include product, stage, time, direct report link, preferences and withdrawal in each message.

Follow the [delivery ledger](../reference/delivery.md#delivery-ledger) for retry, staleness and ordering. Show projected, queued, submitted, confirmed, withheld, failed and uncertain outcomes separately in the publisher view. Require explicit audience approval. Edits, monitoring samples and historical replay never send by themselves. Verify duplicate workers, crash before and after handoff, removal of one affected service and a correction after resolution.

**Verification case.** A single recipient matches two affected services. Replay the projection twice and stop between submission and acknowledgement. Expect one intent, one reserved unit and an uncertain result. A later confirmed receipt releases the hold without another send.

### F01-05 · Provider feedback, quotas and reconciliation

- [x] Usage and feedback reconcile after provider failure, without duplicate sends.

**Integration inputs** [F01-04](#f01-04--freeze-the-audience-and-run-the-delivery-worker) · **Regression starting point** [delivery-recovery](../../tests/delivery-recovery.test.ts) · [commercial-agreements](../../tests/commercial-agreements.test.ts)

Use a subscriber-specific delivery state machine and credentials. Keep access codes on their existing priority path. Persist unique feedback by provider account, region and event ID. Bind each acceptance once to an intent, sending identity and UTC usage period. On definitive temporary refusal retry after 1, 5, 20 and 60 minutes with up to 20% jitter and respect longer provider delays. Expire notices two hours after publication. Pause after three soft bounces in seven days. Record queue age, uncertain count, reconciliation lag and accepted units without address labels.

Isolate account and subscriber senders, credentials, rates, queues and kill switches. Authenticate callbacks, match receipts and deduplicate out-of-order events. Quarantine unmatched outcomes. Apply hard-bounce and complaint suppression across the sending identity without exposing other tenants. Hold uncertain submissions until reconciliation. Require two distinct, freshly verified administrators to abandon an unresolved intent. Record permanent cancellation with no resend and require a separate approval before restoring send authority. Keep proof of deletion and suppression outside the restored data under review.

Reserve capacity before verification or notice handoff. Count unique provider acceptances once, release definitive refusals and retain uncertain reservations. Bound verified enrollments and monthly volume using the [proposed plan limits](current.md#offer-boundaries). Show usage, remaining capacity, reset date, oldest pending job and remedy to the authorized operator. Exercise the last slot concurrently, month rollover, feedback delay and one noisy tenant. Keep account login and withdrawal available. Export accepted usage to phase 05 without recipient details.

**Verification case.** At 1,499 accepted Launch emails reserve the last allowance. A parallel reservation waits. A definitive refusal releases the unit. A duplicate acceptance increments usage once. Reconcile a delayed month-end receipt to the authoritative acceptance period. Preserve unresolved reservations across the boundary until a reviewed adjustment.

## Delivery fixture

Use two wholly synthetic tenants and the same visible service label. Compare these rows at the publication sequence and again at dispatch.

| Subscription | Event on tenant A affecting Web and API | Expected handoff |
| --- | --- | --- |
| A, verified for both services before approval | One revision, two matching keys | One notice |
| A, maintenance only | Incident opening | None |
| A, withdrawn while leased | Dispatch has not started | None |
| B, same label and mailbox spelling | No A membership | None under B |
| A, verified after first visible revision | Old event replay | None |

Measure acceptance, delivery, complaint and withdrawal separately. Account mail and staff contact notifications are excluded from subscriber billing. Test the new origin through the real packaged proxy with provider calls intercepted.

## Exit and reversal

Run the [common checks](current.md#implementation-and-review) with two tenants sharing a service name. Enroll A for Web only and B for all services. Verify one matching notice per eligible enrollment, no API-only notice to A, no duplicate correction and no resumed delivery after withdrawal and recovery. Compare the rendered message, recipient-set difference, usage ledger and redacted receipts. Exercise [delivery recovery](../runbooks/delivery.md).

Local exit requires a packaged end-to-end path with controlled transport. Leave actual provider traffic held until separate privacy and sender acceptance in phase 06. On mismatch stop the affected sender and new enrollment, reconcile outstanding leases and retain the public reader, withdrawal and deletion routes.

**Trace.** A1.3, A2.3, A3.1, A4.3 · J10, J14 · R08, R11 · P1-UAT, P4-INCIDENT, P6-PRIVACY. [Evidence matrix](../evidence/verification.md)
