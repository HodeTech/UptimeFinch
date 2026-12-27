# ADR-23 · HodeConnect mail transport

**27 December 2026 UTC · Accepted for local engineering, hosted cutover pending.** Decision owner Cemil ILIK requested [REST v2 integration](../reviews/owner.md#hodeconnect-integration). This revises the 26 December design following retirement of the original API. [ADR-14](14-cx33-release.md), [subscriber authority](15-subscriber-delivery.md) and [shared maintenance](20-shared-cx33-preparation.md) remain in force. [F06-02 verification](../evidence/hodeconnect.md) records the paired rehearsal and rollout holds.

**M4f amendment.** [ADR-24](24-hodeconnect-m4f.md) updates the scope topology, delivery evidence and one-click capabilities below for v25. The original decision describes the earlier producer revision.

## Decision

HodeConnect owns the private mail service. UptimeFinch owns audience, consent, code validity, content, time limits, portal navigation and all business decisions. The writer is the only client. Use REST v2 as defined in `contracts/v2.openapi.json` at HodeConnect `7937775`. Keep opt-in scopes for accounts, staff alerts, billing and operations. Each has a fixed sender, separate credentials with one grant each, an admission budget, an independent cursor and a drain switch. The installation default preserves existing settings. A selected scope never falls through to a different sender.

Use direct plain text and escaped HTML from the [versioned product copy](../../src/release/hodeconnect/templates.json). The product already validates the values and owns both languages and portal origins. The same renderer drives the previews and requests. This keeps code handling and link selection with the authenticating application. Text changes require product review, an edition change and a release. Each request has one recipient, an opaque reference and an absolute UTC deadline in seconds. Omit copies, remote assets, custom headers, scheduling and reply overrides. Store no message content in telemetry.

- **Accounts.** Six digits for explicit sign-in, including leading zeroes. Eight for registration and recovery. Keep independent authenticator and device checks. A browser-bound retry preserves the original verification state. Five code attempts, ten minutes at most, shorter for expiring recovery rights.
- **Alerts.** Send measured impairment and confirmed recovery to eligible, opted-in duty staff. Unknown time, lost scope and stale measurements confer no permission. Keep the staff inbox authoritative.
- **Billing.** Use eligible service deadlines and current owner authority. No automatic collection, trial-to-paid claim or reminder for excluded sponsorships.
- **Operations.** Use versioned application decisions, invitations, workspace readiness, contact, customer-visible support replies and confirmed term corrections. Omit submitted text and private notes. Recheck the current right and object before handoff.
- **Subscribers.** Keep consent, removal, suppression, dispatch and usage separate. The subscriber ledger requires one-click headers and provider acceptance evidence. The current interface has neither the header contract nor the provider identifier and timestamp required here. Keep this path isolated with synthetic examples.

## Breaking change and recovery

| Case | Earlier contract and data | REST v2 decision |
| --- | --- | --- |
| Normal | Publication-bound payload and one message reference | Validate direct content, then bind the original submission, selection and single message at role `to`, index 0. Project later revisions separately |
| Missing or unsupported | Old profile and publication configuration | Refuse incompatible configuration, identity, scope or policy. No alternate locale or automatic reroute |
| Duplicate or uncertain | Previous key namespace | Seal the original key and bytes in the same transaction as the decision. Query that key after response loss. A still-authorized retry uses identical bytes. A conflict requires review |
| Withdrawn or expired | Earlier pending work | Recheck authority, stop unsent work, use a key barrier for possible admission and message cancellation after a receipt. A late outcome remains observable |
| Restore or event gap | Cursor and revision belong to their original generation | Reconcile known keys and messages, replay retained events and require explicit review. A restore starts a new generation. Preserve verified suppression across generations without inheriting an older revision floor |

No compatibility period or active call to the retired API. Preserve the historical v21 migration and isolated checkpoint reader. Upgrade a verified copy through v22, v23 and v24 before configuring the writer. Existing attempts are held for individual disposition. Discard retired payloads, keep suppression and never import their cursor. Stop on missing ownership or receipt evidence. Start the new consumer under controlled conditions, compare discovery and replay with independent evidence and authorize new admissions separately. Follow the [handoff and reversal sequence](../integrations/hodeconnect.md#qualification-and-reversal).

**PR 9 clarification · 27 December.** Keep the global business identity across scope changes. Hold the destination on a collision. Honor a complaint or suppression across transactional scopes and a bounce within its originating scope. A roster entry can start sign-in. Only enrolled, active staff with the required current grant can receive operational mail. Restore and scope resumption require separate approvals. A signed, copy-only disposition may stop one uncertain item after independent evidence. It grants no permission to resend. The [review record](../evidence/pr-9-remediation.md) covers both normal and failed cases.

Delivery costs scale with recipients, retained state and polling. Finance must approve the private budget and Messaging must prove alarms before expansion. On drift, missing evidence or duplicate effects, drain the affected scope and reconcile it on its original path. Restore a matching build and complete verified checkpoint only before new writes. Otherwise preserve newer evidence and correct forward. Never reactivate the retired transport.
