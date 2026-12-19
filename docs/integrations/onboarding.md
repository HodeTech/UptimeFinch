# Product onboarding and retirement

**For product operators and the domain custodian.** How can a new product launch without code in the evaluator? Register scoped data, qualify its evidence and rehearse withdrawal first. Use the [onboarding record](../templates/onboarding.md).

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
