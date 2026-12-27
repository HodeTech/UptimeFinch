# Billing, licenses and payment provider handoff

**25 December 2026 · Master `abb25c7`.** [Application checkout](../reference/contracts.md#application-checkout-v1) adds a first-month percentage coupon and manual bank transfer or SWIFT confirmation. It preserves the private funding agreement after placement. Card collection and provider events below remain future work.

**23 December 2026 · [No-payment release](../decisions/19-zero-charge-agreements.md).** Private coupon redemption creates a zero-charge agreement. Payment operations below describe future integrations. Financial event exercises use only isolated synthetic records.

[Packaged behavior](../reference/contracts.md#commercial-operations-v1) · [Roles](../reference/access.md#commercial-access) · [Local evidence](../evidence/phase05-commerce.md). A code funds one existing Scale placement until an explicit date. A standard 100% promotion covers only the first monthly estimate. Term requests record an intention and require a separate agreement before a plan changes.

**Future product contract · 2026-12-20.** The owner will select the provider. The [implemented simulator](../runbooks/journey.md#run-customer-and-workforce-operations) exercises the handoff locally. Implement the domain, views, simulator and reconciliation tests before selection. Block real collection until seller, provider, terms, hosted controls and paid pilot authority are recorded. The existing [local agreement service](../../src/services/commercial.ts) covers a sponsor or paid fixture and calendar-month periods. It does not record real payments, trials, invoices or provider events. [Offer](commercialization.md) · [Trial authority](../decisions/11-customer-applications-and-trials.md) · [Roadmap](../roadmap/current.md#delivery-phases)

## What customers see

| Area | Display | Action and guard |
| --- | --- | --- |
| Current | Organization, included platforms, plan, trial deadline or paid-through date, cancellation, usage and available capacity. Sponsored accounts show zero recurring charge, funding review and no payment prompt. | Show effects of changing plan, service dates, over-limit resources and who can act. Non-finance staff see only permitted operational limits. |
| Past | Filter by period, invoice, status and currency. Show issued, due, paid, credited, refunded, failed and disputed amounts with dated history and protected documents. | Authorize each document fetch and short-lived download. Distinguish an invoice from a payment attempt and from settlement. |
| Upcoming | Show next renewal or expiry, interval, quantities, discounts, credits, estimated tax, total, currency and quote expiry. Mark projections as estimated. Show “No payment scheduled” for unconverted trials. | Show proposed effective date and changes. Obtain explicit acceptance of price, taxes, recurring terms and cancellation before checkout. A changed quote requires confirmation. |
| Action needed | Show a safe reason, last confirmation, known retry date and grace deadline if applicable. Use “Awaiting confirmation” during uncertainty. | Open a provider-hosted update or approved invoice action. Prevent repeated charges on reload. Provide a support reference. |

Use [workforce finance and license views](portal-workspaces.md#admin-portal) for all-customer activity. Separate failed payments, nearing expiry, canceled renewals, closed accounts, unresolved callbacks and sponsorships. A failed payment is a commercial event. It cannot change measured service health. Restrict financial fields, invoices, reconciliation actions and exports independently.

## Records and provider boundary

- Keep a versioned offer, customer and provider account mapping, environment, agreement, effective period with exact UTC boundaries, funded platform scope, entitlements and billable usage. Preserve original currency, integer minor units and currency precision. Keep estimates, committed charges, adjustments, taxes, provider fees, refunds and settlements distinct. Never use floating point for money or sum across currencies.
- Give each quote, customer acceptance, checkout intent, invoice, attempt, credit, dispute and effective entitlement change its own immutable reference and source version. Link receipts and corrections. Append compensating entries instead of overwriting history. A provider assignment never creates a role, new trial, audience or public host.
- Define adapter operations for create or resume checkout, open a hosted customer session, fetch authoritative subscription and invoice state, request a versioned change or cancellation, authenticate and normalize events, and reconcile settlements. Support manual invoicing only through a reviewed finance process with matching audit and duplicate controls. Use a deterministic fake with a controllable clock until provider selection.
- Keep payment method collection on the provider surface. Store approved opaque payment references and minimal display information. Keep card details, provider credentials, raw events and signed document URLs out of logs, support, marketing, snapshots and normal exports. Approve processing and retention by data class before collecting real records.

## Checkout and reconciliation

1. A scoped billing administrator accepts the exact quote. Create one durable intent with the approved organization, catalog version, currency, amount and effective date. Use a stable operation key for provider retries. A separate zero-charge sponsor path never issues a checkout intent.
2. Redirect to the approved hosted checkout or issue a reviewed invoice. On return, display pending confirmation. Browser parameters never settle a charge. Closing the browser or failing to return must not lose an accepted payment.
3. Verify callbacks using the selected provider's supported verification method, correct merchant and environment, and replay policy. Before acknowledging success, persist the verified minimal facts in a durable inbox unique by provider, environment, merchant and event ID. Quarantine mismatched identity, changed duplicate contents and unknown products. Keep rejected data out of tenant records.
4. A scoped worker maps the event to an existing order. Check subscription, amount, currency, customer, period and accepted terms. Reconcile late, duplicate, missing, conflicting and unordered facts with the authoritative provider. An event timestamp alone cannot determine precedence. Deduplicate the business effect even if two event IDs describe one settlement. Commit ledger change, entitlement revision, audit and notification intent together. A closed agreement cannot reopen from a delayed success.
5. Reconcile pending intents on a schedule and compare the settlement report, invoices, charges, credits and effective access at least daily. Alert finance on age or discrepancy. Record the owner and reason for each resolution. Require a second approval for discretionary refunds and manual corrections. Re-read provider state before repeating an uncertain external effect.

Provider behavior varies. [Stripe event delivery](https://docs.stripe.com/webhooks) illustrates duplicate and out-of-order delivery for the simulator. Recheck the selected provider's actual behavior, retry schedule and sandbox before enabling its adapter.

## Expiry and continuity

| Transition | Result |
| --- | --- |
| Trial approaches end | Remind verified authorized contacts according to [ADR-11](../decisions/11-customer-applications-and-trials.md#exactly-one-bounded-trial). Offer an explicit purchase. A trial with no purchase never generates a debit. |
| Trial expires | Immediately end trial features. Stop expansion, new integrations, measurement jobs, new enrollments and discretionary sends. Keep account security, purchase, support, export, rights handling and safe closure. Display stale evidence as unknown. Preserve authorized emergency communication and agreed publication continuity through the withdrawal procedure. No new trial time. |
| Confirmed purchase | Activate exactly once on the agreed effective date. Stop obsolete trial reminders. During provider uncertainty do not invent paid access, extend the trial or prematurely remove an existing paid term. |
| Renewal failure | After confirmation notify billing contacts and honor the approved grace policy. Show action required and next attempt. Reconcile recovery before lifting restrictions. Grace length and retry schedule await provider and seller agreement. |
| Upgrade or downgrade | Preview effective date, proration if applicable and resources exceeding caps. Apply confirmed additions only after commercial and technical authorization. Agree a safe reduction plan. Never evict the final admins, drop history or release a hostname as a billing side effect. |
| Refund, dispute or reversal | Link the adjustment to the original transaction. Review contractual effect separately. Reconcile partial amounts and settlement discrepancies. Keep customer explanation and internal dispute notes separate. |
| End of term or closure | Track cancellation request, last usable date, final invoice, authorized export, access revocation, retention and verified retirement separately. Maintain withdrawal and deletion rights through the independent route. A former customer can use verified support for retained documents. |

A commercial hold never suppresses an existing public incident, disables opt-out, changes a measured value or reassigns a host. Use the [retirement procedure](../integrations/onboarding.md#retire) for the operational exit. If the provider fails, pause new purchases, queue reconciliation, retain verified terms, and recover by reading existing intents before reopening checkout.

## Provider handoff

Complete this table when the owner supplies provider details. Keep credentials in approved custody. Record references and dates only.

| Required input | Accountable owner | Acceptance evidence |
| --- | --- | --- |
| Contracting entity, countries, currencies, tax and invoice responsibility, refunds, cancellation, grace and notice terms | Owner and finance | Approved offer version, localized terms, sample invoices and credit notes |
| Provider, merchant model, settlement, fees, dispute process, payout exports and support contacts | Owner and finance | Approved provider scope, cost comparison, sandbox settlement reconciliation |
| Test and production merchant references, API revision, product and price mapping, payment methods, recurring consent and authentication steps | Integration lead | Isolated configuration, quote parity, hosted checkout and payment recovery journeys |
| Callback verification, retries, idempotency guarantees, timeouts, rate limits, key rotation and outage escalation | Platform lead | Validated sandbox inbox, replay, delay, missing event, reconciliation, rollback and rotation rehearsal |
| Processor terms, retention, documents, access, deletion and incident path | Privacy and security owners | Review and restricted evidence before live data |
| Paid opening | Release owner | Separate Team pilot authorization after sponsored pilots, service readback, support readiness and a witnessed cancellation |

Until these inputs are approved, use synthetic invoices and dates labeled as examples. Rehearse zero amount, partial refund, duplicate acceptance, payment failure and recovery, delayed cancellation, incompatible downgrade, unavailable provider and closed-account replay. Preserve usage and service boundaries in every case.
