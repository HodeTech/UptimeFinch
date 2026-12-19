# Authoritative task register

**For delivery leads.** What work can start together? Every engineering row is **Planned** for production acceptance; local synthetic implementation evidence is tracked separately in the [evidence register](implementation-evidence.md) and does not establish operational acceptance. IDs are permanent. Dependencies below are finish-to-start. Parallel entries indicate compatible work when prerequisites and staffing permit. Days are person-days including ordinary tests, review and documentation. Responsible roles are proposed functions.

All work requires appropriate owner authorization. External conditions in the [phase plans](README.md) still apply even where internal dependencies are empty. Each proof is expected evidence. On failure stop the affected path, retain the prior compatible release and record a new verdict. See [requirement coverage](verification.md).

The local work authorized for ST-00-01 through ST-06-03 is complete. The [eight implementation steps](implementation-plan.md#delivery-steps) map these IDs to code, reviewed fixes and command results in the [evidence register](implementation-evidence.md). Hosted pilot gates, opening and real education adoption remain Planned.

## Validate

| Task · Planned | Outcome and scope | Owner · days | Requires | Parallel | Acceptance and evidence |
| --- | --- | --- | --- | --- | --- |
| ST-00-01 | [Freeze scope, roles and release gates](../reviews/owner.md) | Lead · 2–3 | None | ST-00-02 | Independent authority and budget recorded. Unowned recovery blocks entry. |
| ST-00-02 | [Compare edge and portable qualifications](../architecture/technology.md) | Architect · 3–5 | None | ST-00-01 | Record limits, region and identity inventory, cost and isolation experiment plan. Switch if mandatory placement fails. |
| ST-00-03 | [Agree M1 and private v1 fixtures](../reference/examples.md) | Reliability · 2–4 | ST-00-01 | ST-00-02 | Two independent calculations agree on H1–H3. Resolve omitted samples before freezing. |

## Publish

| Task · Planned | Outcome and scope | Owner · days | Requires | Parallel | Acceptance and evidence |
| --- | --- | --- | --- | --- | --- |
| ST-01-01 | [Separate scopes, registry, audit and version guards](../architecture/data.md) | Platform · 4–6 | ST-00-01, ST-00-02 | ST-00-03 | Two stores and duplicate aliases stay separate. Deny stale grants. Capture denial and concurrent-write records. |
| ST-01-02 | [Serve an isolated branded snapshot and current read](../reference/contracts.md) | Web · 3–5 | ST-01-01 | ST-01-03 | Capture cold reads, no-script expiry, missing object and wrong host. Roll back on unsafe cache. |
| ST-01-03 | [Enable independent staff roles and recovery access](../reference/access.md) | Security · 4–6 | ST-01-01 | ST-01-02 | Record second factor, revocation, wrong-role denial and Portal-free login. Disable grants on mismatch. |
| ST-01-04 | [Publish and correct manual reports](../reference/states.md) | Web · 4–6 | ST-01-02, ST-01-03 | ST-02-01 | Show outside read during simulated sign-in loss, losing editor conflict and immutable timeline. Freeze publication on drift. |

## Observe

| Task · Planned | Outcome and scope | Owner · days | Requires | Parallel | Acceptance and evidence |
| --- | --- | --- | --- | --- | --- |
| ST-02-01 | [Accept scoped observations and runner registrations](../reference/contracts.md) | Platform · 4–6 | ST-00-03, ST-01-01 | ST-01-04 | Return durable receipts, duplicate and conflict results, deny bad target and expired grants. Disable writer on leakage. |
| ST-02-02 | [Evaluate two runners, coverage and ordered snapshots](../reference/measurement.md) | Reliability · 5–8 | ST-02-01, ST-01-02 | ST-03-01 | One staged target fails regionally and recovers. Compare M1 history after late replay and crash. Stop stale projector. |
| ST-02-03 | [Route staff alerts and review internal release](../runbooks/incident.md) | Reliability · 3–5 | ST-02-02, ST-01-04 | ST-04-01 | Record one deduplicated case, lag alarm, no public send and recovery during a missing slot. Hold on false green. |

## Integrate

| Task · Planned | Outcome and scope | Owner · days | Requires | Parallel | Acceptance and evidence |
| --- | --- | --- | --- | --- | --- |
| ST-03-01 | [Map approved Relavium labels and fixture markers](../integrations/relavium.md) | Integration · 3–5 | ST-00-03, ST-01-01 | ST-02-02 | Compare eligible families, supported media and retired keys against local producer. Reject stale maps. |
| ST-03-02 | [Connect a staged Relavium exporter and readiness targets](../integrations/relavium.md) | Integration · 4–7 | ST-03-01, ST-02-02 | ST-02-03 | Match both ends on interruption, silence, zero, retry and full buffer. Cut exporter to sink on coupling. |
| ST-03-03 | [Verify the Relavium customer story](../reference/examples.md) | Product · 3–5 | ST-03-02, ST-02-03 | ST-04-02 | Record family-only disruption, independent catalog, billing, media and BYOK results. Redact or withdraw unsafe labels. |

## Prepare

| Task · Planned | Outcome and scope | Owner · days | Requires | Parallel | Acceptance and evidence |
| --- | --- | --- | --- | --- | --- |
| ST-04-01 | [Add maintenance, history, corrections and bilingual views](../product/experience.md) | Web · 4–7 | ST-01-04 | ST-02-03 | Capture overlapping disruption, unknown history and translation fallback. Roll back unsafe public copy. |
| ST-04-02 | [Verify page-specific consent, preference and deletion](../reference/delivery.md) | Privacy · 4–6 | ST-01-03, ST-01-02 | ST-03-02 | Verify one destination, rotate challenge, withdraw, purge and reject cross-page proof. Disable enrollment on doubt. |
| ST-04-03 | [Deliver scoped updates with feedback reconciliation](../runbooks/delivery.md) | Messaging · 5–8 | ST-04-02, ST-01-04 | ST-04-04 | Capture duplicate queue, bounce, partial handoff and opt-out races through sink. Pause on uncertain receipt. |
| ST-04-04 | [Qualify domain, outside watchdog and separate bulletin](../integrations/onboarding.md) | Platform · 4–6 | ST-01-04, ST-00-02 | ST-04-03 | Record DNS and certificate proof, publisher loss, two external reads and safe rebinding. Withdraw disputed host. |
| ST-04-05 | [Archive and restore consent and history](../runbooks/continuity.md) | Platform · 3–5 | ST-02-02, ST-04-02 | ST-03-03 | Restore isolated checkpoint and revocations, compare missing interval. Hold sends on mismatch. |

## Qualify

| Task · Planned | Outcome and scope | Owner · days | Requires | Parallel | Acceptance and evidence |
| --- | --- | --- | --- | --- | --- |
| ST-05-01 | [Rehearse H1–H6 and operational limits](../runbooks/continuity.md) | Reliability · 4–7 | ST-03-03, ST-04-03, ST-04-04, ST-04-05 | ST-05-02 | Attach P10-02 load and cost then P10-03 combined and reverse loss timelines. Hold for missing external evidence. |
| ST-05-02 | [Review isolation, both languages and accessibility](../standards/README.md) | Review · 3–5 | ST-03-03, ST-04-01, ST-04-03, ST-04-04, ST-04-05 | ST-05-01 | Return keyboard, screen reader, five-person language trials, export and two-product denial results. Fix unsafe journeys. |
| ST-05-03 | [Assemble candidate, H7 and release decision](../runbooks/release.md) | Release · 3–5 | ST-05-01, ST-05-02 | Training | Compare P10-04 revisions, duty plan, tested rollback and approval record. Hold without mandatory evidence. |
| ST-05-04 | [Open only under separate authority and inspect](../runbooks/release.md) | Release · 2–3 | ST-05-03 | Portal opening | Record P10-06 main and fallback reads, send state and withdrawal decision. Roll back unsafe publication. |

## Repeat

| Task · Planned | Outcome and scope | Owner · days | Requires | Parallel | Acceptance and evidence |
| --- | --- | --- | --- | --- | --- |
| ST-06-01 | [Review first period and education scope](../integrations/learnstack.md) | Product · 2–4 | ST-05-04 | Pilot review | Attach P10-07 costs, coverage, disclosure and classroom readiness decisions. Defer absent sources. |
| ST-06-02 | [Register education cohort and exporter](../integrations/learnstack.md) | Integration · 4–7 | ST-06-01 | Translation review | Match join and playback evidence with school suppression. Disconnect adapter on private labels. |
| ST-06-03 | [Prove repeatable onboarding and retirement](../integrations/onboarding.md) | Review · 3–5 | ST-06-02 | Operations review | Capture partial outage, cross-product denials, old-host retirement and a core-change inventory. Hold new audience on leakage. |
