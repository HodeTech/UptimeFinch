# Phase 05 · Commercial operations without collection

**23 December 2026 UTC · Complete and merged into Master at `f2869b2`.** [Owner scope](../reviews/owner.md#phase-05-without-payment) · [ADR-19](../decisions/19-zero-charge-agreements.md) · [Phase tasks](../roadmap/phase05-billing-and-commercial-operations.md) · [Rehearsal](../runbooks/cx33-production.md#commercial-rehearsal). All participants and amounts in the checks were synthetic. No real agreement, invoice, supplier call, payment, subscriber email, host opening or deployment resulted.

## Merge and verification

[PR 7](https://github.com/HodeTech/UptimeFinch/pull/7) merged `development` at `c815ffb` into [Master at `f2869b2`](https://github.com/HodeTech/UptimeFinch/commit/f2869b2f89cc33a00d003900fd114daf50335247) at 20:52:12 UTC on 23 December 2026 (23:52:12 in Istanbul). Both commits have Git tree `d5c67c553691550c606da2511d52485b9c71019b`. The sole inline review thread was resolved. The [PR follow-up](pr-7-remediation.md) covers recovery through platform v18, financial history, exact event fields and standalone website builds. This closes F05-01 through F05-05 under the no-payment decision.

| Revision and check | Observed result |
| --- | --- |
| `c815ffb` · [PR validation](https://github.com/HodeTech/UptimeFinch/actions/runs/51431435536) | Validation and packaging passed. The [LCOV artifact](https://github.com/HodeTech/UptimeFinch/actions/runs/51431435536/artifacts/17705830418) matched its recorded digest. Of 57,773 mapped lines across 249 files, 55,220 were covered (95.58%), including all 65 mapped lines of the shared catalog module. |
| `c815ffb` · [PR analysis](https://github.com/HodeTech/UptimeFinch/runs/158927479321) | SonarCloud passed the quality gate with 67 new issues and zero security hotspots. The optional LCOV import was skipped. SonarCloud reported 0% coverage on new code. |
| `f2869b2` · [Master validation](https://github.com/HodeTech/UptimeFinch/actions/runs/51435453811) | The regression suites, 18 static pages and 125 automated accessibility scans passed. The [release archive](https://github.com/HodeTech/UptimeFinch/actions/runs/51435453811/artifacts/17706936052) matched its recorded digest. Its 14,551,040-byte `production.tar` identified the merge revision. All 70 manifest entries and the [platform v18 and journal v4 fingerprints](../runbooks/cx33-production.md#fingerprints-for-isolated-comparison) matched. Deployment was skipped. |
| `f2869b2` · [Master analysis](https://github.com/HodeTech/UptimeFinch/runs/158941900640) | GitHub marked the check cancelled. SonarCloud reported a failed analysis without a cause or annotations. |
| Local verification | On the PR head the coverage run passed 752 tests, the production build packaged 70 files and the isolated Docker checks passed. On the merge, `npm run check` passed type checking, lint and all 752 tests with none skipped. |

[P1-UAT](../roadmap/current.md#acceptance-register) remains blocked. The SonarCloud administrator should inspect the failed task, confirm a successful Master analysis and verify [PR coverage import](../runbooks/journey.md#quality-and-release-evidence). Review the reported issues and record owner UAT separately.

The last recorded private CX33 installation is `87787ee`. Before any activation, qualify the [existing store transition](../runbooks/cx33-production.md#existing-stores-before-helper-installation) and the [customer checkpoint](../runbooks/cx33-production.md#customer-checkpoint-and-reconciliation) in isolation. [F06-01](../roadmap/phase06-continuity-and-production-acceptance.md#f06-01--choose-the-runtime-from-measurements) is the next engineering decision.

## Scope and reviews

Starting revision `a78d2f4` followed the Phase 04 merge. Review of the catalog, campaign, billing, support, continuity and measurement contracts preceded implementation. The reviewed [decision](../decisions/19-zero-charge-agreements.md) at `8820a58` separated sponsored access from discounts and reserved real collection for a future owner decision. Each delivery had two independent review rounds with a fresh group in the second round.

| Delivery | First round and correction | Second round and correction |
| --- | --- | --- |
| F05-01–02 · `3e619e8` | `1847e8c` checked owner and issuer generation, replacement codes, custody, readiness before opening, renewal gaps and keyboard access. | `a2fd742` addressed competing confirmations, shared campaign caps, support scope, transferred accounts and offer comparisons. |
| F05-03–05 · `15e768f` | `9da6c7a` addressed duplicate aliases, repeated concessions, late settlement, reservations, stale reports, filtered review queues, review disposition and restored approvals. | `d831d26` covered zero-total periods, refunds after deposit, contradictory periods, late accepted messages, revoked reviewers, historical access and cleanup after 90 days. `e0a9f34` compares packaged signed-out replies across known and unknown scopes. |

## Offers and service

[Catalog](../../src/domain/catalog.json) revision `2026-12-23.1` feeds the site, calculator, application limits and estimate snapshot. Preserve the legacy plan projection used for existing onboarding revisions. Explicit estimates record USD cents, half-up rounding, one funded platform, its allowances, archive and support policy, zero credits and unknown tax. Scale needs an exact staff estimate before customer acknowledgment. Existing pilot terms and the original 360-hour trial stay intact. A verified organization can share seats, page and source capacity. Funding, usage ledgers and consent stay scoped to the platform.

- [Application tests](../../tests/release-commerce.test.ts) exercise different owners, one free platform before opening, independent deadlines, expired preview, lost response, revoked authority, an accepted stop and an authorized extension. The private code is displayed once. A normal 25% Team campaign reduces 5,900 to 4,425 for one simulated period. The following base returns to 5,900. A 100% concession records a zero-value confirmation without a capture. [Workspace tests](../../tests/release-workspace.test.ts) exercise concurrent final use and revocation.
- The owner sees zero scheduled payment. Financial records require separately delegated access. A change request retains the effective date and becomes historical on a superseding agreement. A reserved private page prevents an incompatible downgrade until expiry. A change in service eligibility wakes due monitoring work while preserving the interruption. Two separate expired intervals remained outside eligible slots after extension. Unknown time, public health policy and editorial facts retain their original meaning.
- A funded term has a specific end and a review date 14 days earlier. There is no implicit conversion. Use new, independent funding for each extension. Real Relavium and LearnStack grants, hosted custody and first-period acceptance remain with F06-07 and F06-08.

## Statements and recovery

[Commercial contract](../reference/contracts.md#commercial-operations-v1) · [Access](../reference/access.md#commercial-access) · [Recovery data](../architecture/data.md#commercial-records). Customer acknowledgments create no purchase intent. The local [book](../../src/release/commerce/book.ts) models an unavailable source by withholding an ordinal. It rejects other merchants, currencies and domains. It does not call a processor or write an entitlement.

1. Persist an event before applying it. Deliver a later movement first and pause at a gap. An exact duplicate or alternate ID for the same movement has one financial effect. A conflicting reused ID enters review. A reviewed exclusion consumes the inconsistent ordinal with unchanged amounts. A future failure starts its simulated three-day grace no earlier than period start. Cancellation clears dormant grace.
2. The simulated capture of 5,900 less a refund of 1,000 and fees of 200 leaves 4,700. A deposit of 4,600 left 100 outstanding. A staff member took the review. A stale platform copy failed against the independent ledger. On the matching checkpoint a repeated capture was a duplicate. A separate deposit of 100 balanced the statement. A second reconciliation applied zero rows. Team, commercial, term, cost and statement validators ran on the recovered copy.
3. A later refund can require a negative settlement adjustment. The paired debit cannot exceed the previous deposits. Finance retains scoped readback and can settle historical movements after sponsorship or retirement. A new capture cannot reopen service. Accepted team decisions still validate after the 91-day cleanup test.
4. Finance can compare a frozen report with its UTC month's accepted usage, including late confirmations. Reservations consume capacity and contribute zero message cost. A late reconciliation changed an example from $42.15 to $42.16. Management could not see internal supplier or cost details.

## Planning amounts

These are 30-day estimates using the [20 December model](../research/commercial-costs.md#calculation) and [pricing tests](../product/commercialization.md#unit-economics-and-pricing-tests). No price or spend was approved. For the two sponsored platforms, $60.30 pooled infrastructure and email plus 20% reserve gives $72.36. Allocating half to each for this example and adding 12 support minutes per platform at $60/hour gives $48.18 each. Expected combined contribution at zero revenue is **−$96.36**. Replace the equal split with measured allocations at review.

For a future paid comparison only, use the model's illustrative 5% plus $0.50 transaction cost, a 55% contribution target and typical support time. The ceiling below is the remaining amount for infrastructure including reserve, accepted messages, targets, storage, suppliers and additional staffing. It is a planning limit per platform. There are no actual transaction fees in this release.

| Example | Reference base | Support minutes | Cost ceiling after support and fee | Contribution at ceiling |
| --- | ---: | ---: | ---: | ---: |
| Launch | $19 | 2 | $5.10 | $10.45 |
| Team | $59 | 7 | $16.10 | $32.45 |
| Scale starting estimate | $199 | 18 | $61.10 | $109.45 |

The [cost form](../../src/release/commerce/resources.ts) uses integer cents for hosting, other suppliers, each scoped probe target and each GiB of brand assets. It estimates staff and support at $1 per minute and accepted messages at $0.10 per thousand. Do not double count a supplier allocation already included in hosting. Keep onboarding and emergency work separate. Finance and Operations should revisit the model by 22 January 2027 or before any funding or procurement decision, whichever comes first. If the projected cost exceeds the ceiling, review allocation, writes, staffing and capacity before extending the offer. Keep existing service and incident handling intact.

## Verification and limits

These results describe the initial delivery. See [PR 7 follow-up](pr-7-remediation.md) for the later checks.

- `npm run check` and `npm run coverage` passed 737 tests with zero skips. Coverage mapped 54,622 of 57,196 lines across 247 files (95.50%). Website build and 16 website tests passed.
- `npm run check:release` passed 18 static pages and 125 accessibility scans. `check:ui` covered signup and correction across three plans in English and Turkish at 320 and 1,280 pixel widths. The staff plan comparison used Launch in Turkish. `check:customer` covered the finance cost form, isolated coupon issue, keyboard preview and confirmation, with the narrow Turkish journey run without JavaScript. Layout checks included text enlargement. These exercises used a local browser and synthetic sessions.
- `npm run build:production` packaged 70 files at `e0a9f34`. `bash infra/release/verify.sh` passed locally in Docker. It checked the v17 inventory, unauthorized reads, independent removal and reader, restart, checkpoint restrictions, failure and rollback paths. The populated synthetic statement recovery used the TypeScript release store and ledger. The initial packaged harness checked the migration and an empty event table in a separate disposable database. The changes through `5edfb79` after this package were documentation only.
- The deployed pilot remains unchanged. Hosted load, assistive technology participants, real invoices, processor outages or switching, checkout, provider qualification, external mail and commercial acceptance were outside the exercise. The [merge checks](#merge-and-verification) record subsequent remote results. [Acceptance register](../roadmap/current.md#acceptance-register) and the [HodeMail hold](../integrations/hodemail.md) still apply.

For release review validate the checkpoint reader, journal and ledger before any writer change. Require compatible migration tools and use isolated copies. On failure keep the hold, compare accepted deadlines and movement ordinals, preserve withdrawals and correct forward. A hosted release needs a separate owner decision.
