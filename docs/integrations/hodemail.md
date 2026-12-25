# HodeMail migration handoff

**22 December 2026 · Planned, on hold.** The [owner decision](../reviews/owner.md#email-delivery--22-december-2026) selects HodeTech’s HodeMail for future delivery. Pause email engineering, new provider setup and live trials. [PR 3](../evidence/pr-3-remediation.md#merge-and-verification) merged with intercepted transport only. Preserve the existing installation. No HodeMail connection, migration or traffic change has been made.

**24 December 2026 · Shared preparation.** The [empty maintenance profile](../runbooks/shared-cx33.md) contains no sender, mail key or local qualification inbox. It keeps sign-in and enrollment paused. The following comparison describes the existing pilot and local customer workflows. Keep them separate when resuming work.

## Scope and baseline

Reviewed UptimeFinch `e73ed97bc1100fbadc31828be4318696e29c9d9d` and the HodeMail 0.2.0 planning documents at `4e8769e141cc0029605d08d69b1ac1204ecb4c3f` on 21 December UTC, 22 December in Istanbul. HodeMail sources were `docs/roadmap/README.md`, the M4 and M6 phase plans, `docs/application-api.md`, `docs/integration.md` and the identity, monitoring and events guides under `docs/integrations/`. The local v1 pilot lists UptimeFinch as a candidate. Recheck both revisions before implementation.

| UptimeFinch flow today | HodeMail pilot comparison | Required agreement before migration |
| --- | --- | --- |
| [Management and staff sign-in](../../src/release/access.ts) use eight-digit email codes valid for ten minutes. | The example `sign-in-code` v1 expects six digits. | Approve a compatible version in EN/TR. Preserve verification, expiry, replacement and the separate authenticator factor. Never truncate a code. |
| [Application decisions](../../src/release/setup.ts) and [staff inquiry alerts](../../src/release/contact.ts) share the [Resend adapter](../../src/release/mail.ts) with access mail. | HodeMail chooses senders and renders approved templates. | Approve purpose-specific templates and minimal variables. Recheck current recipients and staff duties. Keep inquiry content private and preserve login priority. |
| [Subscriber verification and notices](../reference/delivery.md#release-package) use a controlled local gateway. | The example `monitor-change` v1 covers three monitoring transitions with a 15-minute maximum. | Agree separate templates for verification, incident, maintenance, correction and resolution in EN/TR/DE/FR/ES. Preserve the 24-hour verification window, two-hour notice cutoff, approved links, one-click withdrawal and deletion. |
| [Usage and feedback](../../src/release/subscribers/ledger.ts) distinguish provider acceptance, delivery and suppression. | A HodeMail HTTP 202 records responsibility for a queued message. The pilot exposes a pull event log. | Agree an authoritative provider acceptance identifier and UTC time. Keep the unit reserved until resolved. Never count a 202 as billable usage or delivery. |

## Work to resume

**Messaging and Identity** own implementation under [F06-02](../roadmap/phase06-continuity-and-production-acceptance.md#f06-02--integrate-the-chosen-store-deployment-and-recovery-boundaries). Revisit when the owner resumes mail work and HodeMail supplies a reviewed contract for the relevant flow. A supported flow can be reviewed independently. The delivery date, production availability and costs remain unconfirmed.

1. Confirm application and environment bindings, sender profiles, deadlines, limits and data handling with HodeMail. Keep account and subscriber credentials, quotas, queues and stop controls separate. UptimeFinch retains tenant authorization, consent, deletion, suppression, ordering and billing. HodeMail owns downstream transport. Keep an independent channel for HodeMail outages.
2. Replace the direct Resend submission in the [writer](../../src/release/writer.ts). Update [queued payloads and configuration](../../src/release/core.ts), [provisioning](../../infra/release/provision.py), [restore validation](../../src/release/validate.ts), operator instructions and package fixtures together. Do not put a HodeMail credential in the existing Resend key field. Preserve the offline transport for regression checks.
3. Use the scoped capabilities response to check each template and locale. Convert UTC milliseconds to whole seconds without extending a deadline. Persist one opaque idempotency key, immutable request and absolute expiry per intent. Reconcile a lost response with that same identity. Track the latest revision per message. Scope the event cursor and processed event IDs by organization, project, application, environment and consumer. Apply events and cursor atomically. Reconcile expired cursors against message status. Hold gaps and uncertain submissions. Cancel queued work after withdrawal where possible and record a cancellation that arrived too late.

## Qualification and reversal

**Messaging, Privacy and the release owner** review [F06-06](../roadmap/phase06-continuity-and-production-acceptance.md#f06-06--hosted-qualification) separately for each sender. HodeMail’s M4 plan starts with one approved non-critical class and qualifies login separately. Require approved recipients, independent recovery, cost limits and fresh scoped evidence before any live trial.

- **Expected success** — A permitted message yields one recorded intent. Replaying its response and events produces one outcome and at most one accepted subscriber unit. Account and staff mail never consume subscriber allowances.
- **Failure checks** — Incompatible code length, missing locale or wrong application blocks submission. Test timeout, duplicate and reordered events, quota pressure during login, withdrawal while queued, late complaint, sender outage and restore. Public reading, authorized publication and independent removal must remain available.
- **Cutover and rollback** — Freeze one class, reconcile its old queue and outstanding receipts, then give one transport exclusive responsibility for new work. Preserve the original route for reconciliation. On mismatch stop that class. Never send an uncertain item through another provider. Revert only with reviewed authority and compatible state. Retire Resend credentials after all old outcomes and recovery dependencies are accounted for.

**Evidence boundary.** This is a document comparison and proposed handoff. No paired API fixtures, service calls, sender qualification or production acceptance were performed. [Phase 01 results](../evidence/phase01-subscriptions.md) cover the local transport only.

### Continuity at migration

Preserve the original suppression namespace and journal, including folded-address digests from the legacy sender. A credential change leaves the identity pin intact. An account, region or From change requires [separate reconciliation](../runbooks/delivery.md#sender-and-checkpoint-decisions). Drain and compare old feedback, recover missing units and prove continued suppression before moving any identity. The local protocol and its disposable-mode switch grant no authority to connect a provider.
