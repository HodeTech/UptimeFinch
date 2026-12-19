# StatusTide commercial product proposal

**For HodeTech · 2026-12-20.** Prepare StatusTide as a hosted commercial product. Relavium and LearnStack are the first internal customers. Each receives the highest package at no charge under the HodeTech campaign. This direction is recorded in the [owner register](../reviews/owner.md#commercial-product-direction--2026-12-20). Packages, prices, limits and commercial launch criteria below are proposals. See the [competitive evidence](../research/commercial-market.md), [customer and operator standard](commercial-operations.md) and [delivery plan](../roadmap/commercial-readiness.md).

## Who would buy it

Start with small B2B SaaS and API teams that operate several customer-facing journeys with a small engineering rotation. The buyer is usually a founder, platform lead or support lead. The person doing setup needs a short path from their first check to a correctly branded page. The responder needs to publish when the affected application or its login is unavailable. Customers need dated information about the specific capability they rely on.

Use Relavium and LearnStack to test two materially different signal models. Relavium can demonstrate a healthy gateway alongside an affected model family. LearnStack can demonstrate a classroom join disruption alongside healthy enrollment and lesson content, with privacy suppression for small cohorts. Keep school- or account-specific status out of the first commercial offering pending independent privacy and access review.

Suggested product message: **Publish accurate service status when your product is having an outage. Give customers the details they need and updates for the services they follow.** Demonstrate dated evidence, explicit unknown intervals, scoped notifications, independent communication and a setup that can be reviewed in version control. Cheap uptime monitoring and free status pages are established alternatives. Compete on the quality of the explanation and continuity under failure.

## Proposed offer

Charge monthly per customer organization for included operating capacity. A product or environment can have more than one approved page when the audience requires it. Count public pages, registered targets and series, verified subscribers and accepted outbound email independently. Keep public reading independent of billing usage. All quotes below are USD pricing hypotheses before any applicable tax or negotiated terms.

| Feature or monthly limit | Launch · **$29** | Team · **$79** | Scale · **from $199** |
| --- | --- | --- | --- |
| Intended team | One small product team | Several services or products with shared operators | Larger teams with access and audit requirements |
| Active pages and verified customer host bindings | 1 public page, 1 binding | 3 public pages, 3 bindings | 10 pages, 10 bindings, with one private page within the limit after qualification |
| Components per page · staff seats per organization | 15 · 3 | 35 · 10 | 50 · 25 |
| External HTTP targets · registered aggregate series | 5 · 10 | 15 · 30 | 35 · 60 |
| Verified subscriptions across pages · accepted emails per month | 250 · 2,000 | 2,000 · 15,000 | 10,000 · 60,000 |
| Public daily measurements · editorial archive | 90 days · 90 days | 90 days · up to 365 days | 90 days · up to 365 days, with qualified export |
| Branding | Own domain, logo and reviewed palette | Remove StatusTide badge, shared organization theme | Managed brand variants across approved pages |
| Routine operations | Bilingual page, component groups, scheduled maintenance, incident and correction timeline, scoped verified email, current-state JSON, staff MFA, audience-safe audit and fallback | Launch plus saved incident templates, approval queues, usage and delivery reports, public feed and staged scoped chat/webhook adapters after qualification | Team plus audit and evidence export, SAML staff sign-in and separately authorized private pages after their own acceptance |
| Support | Business-hours support, published coverage | Prioritized business-hours support and guided onboarding | Quoted support scope, migration assistance and invoicing. Contractual SLA only after validation and approval. |

Two independent scheduled HTTP votes per minute and the same M1 semantics are the proposal for all plans. A managed emergency bulletin is included separately from the customer's host allocation. Data residency options, private runner networks, SCIM, custom sender domains, additional private audience controls and contractual availability require qualification before quoting. Existing retention remains governed by the [data policy](../architecture/data.md#retention-proposal). Longer display and exports use approved content and require support in the reader and lifecycle. Stable history and old consent links need continuity on a downgrade.

Use an invite-only 14-day trial with synthetic data or verified, bounded targets in an authorized environment. Require explicit choice before paid conversion. Launch the paid beta with **Team** and limited assisted onboarding. Quote the qualified capabilities in each beta offer. Make Launch self-serve after setup time and support effort validate its economics. Consider a permanent free plan only after measuring usage abuse, support and conversion. Offer Scale once the advanced controls pass acceptance. The Scale entitlement can be assigned to the internal organizations before every Scale feature is generally available. Show feature availability separately for those workspaces. Defer annual discounts and automated overages until actual costs and retention are measured.

## Internal HodeTech campaign

Give Relavium and LearnStack separate customer workspaces and separate operational scopes. HodeTech sponsors both. Use the same versioned Scale entitlements, quotas, approval flows and product setup as a paid Scale customer. Apply an auditable **100% reduction of the standard recurring package price**. Use an internal sponsorship record independent of the payment provider. No card, collection request or public coupon is needed. Include approved additions separately under their funding owner.

The recommended campaign remains active while a workspace is an approved HodeTech beneficiary. Review ownership and budget periodically. Capture organization ID, plan revision, funding owner, effective interval and change reason. Removal or a change in affiliation needs a reviewed transition. Keep the workspace out of paid acquisition and recurring revenue metrics. Meter its cost and support time so free internal usage provides useful evidence for paid pricing. Keep incident details, contact lists, credentials and roles scoped to the owning workspace. HodeTech financial reporting may use summarized usage across the two. Read the [billing and entitlement standard](commercial-operations.md#plans-billing-and-entitlements).

## Unit economics and pricing tests

These are 30-day **planning scenarios** for a shared hosted runtime. The earlier [reference pilot model](../research/cost.md) sizes a narrow measurement rehearsal and excludes most commercial overhead. It remains useful as infrastructure input. For commercial pricing, allocate shared infrastructure to the actual paying and sponsored mix. Include the hours somebody spends helping the customer.

One target at two locations generates up to 86,400 observations in 30 days. One complete push series per minute generates up to 43,200. The plan maxima above imply **0.864M**, **2.592M** and **5.616M** observations respectively, before retries, maintenance or overload controls. The normal intake model should verify both routine concurrency and recovery bursts. A million cached public reads and a million accepted observations cost different amounts.

Commercial sensitivity model in USD:

- **Assumed variable allocations:** $0.60 per external target per month, $0.15 per push series, and $2/$5/$12 per organization for allocated snapshot, storage, identity and observability baseline. These are planning inputs. Replace them with measured costs from the selected runtime.
- **Email:** use $0.10 per 1,000 provider-accepted emails in the spreadsheet. This is Amazon SES's listed à la carte outbound rate on the check date. Extra routing, IP, validation and provider options can raise costs. [SES pricing](https://aws.amazon.com/ses/pricing/)
- **Support and payment:** assume $60 per staff hour, recurring payment cost of 3.5% plus $0.30 and one successful monthly payment. This payment input is a sensitivity assumption. The checkout provider, seller jurisdiction and collection costs are outstanding decisions. Actual onboarding, refunds, tax, dedicated staffing, acquisition, engineering and overhead still need their own budget lines.

| Expected monthly scenario | Launch | Team | Scale at floor |
| --- | ---: | ---: | ---: |
| Illustrative usage · targets / series / emails / support minutes | 2 / 3 / 500 / 3 | 6 / 10 / 3,000 / 8 | 14 / 24 / 12,000 / 18 |
| Cost to serve at illustrative usage, including payment | $8.02 | $21.47 | $50.47 |
| Revenue less modeled cost, as share of price | 72.4% | 72.8% | 74.6% |
| Cost at plan capacity with 5 / 10 / 25 support minutes | $13.02 | $33.07 | $80.27 |
| Revenue less modeled cost at capacity | 55.1% | 58.1% | 59.7% |

Use unrounded costs for percentages. For example, Launch near capacity is $2 + 5 × $0.60 + 10 × $0.15 + 2,000 × $0.0001 + $5 + $1.315 = $13.015. At the Scale capacity example the two internal workspaces together cost about **$146/month**, excluding payment cost, extraordinary migration and fixed company overhead. At illustrative usage the same two cost about **$86.40/month**. Those amounts are scenarios for budget review and no infrastructure purchase follows.

Below 70% contribution at representative paid usage or 55% at the illustrated capacity case, revisit scope, price or service cost before offering longer commitments. Doubling Launch support time in that capacity case reduces contribution to 37.9%. Paddle lists a **5% + $0.50** checkout tariff for its merchant-of-record offer which adds $0.635 to the $29 payment model before differences in support, taxes and refunds are evaluated. Evaluate merchant of record and payment service models with the authorized seller and finance owner. [Paddle pricing](https://www.paddle.com/pricing) · [Stripe billing](https://docs.stripe.com/billing/subscriptions/overview)

## How to sell and what to learn

1. **Prove the story with the anchors.** Have both teams use the same setup, invitation, preview and activation flows. Run a first-period review with cost, operator time, false alarms, scoped delivery and independent recovery. Use sanitized results and obtain permission before any customer-facing case study.
2. **Find design partners with a concrete incident pain.** Recruit five to ten prospective teams through existing relationships, founder-led demos and relevant engineering communities once outreach is authorized. Screen for a custom domain, multiple journeys and a named operator. Ask what they pay for monitoring and communications, what happened during their last incident, and whether they would pay the proposed Team price after a successful trial. Compare Turkish-speaking buyers' invoicing and support expectations with English-speaking buyers' expectations. Record refusal reasons. These are interview targets and price tests.
3. **Sell one working setup.** Offer a guided product mapping, scope check, draft page, verified staging signal and first incident rehearsal. Include a migration checklist for labels, history, redirects and mechanically verifiable consent. Use the pricing page to show billable dimensions, support hours and add-on costs in plain language. Early contracts should specify responsibility for the reports each customer chooses to publish.
4. **Expand after evidence.** Publish self-serve setup and technical examples, then assess integrations with common monitoring systems and migration partners. Track activation from approved setup to first verified public read, time to first incident rehearsal, successful conversion, retained workspaces, support minutes, contracted revenue, scoped delivery and cost by segment. Review conversion and retention after at least one renewal cycle with paying design partners.

The initial validation goals are five buyer interviews, three end-to-end external demonstrations and two teams willing to purchase Team at the quoted scope. A candidate setup target is 15 minutes of operator interaction for a staged probe or manifest. Track elapsed DNS, delivery provider or ownership proof time separately. Use observed support time and delivery costs before broad acquisition spend. Actual commercial launch, payment collection and live customer data require the [readiness gates](../roadmap/commercial-readiness.md).
