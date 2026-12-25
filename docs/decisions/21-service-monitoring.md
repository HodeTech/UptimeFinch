# ADR-21 · Service monitoring and visibility

**Proposed · 25 December 2026, Istanbul** · Local implementation requested by Cemil ILIK. [Phase 02](../roadmap/phase02-monitoring-history-and-api.md) · [ADR-16](16-monitoring-and-reader.md) · [M1](../reference/measurement.md) · [Disclosure](07-public-numeric-approval.md)

## Scope

Use the existing single writer, scoped grants, authenticated observation intake and independent reader. The operator places a collector at each approved vantage point. The writer never dispatches a check to a portal-supplied URL. Only a separately configured collector can contact a verified target. A time-limited operator policy and the regional collector must agree on the fixed service and destination. Require TLS authentication for machine delivery. HTTP targets require explicit approval for a public, credential-free predicate. Never follow redirects or convert a failed HTTPS check to HTTP.

An activation diagnostic establishes a working source before review. Keep it outside history. Restrict certificate expiry and round-trip samples to the page owner and scoped reviewer. Continue to record errors and recovery through M1. An observer losing authorization, a missing region, a missing exporter and a missing result are gaps. A failing certificate on a timely request is a failed reachability vote. Preserve the public editorial workflow even during a confirmed outage.

## Private connection requests

The service owner can describe a check or traffic source during setup and correct it in Management → Monitoring. Account enrollment remains independent. Manual updates are available without a collector. Keep the requested address and predicate or series and region outside visitor settings and the v1 manifest. A request cannot supply an IP, producer identity, credentials, public measurements or authority to contact a host. An approved policy, scoped grants, an owner preview, independent diagnostics and reviewer approval remain necessary.

[Migration 19](../../src/release/monitoring/request-schema.ts) records the owner, service and binding. An invited page without a claim uses binding zero and the reviewed service name. A customer application keeps the preference in its witnessed candidate until opening. Resolve the mapping once and discard requests on retirement, ownership change or a new binding. Keep an empty versioned record after withdrawal or activation so a stale form cannot recreate an old request. A change supersedes pending work for that service and leaves its active registration in place. A rejected diagnostic must not discard an observation from an existing registration.

## Disclosure and history

Report finalized UTC minutes and revised daily totals. Keep coverage and unknown minutes next to uptime. Never average rates or count excluded attempts. Keep raw traffic volume, identifiers, TLS metadata and targets private. Publish only approved service-day percentages at the thresholds in ADR-07. Require separate recorded dual approval scoped to the page binding, service and time window before publication. A new registration cannot inherit old approval. Public JSON remains v1.

## Review and implementation

[Local evidence](../evidence/service-monitoring.md) · [Operating steps](../runbooks/service-monitoring.md). A single host cannot supply two independent votes. A single uptime number without coverage can conceal missing inputs. Keep one source per service, and model distinct entry and journey evidence as separate services. A pinned IPv4 address limits supported destinations. Rotation needs operator coordination. A pin change suppresses the vote until reviewed.

The packaged writer uses existing versioned events for the [ADR-07](07-public-numeric-approval.md) decision. Limit the approved granularity to service days. Require a time-limited evidence reference and two named domain reviewers. Each submits a fresh factor through a separate administrative action. Only the second valid vote enables or withdraws the decision. Bind both credentials, service revision, page version and evidence into its scope. Mark the projection dirty on confirmation and invalidate it immediately on withdrawal. Expire the rendered numbers within three minutes or earlier at the authority boundary. The disclosure decision requires no additional migration or public JSON change. The separate [v19 migration](../architecture/data.md#private-monitoring-requests--platform-v19) stores private connection preferences.

Reconcile decisions after recovery. Older checkpoints predate later withdrawals. Keep the publication hold and replace the policy with a freshly reviewed record after recovery. A credential or source change needs a new decision. The real deployment, independence of networks and upstream completeness remain unverified.

## Boundaries and reversal

The [shared CX33 profile](20-shared-cx33-preparation.md) stays empty and held. Its host cannot establish two independent vantage points. Keep its portal, email, intake and production restrictions in place. No additional service, spend, real probe, remote installation or public approval is authorized by this change. A deployment requires independent routes, verified clocks, target ownership, revocable identities and an operator review.

Deploy readers first, then writers and finally collectors. Remove public disclosure and rebuild affected projections before rollback. Stop collectors and withdraw grants first. Preserve the approved history and take a compatible checkpoint before using an older binary. An older release cannot accept HTTP registrations. Do not downgrade a store with such registrations in its retained history.
