# Exercise the customer journey

**Local synthetic candidate · 2026-12-20.** [ADR-12](../decisions/12-journey-candidate.md) · [Acceptance matrix](../roadmap/verification.md#commercial-journey-cases). Keep this on a private workstation. No real addresses, credentials, customer content or DNS changes.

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
