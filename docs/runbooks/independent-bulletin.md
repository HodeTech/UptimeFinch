# Independent bulletin and public readback

**Local package only · 24 December 2026, Istanbul.** [ADR-20](../decisions/20-shared-cx33-preparation.md) · [Continuity](continuity.md#emergency-bulletin) · [Evidence](../evidence/phase06-preparation.md). There is no approved outside origin. Keep this capability undiscoverable until the independent address, two operators, external watchdog and withdrawal path pass the drills. Reusing the CX33, its login, DNS or affected mail leaves common failures. No new service has spending approval.

## Prepare independent custody

Build `npm run build:emergency` in a reviewed checkout. Record the SHA-256 of `artifacts/continuity/emergency.mjs` and verify it independently alongside Node 22.23.1. This separate executable uses Node built-ins. Do not include it, the approval archive or any key in the shared release. Do not use the local journey bulletin or its synthetic credentials. Use one dedicated origin per approved public audience. Arrange a separate address, issuer, TLS renewal, host access, identity recovery factors, duty coverage and an alternate voice channel. Test absence of common dependencies before announcing a URL.

Prepare a protected UTF-8 JSON policy with exactly these fields. Never use real details in Git.

| Field | Contract |
| --- | --- |
| `scope` | Public product label, 2–48 lowercase letters, digits or hyphens starting with a letter |
| `generation` | Unique 32 lowercase hex characters assigned to this audience and custody. Never reuse after a rebind or key change. |
| `host`, `primary` | Distinct approved canonical DNS names without scheme, path or port. Independently verify both. |
| `publisher`, `reviewer` | Two distinct Ed25519 public keys encoded as base64 DER SubjectPublicKeyInfo. Confirm separate trained custodians and non-exported private keys. |

Pin exact policy bytes. Keep `POLICY.witness` in a separate persistent custody directory alongside the policy, outside the rollback unit of `COPY`. Keep the policy immutable to the reader and publisher. Give only the trusted publication process write access to the receipt and copy. Give the serving process read-only access to the policy, witness and copy, plus a private runtime directory for the socket. Review ownership and effective mode after umask. Keep all files outside the web root and the application stores. Never restore an older witness.

Use private, separately controlled directories whose parents are protected from replacement. Only the custodian may write the databases. Give the service group read access to the 0640 files, with no other access, links or untrusted directory writers. Authorize the socket group separately. Keep message and signature inputs regular and private. Count up to 600 Unicode code points per language and reject line separators. The public reader opens files read-only and checks the revision chain. Only the authorized mutation process may recover a hot SQLite journal.

## Issue and serve a revision

Use the following operations only on an authorized independent installation. In the commands `TOOL` denotes the verified bundle. `COPY` is a private SQLite path. `MESSAGE` is exact public JSON and the last two arguments to apply are raw detached signature files.

```sh
node "$TOOL" init "$POLICY" "$COPY"
node "$TOOL" inspect "$POLICY" "$MESSAGE"
node "$TOOL" apply "$POLICY" "$COPY" "$MESSAGE" "$PUBLISHER_SIG" "$REVIEWER_SIG"
node "$TOOL" serve "$POLICY" "$COPY" "$SOCKET"
```

1. Initialize once with both paths absent. For each change identify the incident lead, timestamp and last approved primary revision in the offline log. Use only verified, public impact and guidance. Exclude person and account details, addresses, links, private incidents, credentials and automatic health claims. Operators review meaning and privacy in both languages. Structural validation cannot make this decision.
2. Include the four policy scope fields `scope`, `generation`, `host` and `primary`. Add `revision` starting at 1 and increasing by one, `previous` equal to 64 zeros initially and the preceding message's exact SHA-256 thereafter, `action`, `updated`, `next`, `expires`, `en` and `tr`. Use integer UTC milliseconds with update no later than now, next check in the future, and expiry from the next check up to 24 hours after update. Do not backdate. Limit the file to 8 KiB and each language to 600 normalized single-line characters.
3. Use `publish` for the first notice or a new incident after expiry, withdrawal or return. Use `correct` and `return` only while the current notice is active and unexpired. Previously committed revisions remain replayable. Provide both languages. For `withdraw` or `return` use two empty strings. Use return only after both observers verify the primary and the lead approves. A withdrawal also removes a prior return link. Inspect the exact file independently. Both operators sign those same UTF-8 bytes using their own offline signing devices. Preserve both raw signatures, exact files, staff references, approval times and apply receipts independently. A retry of the last identical message is idempotent. A conflicting revision needs a fresh review.
4. Configure the separate HTTPS edge to pass only this host unchanged to the absolute Unix socket. Serve only GET/HEAD `/` and `/tr` without caching. Verify language links, narrow screens, keyboard, accessible content, update and expiry in UTC and the overdue cue without scripts. There is no HTTP publish route. Withdrawal produces 410 until expiry. Missing, mismatched, expired or corrupt records yield 503. On crash stop the supervisor, verify the old process exited and the socket belongs to this service, then clean its private runtime directory and restart. Never unlink a live socket.
5. An interrupted write can leave the witness ahead. Retry the exact accepted command once. For a larger gap run `node "$TOOL" rebuild "$POLICY" "$STAGED"` against a new isolated file, then `node "$TOOL" replay "$POLICY" "$STAGED" "$MESSAGE" "$PUBLISHER_SIG" "$REVIEWER_SIG"` for each archived version in order. If initialization stopped after the witness was committed, retain it and use `rebuild` for the missing copy. Replay only archived, accepted revisions. Exit 2 with `caughtUp: false` means the copy still trails the witness. Continue in order. Exit 1 requires investigation. A successful final replay must reach the witnessed revision and digest. Preserve the witness across copy replacement. A missing or divergent revision blocks recovery. Verify the final revision and digest, stop the service, preserve the old copy and install the staged file atomically after owner review. Reverify both networks. Lost or uncertain custody requires withdrawal at the edge and a new approved generation.
6. Declare primary loss with a UTC clock. Verify independent publication from two networks within 15 minutes. Repeat for loss of writer, reader, product, issuer, DNS and mail. Test correction, expiry, withdrawal, return and loss of one operator. Retain the last approved correction through primary restoration. Verify deletion and unsubscribe independently. The bulletin has no customer data or withdrawal credentials.

## Binding worksheet

Template generation alone can exit successfully with blank evidence. Run the populated readback check separately. On a clean revision generate `npm run --silent journey:evidence -- --readback --template` into a protected file. Use approved isolated domains for failure drills. No real hostname tests are authorized by the local package. Fill twelve rows in pairs for two unrelated outside networks. Record independent HTML without script, status JSON and feed responses in each transcript. Inspect content, TLS, conditional headers and tenant identity manually. Use unique opaque `reference` values and stable opaque `network`, `credential` and `proof` references. Never record a credential or DNS challenge. Use exact `page` ID and `generation` from `host_claim.binding`. The public projection counter resets. `snapshot` is the expected SHA-256 before any deliberate impairment. Record `verified`, `nextVerification`, `tlsExpires`, `validUntil` and `observed` in UTC milliseconds.

1. Read the current snapshot, repeat during writer loss, then verify 503 after expiry. Record overdue rechecks honestly.
2. After reproof under the same binding use a new unexpired snapshot. Check 503 for corruption. Remove the route and all copies and capture a `purge` evidence reference on each withdrawn row. Expect safe refusal on all three paths. Leave `purge` empty elsewhere.
3. Only after both withdrawal observations authorize a new page, fresh proof and higher binding. Send the old validators with `previousValidator` true. Verify fresh 200 responses and absence of the old audience even when aliases match. Check the new binding while current.
4. Run `npm run --silent journey:evidence -- --readback FILE`. Invalid or incomplete worksheets fail. Valid worksheets still require independent transcript review and the separate 95-observation register. A changed build, expiry or broken authority requires new evidence.
