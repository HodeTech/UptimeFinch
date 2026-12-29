# UptimeFinch interfaces · v1.0 draft

**For producer, reader and editorial teams · Proposed 2026-12-19.** What crosses a boundary? Only a bounded observation enters evaluation. Only a screened projection leaves for the public. Edits use a separate permission and origin. These are logical HTTPS paths implemented locally by the [reference runtime](../decisions/05-portable-reference-runtime.md) with no live service. Next [M1 semantics](measurement.md) and [fixtures](examples.md).

Public numeric percentages are HTML-only and require versioned per-page approval and the metric's minimum evidence in [ADR-07](../decisions/07-public-numeric-approval.md). Reader JSON carries no measurement counts or percentages.

**Release package · 22 December 2026 UTC.** [Phase 02 verification](../evidence/phase02-monitoring.md) covers isolated observation intake and an independent reader. The separate [updates 1.0 contract](public-updates.md) specifies replacement, change pagination and cache eviction. The status schema is unchanged.

## Common rules

UTF-8 JSON. All times use RFC 3339 UTC with `Z` and whole seconds. Durations in payloads are integer ms. IDs are case-sensitive, opaque, 1–64 lowercase ASCII letters, digits or hyphens starting with a letter. Integers are nonnegative and at most 2,147,483,647. Reject duplicate keys, unknown private fields, nulls except where specified, oversized or free-form labels and nonfinite numbers. Examples are synthetic.

Each private writer authenticates over TLS with its own rotatable bounded bearer credential, stored outside applications and logs. Resolve organization, product, environment, producer, allowed series, origin and limits from the server-side grant. Never accept a product selector as authority. Validate issuer, audience, lifetime and revocation using established libraries for issued tokens. Replace static bootstrap secrets with short-lived workload grants where supported. Use the Authorization bearer header with a distinct audience for ingestion and a maximum issued lifetime of 15 minutes. Reauthenticate after revocation, never put identity material inside events. Browser sessions cannot submit observations. The configured service hostname binds the receiver. In trusted proxy mode, authenticate the writer at the proxy, replace any inbound `X-UptimeFinch-Writer` with the authenticated producer ID and supply the client address. The service requires a trusted peer and matching producer grant. Keep external ingest closed where that identity check is unavailable. No subscriber address enters the observation or editorial interfaces.

## Readiness target

Proposed product-owned `GET /health/ready` on the approved public service host. External runner expects 200, JSON `{"ready":true}` under 1 KiB with no redirects, cookies, caching or authentication. Return 503 and false for locally unready. No versions, dependency names, diagnostics or transactions. Limit by approved monitor identities or network origins plus abuse controls. Portal owns predicate freshness per M1. Page and catalog markers use versioned, separately approved public paths instead. A monitor change requires owner proof, a new mapping and isolated validation.

## Private observation submission

The [packaged handler](../../src/release/monitoring/intake.ts) accepts only the `ingest.uptimefinch.com` audience on the private observations socket. The disposable rehearsal injects peer identity. The optional [private gateway](../../src/collector/channel.ts) requires mutual TLS 1.3, rejects supplied peer fingerprints and derives `X-UF-Client` from the authenticated certificate. The writer checks the claimed `X-UptimeFinch-Writer` against the unique identity bound to the certificate and bearer. A valid grant must also match the bearer, page, binding, producer and series. Browser identity and public proxy requests have no authority here. The public proxy exposes no observation route.

The [collector](../runbooks/service-monitoring.md#transport-and-scheduling) first sends `POST /v1/checks` on the same private channel. Supply `target` (the [exact scope fingerprint](../../src/collector/target.ts)) and `region`. For traffic also send `start` as the UTC epoch millisecond of the closed, minute-aligned bucket. Preflight uses that slot's registration across cutovers. The v1 observation retains its UTC text timestamp. Older preflights without `start` use the current minute. No URL is returned. The reply gives writer time in milliseconds, active registration status, an optional diagnostic job and a start decision for probes. For an assigned diagnostic the collector sends a second `POST /v1/checks` with the same target and region, `job`, boolean `passed` and integer `duration` from 0 through 8,000 ms. Probes may include the corresponding v1 `result`. The writer acknowledges with `{"received":true}`. Each check body is limited to 1 KiB. Checks supply no vote. A job can be claimed during the first 90 seconds. Only a matching probe claim can finish within the additional eight-second check and five-second delivery margin. The activation deadline and grant expiry always take precedence. Traffic diagnostic results must arrive within 90 seconds. A newly stored successful HTTPS observation may carry a private `X-UF-Certificate-Until` hint in UTC milliseconds. The hint is volatile, outside v1 and has no effect on evaluation.

A producer and scope share limits across rotations. Apply 120 requests per rolling minute and 60 per ten seconds. After the observed cutoff, limit replay to 108 and 54 respectively to leave live capacity. Credential overlap can preserve continuous authority. Once that continuity breaks, a cached vote cannot regain authority in the same reader generation.

Producers are regional runners or a product exporter. Consumer is the environment-specific ingest service. `POST /v1/observations` accepts **one** event up to 8 KiB, with `Idempotency-Key` equal to `id`. Batch transport would require negotiation. Client clock and series registrations must satisfy M1.

```json
{
  "schema": "1.0", "id": "evt-a-1000", "producer": "west",
  "series": "gateway-entry", "map": "map-seven", "release": "build-nine",
  "start": "2026-12-01T10:00:00Z", "revision": 1, "kind": "probe",
  "region": "a", "observed": "2026-12-01T10:00:04Z",
  "durationMs": 212, "result": "pass"
}
```

```json
{
  "schema": "1.0", "id": "evt-b-1000", "producer": "aggregate",
  "series": "route-a-stream", "map": "map-seven", "release": "build-nine",
  "start": "2026-12-01T10:00:00Z", "revision": 1, "kind": "traffic",
  "region": "all", "observed": "2026-12-01T10:01:00Z",
  "complete": true,
  "counts": {
    "ok": 19, "supplier": 0, "service": 0, "throttle": 0,
    "timeout": 0, "interrupted": 0, "uncertain": 1,
    "limit": 2, "balance": 1, "invalid": 0, "cancel": 0
  },
  "performance": {
    "firstMs": {"n": 20, "p50": 700, "p95": 1200}
  }
}
```

| Required keys | Meaning and validation |
| --- | --- |
| schema, id, producer, series, map, release | Literal version string, event ID, bound writer, registered series, active mapping revision and product or monitor release ID. Each series binds one owner, primary writer per region, target class and operation. No unregistered model labels. |
| start, observed, revision | `start` is the aligned UTC minute start. For probes, `observed` is the actual start within the first 10 seconds inclusive. A probe result may arrive before minute end. Export traffic only after the bucket closes, with `observed` exactly 60 seconds after `start`. Both kinds allow at most five seconds of clock skew. Integer `revision` starts at 1. The server records receipt time for [M1 admission](measurement.md#time-and-admission). |
| kind, region | `probe` requires `a` or `b`. `traffic` requires registered `all`, `a` or `b`. Never pool global and constituent series. |
| probe only · durationMs, result | 0–8,000. One of `pass`, `dns`, `tls`, `connect`, `timeout`, `response`, `runner`. Runner indicates missing vote. Late starts are rejected as invalid, generating a staff gap. This event also serves as the runner heartbeat for the slot. A failed self-test or uncertain clock must send `runner` where possible, never a target failure. |
| traffic only · complete, counts | Boolean and all eleven counters shown, each ≤ 1,000,000. Zero traffic requires complete true and zero counts. Incomplete data requires false, zero counts and no performance. |
| optional traffic · performance | Keys `queueMs`, `firstMs`, `finishMs`, `rateTenths`. Each has n, p50 and p95, with 20 ≤ n ≤ eligible source population, p50 ≤ p95. Queue population includes refusals, finish and rate only completions. Omit inapplicable keys. |

One writer per registered series/region. Semantic key = scope, series, region, start and revision. Map and release are checked against historical registration, never part of a second vote. Retired keys cannot re-enter the live projection through a historical correction. One registered writer aggregates the whole partition upstream. A rollout spanning versions uses an approved composite release key, never separate per-instance buckets. For an updated bucket send a new event ID, next integer revision and required `replaces` pointing at the previous event. Only the same authorized series owner can correct. If a predecessor is missing return 409 `predecessor`, retry that predecessor first. Revisions are full replacements. A revised fact cannot erase raw evidence.

Commit event, key digest and pending evaluation cursor together. Reply 202 `{"id":"evt-a-1000","state":"stored"}` after durable write, without promising publication. A retry with the same ID and equivalent validated fields returns 200 `duplicate`. Changed content or a second ID for an occupied slot revision returns 409 `conflict`. Enforce across concurrent calls. Validate current grant first, then exact replay, then mapping and time for a new event. A revoked grant can never retrieve a prior receipt. Keep deduplication for seven days from receipt. The M1 admission horizon includes `start + 24h`. Unseen events and revisions after this boundary get 422 `expired`. A missing or mismatched idempotency key gets 422 `invalid`. Late eligible records can update history only.

## Public read

**29 December 2026 UTC · [Reader appearance and compatibility](../evidence/appearance-themes.md).** The private HTML projection allows an optional `brand.design` key. Missing means `layers`. Only `layers`, `comic`, `desktop` and `xray` are valid. A writer omits the default. Upgrade every strict reader before publishing any other design. Public status and updates JSON keep their existing schemas.

**22 December 2026 UTC · [Release subset](public-updates.md).** The local package serves status on all offers with complete English and Turkish copies. Current manual incident, maintenance and resolution use `investigating`, `active` and `resolved`. The extended lifecycle and optional scheduling fields below apply only to publishers with that workflow. The separate [Team and Scale feed](public-updates.md#replacement-and-changes) supports all enabled visitor languages. It carries approved references and removals. The [retry contract](public-updates.md#expiry-and-retry) covers JSON fallback, scope loss and cursor replacement.

Visitors or optional product clients read `GET /v1/status?lang=en` on a verified page host. No account, cookies or private fields. `en` default, `tr` supported. Return 200 with ETag scoped to host binding generation, page revision, locale and the effective representation after freshness checks. Return 304 only when still fresh and validator matches. Cache up to 30 seconds bounded by remaining validity. Page-wide expiry uses no-store, an explicit stale marker and unknown observed states. A missing projection gives 503 with a safe static fallback link. Unknown host returns 404 without a default product.

```json
{
  "schema": "1.0", "page": "sample", "revision": 81, "lang": "en",
  "generated": "2026-12-01T10:03:00Z", "expires": "2026-12-01T10:05:04Z",
  "stale": false, "state": "degraded",
  "components": [
    {"key":"entry","label":"Gateway","state":"operational","last":"2026-12-01T10:01:04Z"},
    {"key":"family-a","label":"Family A","state":"down","last":"2026-12-01T10:02:00Z"}
  ],
  "notices": [{"key":"notice-one","stage":"investigating","lang":"en",
    "keys":["family-a"],"text":"Family A requests are failing.",
    "published":"2026-12-01T10:03:00Z","next":"2026-12-01T10:33:00Z"}]
}
```

The example illustrates a two-failure scenario distinct from the private traffic example. All shown top-level keys required. Components contain stable public key, translated label, displayed M1 state and last qualified evidence time (nullable). Page state summarizes measured children. Allowed states are `operational`, `degraded`, `down` and `unknown`. Derive `expires` as the earliest pending M1 expiry across page, displayed fresh evidence and active override deadlines. Here the gateway's 10:01:04 observation expires first. At or after that boundary a reader must refresh or treat the entire cached result as uncertain. On a fresh read reevaluate expired leaves and roll up again, even if no writer ran. A fresh editorial revision cannot reset the evidence clock. Notices contain only approved current text, actual language, public keys, stage and publication time. Stages follow [lifecycle](states.md), encoded as `investigating`, `identified`, `monitoring`, `resolved`, `scheduled`, `active`, `awaiting-verification`, `completed` or `cancelled`. Where applicable include `next` for an update deadline, `begins` and `ends` for work and `impact` and `until` for the current reported override. These fields never replace observed state. Arrays may be empty. Pilot cap 50 components, 20 active notices, 240 characters per label and 1,000 per notice. Hold a configuration or publication exceeding limits and escalate, never truncate active impact. Full history stays in HTML. Clients distrust an expired response even if stale is false. Do not use status to choose paid routes.

## Editorial command

The [release route](../../src/release/editorial/api.ts) accepts `POST /v1/pages/{page}/updates` on the Management Portal with an independent authenticated session, matching Origin, `X-CSRF-Token`, `Content-Type: application/json` and no content encoding. Use the quoted decimal `If-Match` for this report's **editorial** version (initially `"0"`) and a new lowercase opaque `Idempotency-Key` per intent. A background observation cannot change the editorial version. Require a scoped publisher for public transitions. Responders may draft privately. This example publishes a reviewed candidate.

```json
{
  "schema":"1.0", "action":"publish", "report":"notice-one",
  "stage":"investigating", "keys":["family-a"], "lang":"en",
  "text":"Family A requests are failing.", "notify":true,
  "reason":"confirmed-impact", "next":"2026-12-01T10:33:00Z"
}
```

All fields required. Shared v1 actions are `draft`, `publish`, `correct` and `translate`. One page-scoped report or maintenance ID, stage per lifecycle, distinct active keys, plain text, locale, explicit notify boolean, reason from `confirmed-impact`, `uncertain-impact`, `progress`, `recovery`, `correction` or `maintenance` and next UTC update (null for terminal or scheduled states). Corrections and translations require `sourceRevision`. Scheduling requires `begins` and `ends`. Optional override adds `impact` (M1 state) and `until` per lifecycle. Server sets author, time, revision and audience evidence. No HTML or arbitrary URLs. Reject drafts or translation-only commands requesting delivery.

Keep each request within 8 KiB. A v1 draft supplies one language. The [packaged management route](../../src/release/editorial/api.ts) additionally accepts `submit` for a Launch author with a single enabled language supported by v1 (EN or TR). After reviewing the draft, set the action to `submit` and repeat its fields with `notify=false`, the returned version and a fresh intent key. Submission stays private. Use the portal for multilingual, template-based or verified drafts and any notification choice requiring additional review. Other v1 consumers keep their existing action set. Complete and review translations in the [private workflow](../runbooks/incident.md#reviewed-publishing-in-the-local-package). On Launch, a public action must match the candidate the author submitted after preview. On Team and Scale, it must match the approved candidate. Approval and publication on those plans each require a [publisher other than the author](access.md). The reviewer may publish. Match service keys, localized text (trimmed and normalized to NFC), timing and notification choice. Selecting another language cannot replace the reviewed set.

For example, a Launch author with publishing rights can publish the submitted text directly. On Team or Scale the reviewer can publish the same text after approval. An author attempting to publish that approved revision gets 403. Changing the notification choice on any plan returns 409 and requires a fresh preview and submission, plus approval where required.

Return 201 with `report`, immutable `revision`, the next `editorialVersion` and `projection` set to `pending`. Repeat identical intent returns original result before version comparison after reauthorization. A saved draft returns 201 with `private` state and never requests projection. Stale editor gets 412, reload and explicitly reconcile. Private command receipts retained 90 days, never replay an older command automatically. On replay after withdrawal, the package preserves the original publication version and revision and returns `withdrawn` for projection. Delivery waits for publication confirmation. Subscription and unsubscribe forms use separate [consent rules](delivery.md), with no public list endpoint.

## Customer operations

**Local release · [ADR-18](../decisions/18-customer-operations.md).** These are private portal forms with server-side authority. The public v1 protocol and M1 measurements stay unchanged. [Access](access.md#customer-operations) governs identity, account recovery and time bounds.

| Action | Successful result | Conflict or failure |
| --- | --- | --- |
| Submit → approve → place | One [application](onboarding-manifest.md#customer-import-contract) revision, independent recommendation and approval, verified ownership and an authenticated placement receipt. Private readback fixes T in UTC milliseconds. | Require a current approval for a new activation. After an interrupted commit, the original approver can authenticate again and [resume the exact witnessed reservation](../evidence/phase04-operations.md#pr-6-compatibility-checks) after expiry. Recheck ownership, candidate and the account generations of the owner and both reviewers. An expired session can be replaced. A changed generation cannot authorize the original placement. Keep the witnessed T. Missing proof or an unavailable witness prevents readiness. Opening is separate. |
| Correct a trial | Two current trial managers approve the same version and reason. The deadline must be in the future, within the unexpired term’s original 360-hour ceiling. Local reminders use 7, 3 and 1 days. | Reject a repeat confirmation, expired trial, competing change or existing campaign. Recheck milestones against the effective term. A discount leaves reminders in place. |
| Link and answer | Use a single-use inquiry proof and verified account. Grant the assigned agent 30 minutes. The synthetic weekday calendar runs 09:00–17:00 UTC. Launch, Team and Scale receive 8, 4 and 2 business hours respectively. Urgent priority halves those windows. | Check the case version on reply and assignment. Require scoped privacy or finance authority for the corresponding topic. Keep notes outside customer counts, notification references and transcripts. Replacing the page binding or retiring the page archives its cases. Access ends with the original binding. A new owner cannot inherit those cases. Archived or closed cases become eligible for cleanup after 90 days. |
| Import and undo | Up to 25 historical reports per strict JSON batch of 49,152 bytes. A second publisher reviews within 15 minutes. Preserve source and external IDs. | Reject an incompatible scope. Reverse unchanged rows only. A later edit in any language requires manual review. Never enqueue recipient mail, import measured minutes or infer subscription consent. |
| Download | A settings and report file needs the owner and independent privacy review. Limit each to 64 reports. A verified case author can obtain up to 500 customer-visible entries per transcript file. Every range needs a separate one-use grant. | Recheck the actor, session, digest, range and expiry. Grants end no later than five minutes after verification. Refreshing the session requires a new grant. A restricted export has separate owner and reviewer checks. |
| Retire | Owner types the domain. A different workforce reviewer with the domain in `reviewDomains` confirms the exact scope within five minutes. Persist the fence before withdrawal, return one receipt and schedule retention review. | Retry an interrupted purge against that fence. Reconcile before restoring a hostname or allowing another grant. Retain independent unsubscribe capability and consumed-trial records. |

## Failure and evolution

| Surface | Proposed limits per rolling 60 seconds | Handling |
| --- | --- | --- |
| Ingest | 120 per producer per scope, burst 60 in ten seconds | Reserve live slots over backfill. For transport failure, 429 or 5xx retry identical event after 2, 5, 15, 30 then 60 seconds with up to 20% jitter, respect later Retry-After. Stop at 15 minutes or 1,800 buffered events, evict oldest and alarm. |
| Read | 120 per client network address per host, burst 30 in ten seconds | Retry after indicated interval, show dated local copy as stale. Review shared network effects. |
| Editorial | 30 per actor per page including retries, 8 KiB | On ambiguous receipt look up by original key in the private audit view before retrying. Recheck current grant. |

Errors use `{"error":"scope","reference":"ref-one"}` without payload reflection. 400 syntax, 401 authentication, 403 scope, 404 missing, 409 conflict/predecessor, 412 version, 413 size, 422 invalid/expired/map, 429 throttled with Retry-After seconds, 503 unavailable. Unsupported schema returns 422 `version`. Do not blindly retry permanent failures. Alert on repeated denials without recording credentials.

UptimeFinch maintains this contract with product producer review. Freeze example fixtures per revision. Accept explicit supported versions only. Add optional fields through a negotiated minor version with readers first. Public readers ignore new optional fields and treat unknown state as unknown. Changed units, meaning, required fields or identity require parallel major paths. Run paired compatibility fixtures and compare shadow results without effects. Proposed retirement after 90 days' notice and verified consumer migration, extend on unresolved consumers. Revert writers first while old readers remain valid. Emergency revocation requires incident authority and a gap notice.

## PR 1 compatibility review · 2026-12-20 UTC

Local synthetic review for [ST-02 through ST-04](../evidence/pilot-register.md). The wire schema remains the v1.0 draft. M1 units, producer mappings, event identities and raw thresholds are unchanged. The [evidence tests](../../tests/evidence-review.test.ts) and [editorial tests](../../tests/editorial-review.test.ts) exercise the corrected behavior. The previous outcomes are from the review of `7ac9044`.

| Input | Reviewed behavior | Corrected local behavior |
| --- | --- | --- |
| Exact replay after one day within receipt retention | Duplicate | Duplicate after grant verification |
| First event or revision after 24 hours | Stored without an eligible edition | Rejected as expired |
| Traffic minute ending two seconds ahead of receiver | Rejected | Within producer clock tolerance |
| Idle route with split gateway vote | Degraded lost during read | Inherited degraded until evidence expires |
| Earlier join correction aimed at a closed minute | Removes the pending outcome | Refused, retains all 21 outcomes |
| Ten minutes of approved maintenance including three failed minutes | Pure arithmetic only | Clock and public reader rehearsal confirms three down and seven operational minutes |

Use isolated data and rehearse the schema migration before enabling writers. Check a trusted proxy’s writer identity, then verify each product’s registered map, duplicate receipt, missing evidence and withdrawn series. Revert writers before restoring a matched application and database checkpoint. Keep sending held during reconciliation. No external producer migration, additional network call or paid check was performed. Live acceptance needs the product owner and UptimeFinch release owner.

## Application checkout v1

**25 December 2026 UTC · Internal customer operations.** [Decision](../decisions/22-application-transfers.md) · [Pricing](../../src/domain/plans.ts) · [Checkout producer](../../src/release/admissions/payment.ts) · [Review consumer](../../src/release/admissions/review.ts) · [Billing consumer](../../src/release/commerce/routes.ts) · [Tests](../../tests/release-payment.test.ts)

The owner reviews a saved draft at `/applications`. Prices are USD integer cents before tax. The displayed first month uses the standard catalog price. A percentage campaign accepts 1–100 whole percent, subject to time, recipient, package and capacity across both redemption surfaces. Hold for at most five minutes or until campaign end. Resolve coupons on the server. Exclude credentials, coupon text and raw bank movement IDs from history, logs and URLs.

Submission requires the current session, CSRF, operation, application version and digest, signed checkout and affirmative consent. Bind the checkout to the account, draft, price revision, amounts, discount and deadline. A typed but unapplied code returns to review with consent reset. Recheck scope, expiry, revocation and caps. Insert the order and submitted revision together. A retry with the same operation and payload returns the original result. An edit never duplicates an existing order.

| Input | Result |
| --- | --- |
| Team without a coupon | 5900 cents, unique transfer reference, pending approval |
| Team with 25% applied | 4425 cents due, exact matching credit required |
| Team with 100% applied | Zero due, no settlement, eligible for independent review |
| Stale checkout or expired hold | Conflict, no order. Review the current total again. |
| Short payment, conflicting reference or reused movement | Reject the decision and leave the order pending. |

A new draft reserves no address. First submission reserves the domain and saved host through requested changes and editing. A saved replacement changes the host reservation atomically. The order fixes plan, domain, reference, amount and creation time. Reapplying an active discount cannot extend its hold.

An unmatched positive order has seven days from initial submission for confirmation. At or after the deadline (UTC, exclusive), stop showing payment instructions and reject confirmation. The writer closes overdue orders in batches when operations resume. Before payment the owner can explicitly withdraw. A fresh scoped finance or workforce admin session can close an order after checking for missing credit. Closure releases the reservation and coupon capacity. Keep the order and reference for reconciliation. A late credit requires independent review. Confirmed and waived orders remain in technical review.

The [authorized operator](access.md#commercial-access) enters the credited USD amount with up to two decimal places and the bank transaction ID, then confirms the reference. Record one keyed movement digest, actor, duty, amount and time bound to the order. Positive orders require a matching settlement. Never infer clearance from the browser, an estimate or an applicant claim. Technical review, domain proof, independent approval and public opening remain separate. At private readiness add one calendar month after the 15-day trial, clamping to the last day of the target UTC month. Access ends at the exclusive deadline. No automatic collection.

## Commercial operations v1

**23 December 2026 UTC · Internal release contract.** [ADR-19](../decisions/19-zero-charge-agreements.md) · [Roles](access.md#commercial-access) · [Synthetic cases](../evidence/phase05-commerce.md). Finance produces estimates and offers for one platform. Management consumes them in the separate signed-in portal. Public v1, independent withdrawal, measurement M1 and the visitor cache do not receive financial fields.

- Both portals use `GET /billing`, optionally selecting a domain. Platforms and statement history use keyset pagination with 25 visible rows. A billing delegate can filter customer-visible states. Finance has additional review, term and settlement filters and ten cost reports per page. `GET /billing/statement?domain=…&id=…` rechecks the grant and ownership, then returns a private, no-store JSON download. Finance downloads include settlement, fees, deposits, debits, differences and internal state when calculated. Customer downloads exclude these fields and show only customer status. Times in this internal record are UTC epoch milliseconds. Acknowledged estimates carry revision, quantities, limits, integer USD cents, precision two, half-up totals and unknown tax. `scheduledPayment` is null. A simulation can report a pending next movement alongside its last confirmed state.
- `POST /billing` accepts bounded form data up to 2,048 bytes with an action, domain, CSRF value and command-specific fields. Budget 20 attempts per account and 80 per originating address per 15 minutes. Successful issue returns 201 with the private code once. Preview returns 200 without echoing it. Committed changes redirect with 303. Use 400 for malformed fields, 401 for renewed authentication, 403 for withheld scope, 409 for changed state, 413 for an oversized body, 415 for an unsupported encoding or media type, 422 for invalid input, 429 with `Retry-After` for throttling and 503 for a paused authority. Never automate resubmission after a conflict.
- Keep ordinary [campaigns](../../src/release/promotions.ts) separate. A preview reserves capacity for at most five minutes. A 25% Team concession changes 5,900 to 4,425. Multiple estimates may show it until the first simulated period is confirmed by capture or waiver. Only one period receives it. Later estimates show 5,900. A zero-total concession needs explicit simulated confirmation. It creates no service extension. An estimate expires after 24 hours. Acknowledgment alone triggers no invoice or plan change.
- New negotiated Scale estimates start at 19,900 cents. A private single-use Scale code covers a specific funding interval. An ordinary grant excludes sponsorship in both directions. Reissue unused codes on a changed term, catalog or authority. Confirm before the earliest offer, session or preview cutoff. Confirmation extends only that platform and returns the same outcome on an authorized replay. For a wrong owner, expired preview or changed agreement, preserve the previous end. No code can reset a trial, prove control of a host or open a page.
- [Isolated event input](../../src/release/commerce/book.ts) is a local function with no callback route. Require environment `synthetic`, merchant `lab`, an acknowledged quote, matching domain and USD amounts. Deduplicate IDs, aliases, movements and quote ordinals 1–1,000. Ordinal one defines the exclusive-end period. Reconcile at most 25 contiguous due rows per call. Pause at a gap. Conflicting evidence for a known agreement enters its review queue. Unmatched merchant, currency or domain evidence stays outside customer scope. A capture for a period already in effect at valid intake can settle after retirement. Future periods require current eligibility. An assigned finance reviewer can acknowledge rejected evidence or exclude a blocked inconsistent movement with a recorded reason reference and zero change in totals. Correct amounts through linked movements. Never infer revenue, a charge or service from this log.

## Internal audit and checkpoint contract

[ADR-25](../decisions/25-audit-and-backup-trust.md) · [Writer](../../src/release/audit.ts) · [Recovery](../../infra/release/recover.py) · [Custody](../runbooks/cx33-production.md#signed-inventory).

The internal platform v26 writer records one domain of activity, actor reference, action, entity reference, UTC epoch milliseconds and outcome per event. When known at the time of the action, the record includes a keyed tenant digest and the page and binding. Account, contact, system and pre-tenant actions can lack a page. A missing scope never grants access. Historical rows retain their original references under legacy scope. Keep message content, secrets and free-form support text out of these fields. Recorded means that the event occurred. It implies no downstream delivery. Failed, held and rejected outcomes are explicit when supplied. There is no public event endpoint.

For example, a service diagnostic failure retains the original page and binding even if the page later moves. On retry, the original command receipt continues to decide whether a new effect is permitted. Editing an older binding or deleting the tail without an authenticated retention transition prevents validation. The private ledger uses the same UTF-8 JSON array ordering in Node and Python. A schema change requires paired migration and recovery tests. External APIs and withdrawal journal versions are unchanged.

The host inventory format advances from v5 to v6. The detached 64-byte Ed25519 signature authenticates the exact inventory bytes. The independently trusted public key never comes from the restored files. A missing signature blocks v6 recovery, even if every SHA-256 value in the inventory matches. The operational checkpoint receipt is a separate freshness signal.
