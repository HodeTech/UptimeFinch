# Contributing to UptimeFinch

Start with the [reading paths](docs/README.md), [standards](docs/standards/README.md) and [implementation plan](docs/roadmap/current.md#implementation-and-review). Work within the requested scope. Preserve unrelated edits, including untracked files.

Use Turkish for the existing [Turkish product inventory](docs/reviews/product-capabilities-tr.md) and its updates. Otherwise write English Markdown with relative links, descriptive headings, kebab-case topic names, small tables and readable Mermaid. Update the canonical definition, link its consumers and include a normal case and a failure case. Cite a date, source and scope for changing facts. Mark estimates and recommendations. Keep proposed decisions Proposed until accepted. After acceptance preserve history through a linked successor.

## Reference implementation

Local TLS tests use the system OpenSSL executable at `/usr/bin/openssl`. Run `npm run mail:templates` for the direct-content preview under `artifacts/hodeconnect`. Normal CI includes standalone wire and template tests. Before a sender change, run `npm run check:hodeconnect -- ../HodeConnect` with the [pinned M4f sibling revision and OpenAPI digest](docs/evidence/hodeconnect-m4f.md), local Docker socket, cached PostgreSQL 18 digest and populated offline pnpm store. The [paired check](scripts/check-hodeconnect.mjs) uses absolute executable paths for Git, tar, Docker and pnpm. Put pnpm on a trusted absolute PATH entry. Its resolved executable must belong to you or root and exclude group and other writes. The check verifies migrations 001–013 and the API role on a disposable database. The local producer revision is optional for normal CI. The check needs no hosted identity. Keep local qualification distinct from [hosted approval](docs/integrations/hodeconnect.md).

Use Node 22.19 or later in the Node 22 line for development with the D1 emulator. CI uses 22.23.1. The local portable reference runtime requires Node 22.13 or later.

```sh
npm ci --ignore-scripts
npm run typecheck
npm run lint
npm test
```

Local checks are **synthetic evidence** only. They do not authorize external provisioning, paid services, live probes, real notice delivery, paid inference, real personal data, public deployment or opening. Record observed results and skipped external gates separately; never present a local test as operational readiness.

For review include scope, assumptions, evidence, unresolved decisions and relevant rollback in a [change record](docs/templates/change.md). Recheck local links, task dependencies, arithmetic, examples, privacy and tenant separation. Review from a newcomer's and a responder's perspective. Identify generated or inaccessible results honestly. External publication and live changes require their own authorization.

Run `npm run check:ui`, `npm run check:release`, `npm run check:customer` and `npm run check:themes` with a locally installed Chromium-family browser. Website packaging uses `/usr/bin/zip`. The [theme preview](docs/reviews/theme-preview.md) also supports a local WebKit executable. [Browser discovery](scripts/ui-browser.ts) checks common Linux and macOS paths. Set `UPTIMEFINCH_BROWSER` to the full executable path for another installation. Run `npm run test:month` separately for the full synthetic month. To capture local release screenshots set `UF_UI_CAPTURE=1` for `check:release` and keep generated files private.
