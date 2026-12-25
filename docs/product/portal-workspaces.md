# Management and admin workspaces

**Target screen and authorization specification · 2026-12-20.** Follow the [applicant journey](customer-journey.md) for pre-approval access, [commercial portals](../architecture/commercial-portals.md) for trust boundaries and [verification cases](../evidence/verification.md#commercial-journey-cases) for acceptance. The [installed pilot](../reviews/helsinki-uat-2026-12-20.md) predates these capabilities. The package summary below identifies the implemented subset.

**Master `abb25c7` · 25 December 2026.** See [checkout and the workforce menus](../reviews/portal-experience.md#application-checkout-and-workforce-menus) for current local screens. Approve transfers in Applications and review initial coverage in Plans and billing.

**Phase 05 baseline · `f2869b2` · 23 December 2026.** See [commercial access](../reference/access.md#commercial-access) and the [Phase 05 package](../evidence/phase05-commerce.md#merge-and-verification) for implemented controls. Plans and billing covers private Scale codes, acknowledged estimates, term requests and authorized statements. Only authorized finance staff can see internal costs. Invoice, provider and card processing controls below remain future scope.

## Shared interaction design

Use the pine, ink and warm paper palette from the website. Reserve illustration and editorial type for orientation and empty states. Use a readable sans serif for controls, tabular numerals for usage and dates, and consistent text and symbols for warnings. Keep the working view quiet. Prioritize the next decision, its consequences and the active customer over charts or generic welcome cards.

- **Desktop.** Narrow task navigation, scope switcher with environment and language, then a title, one primary action and a short list of items needing attention. Put secondary evidence behind details. Deep links retain selected filters and safe scope on return.
- **Phone.** Use a menu, one column, summaries before details and stacked label/value rows. Turn comparison columns into labeled “Before” and “After” blocks. Keep reference, customer, scope and confirmation visible without horizontal scrolling. Never obscure errors or focus with sticky controls.
- **Every screen.** State the organization, platform, environment and page when relevant. Show test data explicitly. On scope changes confirm unsaved work, clear private filters and refetch authorization. Distinguish loading, empty, delayed, failed and forbidden states. A stale total shows its last successful time. A failed query must never appear as zero customers or zero alerts.
- **Safety.** Hide destinations outside the role. Explain a missing prerequisite only to an authorized actor. Sensitive changes show exact impact, before/after, scope and recipient count, require a reason where applicable and return a durable result reference. No bulk approval or bulk trial edits. Use the [access standard](../reference/access.md) and [WCAG acceptance](commercial-experience.md#quality-measures-and-release-evidence).

## Admin portal

Use a distinct workforce shell with a persistent **UptimeFinch administration** label. Start on work owned by this role. A reviewer sees the oldest actionable application first. A finance operator sees failed payments and upcoming terms. A support operator sees unassigned and overdue cases.

| Destination | List and detail | Main tasks |
| --- | --- | --- |
| Today | Counts by authorized queue, oldest wait, data freshness and items due today. Each number opens the same filtered list. | Resume assigned work. Escalate stalled work to its owner. |
| Applications | Reference, customer label, product, requested plan, submitted time, revision, checks, age and assignee. Filter by waiting party, risk, plan, language and age. | Claim, compare, request changes, recommend, approve, decline with a safe reason or resume placement. |
| Customers | Search by authorized display name, reference or verified domain. Include active, trial, sponsored, grace, closing and closed organizations. Show products, status, eligible plan, exact term end, remaining trial and open tasks by permission. | Open a scoped record with overview, applications, service readiness, commercial terms, payments, support and activity tabs as granted. |
| Trials and licenses | Ending in 1, 3, 7 or 30 days, expired, sponsorship reviews, cancellations and closure date. Distinguish contractual renewal, paid-through, grace and trial end. | Inspect consumption history, manage a bounded trial correction, route a renewal or reconcile terms. |
| Payments | Period, invoice reference, currency, gross, tax, settled, refunded, failure category, last attempt, next retry and provider reconciliation age. Separate totals by currency. | Filter unpaid, disputed, refunded or unresolved events. Inspect the ledger, send the authorized billing contact a recovery route or request review. |
| Support | Customer reference, subject, language, category, priority, status, assigned team, last public reply, next response due and linked service or billing reference. | Triage and reply. Separate internal notes and restricted escalations from customer messages. |
| Operations and audit | Provisioning backlog and age, slots, retries, DNS/TLS, sender and observer health, restore holds, audit timeline by actor, target, action, time and outcome. | Resume a scoped task, isolate one operation or inspect evidence. Platform health actions never author customer notices. |

Use indexed, paginated, permission-filtered lists with stable cursors, bounded date ranges and server-side sorting. Default to 25 rows. Build redacted summaries from versioned events, with reconciliation against their owner and an “as of” timestamp. Avoid scanning all private stores on a page load. Re-read the source of truth for every decision. Keep restricted fields out of responses, accessible names, counts, facets, analytics, search suggestions, printable pages and exports for unauthorized roles.

### Review and automatic checks

Arrange the request as a decision sheet. The header shows customer, plan, exact revision, prior decision and next responsible person. Present ownership and duplicate-trial outcome first, then changed fields, resource limits, intended page preview and checks grouped by blocker. Show related previous applications by opaque reference within authorized scope. The footer names the decision's effects and records an internal reason separately from a customer reply.

| Check | Trigger and evidence | On failure |
| --- | --- | --- |
| Static validation | Run the [shared validator](../reference/onboarding-manifest.md#customer-import-contract) and current catalog checks on submission. Compare scoped revisions, retired hosts, issuer, fallback and capacity. | Highlight the relevant field and a safe remedy. Recheck when plan or policy changes. |
| Identity and ownership | Match the customer and verified platform lineage. Inspect the bound DNS proof or approved equivalent, holder, timestamp and expiry. Check target authorization independently of status-host control. | Hold ambiguity for manual review. Never reveal another customer. |
| Manual service | Show editorial owner, backup and absence of automatic coverage. | No HTTP request. Require named coverage before release. |
| HTTPS source | Only after verified control, explicit authorization for that exact target and an approved environment, enqueue a bounded check on an isolated observer. Inspect permitted DNS, certificate, expected response class and reviewed marker. Show region, UTC time, duration, result and freshness. | Show awaiting proof, blocked by policy, unavailable, stale or response mismatch distinctly. Retry only the approved revision after a cooldown. No arbitrary URL input or raw response viewer. |
| Aggregate source | Check allowed producer, map revision, region and synthetic contract result during review. After scoped issuance, verify first staged receipt, duplicate behavior and freshness. | Display missing registration, wrong map or waiting for signal. An exporter is never treated as a URL to fetch. |
| Release readiness | Separate checks for staffed roles, TLS, two outside reads, independent bulletin, rollback, publisher, sender and consent. | Pending production prerequisites hold only their corresponding effects. Display private readiness separately. |

Apply [target restrictions](../reference/access.md#prevent-cross-product-disclosure) at validation and at every connection, including all DNS answers, allowed address ranges, exact scheme, path, port, redirects and egress controls. Use no customer cookies, supplied request headers or credentials. Set per-tenant and global request budgets. Proposed diagnostic limits are one job per target and revision, five seconds, 64 KiB, a one-minute retry cooldown and ten-minute freshness. Cancel superseded work. Store minimal classified outcomes. A review check never writes M1, publishes, triggers an incident or sends a notice. [OWASP request safety](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)

Block approval on unresolved identity, duplicate eligibility, unapproved targets, required check failure, stale revision, missing authority or capacity. For a failed requested monitor, return a clear correction or let the customer submit a revised manual-only proposal. Do not silently downgrade coverage. Treat a pending production certificate and a first post-placement receipt as release tasks. A reviewer recommends, an independent approver confirms and the service rechecks as specified in [ADR-11](../decisions/11-customer-applications-and-trials.md#handoff-and-concurrency).

### Workforce permissions

| Explicit role | Field and action scope | Withheld |
| --- | --- | --- |
| Portfolio reader | All-customer directory, safe labels, plan, term state and dates, remaining trial, lifecycle and operational counts | Amounts, identities, ticket bodies, private configuration, edits |
| Intake reviewer | Assigned application, redacted ownership proof, permitted target details, checks and diff. Request edits or recommend a decision. | Final approval of own work, trial edits, payment history |
| Approver | Assigned recommendation and evidence. Confirm or return a decision. | Self-review, new privileges and publication |
| Trial manager | Eligibility and term history. Propose or independently approve changes under the [15-day limit](../decisions/11-customer-applications-and-trials.md#exactly-one-bounded-trial). | Changing original start, issuing a second claim, settlement |
| Finance | Organization terms, safe billing contacts, invoicing, receipts, totals, disputes, failures and reconciliation. Separate delegated approval for financial corrections. | Target payloads, customer publication, automatic trial override |
| Support | Assigned conversation, limited customer context and safe diagnostic references. Time-limited extra scope only with reviewed purpose. | Payment details, subscriber lists, private manifests, impersonation |
| Platform operator | Placement, certificates, service health and scoped recovery jobs | Ticket content, invoices, customer roles and authored notices |
| Auditor and access administrator | Auditor reads redacted decision history. Access administrator requests or second-reviews scoped workforce grants. | Self-elevation, default customer content or operational control |

Roles never imply each other. An operator needing a portfolio overview and amounts requires both grants. Require purpose-bound, expiring access for sensitive detail even when a directory spans all customers. Recheck scope at read, write, background job, download and approval. Record denials and privilege changes with safe references. [OWASP authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)

## Management portal

Lead with a page preview for a new customer, active incidents for an on-duty responder, and amounts due for a billing user. Keep “View public page” separate from preview, with a visible unpublished state. Avoid exposing a technical report key or asking users to assemble IDs. Personal UI language, public page default, subscriber preference and incident translations are independent.

| Destination | Task and acceptance |
| --- | --- |
| Overview | Show affected services, last evidence, last update, next communication due, sender holds, fallback availability and next setup task. Link directly to the task. Show plan status only when permitted. |
| Pages and domains | Set approved title, logo, theme, service labels, ordering, grouping, default and enabled locales, fallback language, timezone and history preferences. Preview mobile and desktop. Show exact DNS values, copy, last observed time, certificate and recheck. Version, approve and reverse sensitive changes. |
| Integrations | Add manual, HTTPS or aggregate services. Compare desired and live revisions, usage and effects. Test only approved scope, view safe receipts and lag, rotate or revoke scoped credentials, review then apply or roll back. |
| Incidents and maintenance | Draft, schedule, localize, preview, approve, publish, update, correct and resolve. Keep affected scope, subscriber impact and delivery history beside the timeline. |
| Subscribers and delivery | Aggregated consent, component coverage, queue health, accepted versus delivered, bounced, suppressed, held and uncertain outcomes. Hold and reconcile delivery. Privacy actions follow their own approvals. |
| Team and access | Show seats used and reserved, membership, roles, scope, MFA readiness and invitation expiry. Invite, resend, revoke, request role changes and inspect the approval timeline. |
| Plan and billing | Show trial, paid or sponsored state and usage. Only delegated billing roles see invoices, failed charges, past payments, predicted next bill, renewals and commercial changes. [Billing experience](billing-lifecycle.md) |
| Support and activity | Open and track a scoped request, reply or reopen it. Review changes to owned resources, export eligible data and follow a closure checklist. |

### Managing a platform in the local package

**25 December 2026 · Master.** Start in [Portfolio](../../src/release/operations/portfolio.ts). Choose the platform by domain. The overview shows the current term, page verification, publication state and usage. The time zone stays with the platform when opening its plan and reviewing a coupon. Expand the term history for trial limits and UTC references. Closing a platform has a separate review step.

| Task | Where to start | When the next action is unavailable |
| --- | --- | --- |
| Open a status page | Follow an approved application into its workspace. After opening, use **Manage page** from Applications or Portfolio. | Check the application state and access period. Expiry can prevent access to an earlier workspace. |
| Check a service | Select a page in Monitoring, then a service to inspect its connection and evidence. | Check verification and the term. Registration counts alone cannot establish uptime. |
| Review a plan | Compare the end date, estimated price and usage. A Scale owner can preview and separately accept a private coupon. | If the offer changed, review it again. The local package schedules no payment or automatic renewal. |
| Get help | Use **Get support** on the platform. Check the scope, choose a topic and describe the impact. | If the requested scope is unavailable, the form warns the user. Only authorized destinations can be selected. |
| Set up a private page | Choose an eligible Scale platform and prepare synthetic SAML metadata for review. | Wait for a pending review. Approval of a replacement ends previous reader access. |
| Transfer data | Choose a page. Publishers can paste history or open a local JSON file, then explicitly submit a preview. Another publisher approves. Owners request exports and a separate privacy reviewer approves each file. | File selection works locally. If scripts are disabled, paste JSON. Check the size, service keys and translations before requesting review. |

[Local review evidence](../reviews/portal-experience.md#platform-management--25-december-2026) describes the tested paths. The [customer permissions](#customer-permissions) below describe the target role model. Existing server checks still determine each operation.

### Customer permissions

| Role | Permitted work | Denial example |
| --- | --- | --- |
| Applicant | Own submission only through review | Team list, billing, support dashboard or page editor |
| Organization owner or administrator | Organization settings, seats, invitations, grant proposals, independent review, approved domain actions and plan usage | Automatic finance, privacy or publishing access |
| Product operator | Assigned product settings, appearance, staging integration, configuration proposals and safe diagnostics | Granting roles or activating a disputed domain |
| Responder | Read scoped evidence, open cases, draft localized updates and maintenance | Approve publication, inspect addresses |
| Publisher | Review, publish, correct and resolve for granted pages. Preview eligible audience and authorize permitted notices. | Override suppression, modify evidence or assume emergency custody |
| Billing administrator | Own organization invoices, payment history, quotes, forecasts, purchase, cancellation and payment recovery within delegation | Team changes or incident publication |
| Privacy reviewer | Purpose-limited review of consent, authorized export, deletion and retention | Browsing all recipients or another organization |
| Viewer | Assigned read-only summaries and public history | Drafts, personal data and mutations |

Grant support-case creation to approved members for their scope. Authors see their own cases. Explicitly assigned case collaborators may see a thread within the same organization. Restrict financial and privacy cases to relevant authorized participants. The pre-approval contact path stays within the application. Authorization requires membership, scope, role, entitlement, applicable readiness and fresh approval together. Recheck after revocation and at job execution.

### First owner and seat management

Approve a verified owner for private preview, ordinary setup, a held rehearsal and submission of initial roster nominations. An individual can try the service before recruiting a second administrator. Explain these usable trial capabilities before submission. Place a separate release hold on production actions while quorum is pending. Only the named second administrator can accept after their own email and MFA proof. Independent workforce approval binds both identities and initial roles before issuing the second invitation. If omitted at application time or subsequently changed, the nomination goes through a scoped follow-up review. Do not allow unilateral elevation while quorum is pending. Full administration and production readiness require two active administrators, recovery custody and independently authorized publisher coverage under [ADR-06](../decisions/06-independent-staff-identity.md).

Reserve seats atomically per organization for active identities and pending invitations. A member with multiple roles counts once. Show Launch 3, Team 10 and Scale 25 from the current catalog. Recheck at issue and acceptance. Resend replaces the pending invitation without using another seat. Expiry or revocation frees the reservation. Reject the second concurrent claim on the final seat. Revocation removes applicable access and pending approvals immediately. Protect administrator quorum, backup publisher and recovery coverage. Show the effect and replacement path before removing staff or downgrading.

**Small-team acceptance.** A three-seat Launch roster needs a workable initial separation of duties. Include named primary and alternate publisher assignments in the independently reviewed bootstrap, activated only after identity, custody and scope checks. A later change must satisfy the normal independent reviewer and target exclusions. When the roster cannot meet quorum, route to witnessed recovery or a reviewed replacement process. Never add a hidden seat or silently give an owner publishing authority.

### Managing a team in the local package

**25 December 2026 · Master.** See [access boundaries](../reference/access.md#team-directory-and-invitations) and [local verification](../reviews/portal-experience.md#team-management--25-december-2026).

1. In **Team access**, choose a platform. A single managed platform opens directly when the inbox is empty. For a specific status page, follow **Team access** from Overview or **Team** from its workspace.
2. **Members** groups roles by person. Search by address, or filter by page and role. A page shows its own assignments and roles inherited from the platform. Open **See all roles** to manage wider grants.
3. To add a person, ask them to open **My account code** with their verified management account. Choose **Invite member**, enter their code and select the scope and roles. For an existing member, choose **Manage** and **Add roles**. With scripts disabled, refresh the role choices after changing scope.
4. Track the request, review deadline and any required restart under **Requests**. The recipient uses **My invitations** after approval. To replace a role without an interruption, have the member accept the new one before requesting removal of the old one.
5. Check **Duties** for missing platform assignments. Use **Recovery & ownership** for a custodian change or ownership transfer. A transfer clears existing assignments and requires re-verification. The operations portal has a separate **Access reviews** queue.

### Publishing in more than one language

1. Select a page and affected services. Start from an incident title or a scheduled maintenance window. Show impact, current findings, workaround and next update time with an explicit zone. Team and Scale can save templates. All plans support localized updates.
2. Write the primary version, then switch between EN and TR with saved drafts, translation status and a side-by-side comparison. Changing the source marks translations for review. Require explicit review of each version or an approved labeled fallback in its original language. Never invent a translation or imply a translation is current.
3. Preview narrow and wide page, stable incident link, email by locale, estimated recipients and current holds. Confirm the exact revision, services, languages and channels. A changed draft requires another review. An editor conflict preserves unsaved text privately for comparison.
4. Show separate timestamps for approval, visible snapshot, notice queued, accepted and failed. Preserve an immutable correction timeline. Duplicated submit or retry cannot send twice. An opt-out before handoff prevents that delivery. Use [publication rules](../reference/states.md) and [delivery controls](../reference/delivery.md).

### Support loop

Create a reference with category, service, impact, language and plain text. Offer a reviewed diagnostic reference. Omit attachments initially and warn against sending secrets or subscriber data. Route by plan, priority and staffed hours. Track **Open → Assigned → Waiting on customer or platform → Resolved → Closed**, with a reason and reopen route. A public reply previews the customer audience. An internal note has a distinct composer and cannot enter email, customer history or an export. Notify without sensitive content. Escalate urgent operational failures to the separate incident process. Revoked or closed accounts retain a verified external contact path for billing, privacy and closure matters.
