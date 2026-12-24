# Service monitoring

**25 December 2026, Istanbul · Local engineering only.** [ADR-21](../decisions/21-service-monitoring.md) · [M1](../reference/measurement.md) · [Producer contract](../reference/contracts.md) · [Review evidence](../evidence/service-monitoring.md)

This procedure describes a future authorized invitation pilot. Leave the [shared CX33](../decisions/20-shared-cx33-preparation.md) held and empty. Keep external monitoring, public numbers, customer traffic and email off. Do not install a timer or open ingress during local review.

## Owner workflow

1. In Management → Monitoring choose an active page. With no source the service stays manual. Agree the public readiness predicate, owner, allowed IP, service key, target revision, producer identity and expiration with Operations. For traffic, agree the terminal classification and completeness rule with the product owner.
2. Each service has one primary source. To observe both entry-point reachability and completed requests, model them as distinct services and declare a dependency only when the customer journey actually requires it. Never pool their minute or request denominators.
3. Choose a service, its approved source, any required dependencies and a UTC activation minute within ten minutes. Allow at least two minutes for the diagnostic. Preview the exact change, then submit. The advanced import accepts the [service contract](../reference/onboarding-manifest.md). No credentials go into the portal.
4. A separate scoped reviewer checks the result, owner, quota, previous and proposed registration in Admin → Monitoring. Use a session younger than five minutes. Approve before the proof and proposed start expire. The writer checks current authority again at activation. A failed or expired check leaves the previous source in place. Submit again after correction.
5. Inspect Today, 7, 30 or 90 UTC calendar days and expand daily history. The live state follows observed evidence. Daily percentages use revised counts. Last-hour timing is independent of this selector. A new source needs a finalized minute. The first eligible minute closes 120 seconds after its start.

## Operator configuration

Build with `npm run build:monitor` using the repository Node 22 toolchain. The two standalone ESM artifacts in `artifacts/monitor/` stay outside the public and shared server bundles. Inventory and approve their digests separately. Pin Node and the CA set, keep keys outside the repository and application logs, and isolate each region from the other and from the monitored product.

- Only a separately authorized invitation deployment may select `monitoring.mode = "external"`. No disposable flag, injected results, observer callbacks or synthetic regions. The [writer](../../src/release/writer.ts) validates [policies and grants](../../src/release/monitoring/types.ts), protected hosts and at least two scoped operations responders. Keep the current email hold in force. A release decision is required before opening any installation.
- Supply each `targets` entry with `page`, `binding`, `key`, `map`, `release`, `owner`, `marker`, `expires` (UTC milliseconds) and the registered `source`. Probe sources have `kind`, `series`, `targetRevision`, `url`, and distinct `producers.a` and `producers.b`. Traffic uses `producer` and `region` in place of the URL and producer pair. Match target details across both ends. Reserve independent hosts in `bulletinHosts`.
- Each workload has a unique CA-verified certificate identity. A grant binds its lowercase SHA-256 leaf fingerprint and bearer digest to the producer, audience `ingest.uptimefinch.com`, page, binding, series set and a validity interval of at most 15 minutes. Distinct regions need independent credentials. Files containing private keys and bearer values must be readable only by their workload.
- For ongoing rotation enable `rotateGrants: true`. The configured grants define a fixed roster of allowed certificate and scope combinations. Supply actual windows in a root-managed JSON array at `/etc/uptimefinch/monitoring/grants.json` with directory traversal and read access for the writer only, mode 0640 or stricter, maximum 512 KiB. Atomically replace the file. The writer checks every five seconds, including under hold. A hold still blocks intake. Use distinct bearer digests, overlap adjacent windows and retain the previous windows covering pending evidence. Install the next window before switching the producer file. On invalid or unavailable input all dynamic grants close. Remove a compromised identity from the roster and rotate credentials under hold. Never restore a superseded grant file.
- Optional region jobs use the [service](../../infra/monitor/uf-check.service) and [timer](../../infra/monitor/uf-check.timer) templates for a dedicated non-login account. No backfill. Keep target egress restricted to the approved address and port. Allow only the controlled resolver and the private intake route in addition. Require an independently synchronized clock and runner health monitoring. Missing infrastructure stays visible as missing evidence.

## Transport and scheduling

Each command takes an absolute path to strict JSON. Each identity has `ca`, `cert` and `key` file paths. Producers also provide a `bearer` file path. Use absolute paths, isolated credentials and supervised processes.

| Command after `node monitor.mjs` | Input and behavior |
| --- | --- |
| `gateway /etc/uf-ingest/gateway.json` | Identity, `listen` (private IPv4) and `socket` (absolute writer path ending in `/observations.sock`). Serve the private audience on port 443 with TLS 1.3 and a dedicated client CA. Run in a restricted writer-owned context with access to that one socket. No public proxy route. |
| `check /etc/uf-check/jobs.json` | Array of 1–20 jobs in one region. Each carries producer identity files, `target`, `region` (`a` or `b`) and `address` (approved public IPv4). Run once each UTC minute in each independent region. Allow capacity for checks, acknowledgements and receipts within the [shared producer limits](../reference/contracts.md#private-observation-submission). |
| `traffic /etc/uf-export/series.json` | Producer identity files and `target` for a single series. Read one closed v1 traffic observation on standard input. Acknowledge the product outbox only for `stored` or `duplicate`. A diagnostic alone has no historical effect. Retire pre-activation buckets outside the effective registration. |

The probe requires a start grant within the first ten seconds. Recheck the writer time against the local clock. Match the configured IP against the DNS A response and connect only to that address. An address change requires operator review. A successful lookup without the pin yields a missing vote. Never follow redirects or send secrets. Use the original hostname for TLS validation and HTTP Host. Allow HTTPS on 443. Only an explicit `allowHttp: true` on a public, credential-free target permits HTTP on 80. Plain HTTP cannot establish server authenticity.

Expect HTTP 200 with fewer than 1,024 bytes containing only `{"ready":true}` for marker `ready`, or the exact approved text for another marker. The eight-second budget includes DNS, connection, TLS and body. No second target request on failure. A transient delivery error allows one retry of the same observation, never a repeat probe. A missed slot stays missing. A successful HTTPS observation may supply a private certificate expiry hint. Renewals due within 14 days are highlighted. The hint is lost on restart and refreshed by the next successful check.

## Product traffic integration

Import `TrafficMinute` from `collector.mjs` into the authorized product exporter. Use a single logical aggregator per series, region and UTC minute. Create a counter even for zero volume. Call `record(outcome, terminalMs)` once per terminal attempt using [M1 attribution](../reference/measurement.md). Close exactly once with `close(complete, nowMs)` after the boundary. A lost partition means `complete=false`. Never infer success from inactivity. Combine shards before export and retain the exact closed event in a durable product outbox. Keep network delivery off the request path. Replay the identical event on ambiguous delivery and use a linked revision for a correction.

The private dashboard shows eligible success and error counts, rate and complete buckets. Excluded refusals never enter the denominator. Optional per-minute latency distributions follow the existing v1 rules. The product owns instrumentation and completeness. Installing UptimeFinch alone cannot observe requests inside another product.

## Public percentages and removal

Default off. A reviewed `publicDays` policy specifies `page`, `binding`, service `key`, current `registration` revision, page `version`, `approvedAt` (earliest eligible decision), `expires` (maximum 90 days later), a 64-character lowercase hex `evidence` reference and two distinct scoped `reviewers` by staff identity. Verify the external record separately. Configuration alone grants no publication.

Each named administrator uses Admin → Monitoring → Daily percentages with a new authenticator code, a session under five minutes old and the same decision. The second administrator must confirm within five minutes. The versioned audit records bind the service, credentials, evidence, action and reason. Withdraw through the same flow. Confirmed withdrawal invalidates the old projection immediately and schedules a rebuild. On a scope change, restore or suspected disclosure hold the writer, invalidate affected projections, remove superseded policies, reconcile later withdrawals and require fresh approval before resuming. Do not reuse an old policy after recovery.

Only eligible UTC service days beginning on or after the current registration are included. No partial cutover day from an earlier registration. A day in progress is provisional. Each number has its own minimum under [ADR-07](../decisions/07-public-numeric-approval.md). The reader suppresses expired percentages even with the writer stopped. JSON, public notices and billing stay independent.

For rollback stop the timers and exporter, close the private gateway, withdraw grants, rebuild without disclosures and verify stale observations become unknown. Preserve both editions of history and manual communication. Use compatible binaries and checkpoints. A stored HTTP registration requires this parser even when it is no longer active.
