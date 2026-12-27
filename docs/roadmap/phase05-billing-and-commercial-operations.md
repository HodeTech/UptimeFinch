# 05 · Billing and commercial operations

[Current plan](current.md) · Critical · Finance, product and integration · [Next phase](phase06-continuity-and-production-acceptance.md)

**Outcome.** A customer can review coverage, acknowledge an estimate and track changes without scheduling a payment. Finance can reconcile simulated movements, access and operating costs without altering service health. Sponsored platforms remain zero-charge.

**Owner scope · 23 December 2026 UTC.** [ADR-19](../decisions/19-zero-charge-agreements.md) controls this delivery. Use a private coupon to activate a separately authorized free Scale agreement. F05-03 covers synthetic event ordering and reconciliation. Checkout, payment execution, provider integration and actual provider records below are future requirements pending separate approval. The [handoff](../product/billing-lifecycle.md#provider-handoff) remains open.

**Complete and merged · 5/5 · 23 December 2026 UTC.** [PR 7](../evidence/phase05-commerce.md#merge-and-verification) merged F05-01 through F05-05 into Master at `f2869b2`. [Two deliveries and four review rounds](../evidence/phase05-commerce.md#scope-and-reviews) and [PR corrections](../evidence/pr-7-remediation.md) cover the no-payment scope. [Private coupon exercise](../runbooks/cx33-production.md#commercial-rehearsal) · [Commercial contract](../reference/contracts.md#commercial-operations-v1) · [Access](../reference/access.md#commercial-access). Pricing, any actual grant, release and external settlement remain separate decisions.

The [release promotion flow](../../src/release/promotions.ts) grants service days or records a first-month quote. The [commercial fixtures](../../src/services/commercial.ts) and [billing simulator](../../src/journey/billing.ts) exercise scenarios separately. The [packaged module](../../src/release/commerce/routes.ts) connects the commercial views to stored agreements. The [synthetic ledger](../../src/release/commerce/book.ts) accepts isolated fixtures only. Use [F01-05](phase01-subscriptions-and-notifications.md#f01-05--provider-feedback-quotas-and-reconciliation) accepted usage and [F04-03](phase04-customer-and-support-operations.md#f04-03--review-prove-ownership-and-activate-exactly-once)/[F04-06](phase04-customer-and-support-operations.md#f04-06--operate-the-customer-portfolio) for platform identity and original term.

**Handoff.** [F06-01](phase06-continuity-and-production-acceptance.md#f06-01--choose-the-runtime-from-measurements) compares runtime candidates using this package. The two sponsored pilots can proceed without a payment processor once separately authorized. External finance and sandbox acceptance belong to [F06-09](phase06-continuity-and-production-acceptance.md#f06-09--provider-sandbox-and-external-reconciliation) after J15 and owner approval. No automatic conversion follows a trial, simulator result or checkout redirect.

The merged scope below is historical. [ADR-22](../decisions/22-application-transfers.md) adds first-month application orders and bank confirmation in [PR 8, merged at `abb25c7`](../evidence/pr-8-remediation.md#merge-and-verification).

## Engineering contract

Apply the [shared conventions](current.md#technical-conventions). Keep customer access and invoicing separate. The [agreement module](../../src/release/commerce/sponsor.ts) runs beside [workspaces](../../src/release/workspaces.ts) and [promotions](../../src/release/promotions.ts). The original [schema](../../src/release/schema.ts) keys platforms and grants by domain. Resolve each existing domain to a verified durable platform before linking money. Do not merge agreements by hostname or email.

| Proposed record | Unique or immutable reference | Required result |
| --- | --- | --- |
| Offer and agreement | Catalog revision, currency, seller, funded scope, price basis, effective interval, contract revision | Freeze accepted terms. Show an amendment for any change. |
| Quote and consent | Quote ID, account, offer revision, inputs, exact minor-unit lines, expiry, accepting principal and time | Reject wrong scope, expired quotes and changed inputs at acceptance. |
| Purchase command | Agreement, operation ID and normalized intent | One provider operation across retries. No attempt starts on a browser return. |
| Provider inbox | Environment, merchant, provider event ID and payload digest | Store authenticated receipt before acknowledgement. A conflicting event enters review. |
| Financial ledger | Invoice, attempts, original money movement, adjustments and settlement references | Append immutable line items in original currency. Link every correction to its origin. |
| Entitlement and meter | Scope, agreement, interval and source operation. Distinct accepted usage reference per unit. | Apply once with an outbox event. Reconcile separately from payment attempts. |

**Transition.** Preserve [v12 restore validation](../../src/release/validate.ts) for legacy records. It requires `trialEnd = started + 1,296,000,000` and `until` to match a grant or trial. For v13 and v14, [term validation](../../src/release/operations/terms.ts) separates the original trial ceiling from the effective deadline. Without a grant, an approved reduction to 14 days must restore with `until` at day 14. Reject a restored `until` at day 15 for that corrected term.

Extend these checks for campaigns, sponsored and paid intervals with monotonic versions. Verify that a current owner and a historical beneficiary may differ after an approved transfer. Keep the original grant recipient and historical plan. Do not recalculate a past discount against the latest catalog. Update backup, restore and migration fixtures together before changing any entitlement writes.

### Commercial state transitions

The table specifies the eventual paid lifecycle. The current build records estimate acknowledgments and term requests. Only a confirmed eligible grant changes service. No purchase command, checkout or provider inbox ships in this phase.

| Event | Guard and mutation | Customer and operator outcome |
| --- | --- | --- |
| Accept quote | Compare price revision, expiry, concessions, scope, taxes and terms. Store consent and one purchase intent. | Pending confirmation. Keep existing rights. |
| Checkout returned or timed out | Reconcile by original intent. Never create a replacement on redirect or unverified timeout. | Show pending, provider action needed or finance review. |
| Authoritative paid period | Verify merchant, currency, amount, source operation and period. Append lines and apply entitlement once. | Show issued document and next renewal or an explicit end date. |
| Collection failed | Register failure and apply only a previously approved grace policy. Recheck newer settlement before restricting. | Show remedy, effective deadline and support route. Preserve verified continuity rights. |
| Cancel or downgrade | Record effective date and old agreement revision. Check usage before activation. Stop renewal according to the accepted policy. | Show confirmation, impact and outstanding documents. A stale success cannot reopen a retired account. |
| Refund, dispute or delayed credit | Reference original movement and currency. Bound cumulative reversal to the justified balance. Keep unresolved conflicts under review. | Display adjustments separately. Evaluate entitlement using the approved policy and notify the responsible role. |

For adapter tests persist a synthetic event containing environment, merchant reference, event ID, provider object version or authoritative retrieval reference, affected operation, amount, currency and period. Keep secrets and raw payment details outside the fixture. Include missing version, valid older state, conflicting duplicate, delayed effective date, partial refund and a zero-charge agreement.

## Offers and rights

### F05-01 · Approve and version the catalog

- [x] An agreed quote matches the catalog, capacity enforcement and displayed total.

**Integration inputs** [F04-06](phase04-customer-and-support-operations.md#f04-06--operate-the-customer-portfolio), [F01-05](phase01-subscriptions-and-notifications.md#f01-05--provider-feedback-quotas-and-reconciliation) · **Regression starting point** [commercial-agreements](../../tests/commercial-agreements.test.ts) · [release-workspace](../../tests/release-workspace.test.ts)

Use a single versioned source for [offers](../../website/offers.mjs), [enforcement](../../src/domain/plans.ts) and quote generation. Default to one funded platform domain per current pilot agreement. Keep an organization-wide ceiling and one seat pool for newly agreed multi-platform terms. Do not automatically pool unrelated domains or stack trials. Require an explicit signed-off commercial revision before changing existing terms. Treat Scale as quote-required until an exact amount is approved.

Reconcile the proposed organization pricing with the current platform-domain boundary. Record which platforms a contract funds, shared seats and usage, archive limits, plan revisions, currency, effective dates, included support, downgrade and excess policies. Make the site, calculator, wizard, admin and enforcement read one validated offer definition. Preserve accepted terms when prices change. Generate a mismatch check against [the application catalog](../../src/domain/plans.ts) and [site offers](../../website/offers.mjs).

Freeze quantities, price, discounts, credits, estimated tax, validity and currency precision for each quote. Use integer minor units and explicit rounding. Require renewed consent on a material change. Ignore client-supplied amounts. Test Launch, Team, Scale starting price and a negotiated quote at each capacity boundary. Maintain the single 360-hour trial across plan changes.

**Verification case.** A Team policy at USD 59.00 yields 5,900 minor units per month. Two pages on that platform share one 10-seat pool. A fourth page exceeds Team even if a previously cached calculator suggests it. Show a new quote without applying a charge.

### F05-02 · Govern campaigns and funded access

- [x] A promotion applies once and each sponsored platform stays separately funded and charge-free.

**Integration inputs** [F05-01](#f05-01--approve-and-version-the-catalog) · **Regression starting point** [release-workspace](../../tests/release-workspace.test.ts) · [commercial-agreements](../../tests/commercial-agreements.test.ts)

Reserve promotion capacity and bind the confirmation to the actor, current plan, campaign revision, recipient, deadline and quote. Commit a scoped redemption and concession in one transaction. Enforce the single-grant rule across aliases. Represent each sponsored agreement with no processor subscription and a separately reviewed funding period. Preserve entitlement changes and financial records on campaign revocation.

Separate operator permissions for issuing, revoking, redeeming and reconciling promotions. Bind eligible offer, verified recipient when restricted, start and end instants, total uses, distinct verified accounts and per-account limits. Preserve existing grants. Check one redemption per platform, concurrent use of the final allowance, expiry at confirmation, repeat requests, account changes and reversal after restore. Record the granted amount and rule version. Confirm first-month discounts once on the right invoice. Additional days extend service separately from trial eligibility.

Prepare distinct zero-recurring-charge Scale agreements for Relavium and LearnStack. Record funding owner, platform, approved scope, capacity, review and end dates, usage and renewal decision. Use a private code solely to confirm the funding agreement. Keep sponsorship separate from trials, ordinary promotions and customer payment methods. Exclude it from automatic collection and payment prompts. Confirm one sponsor's costs, renewal or closure cannot affect the other. Actual grants require the phase 06 decisions.

**Verification case.** A proposed 25% Team concession reduces the first 5,900-unit base by 1,475 to 4,425 before taxes. Retry confirmation at the same reference, then quote the next month. Expect one redemption and an undiscounted next base. A sponsored customer sees zero due and no checkout.

## Money and access

### F05-03 · Reconcile synthetic events

- [x] A replayed or out-of-order synthetic event cannot duplicate a movement or create an entitlement.

**Integration inputs** [F05-01](#f05-01--approve-and-version-the-catalog) · **Regression starting point** [journey-operations](../../tests/journey-operations.test.ts) · [commercial-agreements](../../tests/commercial-agreements.test.ts)

**Delivered.** [Synthetic reconciliation](../evidence/phase05-commerce.md#statements-and-recovery) checks known scope, source, period and amounts, records pending evidence, resolves conflicting events and replays ordered movements without changing service.

**Future payment scope, excluded by the owner.** Define provider methods to create or resume checkout, fetch authoritative subscription and invoice state, request change or cancellation, verify an event and retrieve settlement lines. Persist pending intent before vendor I/O. Require a restricted callback ingress separate from signed-in customer operations. Verify the provider envelope before normalization. Resolve merchant and scope locally, persist the event, then acknowledge. Use a reconciliation task for missing, uncertain or out-of-order outcomes.

Use the [provider contract and handoff](../product/billing-lifecycle.md#provider-handoff). Prepare create/resume checkout, hosted customer session or invoice, subscription lookup, change, cancellation, authenticated event ingestion and settlement reconciliation. Keep seller, geography, taxes, provider, customer terms, collection method and retry schedule pending the owner’s inputs. Isolate environments and keep payment credentials and card data outside the application.

Persist immutable references for acceptance, operation, attempt, invoice, payment, credit, dispute, settlement and entitlement. Deduplicate provider events, verify account, scope, currency and original operation, apply authoritative ordering and record compensating entries. Quarantine unmatched events. Reconcile timeouts before issuing another action. Test callbacks before redirects, duplicates, delayed confirmation, invalid evidence, mixed currencies, partial refunds, missing events and a crash between receipt and application. Require one effective entitlement per confirmed operation.

**Verification case.** Receive paid before checkout return and a later duplicate callback after the customer cancels renewal. One invoice and one confirmed period remain. An unknown merchant, different amount, duplicate ID with different content or unrelated scope creates no grant. Use the simulator here. Repeat against the selected sandbox in F06-09.

### F05-04 · Deliver customer and finance screens

- [x] Customer and staff can explain past and current amounts and verify that no upcoming payment is scheduled using only authorized data.

**Integration inputs** [F05-02](#f05-02--govern-campaigns-and-funded-access), [F05-03](#f05-03--reconcile-synthetic-events), [F04-07](phase04-customer-and-support-operations.md#f04-07--resolve-support-cases-across-both-portals) · **Regression starting point** [journey-operations](../../tests/journey-operations.test.ts) · [portal-experience](../../tests/portal-experience.test.ts)

Expose paginated current, past, upcoming and action-needed views. Read projected statements with amount, ISO currency, state, effective UTC period, source and calculation date. Reauthorize the document at download time. Require current agreement version and explicit confirmation for changes and cancellation. Keep an active term until its agreed end. Model renewal failure, grace, hold and recovery as commercial transitions. Never set measured health from a finance action.

In Management show current rights, usage, payment history, outstanding invoices, protected receipts, next estimated amounts and explicit absence of scheduled payment. Explain quote expiry, payment action, failure, grace deadline, cancellation and effective dates. Restrict payment methods and financial exports to authorized accounts. In Admin provide finance-only queues for unpaid, disputed, unconfirmed, credited, refunded and settlement-mismatched items. Support sees permitted status and case reference only. Recheck each detail and download.

Rehearse opt-in conversion, renewal, cancellation racing renewal, nonpayment, recovery, plan change, partial credit, dispute, refund, reversal and closure. Give a clear path to resolve over-limit resources before downgrading. Preserve previously earned rights, existing incident communication, history, hostname custody, last administrators, withdrawal and privacy actions. Verify that settlement after retirement cannot reopen a platform. Use the [lifecycle rules](../product/billing-lifecycle.md#expiry-and-continuity).

**Verification case.** Issue a renewal failure, repeated recovery and partial credit. The customer and finance views agree on the simulated adjustments. Both show no scheduled payment (`scheduledPayment: null`). Support can reference the case but cannot infer the amount from filters, totals, downloads or error copy. Existing incident and withdrawal routes stay reachable.

### F05-05 · Measure cost and rehearse financial recovery

- [x] Simulated statements reconcile after a restore and account for operating cost per platform.

**Integration inputs** [F05-04](#f05-04--deliver-customer-and-finance-screens), [F04-08](phase04-customer-and-support-operations.md#f04-08--migrate-export-and-leave-safely) · **Regression starting point** [commercial-agreements](../../tests/commercial-agreements.test.ts) · [journey-safeguards](../../tests/journey-safeguards.test.ts)

Reconcile by merchant, agreement, provider period and original currency. Separate gross captures, refunds, fees, dispute movements and adjustments from deposits. Carry timing differences as unresolved balances with owner and next check. Compare the issued document, processor and bank or sandbox statement with entitlements. Track reserved and accepted delivery usage separately. Commit corrections through the original operation history.

Produce per-platform usage and cost statements for hosting, accepted messages, targets, storage, supplier charges, staffing and support. Reconcile period boundaries with the usage ledger including uncertain sends and zero-charge agreements. Compare provider totals, recorded money, issued invoices and entitlements. Assign discrepancies, display the last confirmed state and require an audited resolution. Test a missing settlement, provider outage, processor switch, isolated restore and duplicate historical replay. Verify no second charge, no lost withdrawal and no silent backfill of a payment.

Record expected contribution by package, procurement ceiling, staffing assumptions, review dates and response if costs exceed the proposal. Use the [pricing tests](../product/commercialization.md#unit-economics-and-pricing-tests). Keep estimates separate from actual invoices and pilot observations.

**Verification case.** For a synthetic USD capture of 5,900, a 1,000 refund and 200 fees, expect a 4,700 payout absent other movements. Simulate a 4,600 payout. Hold the unexplained 100 for reconciliation and retain customer rights. Restore and replay the same batch without another adjustment.

## Provider handoff and failure handling

Define adapter outcomes as confirmed, refused, pending or unknown. Unknown suspends repeat collection until an authoritative lookup resolves it. Capture the seller, markets, payment mechanism, callback guarantee, precision and tax rules, retry schedule, refund authorization, grace, evidence retention and dispute owner using the [handoff table](../product/billing-lifecycle.md#provider-handoff). Do not derive financial policy from sample amounts. Compare the exact sandbox and live merchant identifiers by environment without copying credentials into evidence.

Require a reviewed transition policy before reducing access on nonpayment. In particular, the installed pilot removes its snapshot at expiry. The [Phase 04 rehearsal](../evidence/phase04-operations.md) allows an existing verified public snapshot for at most 24 more hours while proof stays current. Carry the F04-06 commercial restriction and public-retirement decisions into paid conversion. Require evidence of the new behavior before enabling payment effects. Continue to invalidate unauthorized hosts, stale proofs and withdrawn content immediately. Verify disputed payment, retired page and approved grace independently.

## Exit and reversal

Run J11–J14 with the simulator and [common checks](current.md#implementation-and-review). Reconcile a failed renewal while a separate support case is resolved without finance access. Demonstrate a sponsored account, a canceled trial and a restored ledger. Review the [external handoff](../product/billing-lifecycle.md#provider-handoff) and list missing owner inputs. Defer no adapter-independent engineering for lack of credentials.

If totals or access disagree, stop purchases and retries for the affected scope. Reconcile with the authoritative statement, apply a reviewed correction and verify customer readback before resuming. Preserve verified entitlements and public operations.

**Trace.** A2.2, A3.3, A5.3–A5.4 · J07, J11–J14, J16 · P5-OPS, P5-FINANCE, P7-PROVIDER, P7-TEAM, P7-ROLLOUT.
