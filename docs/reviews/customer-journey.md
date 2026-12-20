# Review of the website and portal journey

**2026-12-20 · Design and local changes on development.** Baseline `01e77a2` and [private deployment](helsinki-uat-2026-12-20.md) at `ec6216f`. The owner requested a new customer-led experience, a single 15-day trial per customer and platform, and ordered delivery including the outstanding commercial work. This is a repository inspection and a synthetic design walkthrough. No customer interviews or new deployment were performed.

## What a new customer encounters

| Finding at baseline | Consequence | Disposition |
| --- | --- | --- |
| [Pricing](../../website/pricing.mjs) and the plan finder led to an email draft. [FAQ](../../website/questions.mjs) and the offer described an invitation-based two-week term. | Choosing a package gave no view of setup, when the term begins or what to prepare. | Corrected the offer, homepage, FAQ, comparison and finder. Each plan now has an EN/TR walkthrough and pilot contact. P1 implements a qualified signup destination, P7 opens it by approved audience. |
| [Sign-in](../../src/web/staff-session.ts) supports invited staff. Current test access also needs separate preview credentials. | A new buyer cannot create an account independently. The test handoff is unsuitable as the commercial journey. | [P1](../roadmap/commercial-readiness.md#p1--website-and-verified-accounts) adds verified applicant identity, QR and manual setup, resume and recovery. Preserve private UAT protection. |
| [Customer setup](../../src/web/customer-setup.ts) requires an existing page. The [workforce queue](../../src/web/platform.ts) starts with a manually pasted manifest and a reference. | The wrong person starts the workflow and the customer lacks a pre-approval authority boundary. | P2 and P3 add the applicant record, wizard, validated import, decision evidence, automatic queue and independent approval. Keep existing operator requests distinct during cutover. |
| [Workforce UI](../../src/web/platform.ts) lists up to 30 setup requests and uses a platform administration grant. | An operator cannot follow the whole customer lifecycle, assign support cases or find expiring agreements through a scoped portfolio. | [P3 and P5](../product/portal-workspaces.md#admin-portal) separate operational roles, queues, redacted fields, approvals and reconciliation. |
| Existing [staff tools](../../src/web/staff.ts) and the [commercial view](../../src/web/commercial.ts) expose parts of the desired operation. The hosted reader is a fixed export. | A successful preview cannot demonstrate the complete customer-to-reader, billing or delivery journey. | P4 introduces task-based daily work and a dynamic isolated test candidate. P5 adds lifecycle and support. P6 supplies external evidence. |
| [Commercial terms](../../src/services/commercial.ts) have sponsor and paid fixtures. The [reader trial marker](../../src/services/release.ts) protects opening rehearsals. | Neither implements a customer trial clock or confirms a payment. | Introduce a purpose-specific claim and a separate financial ledger. [Payment provider details](../product/billing-lifecycle.md#provider-handoff) gate P7 integration. |

## Design walkthrough

Use the [local build instructions](../product/customer-journey.md) to follow the Turkish website into the sample account. Open the [interactive Turkish storyboard](../product/portal-preview.html) from the checkout. It uses local example screens with simulated role changes. It stays outside the static marketing build. The approval and billing examples produce no real effects.

1. Select Launch, continue through the sample verified account, choose **JSON örneğini dene**, repair the missing label and submit. Only the application can be edited.
2. In **Görünüm**, choose **UptimeFinch · İnceleme**, request a correction, then return to **Müşteri · Başvuru**. Submit the updated version. Verify that the reference survives and the revision changes.
3. Switch back to review. Simulate the independent decision, then inspect **Müşteri · Yönetim**. Check seat reservations, language preview, public readiness and absence of a scheduled charge.
4. Inspect **UptimeFinch · Müşteriler**, trial dates, role-specific finance and support examples. Reset to try another plan. The scene selector is a prototype control. Actual role switches require distinct authority and sessions.

## ADR and consistency review

| Decision under stress | Resolution |
| --- | --- |
| One customer uses different email accounts, or two genuine products share a domain. | Match the verified party and platform lineage. Review ambiguity without disclosure. Enforce atomic uniqueness and restore reconciliation. A newly registered domain alone cannot prove uniqueness. |
| Review is slow, an approval races an edit or placement succeeds but acknowledgment is lost. | Consume no time before private access. Version the decision, serialize edits and approval at management and resume the original placement. Compare the immutable hard end to UTC instants. |
| A support request asks for more time or an account is transferred. | Correct an active trial only within its initial cap. A separately funded sponsorship cannot silently become a repeat trial. Preserve verified lineage on transfer. |
| Three Launch seats, two administrators and independent publishing create a bootstrap problem. | Permit one-person private setup. Use distinct unfilled duty references, an independently approved initial roster, reserved invitations and an explicit production hold until staffing and custody pass. |
| The file requests an endpoint or assigns an owner. | Static validation never makes a request or grants authority. Require independent target authorization and a dedicated observer. A check is diagnostic only. |
| A portal, sender, processor or customer application is unavailable. | Keep independent reading, safe emergency communication and privacy actions. Preserve unknown intervals. Reconcile uncertain effects before retry. |

[ADR-11](../decisions/11-customer-applications-and-trials.md) remains proposed. Open evidence includes platform matching and retention approval, staffing and recovery for small teams, provider and commercial terms, live target permissions, assistive-technology trials and production isolation. See [J01–J16](../roadmap/verification.md#commercial-journey-cases) for tests required during implementation.

## Local evidence

- `npm run check` passed type checking, lint and all 160 application tests. These cover the existing reference runtime.
- `node website/build.mjs` and `node --test website/check.mjs` built 18 localized HTML files and passed 11 tests. Coverage includes reciprocal languages, links, offer duration, preview boundaries and returning to the selected plan.
- The offline Turkish build passed 12 plan handoffs from pricing cards and the calculator across 320 and 1280 pixels. An unknown or repeated plan returned to selection. File-mode font preloading was removed from this copy after Brave rejected the extra preload. The repeat run completed without failed or external requests.
- Local Brave inspection used 12 website pages at seven widths from 320 to 1440 CSS pixels. The plan finder routed Launch, Team, Scale and custom capacity correctly. The plan survived a language switch. Keyboard details and a no-script plan selection worked. Manual inspection corrected an open-step indicator.
- Local Brave exercised 18 prototype states at 320 and 1280 CSS pixels, including correction, second review, seat counts and the language switch. Automated axe-core checks at both widths for the 12 website pages and 18 prototype states reported no violations under the selected WCAG A/AA tags. These ad hoc browser checks used a disposable local harness. They do not demonstrate real authorization, a working payment provider, actual accessibility for users or production performance.
- `npm run onboarding:check -- --rehearse fixtures/onboarding/relavium.json fixtures/onboarding/learnstack.json` exercised the existing parser with two local pages, 22 stored observations, 22 duplicate receipts and zero sends.
- No product database, wire contract, real issuer, payment gateway, public site or Helsinki service changed. Revert the website sources and rebuild the static preview to reverse this change. For future activation rollback follow [ADR-11](../decisions/11-customer-applications-and-trials.md#alternatives-and-reversal) and [billing recovery](../product/billing-lifecycle.md#expiry-and-continuity).
