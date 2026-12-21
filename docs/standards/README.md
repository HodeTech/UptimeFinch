# Engineering and review standards

**For future implementers and reviewers.** What makes a change acceptable? Show the normal path, the failure boundary and safe reversal. These proposed standards apply when work is authorized. [Decision records](../decisions/README.md) explain why.

| Area | Review rule and example evidence |
| --- | --- |
| Engineering | Keep measurement deterministic and free of provider types, clocks and network I/O. Inject time, mapping revision and immutable input. Replay identical events on two adapters and compare results. |
| Compatibility | Follow [v1](../reference/contracts.md). Preserve units and identity across retries. Compare previous and current consumers on omitted optional data and rejected new meaning. Document retirement and rollback. |
| Storage and reliability | Commit evidence with its cursor and authorization-sensitive actions with audit. Exercise concurrent edits, expired leases, overload, crash after external effect and restoration without sending. Capture actual query and row counts. |
| Privacy | Minimize fields before export. Inspect errors, traces, exports and rejected jobs as well as valid requests. Test identical aliases, stale authority, withdrawal during retry and cross-environment denial against restricted roles. |
| Accessibility | Apply [interaction criteria](../product/experience.md). Test keyboard, screen reader, zoom, narrow layout, slow network, absent JavaScript, time zones and both languages. An automated scan cannot replace task observation. |
| Verification | Use deterministic [vectors](../reference/examples.md), generated interval permutations, contract fixtures, paired integration checks, controlled loss drills and scoped load trials. Assert unaffected products and no paid or merchant effects. |
| Documentation | Keep stable IDs, one definition per rule and a readable explanation for each diagram. Check links, headings, example parsing, assumptions, source date and pricing. Never report a planned test as passed. |
| Review | Require an independent reviewer for production access, privacy, delivery, measurement or recovery changes. Record affected owners and a redacted decision. Resolve release blockers before enabling the path. |

Use the [change record](../templates/change.md) to capture evidence and the [release gates](../evidence/verification.md) for integration scope.
