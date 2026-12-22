# Can UptimeFinch share Relavium’s Helsinki server?

**Historical review.** Counts and observed deployment state refer to the review baseline. See [current qualification](pr-1-remediation.md#qualification).

**Hosting review · 2026-12-20 Istanbul (2026-12-19 UTC) · ST-00-02.** The CX33 now runs a [password-protected test reader](../runbooks/helsinki-preview.md) with synthetic data. **Keep the public status service outside the Relavium server.** During the upgrade, the website and Catalog went offline together. A status page on the same machine would have disappeared just when readers needed it.

The [owner’s continuity requirement](owner.md#owner-decisions-already-in-force) covers public reading, external observation and authorized publication through product or identity loss. Another hostname, container or system user on this VM shares its power, disk and network. The production recommendation remains [independent hosting](../decisions/01-independent-hosting.md). The owner separately authorized the test service and temporary DNS record after the upgrade.

## What the upgrade established

| Source | Observation |
| --- | --- |
| Hetzner Console | The existing Helsinki CPX02 was rescaled in place to CX33, with 4 shared vCPUs, 8 GB RAM and an 80 GB local disk. The public IP stayed the same. Automatic backups and deletion protection remained enabled. |
| Ubuntu 24.04 LTS after boot | The root filesystem expanded to 75 GiB with about 71 GiB available. About 7.1 GiB of RAM was available at the time of inspection. Caddy and both deployment services were active. This sample gives no peak-load guarantee. |
| One external network | The first failed reads of the website and Catalog provider directory were at 23:25:40 UTC. Both returned the expected bytes at 23:26:49 UTC, 69 seconds later. These samples describe planned maintenance, without establishing a measured uptime percentage or a Portal outage. |
| HTTPS and operator checks | Before and after the change, 37 website files, 43 Catalog files and nine Catalog staging files matched the deployed bytes. Release pointers and Caddy configuration checksums were unchanged. |

The Console quoted **$9.99/month** for CX33 with either 20 or 80 GB. Adding $0.60 for IPv4 and [20% for backups](https://docs.hetzner.com/cloud/billing/faq/) gives **about $12.59/month before tax**, up $4.80 from $7.79. The included disk adds no charge. [Hetzner cannot shrink it in place](https://docs.hetzner.com/cloud/servers/faq/#is-it-possible-to-downgrade-the-disk). These are Relavium costs. The [UptimeFinch pilot](../research/cost.md) and [commercial deployment](../research/commercial-costs.md) still need their own budget for independent operation.

## Which workloads fit here?

| Workload | Recommendation |
| --- | --- |
| Private design preview | The [test reader](../runbooks/helsinki-preview.md) runs on loopback outside both release trees. A separate Caddy host requires authentication. |
| Relavium integration | A future exporter may send approved aggregates asynchronously. Bound its queue and drop expired events. A stalled status service must leave the website, Catalog and product requests working. Follow the [Portal handoff](../integrations/relavium.md). |
| Public status and incident response | Host `status.relavium.ai`, the reader, staff access, authoritative stores, evaluation and publishing away from this VM. Run both observers outside the product site. Keep the fallback bulletin and recovery copies under independent custody. |

## Private reader check

**Observed locally.** On clean UptimeFinch revision `b8bb4a8` with Node 22.23.1, `npm run qualify:local` passed 103 tests and local H1–H7 scenarios, including rollback with sends held. A separate loopback check used fresh [seed data](../../scripts/seed.ts) and copied only `snapshots/` and `public-bindings/` into an empty reader directory. The two synthetic hosts served their own pages. Alpha’s `/v1/status` returned 200. An unbound host, the staff login path and the absent bulletin returned 404.

**Installed after the review.** The [Helsinki runbook](../runbooks/helsinki-preview.md) records the authorized private reader, credentials boundary, verification and rollback. The installed preview uses a fixed simulation clock and a local example bulletin. Its output cannot establish real availability. See the [capacity study](hetzner-capacity.md#shared-cx33-for-staging) for the separate full staging proposal.

## What would allow a public pilot?

**Hold** pending the [release matrix](../evidence/verification.md) and an owner decision. Both the [edge and portable candidates](../architecture/overview.md) need hosted evidence. The H1–H7 results above used local fixtures. No paired Portal revision, VM load trial, two-region readback, independent publication or off-site restore was verified here.

1. In authorized staging, simulate loss of the shared origin and product identity. Read the independent page and JSON from two locations, publish an approved update without product access and verify it externally. Show missing evidence as unknown on expiry.
2. Exercise [fallback and recovery](../runbooks/continuity.md) without the main publisher. Rehearse the reverse outage and confirm product traffic continues without UptimeFinch.
3. Record capacity, costs, recovery and rollback against [R10 and R12](../evidence/verification.md) in the [release record](../templates/release.md). The release owner must verify all other mandatory gates before requesting separate authorization to open.
