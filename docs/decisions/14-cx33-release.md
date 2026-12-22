# ADR-14 · CX33 first release

**Proposed · 2026-12-21.** Implements the owner's request to package the website, management and admin portals for Master. [Delivery log](../evidence/master-release.md) · [Target design](../architecture/production.md) · [Comparison](13-production-runtime.md).

## Boundary

The current journey is a simulation. Its allowlists, inbox, population scripts, contracts and mock charges cannot become customer authority by removing labels. Compose a clean release from shared Node, Hono, database, identity primitives, brand and pricing code. Use one writer with SQLite WAL and short immediate transactions for this single-host installation. Keep the candidate separate from existing preview state. No automatic conversion of fictional identities or grants. The portable versus edge decision for wider rollout remains open.

Use distinct origins with host-only sessions, explicit organization membership, workforce permissions and current evidence before effects. Keep verification and mail delivery in a durable private queue. Authorize contact routing from the staff directory. Marketing receives no administrative cookie. Serve issued public content independently of management availability, without credentials or private data in the reader. Preserve unknown state when no observation exists. Manual messages do not establish measured uptime. Existing measurement, sign-in and event contracts keep their original scope.

## Limits

One machine is a failure domain. The first installation requires operator backups, independent monitoring and a separate recovery path. Run external reads and capacity measurements before claiming service levels. Reconsider the store before a second writer, an unmet lock or recovery budget or stronger tenant storage boundaries. A promotion can record a commercial concession. It cannot settle a charge. Payment integrations, external monitoring, emergency service and wider launch remain subject to the [commercial checklist](../roadmap/current.md#acceptance-register).

## Review disposition

The first-host scope uses a short-lived email challenge with a separate TOTP factor. Workforce access additionally requires mutual TLS with a hardware-bound certificate matched to a stable operator-provisioned staff identity, including on authenticated requests. Two fresh distinct staff approvals must bind the same application and trial identity. Verify device issuance, revocation and loss handling before opening. WebAuthn and managed issuer qualification remain targets for the wider rollout. Admin identities and roles are operator-provisioned and remain separate from customers. Operator-verified customer and product identifiers control a permanent trial record. The assigned owner shares one term, DNS proof and commercial grant across pages in the approved DNS namespace. Public self-enrollment stays closed. Team members are named verified accounts and never inherit commercial rights. The reader receives public text, service names, language choices, brand presentation, expiry and a revision. The writer controls publication. A single machine still shares failure of the host, network and disk.

The [implementation log](../evidence/master-release.md) tracks browser, database, process and recovery evidence. Keep the broader runtime choice open until representative hosting, identity, operational burden and recovery requirements have been checked. This decision does not authorize a paid launch.

## Release and reversal

Validate the specific immutable build, route ownership, provider and staff configuration before switching traffic. Stop or restore the compatible previous application on failure. Never replay email, coupon consumption, domain ownership or subscription grants from a stale checkpoint. Keep a disputed domain closed. Reconcile effects before resuming writes. Retain prior releases and independent encrypted backups. The owner controls merge and deployment.
