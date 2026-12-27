# Exercise the customer journey

**Local synthetic candidate · 2026-12-20.** [ADR-12](../decisions/12-journey-candidate.md) · [Acceptance matrix](../evidence/verification.md#commercial-journey-cases). Keep this on a private workstation. No real addresses, credentials, customer content or DNS changes.

For a separately authorized shared test machine use the [private CX33 package and capacity procedure](shared-journey.md). Helsinki's existing preview routes remain unchanged.

## Prepare

Run `npm ci --ignore-scripts` and `npm run journey` on Node 22. Open `artifacts/journey-site/tr.html` or `index.html` in a browser. The isolated build routes the three plan cards and calculator to `http://localhost:8897/signup`. The normal website keeps the walkthrough. This harness holds two separate registries and origins in one process. It cannot prove process isolation. State persists under the private ignored `data/journey`. Keep the keys, independent history and both stores together for reconciliation.

1. Choose a plan, use a fictional address ending in `.test`, choose a new test password and inspect the matching local message in `data/journey/test-inbox` privately. Verify the code, enroll the disposable factor via QR or manual entry and keep the temporary applicant recovery codes private.
2. Create a platform such as `orchard.test`. After saving the first step, try the generated v1 JSON template or complete the wizard. The test allows the exact HTTPS path `/health` on that product. No network call is made. Confirm the private comparison and submit. Capture the reference, submitted revision and product domain.
3. The separate fixture custodian must review those three values and the durable party and lineage identifiers. For repeat requests, use the same lineage through renames, transfers and aliases. Do not infer either identifier from the applicant email. Unknown continuity must remain pending. An example for a disposable verified fixture follows.

```sh
node --import tsx scripts/journey.ts attest APPLICATION_ID REVISION orchard.test orchard-company orchard-app pass
```

4. Use two distinct browser profiles at `http://127.0.0.1:8898/staff/login`. The synthetic enrollment records `operator-1.json` and `operator-2.json` are private to this test under `data/journey`. The first reviews and recommends or returns for changes. The second independently confirms. Use a fresh authenticator code for each decision. Reject a stale revision. On capacity loss reconcile the existing reservation and retry the same request.
5. Sign back in at `http://localhost:8897/signin` after the role change. Check the private preview, deadline and notification receipt. An approval never activates real service endpoints, mail or payment.

Stop with Ctrl+C. A failed or ambiguous restoration requires custody review. Keep the old Helsinki preview available independently.

## Run customer and workforce operations

The first local operator has review, portfolio, trial and support capabilities. The second has approval, trial, finance, operations, audit and support capabilities. Financial support requires both finance and support. The third enrollment supports custody. These disposable assignments expire. Use separate browser profiles. If a review is stale, refresh its evidence and obtain fresh decisions. Enrollment and inbox files are private test artifacts. Do not attach them to a ticket, PR or screenshot.

1. After activation, open **Platforms** and choose the domain. Check the private preview and exact deadline. New workspaces start without publisher or finance authority. Invite only disposable addresses. A nominated address still needs independent review.
2. For a three-seat Launch rehearsal, use owner A, additional administrator B and responder C. Register B and C separately and complete verification. A invites B as administrator. Without an eligible customer reviewer the two workforce operators recommend and confirm under **Team reviews**. B accepts on **Platforms** and signs in again. A invites C and B confirms. Assign publisher to B from A and to A from B, using the workforce witnesses when the only other administrator is the recipient. Each acceptance requires a new sign-in. A person with several roles consumes one seat.
3. Use **Page and sources** to propose a brand, default language, titles or service labels. The scoped JSON editor preserves identifiers, dependencies and targets. A different administrator checks and applies the revision. For measured sources prepare the local registrations and wait for the minute to close before submitting fixture evidence. Confirm the receipt and retry counts. Rotation needs a prepared private source and independent approval. No outbound target is contacted.
4. Start the separate bulletin reader in another terminal. A fixture custodian enrolls the approved application once. Confirm the fallback address shown under page settings. Neither operation opens the main reader.

```sh
npm run journey:bulletin
# In another terminal
npm run journey:bulletin -- enroll APPLICATION_ID
```

5. With sufficient coverage, A requests the local reader and B independently approves. Use the workspace link to the generated host on port 8899. Keep the application and workforce origins distinct from the reader. A bare request without a binding returns 404. The bulletin runs separately on port 8900. DNS and TLS for real domains remain pending.
6. As C select two affected services, save a private draft and switch language. Check that both selections persist, then submit an English and Turkish incident. Team and Scale can reuse text templates. An independent publisher checks all affected services, times, both languages, correction and audience. Compare the private decision, actual public readback and test delivery counts separately. Allow the local worker up to 15 seconds. Verify the other workspace. Repeat with maintenance and a correction. When correcting, select the report on the matching timeline page. Keep the stage, original service set and maintenance interval. Verify an attempted silent change of service scope returns to a private draft. Check the original and proposed services before approval. A held sender needs a separate reviewed restoration. Reconcile an uncertain receipt or obtain independent approval to abandon without sending again.
7. As a member open a service request. The workforce support operator claims it for 30 minutes. Try an internal note and a public reply, then resolution and reopening. Only the public reply belongs in the customer thread. A financial case requires financial access. Use disposable plain text without personal information.
8. Assign a billing role through the same team process. The billing contact needs authority over all included workspaces. Request the exact test quote and accept it. Under **Finance**, the second operator records a simulated failure, settlement or confirmed void. Verify customer history, grace and the next estimated amount. Only a current paid term without a pending successor can be cancelled by its billing member. The simulator uses USD, zero test tax, 30-day intervals, no automatic debit and three days of grace on a failed renewal. None of these define live terms.
9. In **Trials and licenses** propose a shorter future UTC deadline with a reason. Use a different trial manager for approval. Restore the original end while the shortened trial is still active. Anything after the original 360 hours must fail. At expiry ordinary growth is held. A separately reviewed billing role can still be assigned. A solo owner who needs closure without quorum should open an ownership review with support. This creates a case without granting another administrator.
10. Request a reviewed public export with a purpose and language. After a second administrator approves the exact generation, download once within 15 minutes. Keep the file private and remove it within 24 hours. Test a same-scope import, inspect the private archive and reverse it. Changing an identifier, component scope or consent data must fail. An import never enrolls a subscriber.

### Sponsored rehearsal and closure

For a disposable Scale workspace with no accepted checkout, use a unique fixture agreement, two distinct fixture references and an explicit future UTC review end. Use the actual application reference in place of the placeholder. This records a synthetic zero-charge agreement only.

```sh
node --import tsx scripts/journey.ts sponsor APPLICATION_ID fixture-grant-a fixture-funder-a fixture-reviewer-b 2027-03-01T00:00:00Z
```

Before closing a bound fixture, verify the exact host and application and complete the intended export. The independent custodian runs `npm run journey:bulletin -- withdraw APPLICATION_ID` only for the intended end-of-test closure. This withdrawal is final. Confirm the bulletin no longer links to the main page. Request and independently approve retirement. Check that the reader stops serving the page and ordinary workspace access ends. Privacy reviewers retain a separate route from **Platforms** for purpose-bound deletion decisions. Check that another organization is unaffected and the prior trial is still consumed.

### Pausing applications for a plan

Use the [reviewed list](../../src/domain/application-holds.json) in the same revision as the writer, application site and evidence report. The empty list retains all three choices in the customer operations build. To pause Scale, for example, commit `["scale"]`. Valid IDs are `launch`, `team` and `scale`, each at most once. Keep the decision, reason, review owner and reopening evidence with the restricted release record. An offer hold only stops new intake. It grants no deployment, sales or collection authority.

1. Build the static application site into `artifacts/applications-site` with `npm run build:applications`. Inspect EN/TR pricing, calculator, FAQ and contact. Exercise the [release portals](../../src/release/app.ts) from the same clean revision using `npm run check:customer` with a local Chromium browser (`UPTIMEFINCH_BROWSER` if needed). Its isolated fixture intercepts requests. Keep `npm run journey` for the separate prototype rehearsal. Runtime settings cannot override the policy. The shared maintenance profile stays closed.
2. Run `node --disable-warning=ExperimentalWarning --import tsx --test tests/release-payment.test.ts tests/release-opening.test.ts tests/release-contact.test.ts` for held-plan behavior in the isolated release fixtures. Check stale registration, pending invitation, draft, coupon and checkout. A paused choice must require a new selection. When every plan is paused, an owner can copy unsaved input without submitting. Verify an existing order retains its amount and reference. A permitted finance or admin reviewer can still reconcile it.
3. Build the preview with `node website/build.mjs`. Run `npm run check`, `npm run check:release` and `node --test website/check.mjs`. Rebuild and verify the matching site and writer with `npm run build:production && bash infra/release/verify.sh production`. The isolated checks exercise all eight plan combinations in both languages, including partial and full pauses. The offline report keeps F06-11 held for a paused offer even with otherwise complete receipts. Reopening requires a reviewed change, new evidence and owner authorization.

### Quality and release evidence

Run the following from a clean, committed revision on Node 22.

```sh
npm run qualify:local
npm run coverage
npm run rehearse:education
npm run onboarding:check -- --rehearse fixtures/onboarding/relavium.json fixtures/onboarding/learnstack.json
node website/build.mjs
node --test website/check.mjs
npm run --silent journey:evidence
npm run --silent journey:evidence -- --summary
```

The `checklist` in the report maps required observations to the 19 [commercial acceptance rows](../roadmap/current.md#acceptance-register). Use the current template. An older register with missing observations stays held. For example, a missing settlement blocks P5-FINANCE and subsequent paid decisions while a completed sponsor review can proceed to independent verification. Technical readiness, observability, issuer policy, legal approvals, participant feedback, verified callbacks, settlements and reversals each require their own evidence. The offline report grants no authority.

Start from a clean worktree. Use `--summary` with the same optional evidence path to review F06-01 through F06-11. Each of the 95 observations appears in one task count. Read the earliest hold first. Public read and bulletin exercises can collect independent evidence while deployment is held. Deployment observations follow the runtime and regional cost review. Recovery observations must follow deployment, outside read and bulletin evidence. A later task with zero outstanding items still waits for its prerequisites. Sandbox observations follow the [provider sequence](../roadmap/phase06-continuity-and-production-acceptance.md) in order. Separate R14–R16 decisions and independent verification remain necessary.

The evidence report exits 2 when a required observation is missing, expired, out of order or failed. Exit 1 means invalid input. For an offline review use `npm run --silent journey:evidence -- --template` and fill an untracked copy with opaque identifiers, source, distinct owner and reviewer, observed and expiry times in UTC milliseconds and outcome for each gate. Pass the path as the sole argument after `--`. Omit unavailable records. Keep the full commit ID unchanged. An exit of 0 still requires independent inspection and authority. The tool never admits traffic or issues a payment. J15 closes after both sponsored stages, ahead of sandbox and paid pilot review.

The [CI workflow](../../.github/workflows/production.yml) keeps the TypeScript LCOV artifact on PRs. After the project administrator selects [CI-based analysis](https://docs.sonarsource.com/sonarqube-cloud/advanced-setup/ci-based-analysis/github-actions-for-sonarcloud), configure repository variables `SONAR_ORGANIZATION`, `SONAR_PROJECT_KEY`, the protected `SONAR_TOKEN` secret and lastly `SONAR_CI_ENABLED=true`. The pinned scanner runs only after a reviewed merge reaches `Master`; pull requests never receive the token or run the scanner after untrusted code. Check the [coverage import](https://docs.sonarsource.com/sonarqube-cloud/enriching/test-coverage/javascript-typescript-test-coverage) against the exact merged revision. Keep credentials out of the repository, shell history and chat. Disable the opt-in and coordinate restoration of the previous project analysis mode if the import does not reconcile.
