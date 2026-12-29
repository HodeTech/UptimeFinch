# CX33 delivery log

> Historical record. See [current work](../roadmap/current.md) for the latest scope and remaining decisions. Dates, holds and next steps below refer to the recorded revisions.

**Started 20 December 2026 UTC on `development` at `c69a39b`.** [Runtime decision](../decisions/14-cx33-release.md) · [Prior evidence](production-evidence.md) · [Release procedure](../runbooks/release.md).

## Current review

On 22 December 2026 UTC, [PR 3](pr-3-remediation.md#merge-and-verification) merged S5, S6 and Phase 01 at `d42c9f1`. [PR 4](pr-4-remediation.md#merge-and-verification) merged Phase 02 at `3352ff8`. [PR 5](phase03-publishing.md#merge-and-verification) merged Phase 03 at `31ce2da` with all 10 review threads closed.

On 23 December 2026 UTC, [PR 6](phase04-operations.md#merge-and-verification) merged Phase 04 at `e1bb87d` with all 14 review threads resolved. Validation and packaging passed. The separate Master SonarCloud analysis was cancelled and deployment was skipped.

Later on 23 December 2026 UTC, [PR 7](phase05-commerce.md#merge-and-verification) merged Phase 05 at `f2869b2` under the [no-payment decision](../decisions/19-zero-charge-agreements.md). The PR quality gate passed. Master validation and packaging passed. The separate Master SonarCloud analysis failed and deployment was skipped.

On 25 December 2026 UTC, [PR 8](pr-8-remediation.md#merge-and-verification) merged Phase 06 preparation, service monitoring and application checkout at `abb25c7`. Validation, packaging, monthly monitoring history and both SonarCloud quality gates passed. The Master workflow produced a pilot archive and skipped deployment. The separate shared CX33 profile was checked in isolation.

On 27 December 2026 UTC, [PR 9](pr-9-remediation.md#merge-and-verification) merged at `9b3ad52`. It adds the [HodeConnect handoff](../integrations/hodeconnect.md), plan controls, capacity diagnostics, platform v26 and [inventory v6](../decisions/25-audit-and-backup-trust.md). The journal stays at v4. Validation and packaging passed on retry. The pilot archive matched the isolated build. The shared profile remains held. No deployment followed the merge.

Prior reviews identified [PR 2](https://github.com/HodeTech/UptimeFinch/pull/2) at `87787ee` as the private installation. The [26 December placement review](phase06-execution.md#external-evidence-and-next-actions) leaves that deployment unverified. The [owner review follow-up](pr-2-remediation.md) defines registration and eligibility for that release. See [current product capabilities and gaps](../reviews/product-capabilities-tr.md) for the scope of the merged package.

## Procedure

For each step commit the implementation, run two fresh independent review rounds against the committed changes, check findings, commit corrections and record evidence here. Check git status and log for a commit made just before a handoff. Do not mark any hosted acceptance complete from local exercises.

| Work | Acceptance | Progress |
| --- | --- | --- |
| S1 · Site, identity and contact | Consistent compact hero system and six finch scenes, price handoff, bilingual portal entry and help, verified accounts with MFA, private staff login, topic-routed inbox and durable mail. Prove invalid submissions, limits, claim, resolution, reopening and mail retry. | Both reviews complete |
| S2 · Customer publication and commercial controls | Guided or JSON setup, ownership and approval, independent public rendering, five selectable languages and complete messages, page controls, promotions under explicit authority. Prove conflicting edits, scope isolation, missing translations, expiry, concurrent coupons and duplicate actions. | Both reviews complete |
| S3 · Operations and release | Privacy-safe request and job diagnostics, health and latency instrumentation, build and release only from reviewed Master, guarded CX33 installation and reversal. Rehearse packaged services. Report production capacity, vendors and cost. | Both reviews complete |
| S4 · PR 2 quality review | Review the complete SonarCloud report, address open findings and check the revised production and private paths. | Both reviews complete. PR merged. |
| S5 · Post-merge usability | Rework the public example, setup flow, help and multilingual manual publication. | Both reviews complete. Merged in PR 3. |
| S6 · Pricing, portals and service history | Restore the comparison and finder, preserve plan intent, improve the two portal menus, validate approvals and show concurrent service updates. | Both reviews complete. Merged in PR 3. |

## Baseline and decisions

Reference builds include local inboxes, pre-created staff, fictional domains, mock billing and fixed public data. Keep regression tests and their isolated entry points available to contributors. A production artifact must exclude these entry points and defaults. Previous Helsinki testing cannot authorize a production rollout. No operator profile, real mail route, processor or production deployment environment was available during planning.

Inspected Relavium `838ec59e4` site documentation and portal `0da3c9a` read-only. Reuse the task index, keyboard search, related actions and troubleshooting pattern. Maintain English and Turkish for operating screens. The status page adds German, French and Spanish. Customer languages are independent of the operator interface.

## Next checkpoint

Keep the private installation on its existing revision until the release owner approves a qualified build. Rehearse the [existing store upgrade](../runbooks/cx33-production.md#existing-stores-before-helper-installation), [independent journal transition](../runbooks/cx33-production.md#appearance-and-publishing-compatibility) and [commercial recovery](../runbooks/cx33-production.md#commercial-rehearsal) with uninterrupted removal. Track [P1-UAT and the sender holds](../roadmap/current.md#acceptance-register) separately. The entries below preserve the evidence recorded at each step.

## S1 working record

Implemented an allowlisted production site build, six compact scenes, real contact intake, scoped inbox with audit, encrypted queue and provider adapter. Portal email challenges bind to a browser and portal. Customers enroll an authenticator. Admin factors and duties require separate operator provisioning. The guide is searchable in both languages. Baseline checks passed on 208 application tests, 13 website checks and 48 local site layouts in Brave. The release service runner and private configuration are S3 work. No mail was sent.

S1 implementation 93b133e. Round one reviewed identity and contact independently. Corrected native form origin handling, expired sessions, localization during verification, inquiry links across sign-in, ownership, resubmission after closure, notification duty changes, disabled offline forms and indexed pagination. Checks passed on 211 tests, 13 site checks and Brave at 375 px using isolated request interception. No provider traffic. Next run a fresh second round.

Round one fixes 7ac1d19. Round two independently reviewed the UI, identity and mail systems. Corrected list ownership, mail lease completion, held jobs, queue priorities, plan intent, support topic, multilingual retry paths, MFA attempt budget, multiline input and list query cost. Brave, 13 site checks and 213 application tests passed. The S3 worker must vary priority so time-critical codes and other mail both progress. A production mail receipt, real staff setup and external reachability remain launch checks.

## S2 working record

Additional S1 keyboard corrections 7a536d4. Implemented guided and bounded JSON setup, independent review with current DNS and host approval, a single 15-day term per registrable platform domain, role-limited workspaces and five visitor languages. Added manual updates, corrections, appearance, team access, promotion management, confirmation and an isolated public reader. The owner reuses the same plan and term for additional pages on the same domain. A percentage records a first-month quote only. No processor has been supplied. Free days are a separate grant. One grant per platform. Distinct people count verified accounts.

Initial checks passed on 219 tests, 13 website checks and Brave using simulated DNS and mail including setup, approval, updates and settings. Real DNS, TLS and delivery remain external checks. Next run two independent review rounds for S2.

S2 implementation 1f80c14. First round found a native file control collision, repeated campaign issuance, preview timing, expired publications, stale draft translations, access after host removal, list pagination and input recovery issues. Fixed them and clarified plan scope and base pricing. The runner must pass the same exact approved host list to reader and writer, restart both on change, and withdraw at the proxy first. Browser now selects a real JSON file before entering edit and confirming. Type checks, lint, Brave and 23 focused tests passed. Next run S2 round two.

S2 round one fixes ecd280b. Round two fixed DNS scheduling fairness and prompt withdrawal of confirmed invalid proofs, clarified publication state, seat and plan conflicts, promotion deadlines, Scale base pricing and FAQ terms. Cached locale formatters. A private translation no longer changes the public correction date. Verified type checks, lint, 25 focused tests, 13 site checks and a Brave round trip from file selection to a German and Spanish public update. The local qualification and database comparison ran successfully on ecd280b. Hosted comparison remains unverified.

## S3 working record

S3 implementation acf1c63 followed S2 second-round fixes 21af151. Implemented separate reader and writer units, a production-only build, verified archive, Caddy routing, restricted receiver, [operations and Relavium runbook](../runbooks/cx33-production.md), [purchasing report](../research/cx33-production.md), encrypted backup job, private diagnostics, request and mail correlation, metrics and alert rules. Retired manual preview dispatch. Local 226-test suite passed. The packaged Linux exercise passed without external network, including writer restart and independent reads. ShellCheck, actionlint and Caddy validation passed. No remote provisioning, real mail or rollout. Next run both S3 review rounds.

S3 first-round corrections 7ac4468. Round one corrected first-use enrollment, recovery preparation, DNS reproof under hold, rollback and schema guards, confirmed external revision before unpausing, worker drain, missing hold storage, private error handling at Caddy, retries and first-error metrics. The network-disabled rehearsal now covers real local Caddy TLS, separate service users, offline backup recovery, delayed mail acknowledgement, first install, absent state, rollback and confirmation. Activation exercises use simulated systemd and curl. The local regression suites, coverage, Playwright and journey restart passed. Next run S3 round two and finish the documentation index.

S3 first-round fixes 7ac4468. Round two found rollback pause persistence, incompatible migration history, invalid snapshot acceptance, staff input drift and monitoring gaps for paused writes and retired hosts. Added prefix checks before migrating, evidence for negative restarts, stricter snapshot and enrollment checks, restoration of rollback flags and a ten-minute pause alarm. The alert fired in an isolated rule exercise. Private GitHub billing declined the required-reviewer rule. Created the production environment with a Master-only branch policy. Deployment requires an exact merged SHA from the owner via manual dispatch and a repository enable switch. The switch, deployment credentials, actual server enrollment and opening remain outstanding. A new push to Master runs checks automatically.

## Pre-merge handoff archive

| Delivery | Initial | Round one | Round two |
| --- | --- | --- | --- |
| Site, entry, contact and guide | 93b133e | 7ac1d19 | a4245cc and 7a536d4 |
| Status pages, access and campaigns | 1f80c14 | ecd280b | 21af151 |
| Operations and CI/CD | acf1c63 | 7ac4468 | a2c7bc0 |
| PR quality fixes | e6fe76c | d523a5c | No further review findings |

Resume with the current development → Master PR and check its exact commit and hosted results in GitHub. The new code supersedes preview deployment for this release. The original 29 local commits already on development at intake are part of the PR. Follow [production enrollment and approval](../runbooks/cx33-production.md) and the [purchase and admission plan](../research/cx33-production.md) before any activation. The package only provides manual status publication. Subscription delivery, live measurement, payment settlement and automatic failover have separate acceptance criteria. Do not infer their availability from the marketing comparison or historical local candidates.

Final S3 follow-up. Snapshot verification now requires all operational tables including verification challenges. The activation rehearsal takes the recovered database produced by the bundled writer and isolated edge exercise. This replaces a simplified schema fixture.

## PR 2 follow-up

GitHub Actions passed at 8eebd6d. The separate SonarCloud check requested corrections. Restricted database backup and recovery to fixed names in private directories, changed the public language lookup to select a supported code, and corrected reliability diagnostics in the regression entry points. Added Linux checks for refusal to overwrite previous files, backup ownership, restoration and the prepared database, plus reader checks for disabled languages and an inconsistent language list. Local checks passed on 226 tests and the packaged offline exercise. Recheck [the current PR checks](https://github.com/HodeTech/UptimeFinch/pull/2/checks) before merging. No host changes.

The first follow-up review of 928ae72 found that failed validation could leave a pre-release copy under the final filename. Publish a self-contained copy only after validation and close. The Linux exercise now requires failure to leave no final file. All five locale checks verify both the document language and translated text. The 12 workspace tests and the packaged Linux exercise passed.

The second follow-up reviewer reported no further issues through d7fcc11. GitHub Actions passed at 928ae72. The next SonarCloud report also flagged host admission and duplicate CSS. The host list now comes from bounded standard input. Archive validation works inside a newly allocated directory and enrollment reads a private, fixed staff file. Updated the commands and added an offline staff enrollment rehearsal. Corrected the duplicate rule, made expiry handling explicit and now compare exact input keys without serializing them. Recheck the final revision in GitHub.

Additional operator review of 9e96d9c identified a Linux UID mismatch in CI. Keep the temporary parent private and set the verified bundle permissions before mounting it read-only for the first unprivileged Node run. Repeat the package and Linux checks for the final SHA. The repository tests, coverage, site, portal journeys and private journey restart passed locally.

Operator round two confirmed the bundle fix. Set the rehearsal Caddy input permissions explicitly, require distinct roles, bound the generated configuration to the writer limit and exercise invalid enrollment before a valid one. The offline rehearsal passed under umask 077. Also consolidated duplicate tier selectors and clarified input handling. At 9e96d9c the reliability condition passed. The remaining SonarCloud security rating needs verification before merge. Use the current PR checks for the authoritative result.

## S4 · Full SonarCloud review on PR 2

The complete report at 2021b86 lists six security findings, 225 maintainability findings and no remaining reliability failures. GitHub Actions passed for the same head. Review the contact receipt language link, restrict the offline package checker to the verified mount, use known Docker installations for the local comparison and constrain local bulletin references to the isolated loopback fixture. Group the readability work by portal, page, form and operational responsibility. Keep tests and rule scope intact. Check the complete issue list after the next analysis, then repeat the independent reviews against the committed change and verify the production bundle.

S4 implementation. Addressed the reported locations including the local-only bulletin URL builder, operator scripts, form responses, status and billing views, language navigation and strict JSON scan. Added a bilingual receipt test and checks for repeated decoded keys, independent scopes and incomplete string input. Local checks passed on 227 tests, all 13 website checks and the affected-file complexity and expression checks. Next verify packaging, read the next remote report in full and complete two independent review rounds.

Round one at e6fe76c. Two independent reviewers reported a browser compatibility issue in the estimator and the Docker CLI location on alternate installations. Fixed both and documented the paths. Differential checks matched on 512 UI cases and 5,040 synthetic billing combinations. All original reports cleared on SonarCloud, with security and maintainability at A. The fresh analysis reported three type intersection issues and three maintainability issues in the revised code. Switched to an explicit ImportMeta declaration, simplified navigation and scan control flow, and allowed synchronous responses in the timing wrapper. All 227 tests and Linux checks passed locally. Next run independent round two and verify GitHub checks.

At d523a5c the PR 2 quality gate passed with zero open issues and zero open hotspots. New security, reliability and maintainability were A. Duplication was 0.7%. No rules, thresholds or exclusions changed. A hosted run at e6fe76c had read the login error text before Chromium applied native autofocus. The keyboard rehearsal now waits for the same required focused element using the bounded read-only browser assertion. No focus is injected and the form submission is never replayed.

Round two at d523a5c. Two fresh reviewers found no actionable regressions. Compared 746 portal responses and 25,000 JSON inputs across the revisions. Checked ten build entry points, synchronous and asynchronous instrumentation, and the 52-file archive. The clean checkout passed 227 tests, 13 site checks, the browser journeys, the local store comparison and the offline Linux exercises. The approval record remains the latest PR checks and owner review. Do not enable production dispatch until the operator completes the host checklist.

## S5 · Post-merge experience review · 2026-12-21

This review assumed the private CX33 environment ran Master `87787ee`. See the [later placement review](phase06-execution.md#external-evidence-and-next-actions). The development candidate restores the website scenes, interactive examples and searchable FAQ. It also changes plan selection, the bilingual management guide, setup, review, publishing and the five-language reader. Staff authentication uses the device and separately issued setup material. Only a new customer enrollment reveals its QR in the portal.

The first review covered native interactions, plan limits, draft preservation, accessible event links and the difference between measurement and manual communication. The second covered incomplete JSON examples, switching language with errors or unsaved input, chapter selection, mobile controls and incident visibility. Run the browser and packaging checks against the clean candidate before promotion. Owner UAT and release approval remain separate.

## S6 · Pricing, portals and service history · 2026-12-21

Base `a3f2283`. Implementation `c8ba6cf` restored the plan finder and comparison to the invitation site and added five integrated scenes. The management and operator portals gained permission-aware navigation, plan handoff and clearer work queues. The reader surfaces manual reports by service without assuming that quiet days were healthy.

Three independent reviewers covered the interaction paths, page composition and reader in round one. Commit `f33d6af` reconciled active approvals, protected plan intent on retries and language switches, corrected review links and distinguished simultaneous incidents and history.

Three fresh reviewers covered the approval workflow, pages and reader in round two. Commit `cb73af1` tied each approval to the state actually displayed to that reviewer, made the reporting time and same-minute event links unambiguous and removed the redundant address input. Resetting the calculator also retires stale values received through a language switch.

Local verification on `cb73af1` passed type checking, lint, 271 application tests, the browser journeys, 13 website tests, 42 automated accessibility scans and 156 website layout checks. The coverage run mapped 24,007 of 25,709 lines. The isolated Linux package exercise passed the Caddy TLS, process isolation, recovery, refusal and rollback cases. The writer and reader source maps confirmed that neither the journey application nor the separate notification and measurement services are in this package.

The private Master installation, public DNS and provider mail were untouched. Hosted checks, operator acceptance and any rollout remain separate. The [feature assessment](../reviews/product-capabilities-tr.md) records which commercial targets remain open.
