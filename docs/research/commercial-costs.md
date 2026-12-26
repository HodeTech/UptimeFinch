# Commercial hosting costs and price review

**Planning model · 2026-12-20 · USD before tax.** Estimates size a pooled commercial deployment and a supported staging environment. Public tariff inputs were checked on the date above. Workload, staffing allocations and unit engineering costs are assumptions. No provider quotation or measured production invoice exists. The earlier [pilot model](cost.md) remains the narrow qualification baseline. Its $15 planning allowance excludes several commercial costs below.

**22 December 2026 · [HodeConnect decision](../reviews/owner.md#email-delivery--22-december-2026).** The dated SES assumptions below are comparison inputs only. Recalculate the mail allocation with HodeConnect before relying on these totals.

## Hosting options

| Candidate | Comparable deployment | Two sponsored workspaces per month |
| --- | --- | ---: |
| **Edge-first** | Dedicated Cloudflare account for Workers, D1, R2 and queues, paid staging in a separate account, one pair of small regional runners, independent AWS bulletin, commercial email, outside watchdog and an operations allowance. | **$60.30** estimated, **$72.36** with 20% infrastructure reserve |
| **Portable managed** | Two application/job nodes, regional load balancer and managed PostgreSQL primary and standby. Isolated staging and a separately deployable public reader. Same runner pair, fallback, mail and operating allowances. | **$174.30** estimated, **$209.16** with reserve |
| **Hosted probes as an alternative** | OpenStatus Starter at **$30/month** for 20 monitors at one-minute cadence, with up to six locations per monitor. Replace the first **$13** runner pair if timing, regional evidence, missing observations and raw export are qualified. Preserve the rest of the UptimeFinch stack. | **$77.30** estimated if one subscription covers the approved scoped runner workload |

The portable calculation replaces $10 of production and staging Worker minimums with two $12 nodes, a $12 load balancer node, a $62 PostgreSQL allowance, $21 staging and a $5 reader minimum. The cited managed database starts around $60 for a matching primary and standby before actual disks and selected options. The $62 and staging allocations are budget inputs. The small nodes are qualification sizes. This comparison retains independent publication and monitored recovery. If the hosted probe alternative needs two subscriptions for safe credentials and separation, its estimated infrastructure total is $107.30. [DigitalOcean compute](https://www.digitalocean.com/pricing/droplets) · [Load balancers](https://docs.digitalocean.com/products/networking/load-balancers/details/pricing/) · [Managed PostgreSQL](https://docs.digitalocean.com/products/databases/postgresql/details/pricing/) · [Managed database prices](https://www.digitalocean.com/pricing/managed-databases) · [OpenStatus](https://www.openstatus.dev/pricing)

Qualify the edge candidate first. Benchmark the portable alternative against the same replay, cutover, loss and retention cases. PostgreSQL becomes attractive if measured write amplification and per-store contention make the edge candidate expensive or unsafe. Size and price a real portable cluster at the relevant workload before treating it as a savings. The deployment decisions and protection boundaries are in [commercial deployment](../architecture/commercial-deployment.md).

For the two sponsored workspaces, sharing an already funded test VM and using one small self-managed production writer is a separate qualification scenario. The [CX23/CX33 capacity review](../reviews/hetzner-capacity.md#comparable-budget-and-evidence) estimates $63.69 to $67.89 per month before reserve with an off-host reader and recovery path. The production writer remains a single point of failure in that scenario.

## Public tariffs and model allowances

| Cost driver | Input used |
| --- | --- |
| Production and staging compute | **$5/account/month** for two Workers Paid accounts. Production includes 10M requests and 30M CPU-ms. Excess costs $0.30/M requests and $0.02/M CPU-ms. Stage activity is assumed within its own allowances. [Workers](https://developers.cloudflare.com/workers/platform/pricing/) |
| Evidence and private state | D1 Paid includes 50M written rows, 25B read rows and 5 GB. Excess costs $1/M written, $0.001/M read and $0.75/GB-month. The 10 GB database size limit applies independently from the account total. [D1 prices](https://developers.cloudflare.com/d1/platform/pricing/) · [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) |
| Public snapshots and jobs | R2 Standard includes 10 GB, 1M Class A and 10M Class B operations. Budget $4.50/M excess A, $0.36/M excess B and $0.0185/GB at the announced new-subscription rate. Reserve whole units for storage and R2 request blocks. Workers Paid Queues includes 1M operations, then $0.40/M. [R2](https://developers.cloudflare.com/r2/pricing/) · [Queues](https://developers.cloudflare.com/queues/platform/pricing/) |
| Customer domains | Allow one production custom hostname per live page in this model. Cloudflare for SaaS lists 100 included hostnames and $0.10 per additional hostname on the specified plans. Reserve the real number of issued hostnames for each account. [Cloudflare for SaaS](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/) |
| Regional checks | One **$13 pair** uses a DigitalOcean 1 GiB $6 VM and an AWS Lightsail 1 GB IPv4 $7 VM. Use different regions with both provider and network independence verified. Budget one pair for every 20 provisioned targets until concurrency, timeout and cost are measured. [Droplet prices](https://www.digitalocean.com/pricing/droplets) · [Lightsail](https://aws.amazon.com/lightsail/pricing/) |
| Recovery publishing | **$15 per CloudFront Pro distribution per month**, even if a small free trial fits. Budget one distribution per 100 distinct fallback hostnames under a controlled independent zone. Validate the alias quota, cache scope and allowed distribution design. A customer-specific recovery domain, account or distribution needs its own quote. [CloudFront pricing](https://aws.amazon.com/cloudfront/pricing/) · [Alias quota](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html) |
| Email | SES à la carte **$0.10/1,000 outbound recipients**. Feedback, higher delivery tooling, extra provider tenancy charges and account-specific quotas can add cost. The model excludes attachments, dedicated IPs and paid inference. [SES pricing](https://aws.amazon.com/ses/pricing/) · [Production access](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html) |
| Operating allowances | Watchdog, identity/logging/delivery feedback and independent DNS/archive are explicitly budgeted below. These are reserves for low-cost self-operated outside checks and selected services. Quote managed watchdog, identity seats, backup replication and support independently if needed. Domain purchase, migration projects, taxes, refunds, fixed company labor and product engineering carry separate budgets. |

Standard Workers with a bounded binding configuration are the modeled basis. Workers for Platforms has a $25 monthly plan and different request and script allowances. Recalculate if tenant routing needs that additional product. [Workers for Platforms tariff](https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/reference/pricing/)

## Pooled workload

Use a 30-day month, 43,200 slots. Both early sponsored workspaces are included in every scenario. They model six probe targets and ten aggregate streams combined. Use one initial production environment per live page. Typical paid workspaces assume one, two and four live pages respectively and use only part of their package. The full-capacity case uses the current proposed [package caps](../product/commercialization.md#proposed-offer). It is a correlated busy-month test. It does not predict usage.

| Driver | Two anchors only | Anchors + 10 paid | Anchors + 50 paid | Same 50 paid at package capacity |
| --- | ---: | ---: | ---: | ---: |
| Paid Launch / Team / Scale | 0 / 0 / 0 | 7 / 3 / 0 | 30 / 17 / 3 | 30 / 17 / 3 |
| Live pages / workspaces | 2 / 2 | 15 / 12 | 78 / 52 | 113 / 52 |
| Two-region targets / aggregate streams | 6 / 10 | 28 / 54 | 163 / 312 | 307 / 535 |
| Visible reads / provider-accepted emails | 0.20M / 3,000 | 0.71M / 12,600 | 3.55M / 90,500 | 10M / 398,000 |
| Runner pairs / fallback distributions | 1 / 1 | 2 / 1 | 9 / 1 | 16 / 2 |
| Watchdog / identity, logs and feedback / DNS and backup allowance | $7 / $12 / $3 | $10 / $20 / $5 | $25 / $55 / $12 | $35 / $65 / $20 |
| Support minutes, including 24 for anchors | 24 | 59 | 257 | 419 |

Typical paid account assumptions: Launch 1 target, 2 push streams, 30k reads, 300 emails and 2 support minutes. Team 5, 10, 100k, 2,500 and 7. Scale 14, 24, 250k, 12,000 and 18. At the cap scenario use 5/10/25 support minutes and a 10M pooled read wave. Support time includes recurring product assistance. Record onboarding, emergency response and bespoke migration effort separately and test sessions longer than this assumption.

### Calculation

Use the same assumptions for each cohort. `P` is pages, `O` workspaces, `M` emails, `V` viewer requests, `T` probe targets and `S` streams. Count Worker entry even on a snapshot or edge cache hit. Treat the following engineering multipliers as preproduction hypotheses:

- Observations `E = 43,200 × (2T + S)`. Invocations `N = E + V + 43,200P + 3M + 100,000O`, with five CPU-ms per invocation. The last two terms cover delivery routes, background work, outside reads and administration.
- D1 `writes = 8E + 12M + 200,000P`. `Reads = 50E + 20M + 1,000,000O`. `GB = 0.25P + (7/30) × E / 1,000,000`, based on 1 KB indexed per event and seven days of raw evidence. The write multiplier includes index, journal and expiry work. Account headroom says nothing about serialization and latency inside one database.
- R2 `A = 1.1 × 43,200P`, at most one coalesced snapshot per page per minute with transition headroom. `B = A + 0.02V` and `GB = 0.05P`. Queues `operations = 3.15M + 10,000P`. Treat this as a conservative shape for delivery and housekeeping. Reconcile dynamic retry and historical article workloads in a real invoice.
- Add published rates for amounts exceeding the appropriate allowances, recurring fees and operating reserves. Model **$60/hour** for support. Apply the published Paddle **5% + $0.50** to one recurring payment per paid workspace as a conservative fee scenario. The authorized seller, payment provider and tax treatment are decisions. [Paddle tariff](https://www.paddle.com/pricing)

| Estimated monthly result | Anchors only | +10 typical | +50 typical | +50 at capacity |
| --- | ---: | ---: | ---: | ---: |
| Accepted observations | 0.950M | 4.752M | 27.562M | 49.637M |
| D1 written rows | 8.039M | 41.167M | 237.179M | 424.470M |
| Workers overage | $0.00 | $0.13 | $12.38 | $24.76 |
| D1 overage, writes and storage | $0.00 | $0.00 | $202.88 | $400.59 |
| R2 / queue / extra custom hostname | $0.00 | $0.00 | $13.53 | $24.35 |
| Infrastructure and email | **$60.30** | **$87.39** | **$471.83** | **$857.51** |
| Infrastructure and email with 20% reserve | **$72.36** | **$104.87** | **$566.20** | **$1,029.02** |
| Paid recurring revenue at proposed price | $0 | $310 | $2,170 | $2,170 |
| Payment fees + recurring support | $24.00 | $79.50 | $390.50 | $552.50 |
| Modeled contribution after infrastructure reserve and support | **−$96.36** | **$125.63 · 40.5%** | **$1,213.30 · 55.9%** | **$588.48 · 27.1%** |

The worksheet bills excess R2 Class A usage in whole million-operation blocks. Use `max(0, ceil(A / 1,000,000) − 1) × $4.50`. The two 50-customer scenarios have 78 and 113 pages, so 3 and 5 blocks are billable. Including queue overage and extra hostnames gives `$13.50 + $0.02603 = $13.52603` and `$22.50 + $0.55348 + $1.30 = $24.35348`. [Calculation regression](../../tests/release-review.test.ts) checks both totals and the contributions. These are estimates under the stated tariff assumptions.

Amounts use full precision before rounding. The $96.36 sponsored cost is the pooled platform minimum and support for this internal scenario. Finance can allocate by measured use. Keep first-period contribution separate from company profitability, salaries, sales, one-off migration and taxes.

### What could move the price

- **Main cost risk is writes and labor.** At 50 typical, doubling the write multiplier from eight to 16 adds **$220.49/month** to D1. After the reserve, modeled contribution drops from 55.9% to about **43.7%**. At expected provider charges, doubling support time in the same cohort lowers contribution to about **44.1%**. Measure writes, cold reads, job lag, operator minutes and regional independence before increasing tenant capacity.
- **Higher write demand can justify a portable re-test.** The two-anchor portable floor is about $114 more than edge. At 50 typical, edge D1 write and storage overage reaches about $203. Test and quote equivalent PostgreSQL capacity, migration, downtime and operations before choosing a different stack. The comparison must include the independent reader and restore path.
- **Three capped dimensions matter.** Price target count, aggregate streams and accepted messages separately. With the current proposed package limits one Launch/Team/Scale workspace submits up to **475,200 / 1,339,200 / 3,888,000** observations in 30 days. Keep public read access outside customer usage cut-offs. Apply platform abuse controls and per-tenant fairness to the underlying traffic.
- **Discounts need proof.** Target at least 55% contribution at typical pooled usage and 25% in the concurrent capacity case after the modeled infrastructure reserve. Accept lower margin for a bounded design-partner cohort only with an explicit budget. Review one full month plus an incident-wave drill before enabling annual discounts, a permanent free plan or unbounded self-serve limits. A paid vendor or additional storage must fit a new budget approval.
- **Reprice support-heavy Launch accounts.** With one fee at 5% + $0.50 and a 55% target, the floor is `(allocated infrastructure + recurring support + $0.50) / 0.40`. For $5.10 infrastructure and $2 support the floor is $19. With the same infrastructure and $5 support it is $26.50. Measure the support path before advertising $19 and test $24–29 if self-serve remains costly. Team charges more for breadth and collaboration. Quote bespoke migrations separately instead of embedding them in a low recurring price.
