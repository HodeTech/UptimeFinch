# UptimeFinch by HodeTech

**Email · 27 December 2026, Istanbul.** [Owner direction](docs/reviews/owner.md#hodeconnect-integration) and [HodeConnect REST v2 handoff](docs/integrations/hodeconnect.md). Local integration and isolated synthetic testing are authorized. Preserve installed settings. Keep external provisioning, live notices, private cutover and provider qualification paused. Subscriber exercises use an isolated synthetic sink.

UptimeFinch is a shared service for checking product health and communicating incidents. Its first page is intended for `status.relavium.ai`. A developer should be able to see that one model family is failing while the gateway and other families work. LearnStack tests the same idea with a disrupted classroom and working learning resources.

**[Current roadmap](docs/roadmap/current.md)** · [Six implementation phases](docs/roadmap/current.md#delivery-phases) · [Completed work](docs/roadmap/completed-works.md) · [Deferred findings](docs/roadmap/deferred-tasks.md)

**Master · 28 December 2026, Istanbul.** [PR 9 merged at `9b3ad52`](docs/evidence/pr-9-remediation.md#merge-and-verification). It adds [HodeConnect REST v2](docs/integrations/hodeconnect.md), per-plan application controls, capacity diagnostics and [signed backup inventories and audit history](docs/evidence/security-maintenance.md#second-rehearsal). [PR 8](docs/evidence/pr-8-remediation.md#merge-and-verification) introduced service monitoring, portal updates and application checkout. Deployment, live mail, card processing and public opening remain on hold.

**29 of 40 roadmap outcomes complete (72.5%).** Phases 01–05 are complete. [Phase 06 local preparation](docs/evidence/phase06-preparation.md) is merged, including a [held shared CX33 package](docs/runbooks/shared-cx33.md) with no demo data, collection or sending. All 11 external outcomes remain open.

**In progress · [F06-01](docs/roadmap/phase06-continuity-and-production-acceptance.md#f06-01--choose-the-runtime-from-measurements).** The [read-only observation](docs/evidence/phase06-execution.md#external-evidence-and-next-actions) started on 26 December. Start a fresh [72-hour baseline](docs/runbooks/shared-cx33.md#continuous-sampling) using the verified collector on the deployment volume. Verify the installation history and compare runtime options without incremental spending. The PR 2 merge alone cannot establish a deployed revision. Follow the [upgrade procedure](docs/runbooks/cx33-production.md#existing-stores-before-helper-installation) before any separately approved rollout.

**CX33 pilot.** [Implementation and review log](docs/evidence/master-release.md) · [Deployment and Relavium onboarding](docs/runbooks/cx33-production.md) · [Capacity and purchasing report](docs/research/cx33-production.md). Subscriber delivery is disabled by default. See the [acceptance register](docs/roadmap/current.md#acceptance-register) before promotion.

**Local reference implementation.** The eight local roadmap steps cover measurement and intake, independent reading and publication, consent, delivery, fallback, restore, qualification and repeatable product onboarding. The [local evidence register](docs/evidence/implementation-evidence.md) records the tests and reviews. The [task register](docs/evidence/pilot-register.md) covers 25 pilot tasks. The [verification matrix](docs/evidence/verification.md) tracks production acceptance.

**Production engineering · 2026-12-21.** Review [A1–A5 implementation and remaining work](docs/evidence/production-evidence.md), the [database comparison](docs/runbooks/production-comparison.md) and the [private staging procedure](docs/runbooks/shared-journey.md). The hosted runtime decision remains open.

**New local customer journey.** Run `npm run journey` on Node 22 with the locked dependencies. Start with [account verification and setup](docs/runbooks/journey.md), then test [workspace, billing and closure](docs/runbooks/journey.md#run-customer-and-workforce-operations). Use disposable data. [Evidence and remaining gates](docs/evidence/journey-evidence.md).

**Customer journey design.** [Explore the offline prototype](docs/product/portal-preview.html) · [Signup to activation](docs/product/customer-journey.md) · [Customer and workforce portals](docs/product/portal-workspaces.md) · [Six delivery phases](docs/roadmap/current.md#delivery-phases). The private UAT deployment still uses operator-created accounts.

## Transactional email

The isolated writer supports HodeConnect REST v2 for access codes, monitored incidents, billing reminders and operational notices. Run `npm run mail:templates` for 26 bilingual direct messages and 25 isolated subscriber samples. [Setup and reversal](docs/integrations/hodeconnect.md) · [Review and verification](docs/evidence/pr-9-remediation.md). Hosted delivery requires separate qualification.

## Start here

- Working on Relavium? Read the [Portal handoff v0.2](docs/integrations/relavium.md) and [interface draft](docs/reference/contracts.md). Both teams can use fixtures independently.
- Making the decision? Read the [owner brief](docs/reviews/owner.md), [comparisons](docs/research/selection.md) and [monthly arithmetic](docs/research/cost.md).
- Running the release locally? Use `npm run build:production` and `bash infra/release/verify.sh` with Docker. The archived [Helsinki baseline](docs/reviews/helsinki-uat-2026-12-20.md) covers the earlier installation.
- Preparing to build? Follow the [product requirements](docs/product/requirements.md), [architecture](docs/architecture/overview.md), [implementation plan](docs/roadmap/current.md#implementation-and-review) and run `npm run check` after `npm ci --ignore-scripts`.
- Reviewing failure response? Start with [continuity](docs/runbooks/continuity.md) and [paper walkthroughs](docs/reviews/review.md).

HodeTech owns UptimeFinch. The recommended design keeps the page and publisher outside the product deployment. A failed status service cannot stop product traffic. Relavium's 99.9% monthly gateway objective is internal. No customer uptime promise or commercial launch is authorized.

## Run the synthetic reference locally

Use Node 22.19 or later in the Node 22 line for development and the D1 comparison. The portable runtime alone supports 22.13+. Start from an empty local data directory.

```sh
npm ci --ignore-scripts
export UPTIMEFINCH_SECRET="$(openssl rand -base64 32)"
export UPTIMEFINCH_DATA_DIR="$(mktemp -d)"
npm run seed
npm start
```

Open the addresses printed by the seed command. It creates two separate synthetic audiences with the same page alias and writes restricted enrollment and individual custody files under the data directory. Use the synthetic publisher credentials and an authenticator to preview an update on the Alpha page. Run `npm start -- --reader` to serve existing snapshots with the staff application disabled. The reader needs the public snapshot and host-binding directories. Use a separate copy containing those directories for a policy review of independent readback. The local seed puts all synthetic custody packs on one workstation. Real custodians require their own trusted storage.

`npm run rehearse:observe` creates a temporary synthetic environment and exercises two local runners, signed intake, ordered evaluation and scoped snapshot reading. The report includes observed states and private case counts. The local grant's optional origin constrains the intake host in the harness. External peer and network provenance require separate qualification.

[Documentation map and evidence legend](docs/README.md) · [Contributing](CONTRIBUTING.md) · [Safe reporting](SECURITY.md) · [Agent guidance](AGENTS.md)

The staff workspace includes synthetic domain proof and local mail controls. Local send authority starts held. The publisher can review the current snapshot before independently authorized delivery. The seed also creates separate bulletin custody files. Run `npm start -- --bulletin` with `UPTIMEFINCH_BULLETIN_DIR` to serve only those public bulletin files. The bulletin publisher uses `npm run publish:bulletin -- CUSTODY.json COPY.json`, with reviewed `text`, `lang` and UTC `nextCheck` in the copy file. Publication rotates the custody token in the protected file.

For a synthetic continuity rehearsal, run `npm run archive -- capture alpha-review` and `npm run archive -- restore alpha-review`. Restore creates a fresh temporary environment and reports checkpoint age and the restored measurement watermark. Archived contacts require re-verification, copied public material remains held for disclosure review and send authority starts disabled. Use `npm run archive -- retain alpha-review` to apply the synthetic retention window after verifying a recent encrypted archive.

Run `npm run qualify:local` from a clean committed revision to assemble the local candidate and reproduce opening and rollback with sends held. Run `npm run rehearse:education` for cohort suppression, scoped local delivery and retirement. To inspect both products manually, use `npm run seed -- education` in a fresh data directory. The [onboarding guide](docs/integrations/onboarding.md#local-retirement-rehearsal) documents separate bulletin custody and retirement review.

Run `npm run preview:ui` to open a loopback preview with a simulated Relavium family outage, separate planned work and an unmeasured LearnStack page. The command prints the addresses and the location of its synthetic mail inbox. For the browser check and the design rationale, see the [status experience review](docs/reviews/status-experience.md).

To prepare another product, use the [integration manifest](docs/reference/onboarding-manifest.md). Run `npm run onboarding:check -- path/to/product.json` to validate a proposed scope. Add `--rehearse` before the file paths to exercise local synthetic manifests in a disposable runtime.
