# UAT corrective action plan · 29 December 2026 UTC

**Baseline** — Development `5db667a1bf1dfe2d1416eed8a862237b97dc0895`. [Original decisions](report.md) and [97 case results](results.md) remain a record of the earlier build. The [owner](../../reviews/owner.md#local-design-and-uat-scope) delegated local remediation and retest of all six findings. Follow [owner scope](../../reviews/owner.md), [phase 04](../../roadmap/phase04-customer-and-support-operations.md), [phase 05](../../roadmap/phase05-billing-and-commercial-operations.md) and [phase 06](../../roadmap/phase06-continuity-and-production-acceptance.md). No deployment, real identity or recipient, provider, purchased service or sibling edit.

## Implementation order and exit conditions

Capture a failing regression against the original behavior before the corresponding repair. Use local test doubles for all boundaries. A source change alone does not resolve a finding.

| Priority and owner | Change | Acceptance and controls |
| --- | --- | --- |
| 1 · UAT-01 · Identity and Release · C12–13 | Restrict the browser policy adjustment to the signed-in form document. Preserve the existing origin, anti-forgery, actor, freshness, one-time and isolation checks. | Complete actual HTTPS forms for one export, sign-out and emergency withdrawal in both Chromium and WebKit, EN/TR, with and without scripts. Verify consumed export, successful final pages, denied subsequent reads, missed or invalid proofs, unchanged unrelated organization and existing restore tests. |
| 2 · UAT-02 · Admissions · A02 | Use a single representation for newly previewed default bilingual audiences. Preserve historical signed content and explicit non-default languages, names and requests. | Compare current wizard versus v1 import across three plans and both languages with 240-character label and 65,536-byte file. Require equal bytes and digest where equivalent, real differences retained, old approvals readable, invalid imports and stale forms rejected. |
| 3 · UAT-03 · Management · C04 | Derive the guide action from available destinations and leave contact guidance available when applications are absent. | Follow pilot and operations chapters, search and empty results in EN/TR. Require no unserved pilot destination. Recheck active application, scoped support and the shared hold. |
| 4 · UAT-04 · Team and Messaging · C10 | Match bilingual invitation wording to the configured operations route. Keep acceptance in the portal and avoid promising delivery. | Inspect eligible and disabled states, decisions before and after approval and acceptance before dispatch. Recheck grants, seats and revocation. No dispatch to an external address. |
| 5 · UAT-05 · Commerce · D13 | Carry the selected time zone through quote issue and acknowledgment using the same mechanism as other billing forms. | Compare explicit Tokyo, saved preference and default, both languages and portal roles. Include invalid input and a midnight boundary. Keep totals, timestamps, duplicate behavior and statement permissions unchanged. |
| 6 · UAT-06 · Website · W10 | Confine hidden and visible demo history labels to the track and allow wrapping. Preserve keyboard, pointer and no-script behavior. | At 200% text inspect first, middle and last day in both languages at 320, 360, 375, 390 and 412 px. Check normal desktop, no-script and packaged controls. Require visible, readable labels and no horizontal overflow. |

## Verification and reversal

1. Preserve the existing working tree and prior UAT artifacts. Use fresh synthetic stores, test-only channels, isolated build outputs and local browser traffic. Record actual failures, including any harness problems, separately.
2. Add source-controlled regression checks beside the relevant tests or browser scripts. Re-run the original failing paths using the same synthetic fixtures under the new source. Review every modified boundary and keep the broader negative tests.
3. Run type checking, lint, the full automated suite, website tests, local UI, customer and release journeys. Check package profiles from an isolated candidate, verify documentation links and confirm only intended changes remain. Record an exact source fingerprint. Distinguish unperformed external or human checks.
4. Review each finding by original ID. Keep outstanding limits visible in a [separate outcome record](remediation.md). Product and Release retain final acceptance. Neither local corrections nor synthetic tests close the [external gates](gates.md).

**Stop and reverse** — Stop the affected path on loss of scope, a second download, a revived grant, differing reviewed data, a wrong financial amount or an unexpected message. Retain consent, approval and withdrawal records. Revert the specific source and test candidate in isolation. Do not roll back live data, weaken access checks or enable a held capability. Reconfirm old and new pending forms before any promotion. Existing reader upgrade order remains in force.

## Work log · UTC

- 12:00 — Reviewed baseline, guides, code paths, original harnesses and acceptance criteria. Plan recorded before source edits. All six actions planned.
- 12:02 — All six targeted regression checks failed on the original product code. Preserved the initial assertions alongside the earlier [UAT findings](report.md).
- 12:03 — Applied six scoped corrections. The same six tests, type checking and lint passed. Checked Team totals and the six bilingual wizard/import pairs in browser sessions.
- 12:04 — All eight native HTTPS restricted reader combinations passed. No external requests. The four guide profiles were navigable. Enabled and disabled synthetic invitation channels matched the new invitation text.
- 12:06 — Added a permanent browser regression using the existing synthetic restricted fixture. Fixed two imports flagged by type checking during the extraction. Added separate compatibility, channel drain and invalid quote assertions.
- 12:07 — 126 targeted checks passed. Created isolated packaging and UI worktrees with the same source tree. Started the full suite, coverage, browser and installation tests.
- 12:10 — Checked 974 tests and 302 coverage files. Both archive profiles and paired synthetic messaging passed. The evidence command returned the expected hold with zero accepted external tasks.
- 12:11 — Release and customer browser checks passed. Repeated the reflow harness after an outer shell variable error. Both engines exited cleanly. Compared explicit, saved and default terms immediately before and after local midnight.
- 12:12 — Verified billing again through reload, keyboard navigation and browser Back in eight guide combinations, isolated templates and two onboarding fixtures.
- 12:13 — Compared both writers against both readers using the baseline and candidate in separate disposable worktrees. Repeated five stale, revoked, ownership and recovery controls on each. Matched all 15 code and test files in both build copies to the working tree.
- 12:14 — Reviewed the six corrections and linked the retest from the documentation map and roadmap. Registry, monitoring loss and education controls passed. Started the independent full-month replay and local release qualification.
- 12:17 — Confirmed the full-month result, all seven local H cases and the separate joint-evidence hold. Recorded command outcomes and package identifiers in the [technical results](remediation.md).
- 12:18 — Verified all seven original failures against the retest matrix, 580 document links and 97 baseline case IDs. Opened the offline review at five widths from 320 to 1360 px, including expanded appendices and enlarged text. Reconfirmed the working copy fingerprint. No owner or hosted gate was advanced.
