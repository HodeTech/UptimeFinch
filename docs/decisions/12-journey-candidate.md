# ADR-12 · Executable customer journey candidate

**Implemented for local testing · 2026-12-20.** Engineering decision under the [delegation](../reviews/owner.md#customer-journey-and-trials). Hosted acceptance remains independent. [ADR-11](11-customer-applications-and-trials.md) controls business semantics.

## Scope and sequencing

1. Deliver P1–P3 as one testable path. Select a plan, create a verified applicant, prepare a revision, review with two workforce accounts and place privately. Run J01–J07 with independent clocks, failures, duplicate messages and a control organization.
2. Deliver P4–P5 operations with P6–P7 rehearsal and release controls. Exercise scoped teams, publishing, trial changes, support, billing and exit. Run local journey, browser and recovery checks. Keep [J15 and J16](../evidence/verification.md#commercial-journey-cases) open pending hosted evidence and seller inputs.
3. Verify the selected services throughout J10 with a multi-service bilingual incident, including private draft recovery, independent review, both public views and a correction.

## Choice

Use an opt-in loopback candidate with separate origins, keys and stores. Keep existing Helsinki processes, website output and external settings unchanged. Management owns application, term and placement transactions. Workforce owns authentication, role grants and its own inbox. A local restricted service adapter carries revision references and authorized commands. No workforce database connection is shared with management. An in-process test double cannot prove OS or service isolation. Use a separately authenticated transport and independent issuers before hosted release.

Enroll disposable test addresses through a private account sink. Use the existing password, encryption and authenticator library with separate purposes. Render only an ASCII otpauth URI as a local QR via pinned MIT qrcode-generator, with an accessible manual alternative. External QR services would disclose enrollment material. Native password handling and the sink are restricted to synthetic accounts. Rotate enrollment context and protect privileged recovery separately.

The server owns identities, aliases and catalog limits. Admit only synthetic, independently attested product control and fixed test observations. No customer URL causes outbound I/O. Hold uncertain evidence. Keep proposed production names separate from the staging v1 document. Derive a new deterministic local placement with reserved loopback names from the frozen revision. Preserve the original and the local operation digest. Never weaken the local-only provisioner or publish from an approval.

Keep the approval reservation durable before placement. An interrupted operation resumes by reference. Activate membership, deadline, notice intent and receipt together after private readback. Fence consumption against restore with an independent record. Never infer missing trial history from an empty database. A failed ledger check holds the grant.

## Review outcome

The [implementation reviews](../evidence/journey-evidence.md#implementation-and-review-record) retained the split between private placement, reader approval and sender approval. Page edits commit an effect receipt with the environment write. The registry reconciles it before a retry. Customer exports bind content, purpose, language and host generation to a one-use decision. Withdrawal remains under the bulletin custodian. Finance records the platform set on a quote and rechecks it on acceptance and settlement. Held or duplicate events retain their identity. These controls apply to the isolated candidate.

## Review and rollback

Rejected alternatives include reusing staff bootstrap as applicant enrollment, using a shared writable registry, starting a trial when submitting and executing untrusted monitor URLs. The local candidate demonstrates neither production custody nor actual DNS, mail or payment success. On reversal stop the candidate, keep its receipt and consumption stores together, restore the ordinary preview and reconcile unresolved operations before reuse. Never replace a deployed store with a synthetic one.
