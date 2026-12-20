# Private journey rehearsal on a shared CX33

**2026-12-21 · A4 staging candidate.** This is a synthetic, operator-only rehearsal. Keep the [three Helsinki previews](helsinki-commercial.md) intact. No public route, external issuer, sender, collection, observation or product integration is enabled. The [existing reader receiver](helsinki-preview.md) cannot install this package. No new VM is assumed. Confirm the designated host is eligible for dynamic staging before installing anything. If it also hosts a live product, obtain separate co-tenancy approval or use an isolated test host.

## Build and test away from the host

Use the CI Node version, Docker with a local engine and a clean reviewed revision. Use an empty private directory. The [packager](../../infra/hetzner/package-journey.sh) includes the application, bulletin utility, Linux counters, portal assets, unit and SHA-256 list. The separate website is a local client for the test operator.

```sh
npm ci --ignore-scripts
bundle=$(mktemp -d)
bash infra/hetzner/package-journey.sh "$bundle"
bash infra/hetzner/rehearse-journey.sh "$bundle"
node website/build.mjs --journey
```

The rehearsal runs without network under an unprivileged container account. It checks package digests, the three app sockets, a fixture bulletin, assets, host routing, shutdown and restart against the same disposable state. This bulletin shares the test failure domain. It cannot establish independent continuity. PostgreSQL and D1 comparison, browser automation, compilation, destructive recovery and stress tests stay off the shared server.

## Measure before admission

Follow [capacity review](../reviews/hetzner-capacity.md#shared-cx33-for-staging). On an authorized Linux host, run `node staging-capacity.mjs sample /var/lib` against the actual state filesystem every five minutes, writing one JSON line to a private file. Keep baseline and candidate files separate. Record host and volume identity, UTC window, deployment revision and workload conditions privately. The command reads only aggregate CPU, uptime, available memory and filesystem counters. Run it outside the service sandbox. Container counters from CI cannot substitute for the host.

For this rehearsal use two non-overlapping 72-hour windows with matching load periods. Review the baseline before starting the service. Run `node staging-capacity.mjs baseline baseline.jsonl` before loading the candidate. Exit 2 holds the attempt. Keep a 640 MiB combined service allowance (512 MiB application, 128 MiB bulletin reader) and a full 10 GiB disk quota above the floor of 2 GiB available RAM and 20% free space. Enforce quota and log rotation separately. Check existing reservations on `previews.slice`, current co-tenant workloads and their response time and error budgets. Obtain a baseline and host owner approval before any start.

Use `node staging-capacity.mjs compare baseline.jsonl candidate.jsonl` on the workstation. An invalid or discontinuous window exits 1. Insufficient time, a gap over six minutes or low headroom exits 2. A successful report still requires review of peak CPU steal and I/O wait, memory pressure, restart history, backup overlap, neighboring latency, missed slots and publication lag. Stop the candidate immediately on regression. The command never starts a service or approves a rollout.

## Restricted installation and reversal

1. Compare the exact revision and checksums against the trusted workstation record over an independently authenticated operator channel. Run `sha256sum --strict --check SHA256SUMS` inside the transferred directory. Refuse extra files and mismatches. Use a root-owned immutable release under `/opt/uptimefinch-journey/releases/` with a root-controlled `current` link. Review the [unit](../../infra/hetzner/uptimefinch-journey.service), Node path, parent limits and disk quota. Create a dedicated non-login system user and group named `uptimefinch-journey`. No shared product credentials.
2. Stop an older journey before switching. Record its pointer and take a protected, coherent checkpoint of the entire stopped state, including recovery history and withdrawals. Install the application unit and [separately supervised bulletin reader](../../infra/hetzner/uptimefinch-journey-bulletin.service). Validate both. Start the journey first to create its state directory, then the read-only bulletin unit. Keep its runtime and state directories private. It binds Unix sockets only. The development command continues to bind loopback TCP. The package never shares the Helsinki customer stores.
3. Use an audited operator tunnel or private test gateway that restricts access per reviewer. The three sockets under `/run/uptimefinch-journey/` are `management.sock`, `workforce.sock` and `reader.sock`. Preserve the [journey origins](journey.md#prepare) on local-only ports 8897, 8898 and 8899 respectively. Map the separate `/run/uptimefinch-journey-bulletin/bulletin.sock` to local port 8900. Use `journey-bulletin.mjs enroll APPLICATION_ID` and `journey-bulletin.mjs withdraw APPLICATION_ID` under the private service identity as specified in the journey. Access requires explicit service-account permissions. Never widen socket modes or expose these ports publicly. Start from the locally built website. Use synthetic credentials through approved private custody only.
4. Follow [the journey](journey.md) with paths under `/var/lib/uptimefinch-journey`. Use the packaged `journey.mjs` for operator commands as the service account with that working directory. No test may authorize a real notice, payment or DNS change. Check startup, enrollment, reviewed placement, denial outside scope, current reader identity and customer withdrawal.
5. On failure close the tunnel and stop both rehearsal units. Preserve private evidence, compare the revision and reconcile any intervening writes, consumed trials, approvals, opt-outs and removals. Restore the old pointer and compatible state only after reconciliation. Confirm unaffected neighbors and unchanged preview routes before resuming. Never restore an old grant just because it exists in a checkpoint.
