# UptimeFinch production infrastructure and purchasing plan

**24 December 2026 · [ADR-20](../decisions/20-shared-cx33-preparation.md).** The active [placement](../runbooks/shared-cx33.md) reuses existing allocations only. Current incremental spending authority is zero. Prices below are historical alternatives. Confirm independent backup, watchdog and bulletin custody within the allocation before use.

Planning date 21 December 2026. Helsinki, one primary writer, two initial customers and manual incident publishing. Prices exclude tax, exchange fees, engineering and on-call time. EUR and USD are independent monthly budgets. Confirm the existing VM price, regional availability, data processing agreements, region, quotas and billing thresholds in each account before ordering. Nothing has been purchased.

**22 December 2026 · Mail budget revision.** The [HodeConnect decision](../reviews/owner.md#email-delivery--22-december-2026) removes the earlier $20/month Resend purchase assumption. The infrastructure subtotals below exclude mail. Confirm HodeConnect’s allocated costs and any existing commitments separately. This revision assumes neither a free service nor a cancellation.

## Recommendation

Use the existing CX33 for the first controlled Relavium onboarding if it passes the capacity and isolation checks below. Publish the website and three separate origins through the existing HTTPS edge. Keep each customer's approved public domain on the shared read path. No VM or application instance per customer. Give the writer a private database and durable mail queue. The public reader only sees completed publications. Keep a second recovery copy outside the host and a monitor outside Helsinki from day one.

Before a paid launch move to a dedicated CX33 if other products share the machine. A public incident page on the same host as the service it describes may go down with that service. Fund a separate reader in another location before committing to independent availability. A larger primary alone leaves the outage risk in place.

## Monthly purchase list

| Item | Quantity and price | Budget | Buying decision |
| --- | --- | --- | --- |
| [Hetzner Cloud](https://www.hetzner.com/cloud/) CX33 | 4 shared vCPU, 8 GB RAM, 80 GB disk | €8.49 | [Indicative EU cloud pricing](https://dev.cloudtally.eu/hetzner-cloud-prices), verify console at purchase. Reuse existing allocation initially. |
| [Primary IPv4](https://docs.hetzner.com/general/infrastructure-and-availability/ipv4-pricing/) | One for all origins via SNI | €0.50 | Reuse existing address and IPv6 if already configured. |
| [VM backups](https://docs.hetzner.com/cloud/billing/faq/) | 20% of VM price | €1.70 | Recovery convenience. Check other applications on a shared disk before enabling. |
| [Backblaze B2](https://www.backblaze.com/cloud-storage/pricing) | EU bucket, 100 GB average retained at $6.95/TB/30 days | $0.70 | Encrypted, separate recovery credentials, retention lock and deletion protection. Budget before allowances. |
| [HodeConnect](../integrations/hodeconnect.md) | Account and subscriber traffic, measured separately | Pending | No new mail purchase. Obtain volume, provider, operations and recovery allocations before approval. |
| [Grafana Cloud](https://grafana.com/pricing/) | Start within free allowance, 14 days, up to 50 GB per signal and 10k active series | $0 | Export only approved aggregates and scrubbed events. Confirm regional limits and external probe allowance. |
| DNS, HTTPS, DB, queue | Existing DNS, Caddy ACME, Node and SQLite WAL | €0 incremental | Domain registration already covered. Include renewals in the domain account. |

* Existing primary with IPv4 and backups already paid for adds **$0.70/month** before mail and usage charges. If backups are absent add €1.70. Full replacement subtotal is **€10.69 + $0.70/month**, or €128.28 + $8.40/year at constant rates.
* Add a second EU CX23 for read-only recovery at €5.49 plus €0.50 IPv4. Rebuild it from public snapshots and infrastructure code. The two-machine subtotal is **€16.68 + $0.70/month** before mail, replication traffic, DNS failover and external alerting costs. Automatic failover requires a separate deployment and exercise.
* If resource limits persist, replace the primary with a CX43 at €15.99 plus €3.20 backups and €0.50 IPv4. This makes the primary **€19.69/month**. Revisit managed PostgreSQL only when write contention, multi-writer placement or recovery requirements justify the operational change.

Usage examples are estimates. Two customers, 40 sign-ins a day, 20 inquiries a day routed to three employees and 10 account notices a day consume about 3,300 messages per 30 days before retries. A single 2,000-person notification to five events adds 10,000 deliveries. Reprice broadcasts before enabling them. Budget object reads, restore egress, excess log ingestion, payment processing, SMS and any paid monitoring separately.

## Admission, recovery and expansion

1. Collect at least 72 hours of CPU, steal time, memory, swap, I/O latency and free disk on the actual CX33 including backups and existing customer peaks. Reserve 2 vCPU, 2 GiB RAM and 20 GiB free disk for this service and its working copies. Decline co-location if the host cannot keep a further 25% memory and disk headroom. Use separate Unix users, directories, sockets and bounded service memory. Keep private data off the web root.
2. Rehearse cold start, concurrent public reads during private writes, an isolated provider outage and restore. Initial acceptance targets are 50 public reads/s with p95 below 250 ms in the original sizing study. For current qualification apply the [stricter 200 ms public reader objective](../architecture/operations.md) and the [internal alert thresholds](../../infra/release/alerts.yml), 5 portal requests/s below 500 ms excluding DNS and provider waits, zero incorrect cross-host responses, and zero lost confirmed operations. These are targets awaiting host measurements.
3. Use the [half-hourly checkpoints](../runbooks/shared-cx33.md#interruptions-and-recovery) and independently verify recoverability within the one-hour objective. Retain 48 hourly, 14 daily and 4 weekly copies subject to privacy policy. At 1 GB per full copy this is about 66 GB. Investigate late uploads at 55 minutes and alert when the latest verified capture exceeds an hour. Proposed RPO 1 hour, RTO 4 hours, subject to a timed exercise. Keep the decryption key and operator recovery procedure separately escrowed. Reconcile sent mail, DNS, sessions and granted credits before accepting writes after restore.
4. Size up after sustained CPU above 70%, available RAM below 25%, disk above 75% or repeated latency misses. Investigate writer locks and long checkpoints first. Add an independent read location with signed versioned transfers and expiry checks, test failover and split-brain recovery, then remeasure. Never make the recovery reader a second active writer.
