# Monthly operating model

**For the owner and capacity reviewer · USD, 2026-12-19.** Can the pilot fit the $15 allowance? The proposed dedicated account model gives **$13.23** before tax, staffing, domain purchases and inference. Only $1.77 remains. Reprice before authorization, especially small hosts, identity, subscriber volume and fallback eligibility. [Delivery effort](../evidence/pilot-register.md#original-pilot-estimates) is separate.

**22 December 2026 · [HodeConnect decision](../reviews/owner.md#email-delivery--22-december-2026).** The dated SES assumptions below are comparison inputs only. Recalculate the mail allocation with HodeConnect before relying on these totals.

The [commercial cost review](commercial-costs.md) covers supported staging, pooled customer workloads, separate recovery, fees and recurring support. Use it for commercial price tests and procurement proposals. This page documents the narrower pilot estimate.

## Workload assumptions

Thirty days, 43,200 minutes. P is products with one active page each. Pilot has five reachability checks (Portal, sign-in entry, API, catalog, gateway). Multi adds LearnStack. Growth models four products and an incident wave of 10 million views over a day on top of two million ordinary views. These are sizing inputs, never observed demand. Count requests reaching the Worker even on local cache hits. Assume a 20 KB compressed response and no paid media.

| Driver | Pilot | Multi | Growth |
| --- | ---: | ---: | ---: |
| P | 1 | 2 | 4 |
| External monitors M × 2 regions at 60 s | 5 × 2 | 10 × 2 | 20 × 2 |
| Checks, usually 1 s, deadline 8 s | 432,000 | 864,000 | 1,728,000 |
| Passive traffic series T at 60 s | 8 | 16 | 60 |
| Events E = 43,200 × (2M + T) | 777,600 | 1,555,200 | 4,320,000 |
| Main page views V | 100,000 | 500,000 | 12,000,000 |
| Local snapshot cache hit assumption | 90% | 95% | 98% |
| Total subscribers × matching updates + verifications = sends S | 250 × 4 + 100 = 1,100 | 1,500 × 6 + 500 = 9,500 | 25,000 × 8 + 10,000 = 210,000 |
| Off-site encrypted average GB-month B | 2 | 4 | 12 |

Assume each subscriber gets every modeled update. Growth is eight separate waves. One 25,000-recipient wave needs 25,000 ledger entries, about 75,000 base queue operations and 2,500 seconds at an assumed ten accepted per second. A 250-person wave takes 25 seconds at that rate. Quotas are unconfirmed. Throttle to verified headroom and merge obsolete progress after review. No inbox deadline.

## Verified price inputs and calculation

Public plan cards and official documentation checked 2026-12-19. Monthly on-demand prices, full base charge, no promotional credits, annual contract, exchange conversion, negotiated discount, tax or other HodeTech traffic. Treat allocation to an existing account separately. The [technical constraints](../architecture/technology.md) explain what still needs a drill.

1. Two [DigitalOcean Basic Droplets](https://www.digitalocean.com/pricing/droplets) at $4 each (512 MiB, 500 GiB transfer each) = $8 for probes. Assume concurrent lightweight checks, 10 KB round trip per check including export, under 18 GB total even at growth. [Additional outbound](https://docs.digitalocean.com/products/droplets/details/pricing/) $0.01/GiB. At one second mean, growth per runner is 20/60 concurrent on average, burst 20. Eight seconds at full timeout yields 160 check-seconds per minute. Validate memory, regional availability and IPv4 before committing. Moving both to $6 adds $4.
2. [Workers Paid Standard](https://developers.cloudflare.com/workers/platform/pricing/) $5 account minimum includes 10M requests and 30M CPU-ms. Additional million requests $0.30 and million CPU-ms $0.02. No Worker bandwidth charge. Approximate invocation equivalents N = E + V + 43,200P scheduled evaluations + 3S (subscription, callback and queue processing allowance) + 100,000P for admin, jobs, outside reads and retries. Assume blended five CPU-ms per invocation including scheduled work. Budget generously for batching but remeasure actual triggers. Excess = 0.30 × max(N/1M − 10, 0) + 0.02 × max(5N/1M − 30, 0). Main egress 2/10/240 GB respectively.
3. [D1 paid](https://developers.cloudflare.com/d1/platform/pricing/) includes 25 billion scanned rows, 50M writes and 5 GB. Excess $0.001/M reads, $1/M writes, $0.75/GB-month. Allow 50E reads plus 20S + 1M per product for searches. Allow 8E writes (event, index, cursor, evaluation, aggregate, expiry and index churn combined) + 12S journal operations + 200,000P for other changes. Raw retention seven days at 1 KB indexed per event gives E × 7/30 × 0.000001 GB. Allow an additional 0.5 GB per product including day aggregates, audit, consent and delivery summaries. Compare actual page and index growth to the 10 GB per-database cap. Pilot requires roughly 214,467 writes/day, above Free's 100,000 daily writes. Its 500 MB per-database ceiling also leaves little room. Worker Free's 100,000 requests/day and 10 ms CPU per invocation provide inadequate incident and scheduled-job headroom.
4. [R2 Standard](https://developers.cloudflare.com/r2/pricing/) includes 10 GB-month, 1M class A and 10M class B. One bilingual snapshot object per page-minute, plus 10% transitions, gives at most 190,080 writes at growth. Reads = one pointer check per write plus V × miss rate, at most 430,080 growth. Keep current and limited rollback copies within 1 GB total. Use conditional replacement, not a second mutable index. Excess rounded up to billing units at $4.50/M A, $0.36/M B. Twelve million uncached reads plus pointer checks would cost $1.08 extra. For storage assume the announced $0.0185/GB-month new rate from Jan 1 2027, versus $0.015 before it. No R2 egress charge.
5. [Queues](https://developers.cloudflare.com/queues/platform/pricing/) under 64 KB per intent, 3S plus 5% extra reads and 10,000P operations for other tasks. Growth 680,500 operations, below paid 1M, then $0.40/M. Keep observation evaluation outside this queue. [Observability](https://developers.cloudflare.com/observability/pricing/) assume 1 KB sampled at 1% plus 0.1 GB exceptions/month, under 0.28 GB even at growth. Seven-day retention. Paid shared 50 GB ingest and 10 GB-month retained, then $0.25/GB and $0.10/GB-month. Do not log sensitive paths.
6. [Grafana Free](https://grafana.com/pricing/) verifies the main page and fallback per product from two external locations at 2/5/10-minute intervals. Under [duration rounding](https://grafana.com/docs/grafana-cloud/platform/pricing-and-usage/synthetic-monitoring/) each check lasting ≤60 s counts once per location. 43,200 × 4P / interval gives 86,400 / 69,120 / 69,120 API executions below 100k, provided series, data and account limits fit. One-minute pilot self-checks at both hosts give 172,800. Pro $19 base plus $5/10k above 100k would add about $55.40 prorated, verify billing increments. No external paid inference included.
7. [SES Essentials](https://aws.amazon.com/ses/pricing/) first 10M outbound recipients $0.16/1,000, no base. No attachments ($0.12/GB extra if added). Verify selected plan, not legacy rates. Assume one [SNS Standard](https://aws.amazon.com/sns/pricing/) event under 64 KB per send. [US East price file](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonSNS/current/us-east-1/index.json) includes 1M API calls then $0.50/M, 100k HTTP notifications then $0.06/100k. Growth adds $0.066. Additional callbacks, retries, cross-region transfer and event traffic above shared allowances need a revised quote.
8. [S3 Standard US East](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/us-east-1/index.json) budget $0.023B plus 1,000 PUT and 10,000 GET per product at $0.005 and $0.0004 per thousand = $0.009P. Includes hourly incremental archive, daily checkpoints, limited manual fallback updates and reads. Model 7 daily copies of indexed raw volume as a conservative starting point plus changes and overhead. Measure compressed size and restore transfer separately. [CloudFront flat Free](https://aws.amazon.com/cloudfront/pricing/) assumes eligible distributions with 1M requests and 100 GB each. Model 100k emergency views per page at 20 KB, 90% origin hit avoidance. Ignore storage credit. Verify free account eligibility, cache behavior, distribution limits and usage policy. Pro $15 per distribution would break baseline.

| Monthly arithmetic | Pilot | Multi | Growth |
| --- | ---: | ---: | ---: |
| N | 1,024,100 | 2,370,100 | 17,522,800 |
| D1 writes | 6,434,000 | 12,955,600 | 37,880,000 |
| D1 GB estimated | 0.681 | 1.363 | 3.008 |
| Compute excess | 0 | 0 | 2.25684 + 1.15228 |
| Email + SNS | 0.176 | 1.520 | 33.600 + 0.066 |
| Backup and fallback | 0.055 | 0.110 | 0.312 |
| **Primary $13 + variable charges** | **$13.23** | **$14.63** | **$50.39** |
| **Portable $26 + mail, SNS and backup** | **$26.23** | **$27.63** | **$59.98** |
| **OpenStatus Starter page/monitor benchmark** | **$30** | **$60** | **$120** |

Portable assumes the same probes plus one $12 2 GiB control/database host and a $6 1 GiB static host with 1,000 GiB bundled transfer. Retain the same external checks and backup allowance. This is a capacity hypothesis with no managed database, standby or edge shield. Double the control host size from $12 to $24 if needed. A hot spare adds another host, patching and failover work. Benchmark is [Starter](market.md) per product with ≤20 components each. It includes monitors and generic subscriber capability, assumes separate workspaces and has no verified HodeTech telemetry, independent fallback or subscription-volume parity. Add $20/page for theme and separately price the adapter and archival path. As a hybrid replacing just the two runners, add $30P and subtract $8 from primary **if** raw data qualifies. Do not compare this generic benchmark as a complete custom service.

## What moves the decision

- Keeping a full $5 Worker charge each product would overstate pooled expense. Split fixed $13 equally for planning ($6.50 each for two), allocate measured excess and mail by product, and reserve account headroom first. Existing HodeTech identity, DNS, staff alert channel and recovery keys are assumed available at zero incremental cost. Requote if absent. No domain acquisition, commercial identity seats, always-on staging, on-call labor or external counsel included. A second isolated full-size pilot adds roughly another base $13 before usage.
- At pilot shape $15 leaves room for about 11,056 **additional** recipient sends at $0.00016 before ancillary costs. Four updates to 5,000 plus 100 verifications yield $16.27 total. Each extra million views above both compute allowances adds $0.40 at five CPU-ms. Doubling growth write amplification from 8 to 16 adds 34.56M writes, of which 22.44M exceed inclusion. Revisit partitioning and retention before scaling.
- **Inference excluded.** Twenty models × 43,200 minutes × one location = 864,000 attempts before retries. Every six hours gives 20 × 4 × 30 = 2,400. At hypothetical $0.001 / $0.01 each, fast costs $864 / $8,640 and slow $2.40 / $24. Passive-only adds zero calls. Portal's separate Free alert is no monitoring allocation. The [synthetic policy](../reference/measurement.md) requires a separate limit.
- **Recovery and network sensitivity.** Backup reads after a full restore and outbound notification traffic are small in this model, but an external transfer allowance is unverified. For a stress estimate only, at an assumed $0.10/GB a 12 GB restore adds $1.20. One million extra origin GETs add $0.40 before data transfer. With a 20% tax assumption the pilot would cost $15.88. The main comparison excludes tax.
- A dedicated account's actual invoice can include rounding, tax and unmodeled bandwidth. Review weekly during pilot, alert at 70% and 90% forecast and pause optional checks before dropping evidence or suppressing critical communications. [Decision brief](../reviews/owner.md) identifies who can raise the envelope.
