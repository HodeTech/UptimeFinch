# PR 8 review and validation

**25 December 2026, Istanbul · [PR 8](https://github.com/HodeTech/UptimeFinch/pull/8) · development.** The two review reports covered `6663344`. H, M, L and P identify the first report. Y and O identify the second. This record covers local engineering and the [owner's scope](../reviews/owner.md#service-monitoring-and-portal-experience).

## Verified changes

| Findings | Disposition and evidence |
| --- | --- |
| H1–2, M12–14, O-03–05, O-12, O-17, L2–4, L24–25, P1 | Both profiles require the [independent receipt](../runbooks/cx33-production.md#independent-checkpoint-receipt). An unverified recovery path remains critical. The planned hold masks only the generic pause alarm. The [offline rehearsal](../../infra/release/check-activation.sh) exercises fresh and interrupted starts, receipt rejection and confirmation. [Recovery](../../infra/release/check-recovery.sh) rejects unexpected inventory entries. The workflow exercises month history, builds the collector and capacity sampler, checks rules and validates monitor units. |
| Y-01, O-06–07, L1 | [Bulletin tests](../../tests/continuity-bulletin.test.ts) cover interrupted writes, replay, mismatched audit history and expiry. Only trusted mutation opens the witness for recovery. Preserve a committed witness even if initialization of the copy stopped. See [independent custody](../runbooks/independent-bulletin.md). |
| Y-02–04, M3–5, M9, O-01, O-15–16, O-18–19, O-22, L5–6, L17, P2–3, P7 | [Collector and reader tests](../../tests/release-field-monitoring.test.ts) cover the minute boundary, last traffic bucket, expiry, partial data, rotation, restored HTTP permissions and five languages. [Loopback checks](../../tests/release-monitor-channel.test.ts) exercise private channel rejection. Preserve distinct diagnostic outcomes. A malformed disclosure record invalidates cached approvals. |
| Y-05–07, L14, P6 | Pin the [v19 migration](../runbooks/cx33-production.md#fingerprints-for-isolated-comparison) and check ordered migration counts. The shared startup test starts from valid held settings, rejects forbidden options separately and checks application tables including pending monitoring requests. |
| M1–2, O-02, L7, L10–11, L17, P5 | [Pool accounting](../../src/release/monitoring/capacity.ts) includes pending preferences, active assignments and unopened work. Scope portfolio lists and detail requests consistently. Retain accepted [team authority](../architecture/data.md) and prune unused history. Preserve language, keyboard feedback and the billing time zone. |
| O-08–11, O-14, L8–9, L12–13, L16, L20, L28–29, P8 | Retain access to guidance during closure, preserve translations without scripts, bound transport separately from decoded content, preserve eligible drafts on conflict and explain paused access. Apply form quotas after CSRF. The edge explains oversized requests and throttling in English and Turkish. |
| M7, M11, O-13, L18–19, L21–23, L27 | [Website checks](../../website/check.mjs) cover release copy and shared availability. [Browser checks](../reviews/portal-experience.md) distinguish repeatable journeys from earlier one-off crawls. Collect script, policy and asset failures and enforce the release scan count. |
| M6, M10, O-20–21, L26, P9–10 | Separate the merged baseline, local development, previous measurements and [open acceptance work](../roadmap/phase06-continuity-and-production-acceptance.md). |

## Reviewed exceptions

- **M7, M8 and L15.** Caddy serves FAQ and contact documents directly. The [edge](../../infra/release/uptimefinch.caddy) replaces the client IP header and forwards to private sockets. Verify this boundary in any new topology. The held Access link explains the pause. Existing Turkish opening labels already use the locale helper. TXT is the DNS record type.
- **P4 and O-02.** Invalidation operates on a page projection. Clearing a service request preserves unrelated authority. Before opening, the proposed target binds to the application version. After opening, runtime authority requires the issued page binding. A preference alone never starts collection.
- **O-12 and O-13.** Shared checks cover the empty held profile and its reconciled checkpoint. Tenant traffic, TLS edge and populated recovery rehearsals stay in the separate disposable pilot. MaintenanceHeld measures editorial jobs. The separate continuity alarm remains active during planned holds.

## Verification and rollback

- `1cafc9a` addressed the original Sonar reliability and security failures. A subsequent analysis flagged executable lookup in the customer test. `d9710b1` pins OpenSSL and uses the runner's installed Node path when verifying service templates. See [head checks](https://github.com/HodeTech/UptimeFinch/pull/8/checks) for current results. No rule or quality gate exemption was added.
- `3b3ed6f` passed both sealed package checks in isolated Docker, including a shared retry using validated synthetic SQLite copies. `f4b1117` passed type checking, lint, 795 tests and 18 website tests. The browser suites exercised the customer, workforce, status and held surfaces with 169 release accessibility scans. The full synthetic month passed separately.
- Retain the held profile, independently managed customer and withdrawal ledgers and the bulletin witness. Use a schema-compatible package and [reconcile the checkpoint](../runbooks/cx33-production.md#customer-checkpoint-and-reconciliation) before any authorized restart. Never roll authority back with a projection.
- No host deployment, external recovery proof, live probes, customer data, notices, payments or public opening. All eleven Phase 06 external outcomes remain open.
