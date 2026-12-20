# Production engineering evidence

**2026-12-21 Istanbul · 2026-12-20 UTC · development.** Local engineering started from `9ed8b02`. The four deliveries below support [A1–A5](production-architecture.md). Each had two independent rounds with two new reviewers in each round. No phase has reached its production exit. The [commercial checklist](commercial-readiness.md#delivery-phases) retains 19 open rows. The [previous deployment record](../reviews/helsinki-uat-2026-12-20.md) still identifies the fixed test release as `ec6216f`. No new deployment or provider change was made.

## What can run now

- Use [the local customer journey](../runbooks/journey.md) for plan handoff, account verification, application, approval and private operation. Use only fictional identities. The default application runs on SQLite. The identity adapter requires an explicit test composition.
- Use [the comparison](../runbooks/production-comparison.md) for disposable database and recovery checks. Keep the existing writer. [ADR-13](../decisions/13-production-runtime.md) remains proposed.
- Reuse the existing CX33 for the [private test package](../runbooks/shared-journey.md) **only after admission**. The synthetic application and bulletin use separate units and local sockets. Customer, workforce and reader routes share one application process. Neither this package nor the fixed Helsinki export proves independent service continuity.

## Review history

| Delivery | Initial revision | Round one | Round two |
| --- | --- | --- | --- |
| A1 activation, comparison and recovery | `4fcb09c` | `79cf21d` bound approval to the reservation and failed closed on incomplete restores. Interleaved neighboring publications with replay. | `1ab6ea1` required matching applicant, owner, domain and independently confirmed job history. Tightened database checks. |
| A2–A3 identity and portals | `3589758` | `225a943` preserved assurance time and plan intent, removed unavailable actions and bounded invoice history. | `8ec6676` corrected logout, privacy authorization timing, queue navigation and quote context. |
| A4–A5 staging and acceptance | `5e3e832` | `4af1f7b` separated bulletin supervision, added a pre-start baseline check and kept dependent financial evidence on hold. | `033bd86` limited bulletin access to published state and retained earlier-phase holds across the checklist. |
| A3 application recovery and browser verification | `deb91ef` | `1a1e956` aligned bilingual validation, preserved imported relationships, handled reserved addresses and tested resubmission against mounted workspace routes. | `ed43bf2` handled address conflicts during both JSON actions, linked errors to fields, exposed imported dependencies and preserved long titles and translations in the workspace. |

## Deliverables and open work

Each row describes the evidence available now. The last column belongs to the lead named in the [phase plan](production-architecture.md#start-here). Original [pilot tasks](tasks.md) and [journey checks](journey-evidence.md) retain their original scope.

| ID | Observed locally | Work still required |
| --- | --- | --- |
| A1.1 | Identical activation and publication fixtures, measured below. | Platform and reliability need authorized hosted environments, region, quota, load and monthly cost comparisons including failure and staffing. Owner UAT, PR coverage import and maintenance triage remain open. |
| A1.2 | Real PostgreSQL pool, restricted roles, row policies, separate environment databases and sample Kysely queries compared with SQL. D1 runs with local bindings. | Choose the runtime from hosted evidence. Implement the selected application adapter and migrations, typed schema workflow and scoped export and restore tests. |
| A1.3 | Duplicate approvals, expired evidence, failed placement, one 360-hour term, lost receipts, job leases and stale completions exercised. SQLite placement checks the owner and approval proof. | Qualify the complete job transport, backpressure, independent custody and effects across actual workers and recovery domains. |
| A1.4 | Failed import and scoped logical recovery exercised with separate local history. | Prove writer freeze, dual-version compatibility, plan and lock impact, rollback before writes and reconciliation after writes against the selected store. |
| A2.1 | [OIDC client](../architecture/commercial-portals.md#identity-migration-candidate--2026-12-21) tested with isolated signed responses and explicit issuer and subject links. Missing assurance, revocation and issuer outage hold access. | Select and configure real customer and workforce clients, enrollment, strong factors, passkeys, migration, loss and emergency recovery. Keep local test access separate. |
| A2.2 | Role checks, scoped results, revocation, fresh verification, confirmation and applicant restrictions exercised locally. | Integrate scoped service credentials, verify independent transport and repeat the full permission matrix through hosted queues. |
| A2.3 | Local holds, redacted reports, scoped access and bulletin file restrictions tested. | Privacy and security owners need processor decisions, retention and deletion evidence, credential rotation, runner controls and the ASVS review. |
| A3.1 | Shared server-rendered navigation, localized validation, focused alerts and draft recovery. Browser checks described below. | Finish workflow extraction and versioned HTTP descriptions. Check zoom, language changes, disabled scripting, navigation, degraded connections and assistive technology on the hosted design. |
| A3.2 | Local wizard, JSON validation, reserved address correction, updated application revision and pending access denial. Setup validation preserves the saved revision. | Qualify real proof, worker outcomes, cross-service approval and private readiness with both applicant and workforce participants. |
| A3.3 | Bounded directories and invoice pages, filtering, deadlines and existing operation, billing, incident and exit tests. | Measure query and task budgets on larger hosted datasets. Qualify role-specific support, subscriber rights, settlement and assisted migration and exit. |
| A4.1 | Reproducible package, resource limits, offline restart and Linux capacity sampling. | Host operator must supply measurements and enforce quota and service limits. Establish isolated production configuration and release identities. |
| A4.2 | Offline bulletin reads and withdrawal with the main process stopped. Isolated reader and onboarding fixtures remain available. | Connect verified hosts, DNS and TLS, independent runners, authenticated intake, object storage, CDN and outside readers. Rehearse independent publication and retirement. |
| A4.3 | Existing simulated enrollment, opt-out, retry, suppression and usage checks. | Qualify separate provider adapters, handoff, feedback and restoration under sender and privacy approvals. |
| A4.4 | Rehearsed service restart, package checks, logical recovery and fixed-preview rollback. | Exercise monitored production budgets, off-site backup, independent restoration and alerting with duty coverage. |
| A5.1 | Offline register ties the 19 acceptance rows to evidence and prerequisites. | Release owner needs a hosted build, owner UAT, J01–J14, R01–R12 and reviewed operating costs. |
| A5.2 | Paired fixture and education rehearsals only. | Fund and approve Relavium first with actual paired revisions, review its first period, then qualify LearnStack independently under R13. |
| A5.3 | Provider-independent simulator and dependency checks. | Seller, market and provider details are outstanding. Integrate and reconcile sandbox settlement, lifecycle, disputes, migration and recovery after P6. |
| A5.4 | Paid and general availability holds verified. | Obtain trial, pricing, support and release decisions for the paid Team pilot. Review its results before separately qualifying other offers. |

## Local comparison

Three clean runs on `ed43bf2`, local Apple silicon client, Miniflare D1 and disposable Docker PostgreSQL 18.6. Values are the minimum and maximum p95 in milliseconds across three runs including local client overhead. Each path recovered 161 editions every time. The second scope reused the same alias. Each replay batch included a neighboring write and read.

| Operation | Samples per candidate per run | Local D1 | PostgreSQL |
| --- | ---: | ---: | ---: |
| Serial publication | 50 | 5.156–8.659 | 1.429–8.477 |
| Replay in groups of eight | 160 | 35.390–51.668 | 10.012–45.620 |
| Neighbor during replay | 20 | 35.536–51.778 | 2.440–8.121 |

Both paths passed the same fixture assertions. Serial and replay ranges overlap. The neighboring scope had lower p95 on PostgreSQL in these runs. Client overhead differs. The numbers exclude hosted network paths, external failure domains, backups, live sender cost and production operations. The local results alone cannot select a runtime.

## Verification and hold decision

The checks below cover `ed43bf2` on the local development machine. The dependency install and Ubuntu unit verification used `033bd86`. Neither the lockfile nor the units changed between these revisions.

| Check | Outcome and scope |
| --- | --- |
| `npm ci --ignore-scripts` and `npm audit --audit-level=high` | Clean install passed. The registry audit reported zero findings for that dependency snapshot. |
| `npm run qualify:local` and `npm run coverage` | Type checking, lint and 205 tests passed. The local qualification includes H1–H7 and combined outage fixtures. LCOV generated locally. Remote import and maintenance triage are open. |
| `npm run compare:local` | Both database paths repeated the activation and recovery assertions. Selection stayed on hold. |
| `npm run check:ui` in headless Brave | Reference reader, subscriber and staff flows passed. [Customer checks](../../scripts/check-journey-ui.ts) used all three plans in EN and TR at 320 and 1280 CSS pixels. One mobile case delayed each response by 120 ms. |
| `node website/build.mjs` and `node --test website/check.mjs` | 12 site checks passed. The browser runs start at the management signup destination. Public signup remains closed. |
| `npm run rehearse:education` and `npm run onboarding:check -- --rehearse` with both sponsor manifests | Fixture rehearsal passed. No paired external release, classroom data or live source ran. |
| `actionlint`, `shellcheck infra/hetzner/*.sh` and Ubuntu 24.04 `systemd-analyze verify` | Passed. The unit check substituted the executable path. Real mount, quota and supervision behavior still require the Linux host. |
| [Private package](../runbooks/shared-journey.md#build-and-test-away-from-the-host) and existing preview installers | Offline Docker package checks passed for assets, socket routing, restart, enrollment, restricted reads and withdrawal. The fixed reader passed on loopback. The separate portal installer exercised placement, upgrade and deliberate activation failure with rollback in a container with simulated service manager and TLS. |
| `npm run --silent journey:evidence` with no external receipts | Expected exit 2. All 19 rows remain held. The 95 missing checks span hosted (52), Relavium (11), LearnStack (6), sandbox (16), Team (3) and wider availability (7). The register authorizes no release, delivery or collection. |

### Customer application checks

The browser used synthetic email, local verification codes and a generated authenticator secret. It checked that the QR was rendered. A physical scan remains unverified. Each run recovered an invalid domain, followed the error link, submitted with the keyboard, checked both service labels and locale, received HTTP 403 at the mounted workspace route, edited the address and submitted a newer revision under the same application ID. No membership appeared. Additional [request tests](../../tests/journey.test.ts) cover unchanged drafts, address conflicts during JSON comparison, confirmation and final submission, stale revisions and imported dependencies. The [workspace tests](../../tests/journey-operations.test.ts) cover a second translation with existing 240-character v1 labels and titles.

A browser run during development lost its execution context during navigation. The test now retries read-only page assertions during document replacement. It never retries a form action automatically. Desktop and mobile cases passed on rerun. Real network impairments, human comprehension, assistive technology and time to first successful setup still need participant evidence.

### Compatibility and reversal

| Boundary | Effect and return path |
| --- | --- |
| Application and approval | The v1 manifest and public event formats are unchanged. The internal proof now binds the applicant. Require fresh review for earlier unfinished synthetic requests. Reconcile any in-flight placement, trial, audit and job receipts before resuming. Keep the original trial origin and deny access on missing evidence. |
| Identity and portals | Keep issuer links private. If an issuer or assurance check fails, hold access and revoke affected sessions. Restore the last qualified configuration after review. Never substitute email matching. Reuse the saved draft after checking its version. |
| Host and public continuity | The local build made no change to the Helsinki release. Stop both private units on capacity or visibility failure. Follow [staging reversal](../runbooks/shared-journey.md) and reconcile writes, withdrawals and consumed claims before restoring state. Use the independent continuity procedure for any future live outage. |
| Release | The release owner keeps external use on hold. Timestamp new receipts against the exact revision, repeat affected checks and record the approved scope and reversal in a [release record](../templates/release.md). |

### Next field work

The existing CX33 may serve private synthetic staging if the host operator confirms eligibility and supplies access. The GitHub reader receiver only updates the reader. No operator profile or host measurements were available for this review. Gather a 72-hour baseline before scheduling the separate 72-hour co-tenancy check. At admission, reserve 640 MiB for the two units and 10 GiB for storage while retaining at least 2 GiB available memory and 20% free disk. Check neighboring latency, restarts, backups and CPU contention. Keep load testing and recovery drills off the shared server.

The CX33 is a candidate for the portable test service. The 640 MiB limit covers the synthetic SQLite application and bulletin only. Measure the additional memory, disk and backup load before considering a separate PostgreSQL instance. It cannot supply managed D1 behavior or independent recovery evidence for its own failure. Platform and reliability must obtain the two approved comparison environments, then select the runtime. The product owner can record [existing preview UAT](../runbooks/helsinki-uat.md) in parallel. No live billing can proceed without seller and provider details.
