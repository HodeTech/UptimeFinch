# 05 · Billing and commercial operations

[Current plan](current.md) · Critical · Finance, product and integration · [Next phase](phase06-continuity-and-production-acceptance.md)

**Outcome.** A customer can understand what is covered, explicitly accept a price and track charges and changes. Finance can reconcile money, access and support without altering service health. Sponsored platforms remain zero-charge.

The [release promotion flow](../../src/release/promotions.ts) grants service days or records a first-month quote. The [commercial fixtures](../../src/services/commercial.ts) and [billing simulator](../../src/journey/billing.ts) exercise scenarios separately. Integrate the following capabilities behind an adapter in the packaged application. Use [F01-05](phase01-subscriptions-and-notifications.md#f01-05--provider-feedback-quotas-and-reconciliation) accepted usage and [F04-03](phase04-customer-and-support-operations.md#f04-03--review-prove-ownership-and-activate-exactly-once)/[F04-06](phase04-customer-and-support-operations.md#f04-06--operate-the-customer-portfolio) for platform identity and original term.

**Dependency split.** Start seller and provider discovery in phase 01. This phase closes on provider-independent behavior and a disabled collection path. Continue through the two sponsored pilots without a live processor. Complete external finance and sandbox acceptance at [F06-09](phase06-continuity-and-production-acceptance.md#f06-09--provider-sandbox-and-external-reconciliation) after J15. No automatic conversion follows a trial, simulator result or checkout redirect.

## Offers and rights

### F05-01 · Approve and version the catalog

- [ ] An agreed quote matches the catalog, capacity enforcement and displayed total.

Reconcile the proposed organization pricing with the current platform-domain boundary. Record which platforms a contract funds, shared seats and usage, archive limits, plan revisions, currency, effective dates, included support, downgrade and excess policies. Make the site, calculator, wizard, admin and enforcement read one validated offer definition. Preserve accepted terms when prices change. Generate a mismatch check against [the application catalog](../../src/domain/plans.ts) and [site offers](../../website/offers.mjs).

Freeze quantities, price, discounts, credits, estimated tax, validity and currency precision for each quote. Use integer minor units and explicit rounding. Require renewed consent on a material change. Ignore client-supplied amounts. Test Launch, Team, Scale starting price and a negotiated quote at each capacity boundary. Maintain the single 360-hour trial across plan changes.

### F05-02 · Govern campaigns and funded access

- [ ] A promotion applies once and each sponsored platform stays separately funded and charge-free.

Separate operator permissions for issuing, revoking, redeeming and reconciling promotions. Bind eligible offer, verified recipient when restricted, start and end instants, total uses, distinct verified accounts and per-account limits. Preserve existing grants. Check one redemption per platform, concurrent use of the final allowance, expiry at confirmation, repeat requests, account changes and reversal after restore. Record the granted amount and rule version. Confirm first-month discounts once on the right invoice. Additional days extend service separately from trial eligibility.

Prepare distinct zero-recurring-charge Scale agreements for Relavium and LearnStack. Record funding owner, platform, approved scope, capacity, review and end dates, usage and renewal decision. Keep sponsorship separate from a trial, coupon or customer payment method. Exclude it from automatic collection and payment prompts. Confirm one sponsor's costs, renewal or closure cannot affect the other. Actual grants require the phase 06 decisions.

## Money and access

### F05-03 · Implement checkout and event reconciliation

- [ ] A replayed or out-of-order financial event cannot duplicate payment or entitlement.

Use the [provider contract and handoff](../product/billing-lifecycle.md#provider-handoff). Prepare create/resume checkout, hosted customer session or invoice, subscription lookup, change, cancellation, authenticated event ingestion and settlement reconciliation. Keep seller, geography, taxes, provider, customer terms, collection method and retry schedule pending the owner’s inputs. Isolate environments and keep payment credentials and card data outside the application.

Persist immutable references for acceptance, operation, attempt, invoice, payment, credit, dispute, settlement and entitlement. Deduplicate provider events, verify account, scope, currency and original operation, apply authoritative ordering and record compensating entries. Quarantine unmatched events. Reconcile timeouts before issuing another action. Test callbacks before redirects, duplicates, delayed confirmation, invalid evidence, mixed currencies, partial refunds, missing events and a crash between receipt and application. Require one effective entitlement per confirmed operation.

### F05-04 · Deliver customer and finance screens

- [ ] Customer and staff can explain past, current and upcoming amounts using only authorized data.

In Management show current rights, usage, payment history, outstanding invoices, protected receipts, next estimated amounts and explicit absence of scheduled payment. Explain quote expiry, payment action, failure, grace deadline, cancellation and effective dates. Restrict payment methods and financial exports to authorized accounts. In Admin provide finance-only queues for unpaid, disputed, unconfirmed, credited, refunded and settlement-mismatched items. Support sees permitted status and case reference only. Recheck each detail and download.

Rehearse opt-in conversion, renewal, cancellation racing renewal, nonpayment, recovery, plan change, partial credit, dispute, refund, reversal and closure. Give a clear path to resolve over-limit resources before downgrading. Preserve previously earned rights, existing incident communication, history, hostname custody, last administrators, withdrawal and privacy actions. Verify that settlement after retirement cannot reopen a platform. Use the [lifecycle rules](../product/billing-lifecycle.md#expiry-and-continuity).

### F05-05 · Measure cost and rehearse financial recovery

- [ ] Simulated statements reconcile after a restore and account for operating cost per platform.

Produce per-platform usage and cost statements for hosting, accepted messages, targets, storage, supplier charges, staffing and support. Reconcile period boundaries with the usage ledger including uncertain sends and zero-charge agreements. Compare provider totals, recorded money, issued invoices and entitlements. Assign discrepancies, display the last confirmed state and require an audited resolution. Test a missing settlement, provider outage, processor switch, isolated restore and duplicate historical replay. Verify no second charge, no lost withdrawal and no silent backfill of a payment.

Record expected contribution by package, procurement ceiling, staffing assumptions, review dates and response if costs exceed the proposal. Use the [pricing tests](../product/commercialization.md#unit-economics-and-pricing-tests). Keep estimates separate from actual invoices and pilot observations.

## Exit and reversal

Run J11–J14 with the simulator and [common checks](current.md#implementation-and-review). Reconcile a failed renewal while a separate support case is resolved without finance access. Demonstrate a sponsored account, a canceled trial and a restored ledger. Review the [external handoff](../product/billing-lifecycle.md#provider-handoff) and list missing owner inputs. Defer no adapter-independent engineering for lack of credentials.

If totals or access disagree, stop purchases and retries for the affected scope. Reconcile with the authoritative statement, apply a reviewed correction and verify customer readback before resuming. Preserve verified entitlements and public operations.

**Trace.** A2.2, A3.3, A5.3–A5.4 · J07, J11–J14, J16 · P5-OPS, P5-FINANCE, P7-PROVIDER, P7-TEAM, P7-ROLLOUT.
