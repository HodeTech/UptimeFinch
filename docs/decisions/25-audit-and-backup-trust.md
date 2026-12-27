# ADR-25 · Audit history and recovery trust

**Proposed · 27 December 2026 UTC.** The implementation [merged in PR 9](../evidence/pr-9-remediation.md#merge-and-verification) for local qualification. The release owner and independent recovery custodian must approve the [operational handoff](../runbooks/cx33-production.md#signed-inventory) before hosted adoption. [Validation record](../evidence/security-maintenance.md#second-rehearsal).

## Decision

A digest beside the files it describes can detect accidental changes. Recovery also needs evidence independent of those files. The application key and configuration travel in the encrypted backup. They cannot establish that a backup came from the authorized deployment.

- **Live writer.** Platform v26 binds the previous audit stamp, sequence, action, actor, subject, time, resource scope and outcome using HMAC-SHA-256 under a domain-separated application secret. A second tag covers both ends of the retained interval. The writer updates the head within the same SQLite statement, including events produced by an editorial trigger. Opening and offline validation replay the interval and check the allocated sequence. Recovery authenticates the original and seals only newly appended recovery events. A prior head mismatch blocks progress.
- **Retention.** Keep at least 400 days. Delete only a contiguous expired prefix in one transaction, at most 2,000 records per cleanup. Advance the authenticated boundary before deletion. A later timestamp delays pruning past it. The boundary preserves a sequence and opaque stamp after all rows expire. A new event cannot reuse a purged sequence.
- **Capture.** After local validation, the isolated backup account signs the exact inventory bytes with a dedicated Ed25519 systemd credential. It must verify its own output against a separately installed public key before upload. Neither key belongs in the archive. The custodian retains the verification key fingerprint, authorized key periods and expected release and capture outside both the host and backup repository.
- **Restore.** Use independently supplied tools and trust material. Require the signature at quarantine and approval. Separately compare the reviewed prepared-copy SHA-256, release manifest, service files, capture time and independent customer and removal records.

## Compatibility and limits

| Input | Decision |
| --- | --- |
| Verified pre-v26 store | Establish a baseline inside migration 26. Keep old identifiers and mark prior scope and outcome as legacy. No retroactive claim of authenticity. |
| v26 record change, sequence gap, missing boundary or failed signature | Keep the operator hold and preserve the original for independent reconciliation. |
| Unsigned historical inventory v3–v5 | Require an exact previously retained inventory digest and matching trusted tools in isolation. v1 and v2 remain outside this workflow. |
| Earlier valid signed backup | Check freshness against independent custody before use. A signature alone cannot distinguish a deliberate replay from an authorized recovery point. |

Someone controlling the writer and its secret can forge live history. Someone controlling the signer can sign new captures. Neither control supplies independent evidence of freshness or replaces oversight. Restrict and rotate signing credentials separately from repository credentials. A key compromise requires a new trust decision. Never restore an old writer over migrated data. Keep a verified pre-upgrade copy, reconcile intervening effects and prefer a forward correction.
