# Draft · qualify, release and reverse

**For release owners.** Is a candidate safe to expose? Require the [matrix](../evidence/verification.md) for the intended release. This guide grants no rollout authority. The [CX33 release procedure](cx33-production.md) covers the current artifact, approvals, operator configuration and rollback. Hosted acceptance is pending.

**28 December 2026, Istanbul · Hosted mail held.** Local REST v2 engineering and synthetic delivery are authorized. The [PR 9 record](../evidence/pr-9-remediation.md#merge-and-verification) tracks PR checks separately from Master `9b3ad52`. Review the [HodeConnect handoff](../integrations/hodeconnect.md) before assessing any sender change. The [acceptance register](../roadmap/current.md#acceptance-register) tracks the affected decisions.

- **Prepare.** Name decision makers, scope, candidate versions, policy and mapping. Confirm previous compatible readers, backup, emergency publisher, outside monitors, mail quota, duty handover and staged test sink. Record gates in the [release record](../templates/release.md).
- **Rehearse.** Introduce additive storage changes first. Read old and new fixtures, shadow evaluation without sending, then test a small scoped projection. Compare public revisions and expiry from both regions. Test denied roles, deletion after restore, language, interruption, primary loss and rollback.
- **Decide.** Hold on incompatible fields, stale response marked healthy, unverified recovery, unsafe disclosure, unresolved consent, missing publisher or any failed mandatory gate. Obtain explicit authority by environment. Portal retains its own opening decision.
- **Activate.** Promote readers before writers. Check a new scope before widening. Keep all new delivery off until verified. Record an independent read of both addresses, no invented live incident. Review error rate and cursor age through at least three finalized minutes.
- **Reverse.** Pause new effects. Disable incompatible producer, fence old jobs and revert to the previous compatible reader and writer. Retain evidence and suppression state. Withdraw unsafe aliases or projections and use fallback. Never reverse product transactions. Reconcile receipts and permissions, repeat failing scenarios and record a fresh decision.

## Local qualification and opening rehearsal

Run `npm run qualify:local` on a clean committed candidate. The command checks the repository, replays observation loss and measures 50, 150 and 300 synthetic terminal outcomes. It records paced and queued in-process reads, first-reader timing with the operating system cache uncontrolled, a combined-loss timeline, reverse exporter loss, separate bulletin readback and rollback. Its report records a local result per H case alongside the unverified joint gate. The cost row uses the edge and portable planning models under their sizing assumptions. External traffic, representative readers and production contention require separate evidence.

Run `UPTIMEFINCH_BROWSER=/path/to/chromium npm run check:ui` for the local 320 CSS-pixel, keyboard skip link and accessibility-tree smoke checks. A local opening requires an explicit candidate-bound synthetic authorization and successful readback. Public opening remains held until accountable owners attach external evidence and independent approval.
