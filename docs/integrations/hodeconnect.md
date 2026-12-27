# UptimeFinch · HodeConnect integration handoff

**27 December 2026 · REST v2 · Local qualification only.** [Owner direction](../reviews/owner.md#hodeconnect-integration) · [ADR-23](../decisions/23-hodeconnect.md) · [M4f decision](../decisions/24-hodeconnect-m4f.md) · [Evidence and delivery matrix](../evidence/hodeconnect-m4f.md) · [F06-02](../roadmap/current.md#engineering-tasks)

## Ownership and environments

HodeTech/UptimeFinch on `development` started at `596a2a4`, implemented v2 at `ae1f18f` and reviewed it at `d2c7f81` and `5865133`. See the [PR 9 follow-up](../evidence/pr-9-remediation.md). The [reviewed product contract](../evidence/hodeconnect-m4f.md#reviewed-product-contract) pairs UptimeFinch `37686ff` with HodeConnect `5380b20ad756aad5bf9e99445b99a0d989e9ae8f`. Read `docs/integrations/README.md` and its product guides at that revision. Use only `contracts/v2.openapi.json` (OpenAPI 3.1, API 2.0.0, SHA-256 `910e986c465db221a78cb42680043b0cac8d5ab6aaabe4d472336a6b06013488`). Cemil ILIK owns product approval. Identity and Messaging own integration.

| Record | Local | Staging | Production |
| --- | --- | --- | --- |
| Writer scope | One `hodetech/uptimefinch/<profile>/development` per profile. Separate combined and neighbor applications only in the M4f exercise | Assigned application ending in `/staging` pending | Assigned application ending in `/production` pending. Shared maintenance rejects these settings |
| Discovery | Four original scopes with four single-right grants each, API 2, policy 1, quota off at revision 0, 32-day retention. Combined scope also tests a restricted writer and quota warn, enforce and off at revisions 1–3 | Signed binding, expected and observed policy and quota pending | Binding, route and policy approval pending |
| Network and identity | Loopback HTTPS, disposable CA and mutual TLS, isolated sink | Infrastructure to record peer, private DNS, SNI and trust bundle | Platform and Infrastructure to record restricted ingress, peer, firewall evidence and private receipt per scope |
| Volume and cost | 30 bilingual samples, one workforce sign-in and five M4f sink handoffs, one recipient each, no paid traffic | Finance to approve peak and retry budgets | Finance to approve forecast, peak rate and cost ceiling |
| Acceptance | [Local results](../evidence/hodeconnect-m4f.md) | Duty owner, deputy and independent alarm route pending | Named rotation, incident channel, privacy, content and pilot cohort approval pending |

No hosted action below is authorized by this handoff. Keep the installed pilot, shared maintenance profile and subscriber sender unchanged. A new environment needs its own signed record, identity, approval and rollback owner.

## Workflows and content

[Source copy](../../src/release/hodeconnect/templates.json) and [renderer](../../src/release/hodeconnect/content.ts) use edition **2**. Each item has exact `en-US` and `tr-TR` subject, plain text and escaped HTML. The product renders direct content. Previously sealed edition 1 bytes stay immutable. No managed template, fallback language, extra recipient, reply profile, attachment, custom header, scheduling or design credential is used.

| Profile and template | Trigger and business key | Audience, data and expiry |
| --- | --- | --- |
| accounts · sign-in-code | Explicit portal sign-in, challenge digest | Eligible account or staff device. Six decimal digits including leading zeroes, ten minutes, at most five proof attempts. Independent authenticator and device checks remain |
| accounts · verify-account | Registration challenge | Invited or eligible applicant, excluding staff aliases. Eight digits, ten minutes. Recheck the offer before account creation |
| accounts · recover-access | Recovery challenge | Account with current independent recovery authority. Eight digits bounded by ten minutes and the remaining recovery window |
| alerts · monitor-change | Measured impairment or confirmed recovery plus staff inbox. Service, recipient, case generation, slot and state | Enrolled, active operations staff with domain grant and explicit `alertLocale` of `tr` or `en`. Opaque service and incident references. Fifteen minutes from the slot or confirmed recovery |
| billing · renewal-reminder | Panel deadline notice, domain, paid service end and 7/3/1 day milestone | Active owner and application locale. Catalog plan and UTC date. At most **24 hours**, ending by the next milestone or service end. Exclude sponsorships and promotional days |
| operations · owner-invite | Sales invitation record and invitation ID | Eligible address, selected locale and plan. Link to that signup choice. Recheck expiry and acceptance |
| operations · application-received | Submission and application revision | Current owner and application language, still under review |
| operations · application-decision | Change request, rejection, approval or existing pilot page decision and revision | Current owner and matching decision. Application language or pilot preference |
| operations · workspace-ready | Private workspace readiness and application revision | Current owner and language. Verify access in the portal |
| operations · team-invite | Approved role invitation, request and generation | Active intended member with current approvals, page scope and expiry. Latest application language or English |
| operations · support-reply | Customer-visible staff reply and thread sequence | Case owner with category and page access in the case language. No subject, notes or conversation |
| operations · term-correction | Confirmed correction and decision ID | Current owner and term version. Latest application language or English. Omit reason and amount |
| operations · staff-inquiry | Open contact record and duty holder | Active staff account, current roster grant and matching staff credential. Staff language or English. No free text or customer address |

Operations expire within **23 hours** or earlier when business authority ends. Accounts use the request language. Classes are identity for accounts, notification for alerts and transactional for billing and operations. Each sender has the exact profile and case-sensitive address from discovery. Only one personal address in `to[0]` is permitted. Codes are secrets. The worker checks current permission and supersession before submission. A delayed milestone with at most five seconds remaining keeps its panel notice and skips the expiring email.

**Subscriber delivery remains isolated.** Five languages cover confirmation, incident, maintenance, correction and resolution in 25 samples. The [subscriber ledger](../../src/release/subscribers/ledger.ts) and [withdrawal process](../runbooks/delivery.md) remain independent. M4f can generate `List-Unsubscribe` and `List-Unsubscribe-Post` for one individually visible recipient, an advertised `oneClickOrigins` HTTPS origin and `unsubscribe: {url, oneClick: true}`. The isolated exercise holds when permission is missing. The product owns consent, the opaque link, a non-mutating GET and an anonymous, replay-safe POST. The independent [journal](../../src/release/subscribers/journal.ts) requires an authentic provider ID and acceptance time for receipt correlation. M4f exposes optional timestamps but no independent provider ID. Require a provider receipt contract or separately approved redesign, both headers under the same verified DKIM signature, feedback and withdrawal qualification before any external traffic or accounting. Never substitute the submission or recipient message ID.

## Access and configuration

Omit `hodeConnect` by default. The installed pilot retains its existing account and operations settings. Customer operations remain confined to disposable qualification. The following is a local fragment for an isolated exercise. It does not replace the rest of the configuration.

```json
{
  "hodeConnect": {
    "accounts": {
      "mode": "send",
      "scope": "hodetech/uptimefinch/accounts/development",
      "origin": "https://127.0.0.1:3100",
      "address": "accounts@uptimefinch.example.org",
      "policyRevision": 1,
      "perMinute": 60,
      "perHour": 5
    }
  }
}
```

- Only after separate authorization, Infrastructure assigns private HTTPS DNS, exact private IPv4 `ip`, SNI and mutual TLS 1.3. [The client](../../src/release/hodeconnect/client.ts) requires a separate credential for each of `messages.write`, `events.read`, `messages.read` and `messages.cancel`. No human access token. Credential discovery checks scope, expiry, policy and the single right. Select exactly one match by configured profile, address and class with direct content. Other senders and template support do not grant use. Reject copies, assets, scheduling and reply profiles on the selected sender.

- Existing scopes omit `eventOwner`. For explicitly approved shared scopes every member names the same configured member in `eventOwner` and shares its scope, endpoint, private IP and policy revision. Use the member's write identity and the owner's events, status and cancellation identities. Only the owner polls events and evidence. Leave the owner configured during member drain. Never rebind old work.
- Optional `classify` lists approved kinds from that profile, for example `["support-reply"]` on operations. The [preview tool](../../scripts/hodeconnect-templates.mjs) emits `classifications-v2.json`. Freeze the kind and string version `"2"` in the direct body at creation. A missing pair holds the job through rediscovery or expiry. The classification flag and edition survive body erasure for usage reconciliation. Omission preserves unclassified bodies, including retries sealed before opt-in.
- For an approved private installation only, extend the [writer unit](../../infra/release/uf-writer.service) with five `LoadCredential` entries per profile and right. Example format is `LoadCredential=hc-accounts-messages.read-token:/etc/uptimefinch/credentials/hc-accounts-messages.read-token`. Use `hc-<profile>-<right>-<suffix>` with `token` (43 base64url characters, no newline), `ca.pem`, `client.pem`, `client-key.pem`, and `expires` (UTC whole seconds, `YYYY-MM-DDTHH:mm:ssZ`). Require canonical paths with no symlink components. [systemd v255](https://github.com/systemd/systemd/blob/v255/src/core/exec-credential.c#L663-L679) can expose owner-only 0500 directories with 0400 files or use a named ACL. For the ACL layout require the Linux writer's exact `CREDENTIALS_DIRECTORY=/run/credentials/uf-writer.service`, root:root ownership, 0550 directory and 0440 regular files. Verify the ACL grants access only to root and the writer, with an empty owning-group entry. Keep the writer outside group zero. Never simulate an ACL with group-readable chmod settings. Private owner-only directories (0500 or 0700) and regular files (0400 or 0600) must belong to root or the service user.
- Identity prepares a replacement set at least an hour before the earliest expiry. Leaf lifetime is at most 24 hours. Under an approved change, replace the set together, restart the writer, verify rejection of revoked grants and compare new scope and policy. Keep the original business key and cursor. Never change the store secret in place. Its keyed store stamp, suppression identifiers and encrypted records must stay together.
- For an authorized environment only, Platform initiates separate panel checks per right. Use the same identity from the product network with HodeConnect `pnpm mail:check --probe`. Match both receipts, right, scope and policy within two minutes. Check the panel before repeating a lost response. After separate binding approval, verify each active identity with its own grant, certificate and expected right, for example `HC_EXPECTED_RIGHT=messages.write pnpm mail:check` for the writer. Omit `--probe` for this check. Keep new sends paused pending launch approval.

## Delivery controls

Use the exact configured sender and one product-validated recipient. For example, `team%ops@example.org` can receive an individual message but cannot be the sender. A duplicate profile and case-folded address fails discovery. An address shared by distinct authorized profiles still requires an explicit profile. Subjects and sender names must be single lines. The two supported direct locales remain `tr-TR` and `en-US`.

Seal the earlier of the product deadline and the profile limit as `expiresAt` in UTC whole seconds even if discovery offers a default. Reject a supplied `validitySeconds` outside 1–7,776,000. Unexpected fields in closed response objects fail validation. Reconcile uncertain submissions under the original key and bytes. The event cursor is independent of the managed template catalog, which this product does not use.

| Operation | Behavior |
| --- | --- |
| Admission | [Decision and sealed intent](../../src/release/hodeconnect/intent.ts) commit together. Store scope, API, edition, policy, locale, recipient and series digests. The global business key prevents duplicates across cutovers. A collision across scopes holds the destination for review |
| Submission | The [worker](../../src/release/hodeconnect/worker.ts) validates without a key before each admission attempt, then submits with the original key and bytes. Check direct selection, sender, locale, policy, expiry, role and index. Preserve the original submission, selection, initial state and message mapping independently of later revisions |
| Budgets | Five-second request, 15-second lease, six admission attempts and twelve normal key checks per job. Backoff 1–30 seconds plus less than 500 ms jitter. Honor longer Retry-After values, default to one minute for 429 without a usable delay and hold for review above 32 days. Local caps space requests by scope and profile and count distinct first attempts per recipient in the last hour. The paired exercise used 600/min and 50/hour. These local ceilings protect the single writer and recipients even when centralized quotas are off. HodeConnect owns the business quota and Finance must approve real budgets |
| Loss and cancellation | Lookup by original key. A 404 alone proves no outcome. Retry identical bytes only while authorized. Cancel an uncertain submission by key and compare any cached result against the receipt. Cancel a known message by ID. Query after response loss. A 409 `too_late` requires evidence and status checks. Preserve withdrawal. A recorded request during dispatch can still deliver. An unrecorded request can be retried in a cancellable state. Poll status every 15 seconds, five minutes for unknown |
| Evidence | [Delivery reads](../../src/release/hodeconnect/proof.ts) use `messages.read` on `GET /v2/messages/{id}/delivery` independently of the revision. Keep receipt acceptance, provider acceptance, delivery, requested cancellation, terminal cancellation and unknown outcomes distinct. At most twelve reads per tracked job, exponential spacing from one to 128 minutes followed by one, seven and twenty-day intervals within receipt retention. Respect longer server waits. Count delivery once per job |
| After dispatch | During live reconciliation, continue read-only message status checks for `submitted` and `delayed` within the discovered retention window from admission. Normal follow-up spacing is five minutes. Never recreate sending authority, replay the submission or issue a new cancellation from these states. Preserve later evidence separately. |
| Events | One [consumer](../../src/release/hodeconnect/feed.ts) per scope, initially without a cursor, 50 events per page. Continue full pages immediately. Persist empty cursors. Require a successful owner poll in the current writer process, then poll every ten seconds. Recheck grant lifetime and scope health after validation. Deduplicate per generation. Retain early arrivals for matching. Complaints and suppressions stop this recipient across transactional profiles. Bounces remain scope-specific |
| Retention | Erase bodies and obsolete authority on a definitive outcome. An uncertain body can survive one day after expiry. Keep the sealed key for unresolved review. Age out processed events after eight days and settled jobs after 33 days past both expiry and local update under a healthy live feed. Protect unmatched events, unresolved outcomes and stops. Discovery pins 32 days |
| Signals | [Operations diagnostics](../../src/release/diagnostics.ts) show up to ten opaque incident references. Retained counts complement cumulative acceptance and unique delivery totals since migration. [Prometheus rules](../../infra/release/alerts.yml) warn on drain, identity below one hour, unmatched events past a minute or delayed receipts past a day. Critical conditions include holds, errors, unresolved outcomes, stale reads and pending age of 30 seconds for accounts or 300 for other profiles |
| Privacy and cost | Trace only fixed operation, profile, duration, HTTP status and safe request ID. Exclude raw errors, addresses, secrets, bodies and certificates. Reconcile single-recipient submissions with independent usage and billing records before approving expansion |

## Qualification and reversal

1. **Stop and inventory.** Use the platform hold to pause. Follow the [delivery runbook](../runbooks/delivery.md#pausing-a-transactional-profile) before any `drain`. It requests cancellation of pending and in-flight work, including still-eligible notices. Preserve current recipient stops and terminal evidence independently of the platform checkpoint. A protected snapshot must cover every scope, including records after the checkpoint. Keep new work paused when independent evidence is missing. Preserve existing Resend access until the legacy queue is empty and reconciled. Never reroute old work.
2. **Quarantine in isolation.** [Migrations 21–25](../../src/release/hodeconnect/schema.ts) preserve the old store, retire incompatible work, identify connected challenges and separate cancellation from status backoff and isolate profile budgets. Use an isolated v25 working copy for the signed decision tool. Verify new generation, cleared proof, stale cancellation results and cursor history, preserved counters and stops. Follow the [checkpoint workflow](../runbooks/cx33-production.md#recovery-sequence) on a copy. The first approval verifies erased authority, zero leases, fresh backoffs and a new generation. This removes only the platform recovery marker. Keep the operator hold. Do not copy old cursors or treat a zero revision as evidence of non-delivery.
3. **Read under hold.** With separate approval for the original scope, start only the matched non-shared candidate in isolation. Require `hold`, `reprove` and the explicit `mail-reconcile` flag in the protected control directory, no `deploying` flag and no continuity pause. Reproof may also run publication and DNS checks, so isolate the public edge. Mail may read receipts, status and events only. A 410 rebuilds the current generation. Restore permits a lower revision in the new generation. Wait for `status → replay → held` and an empty feed. An upgraded retired feed starts held. Remove `mail-reconcile` while retaining `hold` and stop the writer before copying.
4. **Verify individual decisions.** Prepare a fresh canonical 0700 directory owned by the unprivileged reviewer. Place a self-contained SQLite DELETE journal copy named `platform.sqlite`, UTF-8 `decision.json` and its raw detached Ed25519 signature `decision.sig` inside. Require single-link regular 0600 files and no database sidecars. Pin the approved reviewer public PEM outside the directory, also 0600. Verify the signer with the independent release roster. Do not include the signing key in the handoff. Bind the signed bytes to `databaseSha256`, `evidenceSha256`, `scope`, numeric `generation` and `version`, `action`, `inventoryComplete: true` and the complete current scope `stops` list. Each stop has a keyed recipient digest and a reason of bounced, complained or suppressed. Existing stops survive the merge.
5. **Choose one action.** Use `retire` with a retired job ID, or `resolve` with `job`, `epoch` and independent proof of `never_accepted` or `confirmed_terminal`. Only a terminal record missing beyond the retention horizon permits `retention_elapsed`. A young missing result stays held until evidence arrives. An unmapped event requires `event`, `eventGeneration`, outcome `confirmed_unmapped` and the verified recipient digest for negative feedback. Never guess a terminal result. Each decision keeps the scope held and invalidates stale approvals.

```sh
node scripts/reconcile-hodeconnect.mjs "$REVIEW_DIR" "$PINNED_PUBLIC_PEM"
node scripts/reconcile-hodeconnect.mjs "$REVIEW_DIR" "$PINNED_PUBLIC_PEM" --commit
```

6. **Install each reviewed result under hold.** The [offline tool](../../scripts/reconcile-hodeconnect.mjs) defaults to a dry run. Only a successful `--commit` produces `reviewed.sqlite`. The input stays unchanged.
   - Keep the writer stopped and the edge isolated. Retain both copies and the signed evidence privately. Verify the output digest with a second reviewer, database integrity, foreign keys, release compatibility, scope generation, incremented version, audit event and independent stops. Require a closed, self-contained copy without WAL, SHM or journal sidecars. Stop on any discrepancy.
   - Follow [recovery step 7](../runbooks/cx33-production.md#recovery-sequence) to stage the complete reconciled set. Install this `reviewed.sqlite` as `/var/lib/uf-writer/platform.sqlite` in the empty private writer directory. Check the installed SHA-256 against the reviewed output and reconcile companion stores, the independent ledger and withdrawal records before starting the writer. Never combine an earlier platform file with later decisions.
   - Repeat step 3 for the next required poll. For policy drift compare approved policy and actual selection, verify discovery and confirm cancellation or a terminal outcome. Use the latest closed state for each subsequent signed decision in a fresh directory. A signed `resume` requires a held, polled feed with no outstanding reviews, pending events, cancellations, unexplained zero revisions or unknown results. It marks that scope live and invalidates the poll.
   - Repeat the installation **including the final resume**. Verify the final installed digest and every expected scope, phase, audit event and independent stop before restarting under hold. Verify fresh grants and obtain separate approval before lifting the hold. Live scopes do not poll under hold. Verify the first fresh poll precedes any new outbound submission. Reinstate the hold on any gap.
7. **Reverse safely.** Hold first. Enter `drain` only after explicit approval to cancel the affected notices. A stopped job cannot be recovered by restoring `send`. Resolve outstanding jobs on their original route. Select a previous sender for new decisions only after separate approval. Never downgrade the schema in place or reactivate the retired API. Restore a complete compatible checkpoint only before new writes, otherwise preserve newer evidence and correct forward.

### Recovery refusals

The tool emits a fixed reason without printing identifiers, paths or underlying exceptions. Keep the hold until the cause is resolved.

| Code | Next check |
| --- | --- |
| `unsafe_directory`, `unsafe_file`, `invalid_handoff`, `signature_invalid` | Recheck private custody, signer and exact signed bytes |
| `input_changed`, `invalid_database`, `output_exists` | Close tools and compare the checkpoint. Keep prior output and prepare a new isolated directory |
| `platform_hold`, `feed_mismatch`, `feed_not_held`, `poll_required` | Verify the first approval and the latest feed generation and version. Complete read-only reconciliation |
| `job_mismatch`, `event_mismatch`, `invalid_decision`, `pending_jobs`, `pending_events` | Check independent terminal evidence, unmatched events, current stops and individual decisions |

[Qualification results and remaining release gates](../evidence/hodeconnect.md). Real delivery remains closed.
