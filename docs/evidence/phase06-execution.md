# Phase 06 · Execution and remaining acceptance

**25 December 2026 UTC · 26 December in Istanbul.** [Current work](../roadmap/current.md) · [Phase scope](../roadmap/phase06-continuity-and-production-acceptance.md) · [Prior preparation](phase06-preparation.md)

**28 December 2026, Istanbul · [PR 9 merged](pr-9-remediation.md#merge-and-verification).** The follow-up is on Master at `9b3ad52`. Both acceptance commands ran again on that revision with no external receipts. They returned 2 and held all six stages. The task counts [below](#external-evidence-and-next-actions) still apply. Start with a new verified baseline. The following engineering results retain their original revision and date.

**Recommendation for the release owner · Hold.** The initial local candidate was `b82c6da8ee3656e11104cf4fe15a8c6d58127623` on `development`, starting at `7428b93` after the [PR 8 merge](pr-8-remediation.md#merge-and-verification). No external outcomes accepted. Keep the existing installation, customer access policy, publishing authority and account mail settings unchanged. No production data, new infrastructure, bank operation, live probe or delivery was used. [ADR-20](../decisions/20-shared-cx33-preparation.md), [ADR-22](../decisions/22-application-transfers.md) and the [hosted mail restriction](../reviews/owner.md#hodeconnect-integration) still apply.

## Changes and independent review

| Scope | Implementation | First review and fixes | Fresh second review and fixes |
| --- | --- | --- | --- |
| F06-01 to F06-05 · Capacity, diagnostics and alarms | `a3a40be` | `b3783f1` checked elapsed time, separated direct gaps from backlog and review work, and exercised the closed route | `01ab6c9` and `c825311` covered missing collectors and volumes, traffic gaps, and direct versus inherited probe loss |
| F06-06 to F06-11 · Evidence and new applications | `48d66e2` | `318ceab` covered stale invitations, registration and drafts, site claims, compiled policy and independent exercises | `77bf2d9` and `b82c6da` covered chronology, keyboard recovery of unsaved edits, fully paused builds, and separation of rehearsal state from restored configuration |

Two independent reviewers examined each delivery in each round. Code review supplies no operational approval. The normal customer operations build retains all three application choices. The shared build remains under maintenance. See the [application procedure](../runbooks/journey.md#pausing-applications-for-a-plan) for a reviewed withdrawal.

## Observed locally

- `npm run qualify:local` ran type checking, lint and 819 passing tests. H1–H7 passed on local fixtures with M1 and `review-map-one`. The joint product results remain unverified. `npm run coverage` mapped 61,493 of 64,342 lines (95.57%) across 279 LCOV files. No remote coverage import or hosted analysis was attempted.
- `npm run compare:local` repeated the same workload on SQLite, local D1 emulation and local PostgreSQL. Each ran 50 steady writes, 160 replay operations and 20 neighboring operations, restoring 161 records. Six probes in two regions and ten streams imply 22 receipts per minute and 950,400 per 30 days before retries. Hosted latency, monthly charges and co-tenant headroom remain unknown.
- `npm run check:shared` and the production archive with `infra/release/verify.sh` passed in isolated containers. Tests covered first boot and refusal over existing state, separate processes, TLS, writer loss, partial recovery, schema rollback, maintenance and retry. Local archive SHA-256 values were `3fa204c46dbd96f3802a0db9d41acd7ea5a1797bf6b2d2d560ec6f3b11e5e3f9` (shared) and `bb17b5a7660a5ae8ae714da5281ac98380a956ff8c34611feddae9776287e883` (pilot). These builds are for isolated checks only.
- `npm run bench:continuity` exercised mixed HTML and JSON on two simulated hosts. All 1,100 intake attempts succeeded with 110 stored and 990 duplicates. All 20 publications, 20 portal reads and 20 portal writes succeeded. The 10-second run at 120 reads/s completed 1,200 reads with p95 2.723 ms. A half-second burst at 1,200 reads/s completed 600 with p95 1.498 ms. Local restore and verification took 22.8 ms. These are in-process samples with compressed event time. No production throughput, availability or recovery claim follows.
- Promtool checked 18 rules and passed the [alarm fixtures](../../infra/release/alerts.test.yml). Actionlint and ShellCheck passed. [Sampling](../runbooks/shared-cx33.md#continuous-sampling) rejected an incomplete Linux window. The bundle SHA-256 was `901c537c028396b7d136d58808e59d8ee3e503bbf4cec9bca2c98740e3f1869e`.
- Paired synthetic onboarding stored 22 receipts, deduplicated 22 and sent no messages. Four education tests covered small samples, cohort separation, withdrawal and retirement. The monthly exercise covered 43,200 minutes with late correction.
- All 19 website tests passed. Local keyboard and browser exercises covered English and Turkish, script-free flows, narrow and wide views, text enlargement, and 173 automated accessibility scans. A separate offline Chromium run rebuilt all eight plan combinations. Across 32 pricing views at 320 and 1,280 px it checked 76 recommendation or quote destinations. A fully paused copy passed type checking and 62 focused tests. Transfer review for a previously submitted order and recovery of unsaved draft text remained available.

## External evidence and next actions

**26 December 2026 UTC · F06-01 started.** After the initial timeouts the owner supplied the private access procedure and authorized read-only measurement. The operator verified the target and began an exploratory [72-hour observation](../runbooks/shared-cx33.md#continuous-sampling). The operator used the system Python interpreter to stream aggregate Linux counters to a private workstation file. The project's shared CX33 validator checked the format. The system Python sample has no verified collector digest. It cannot qualify the placement. A fresh approved, uninterrupted window from the reviewed collector and independent sign-off are required. A separate local simulation exercised 865 samples over a simulated 72 hours. Only the uninterrupted host window counts toward F06-01. No software was installed and no services were changed. Keep the connection procedure, inventory and raw measurements outside Git.

**Deployment history requires reconciliation.** Older records describe `87787ee` as installed. The [PR 2 merge](master-release.md#current-review) establishes repository history. It does not verify the active production revision on the reviewed target. Treat the [historic test environment](../reviews/helsinki-uat-2026-12-20.md) separately. Check the release and rollback records with the host owner before selecting a clean installation or migration. Preserve all existing workloads. Never import test stores into production.

The initial observation cannot establish sustained headroom. Check the complete window, coverage of peak traffic and backups, and the remaining independent placement evidence before trial authorization. An interrupted window requires a fresh run.

With no completed acceptance receipts supplied, both `npm run --silent journey:evidence` and its `--summary` view exited 2. All 95 observations remain outstanding across six stages. The [19 decisions](../roadmap/current.md#acceptance-register) and [R14–R16](verification.md#expanded-scope) retain their existing dispositions. A passing report still requires independent review.

| Task | Outstanding | Accountable next action |
| --- | ---: | --- |
| F06-01 | 2 | Platform and host owner review the full baseline, deployment lineage, backup custody, on-call capacity and the [matched comparison](../runbooks/production-comparison.md) within zero additional spend. |
| F06-02 | 3 | Release obtains a change window, proves installation, isolation and reversal, and compares the baseline with a separate authorized 72-hour co-tenancy trial. |
| F06-03 | 5 | Reliability obtains two independent outside networks for binding, expiry, denial, transfer and withdrawal. |
| F06-04 | 2 | Incident lead proves separate credentials, correction and return with outside [bulletin readback](../runbooks/independent-bulletin.md) within 15 minutes of loss. |
| F06-05 | 4 | Operations witnesses alarm acknowledgement, saturation, neighboring workloads and independent recovery. Check the one-hour checkpoint and four-hour restoration targets. |
| F06-06 | 36 | Release and Privacy obtain hosted quality, security, privacy, sender, owner and EN/TR participant evidence. Sender work awaits a separate decision. |
| F06-07 | 11 | Relavium sponsor confirms paired revisions, independent funding, H1–H7, opening authority, readback and first operating period. |
| F06-08 | 6 | Education owner verifies R13, funding, classroom permission and first period before closing J15. |
| F06-09 | 16 | Finance obtains seller and provider authority and completes the ordered sandbox, statement, restore and migration checks. |
| F06-10 | 3 | Finance authorizes the paid Team pilot and verifies J16 and actual economics. |
| F06-11 | 7 | Product verifies each offer, terms, support, sign-in, signup and readback before a separate launch decision. |

**Stop and recovery.** Stop on incomplete measurements, unapproved cost or scope, missing duty coverage, mismatched recovery state or a failed readback. Keep the current service and separate publishing path intact. A later authorized change requires a compatible signed-off Master package and inverse procedure. Preserve write and delivery holds through [reconciliation](../runbooks/cx33-production.md). Rebuild and recheck after revision changes. Never transfer these local results into a hosted acceptance record.
