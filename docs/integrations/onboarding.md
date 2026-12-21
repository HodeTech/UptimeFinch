# Product onboarding and retirement

**For product operators and the domain custodian.** How can a new product launch without code in the evaluator? Register scoped data, qualify its evidence and rehearse withdrawal first. Use the [onboarding record](../templates/onboarding.md).

For a hosted customer's request, use the [commercial onboarding runbook](../runbooks/commercial-onboarding.md). It carries these technical controls through qualification, billing or sponsorship, activation and support handoff.

## Integration procedure

| Stage | Responsible party | Evidence to record before advancing |
| --- | --- | --- |
| Submit | Product owner and platform operator | Pin one [onboarding manifest](../reference/onboarding-manifest.md) per initial page and environment. Map public service keys to manual coverage, a two-region probe or a traffic exporter. Review bilingual labels, data exclusions, the fallback and named duty coverage. |
| Validate and rehearse | UptimeFinch operator | Run the manifest check on the proposed set including related environments. Prove the local route through the registry and evidence intake. Retain the file revision, commands and result. |
| Qualify staging | Producer, domain custodian, publisher and privacy reviewer | Pair actual revisions. Validate approved monitor targets, zero traffic, missing evidence, duplicates, late corrections and wrong-environment denial. Demonstrate separate hosts and publishing, complete EN/TR journeys, scoped test delivery, opt-out and restoration. Attach the [evidence matrix](../evidence/verification.md). |
| Activate | Release owner with product and UptimeFinch approval | Approve the scope, staffing, cost, retention, fallback and rollback. Qualify reader and routing before enabling writers. Enable delivery only after provider and consent acceptance. Inspect main and fallback independently after activation. [Release procedure](../runbooks/release.md) |
| Change or retire | Product operator and accountable approvers | Review a successor manifest and preserve the previous revision. Compare affected keys, audiences, writer grants and hosts. Treat withdrawal as an explicit lifecycle action. Confirm retained opt-outs and absence of stale access. |

The submitted manifest describes intended configuration. Grant issuance, DNS and certificate proof, billing, notice delivery and public activation use their existing channels. Keep the [v1 evidence schema](../reference/contracts.md), credentials and private case data separate from page setup.

## Prepare a product

1. Establish accountable product owner, environment, independent publisher and alternate, responder, privacy reviewer and domain custodian. Allocate opaque scope and membership. Check whether a new audience needs another page with its own public labels, subscriptions and host. Never copy credentials or subscriber lists.
2. Define customer journeys, active components, approved locations and required relationships. Give each public key a localized label and a disclosure decision. A shared service may emit different restricted, separately authorized input series for each product. No cross-scope edges. Test a removed family or unavailable cohort.
3. Agree signal owners, cadence, thresholds, expiry, expected volumes, scope of consent, delivery limits, cost and escalation hours. Map existing [v1](../reference/contracts.md) fields first. A genuinely new observation kind or private audience needs contract review, fixtures and permission changes before activation.
4. In staging replay present, zero, lost, late, duplicate, revoked and misrouted observations. Exercise separate language, maintenance, subscription, recovery and incident approval. Compare a second unaffected product with the same public alias. Require reviewed [release evidence](../templates/release.md).

## Domain state and transfer

| Stage | Owner and evidence | If unsafe |
| --- | --- | --- |
| Reserve | Normalize to lowercase ASCII DNS form with a vetted international-domain library, remove terminal dot, reject IP literals, wildcards, ambiguous labels and duplicate bindings. Reserve one generation in the registry. | Do not route unknown or disputed hosts. |
| Prove | Domain custodian proves control with a fresh random DNS TXT challenge tied to page, host and generation, expiring in 24 hours. Verify from two independent resolvers and record proof time. | Expire safely, require a new challenge. Never infer ownership from existing routing. |
| Prepare | Check zone authority, certificate restrictions, routing conflict and rollback record. HodeTech controls binding and renewal accountability. Provider manages certificate keys under [chosen routing](../architecture/technology.md). | If zone is unsupported, hold or approve a separately costed external-hostname service. Never transfer the entire product zone by implication. |
| Activate | Verify TLS, canonical host, page key and generation from two locations. Confirm fallback independent of this parent domain. Publish the route only with authority. | On mismatch disable routing, restore last verified generation only if ownership is still valid. |
| Maintain | Check DNS and certificate daily, review upcoming expiry at 30, 14 and seven days. Reprove on ownership change and at least every 90 days. | Alert custodian on unexpected change. Suspend invalid or expired binding and direct users to preannounced fallback. |

For reassignment stop new sends and redirects, withdraw the old route, purge by generation, remove certificates and stale DNS references under owner control, and verify both regions deny the old alias. Wait at least the larger of 24 hours and observed DNS/cache lifetimes. Re-prove control, use a new generation and repeat isolation tests. Cached copies beyond our control remain a disclosure risk. Never reuse a former subscriber or editorial link on the new page. Only use reserved examples such as `status.product.example` until a real host is approved.

## Retire

Freeze new enrollments, notify existing subscribers of closure only under an approved matching notice, cancel pending work and revoke producers and staff. Remove monitors before domain release. Keep a safe withdrawal page while control is valid. Preserve unsubscribe and deletion access independently of the retired hostname. Remove aliases and fallback mappings, retire sender authority, export only authorized scoped records and purge on the [retention schedule](../architecture/data.md). Verify no job, cache, restored record or retired key can republish. Record residual legal holds, storage cleanup and final external read.

## Local retirement rehearsal

Use a disposable data directory with `npm run seed -- education`. Sign in with the separately issued synthetic staff accounts. On **Status pages**, select the environment under **Environment retirement**. One organization administrator requests retirement, a second administrator approves the same page and host inventory with fresh factors, and the requester applies the approval. Wait for any in-flight local handoff to leave its dispatching state. Preserve uncertain outcomes in the restricted ledger for reconciliation without replay.

For each published page, the independent custodian uses `npm run publish:bulletin -- CUSTODY.json COPY.json` with reviewed withdrawal wording, `lang`, a valid `nextCheck` and `"withdraw": true`. Verify the bulletin on its own address before applying retirement. Closure copy leaves the bulletin readable without a link to the withdrawn reader and disables further publication through that custody. Staff authority does not write the bulletin.

Check that the former host denies reads and enrollment, existing links still accept withdrawal and deletion on the separate service host, and another product remains readable. Keep the retirement marker with the archive chain and the independent consent removal evidence. Cleanup cancels queued notices, removes contacts from the live store and minimizes local mail copies while keeping scoped receipts. The reader and writers remain disabled while cleanup retries. A retired main hostname needs a fresh proof and generation after at least 24 hours, plus any longer externally observed cache lifetime. A known retired environment stays closed when an older archive is inspected.

The registry records approval and disables writers before the separate reader and archive fences are confirmed. The staff page shows pending withdrawal until both fences are written. Startup and the scheduler resume approved pending work. Once the reader fence is in place, a cleanup interruption cannot reopen the route. A fresh product- or organization-scoped privacy reviewer uses **Deletion requests for retired environments** to record review of a subscriber request. The queue grants no publication capability.

Keep the withdrawal bulletin available under separate custody. Real DNS, monitors, erasure, retention and final off-host reads require the responsible owners.
