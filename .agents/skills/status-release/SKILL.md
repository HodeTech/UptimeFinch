---
name: status-release
description: Assess a UptimeFinch candidate, pilot opening or rollback against the evidence matrix.
---

Read [Release procedure](../../../docs/runbooks/release.md) and [matrix](../../../docs/evidence/verification.md). Confirm [repository scope](../../../AGENTS.md) and whether this is a rehearsal.

Pin all participating revisions. Match each required row to observed artifacts, including joint results, denial tests, fallback and restoration. Distinguish pre-activation and post-activation evidence. Hold on missing mandatory results or inconsistent versions. Never infer rollout permission from a passing review.

**Evidence.** A scoped go or hold recommendation, exceptions, accountable decision maker and rollback triggers. Use the [record](../../../docs/templates/release.md). Label unperformed checks explicitly.
