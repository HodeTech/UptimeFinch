# Draft · delayed or uncertain notifications

**For the delivery operator.** Can the next email safely leave? Require a current grant, consent and a known prior outcome. Requires a delivery ledger, provider event access and an isolated sink. No mail path is currently available.

1. Scope the alert to product, update and channel. Compare due age, outbox progress, quota, hard bounces, complaints and feedback freshness. Check the public timeline. Escalate sustained failure to the communications owner for a delivery-delay notice.
2. Pause affected consumers if suppression, receipt or recipient scope is uncertain. Keep revocation open. Record leased IDs and counts privately. A queue timeout alone is insufficient reason to send again.
3. Compare the [ledger rules](../reference/delivery.md) with provider events. Quarantine mismatched destinations, honor hard bounces, resolve uncertain submissions by positive evidence and inspect dead letters. If evidence never arrives keep the intent uncertain for manual disposition. Never promise inbox receipt.
4. For an authorized replay select only still-relevant, definitively unsent intents. Recheck current generation, withdrawals, consent, scope and suppression. A subscriber who left after the first refusal gets no retry. Test with a controlled destination, then resume at a bounded rate. Stop on duplicate outcomes or inconsistent feedback.
5. Compare submitted, delivered, rejected, suppressed, expired and uncertain counts without double-counting later transitions. Confirm backlog and feedback recovery and attach redacted results to the [incident record](../templates/incident.md).
