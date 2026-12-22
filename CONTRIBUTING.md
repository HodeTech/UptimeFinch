# Contributing to UptimeFinch

Start with the [reading paths](docs/README.md), [standards](docs/standards/README.md) and [implementation plan](docs/roadmap/current.md#implementation-and-review). Work within the requested scope. Preserve unrelated edits, including untracked files.

Use Turkish for the existing [Turkish product inventory](docs/reviews/product-capabilities-tr.md) and its updates. Otherwise write English Markdown with relative links, descriptive headings, kebab-case topic names, small tables and readable Mermaid. Update the canonical definition, link its consumers and include a normal case and a failure case. Cite a date, source and scope for changing facts. Mark estimates and recommendations. Keep proposed decisions Proposed until accepted. After acceptance preserve history through a linked successor.

## Reference implementation

Use Node 22.19 or later in the Node 22 line for development with the D1 emulator. CI uses 22.23.1. The local portable reference runtime requires Node 22.13 or later.

```sh
npm ci --ignore-scripts
npm run typecheck
npm run lint
npm test
```

Local checks are **synthetic evidence** only. They do not authorize external provisioning, paid services, live probes, real notice delivery, paid inference, real personal data, public deployment or opening. Record observed results and skipped external gates separately; never present a local test as operational readiness.

For review include scope, assumptions, evidence, unresolved decisions and relevant rollback in a [change record](docs/templates/change.md). Recheck local links, task dependencies, arithmetic, examples, privacy and tenant separation. Review from a newcomer's and a responder's perspective. Identify generated or inaccessible results honestly. External publication and live changes require their own authorization.
