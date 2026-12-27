# ADR-22 · Application checkout and transfer approval

**25 December 2026, Istanbul · Accepted for local engineering.** Decision owner Cemil ILIK requested [application transfers](../reviews/owner.md#application-transfers). This succeeds [ADR-19](19-zero-charge-agreements.md) for new application checkout. [Access](../reference/access.md#commercial-access) · [Contract](../reference/contracts.md#application-checkout-v1) · [Local review](../reviews/portal-experience.md#application-checkout-and-workforce-menus)

## Decision

Customers need to see the amount before committing and retain an unambiguous reference after submission. Use the existing application identity, catalog and campaign limits. Keep the payment decision separate from technical review and public opening.

- Reserve a percentage coupon for up to five minutes. Recalculate at submission. Require an explicit decision at the displayed price. Never silently charge list price when a discount expires.
- Use the standard USD monthly price before tax, including USD 199 for standard Scale. Custom quotes remain separate. Cover one calendar month after the existing 15-day trial, starting the trial at private readiness. Preserve the original trial clock and require explicit future renewal. The price and period are engineering choices for this implementation.
- A positive order waits for bank credit verification. A zero order skips only that step. A distinct explicit workforce `admin` duty covers all application transfers. `finance` retains exact domain scope. No existing staff or customer administrator acquires global authority by default.
- Keep orders, confirmations and initial periods immutable and covered by the independent continuity checkpoint. A correction retains the original price, plan and domain. Earlier submitted revisions retain their original terms. A new submission after migration uses checkout.
- The application campaign and verified Scale sponsorship have different lifetimes. Keep the latter in billing after approval. Do not use general coupons as continuing funding.

### Local clarification · 27 December 2026 UTC

The [checkout contract](../reference/contracts.md#application-checkout-v1) now limits the reservation for a positive unmatched order to seven days from first submission. An edit cannot reset that interval. Closure keeps the reference and returns campaign capacity. This interval is a local engineering decision pending finance acceptance. Preserve positive confirmations and full discounts. See the [change record](../evidence/security-maintenance.md).

## Alternatives and consequences

Opening a workspace from a payment return page would make a client navigation event authoritative. Instead the review queue consumes the server-side clearance decision. Keep the agreement, reference, currency, minor units and decision stable when adding another payment method. A future provider needs a separately verified server event, durable duplicate suppression and reconciliation of settlement, disputes and refunds before activation. No card fields, provider credentials, webhooks or bank integrations ship here.

A later rejection of a paid application needs human reconciliation by reference. Bank routing, taxes, refund policy and reconciliation need business verification before taking money. Keep the [shared host](20-shared-cx33-preparation.md) under its existing maintenance decision and preserve the mail hold. Follow the [migration and reversal procedure](../runbooks/cx33-production.md#application-checkout-rehearsal) with isolated evidence.
