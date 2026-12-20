---
name: status-contract
description: Review a UptimeFinch producer, reader or editorial contract change and its migration evidence.
---

Read [v1](../../../docs/reference/contracts.md) and the [Portal agreement](../../../docs/integrations/relavium.md). Confirm [repository scope](../../../AGENTS.md) and whether this is a rehearsal.

Identify the producer, affected consumers and pinned map. Classify additive or breaking changes by semantics, including units and idempotency. Compare old and new readers on valid, missing, duplicate, unsupported and withdrawn fixtures. Record activation order and rollback. Stop the affected migration on ambiguous ownership or silent reinterpretation.

**Evidence.** A compatibility table, paired fixture outcomes, version decision and owner handoff. Use the [record](../../../docs/templates/change.md). Label unperformed checks explicitly.
