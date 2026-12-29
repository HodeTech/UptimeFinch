# Access and privacy boundaries

**For administrators and reviewers.** Who can act during an outage? Bind every action to an active scoped grant. A product login never confers status authority. See [domain lifecycle](../integrations/onboarding.md) and [operating controls](../architecture/operations.md).

The [commercial matrix](../product/portal-workspaces.md) adds applicant, billing and separate workforce controls. Before approval the applicant can only view, correct and resubmit their own proposal. The [initial membership procedure](../product/portal-workspaces.md#first-owner-and-seat-management) precedes ordinary privilege changes. The local invitation rehearsal below remains specific to synthetic staff.

## Management display preferences

**29 December 2026, Istanbul · Management only · `5db667a`.** The authenticated customer [settings form](../../src/release/customer-display.ts) writes `__Host-uf-display` only on explicit save. The host-only cookie has path `/`, Secure, HttpOnly and SameSite Strict. It holds a language selection and a supported display zone for 180 days. It survives sign-out and is shared by people using that browser profile. Reset removes it. The pilot ignores the zone. A language-only save preserves any existing zone. As of 30 December 2026, Istanbul, the [display defaults](../../src/release/display-defaults.ts) take effect after management sign-in. Sign-in, staff menus and new content defaults do not read this preference. An explicit language or zone on a link overrides the relevant default. The cookie contains no identity, page, role or session data. Authority comes from the existing management session and each destination's checks. See the [customer guide](../guides/customer-workspace-tr.md#panel-tercihleri).

## Customer operations

**22 December 2026 UTC · [Phase 04 qualification](../evidence/phase04-operations.md).** The [pilot](../decisions/14-cx33-release.md) stays invitation-only. In an isolated exercise a new applicant can use Management. An applicant owns a draft, never a live workspace by implication. The session idle limit is 15 minutes. The absolute limit is eight hours, shortened by upstream expiry. A sensitive command requires verification less than five minutes old. The service rechecks both session and authority after asynchronous work.

| Identity | Sign-in and authority | Recovery or denial |
| --- | --- | --- |
| Unmigrated applicant | Synthetic email challenge, authenticator and optional passkey for reverification | After interruption repeat the mailbox and backup proofs within the original 30 days. Starting again invalidates the previous enrollment. Completion consumes the code. Linked customer identities recover at their issuer. |
| Customer and workforce OIDC | Separate origins, clients, issuers, redirects and verified subjects. Only injected offline transport is accepted. | A migration requires two independent custodians. No email matching or fallback. Keep the workforce certificate and independent replacement factor. |
| Scale team SAML | [Reviewed metadata](../../src/release/accounts/enterprise.ts), an existing dedicated member, verified domain and two custody decisions. Use `/sso/start` on Management with a signed MFA assertion and `ufRole=staff`. | Check the exact issuer, persistent NameID, audience, recipient, destination, request and browser. A staff link cannot become owner or take another platform. Renew metadata or a subject through review. No implicit private-page grant. |
| Restricted audience | An owner proposes a separate binding on `/restricted`. A reviewer with the exact domain in `reviewDomains` checks proof and pins. Each viewer grant is explicit, at most 90 days and bounded by the term. A custodian can withdraw the binding only. | Independent origin, no shared cache. Check grants on direct attachment, page and each approved file. A new binding needs new grants. Ending management sessions cancels pending authority. Suspension, recovery or retirement holds active bindings. |

Active sign-in attempts have separate limits. Within one SAML scope, up to 12 pending attempts per client network share 32 slots. OIDC permits 12 pending attempts per network per portal. Each map holds at most 512. A completed attempt frees its slot. Require a successful SAML response as well as the verified assertion.

Local passkeys cannot reverify an issuer-linked identity. Ending sessions preserves an active applicant's backup code. Require an evidence digest for custody commands. To remove a custodian, use the separately reviewed workforce offboarding procedure. One custodian cannot suspend a peer through the account form.

A workforce account needs both the `review` role and an explicit `reviewDomains` list for restricted audience decisions, individual downloads and retirement. Omission grants no domains. Review this list separately from `supportDomains`, `financeDomains`, `privacyDomains` and `monitorDomains`. A change invalidates earlier sessions. Customer staff keep their original enterprise domain across identity revisions. They cannot switch to an unscoped OIDC identity. Private and staff SAML have separate issuer and certificate pins. Each requires a signed response and signed assertion under the RSA-SHA256 and SHA-256 profile.

For workforce recovery, record two current custody decisions before rotating the device and authenticator when possible. After an early rotation, require the independent record for the exact old credential. Both factors must change and the staff identity must match. A linked workforce account still needs its approved issuer. Missing prior evidence blocks recovery. Keep access on hold until the verified baseline is reconciled.

New team reservations count distinct people across a verified organization pool. A replacement can offset a departing seat only once, with a final capacity check in the acceptance transaction. Opening requires coverage for two administrators, two custodians and distinct primary and backup publishers. Duties may overlap. Membership alone grants no finance, case assignment, restricted audience or publication decision. See the [grant matrix](../roadmap/phase04-customer-and-support-operations.md#proposed-grant-matrix).

In Phase 04 the owner must hold an explicit primary or backup publishing duty to publish. Opening the page does not grant that duty.

### Team directory and invitations

The [team directory](../../src/release/team/directory.ts) requires a current management account with administrator authority on the selected platform. It groups the owner and accepted assignments by account. A manager can see those accounts’ registered addresses, active status and scopes. Address search runs in the browser over this roster. Member links use a reference specific to the manager and platform. Every request checks authority again. Members see their own roles and invitations. Neither a pending invitation nor a shared seat pool grants access to another roster.

Use the verified account code for a new recipient. A pending request alone never resolves a code to an address. A platform assignment applies across the platform. A page assignment binds to the current page identity. Only viewer, responder, primary publisher, backup publisher and support can be scoped to one page. The page view distinguishes inherited access and limits removal to directly assigned roles.

[Access commands](../../src/release/team/commands.ts) require a session less than five minutes old. Requests expire after 24 hours. One eligible independent administrator reviews an ordinary request. If none is available, or for a custody swap or ownership transfer, two independent operations reviewers are required. Each approval must still be less than 15 minutes old and backed by a current session when used. Restarting review clears previous votes. Invitations require acceptance in the portal. Final approval of a removal takes effect immediately, invalidates the affected member’s sessions and cancels related live requests. Platform staffing and capacity checks still apply. Email delivery remains [on hold](../integrations/hodeconnect.md).

## Local page roles

In the [Phase 03 package](../evidence/phase03-publishing.md) the owner manages the page's team, brand and language set. A publisher (`editor`) or owner may use the simple publisher and the reviewed workflow. A responder may prepare and submit a private draft or cancel their own draft. A viewer can read the workspace and published history. Private updates and templates are excluded. Responders can inspect drafts on their assigned page but may edit only their own. Neither role can publish, administer templates or open the delivery tab. A setup reviewer has no publication rights through that role. Team and Scale require a current publisher distinct from the author for both approval and publication. The same publisher may do both. On Launch the author submits the preview. A current publisher, including an authorized author, can then publish it.

For example, an owner may assign a responder to describe impact and a publisher to review. If the publisher loses access before first visibility, hold the pending copy. Re-adding the same principal does not restore that vote. Use a fresh review or the [withdrawal procedure](../runbooks/incident.md#reviewed-publishing-in-the-local-package).

## Permission matrix

A blank capability is denied. Combine only by explicit membership. All production actions leave scoped audit evidence.

| Principal | Allowed | Denied example |
| --- | --- | --- |
| Visitor | Read active public page and sanitized history | Enumerate subscribers or draft reports |
| Verified subscriber | Manage own consent through a scoped challenge | Transfer consent across pages |
| Product operator | Edit assigned monitor registrations, public labels and mappings subject to review, view safe aggregates | Grant staff access or send notices |
| Responder | Read assigned private evidence, triage and draft | Publish or enumerate destination addresses |
| Communications owner | Approve, publish, correct and resolve on assigned pages, preview recipient counts | Edit evidence, change billing or bypass suppression |
| Organization administrator | Invite and revoke, reserve hosts, assign custodians, approve isolation changes, request or second-review page numeric publication under [ADR-07](../decisions/07-public-numeric-approval.md) | Implicit publish or unrestricted incident export |
| Privacy reviewer | Authorized scoped export, deletion and retention review with a recorded purpose | Browse unrelated audiences |
| Runner or exporter | Append registered observations only | Choose tenant or submit public text |
| Projector, sender, backup worker | Respectively write sanitized snapshots, claim approved deliveries, append encrypted archives | Interchange service grants or restore production |

## Staff and service trust

Follow [authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) and [identity evidence](../architecture/technology.md). Independently enrolled staff use multifactor authentication, audience-specific sessions, secure host-only cookies and anti-forgery controls. Recheck membership and page binding on every command and queued privileged action. Proposed session idle limit 15 minutes, eight-hour absolute maximum and fresh verification for access, host and recovery changes. Revoke sessions on removal. Two custodians independently hold sealed recovery factors. Require a second reviewer for role elevation, host transfer and restoration of send authority. Never share a staff account.

Bind recovery publishing separately to one product bulletin, with its own strong factors and audit. Preauthorize a named backup publisher to publish urgently without waiting for Portal or the normal issuer. Record use, rotate after emergency and reconcile with main history. Combined responder and publisher duties require a separate retrospective review. Organization administration alone cannot self-grant production publishing.

Scope each secret by purpose, product and environment. Store in managed secret custody, separate signing and data-encryption keys, rotate with a bounded dual-read interval and immediately revoke suspected compromise. Use maintained libraries and provider verification. Restrict backup decryption to restoration custodians. No reusable credentials in URLs, logs, examples or agent prompts.

## Prevent cross-product disclosure

1. Bind a request via approved hostname or active staff membership. Resolve public host from trusted routing metadata. Reject arbitrary forwarded hosts. Verify every related identifier against the bound scope. Never default to a first tenant. Test with identical page aliases in two products.
2. Queue opaque IDs with scoped worker credentials. Rehydrate from the assigned store, reject mismatched generation or expired authority and audit the denial. Use product-specific destination verification, templates, per-page lookup keys and export encryption. Delete downloaded copies within 24 hours. The route-specific authorization windows are shorter. A staff export requires reauthentication, named purpose and a second review.
3. Key caches by canonical host, binding generation, locale, path and public version. Do not cache private, subscriber or tokenized responses. A report can only target page items in that environment. A shared supplier failure enters each approved mapping independently. No global incident fan-out.
4. Approve fixed HTTPS targets with documented control and expected response limits. Only an explicit `allowHttp: true` permits public credential-free HTTP on port 80 under [collector policy](../runbooks/service-monitoring.md). Restrict ports, schemes and paths, prohibit arbitrary redirects and credentials, verify public address eligibility on every resolution and connection, and deny private, local, metadata and reserved networks at egress. Limit size, time and concurrency. Disable ad hoc URLs from subscribers and staff text. Verify callbacks and sender domains separately.
5. Intake uses allowlisted counters. Exclude prompts, responses, files, tools, credentials, raw errors, personal identifiers, account balances, payment data, school names, room references and private deployment labels from telemetry. Suppress granular public metrics that could identify a group. Restrict staff IDs and contact data to audit and delivery stores. Strip request bodies and secret-bearing paths from logs, archives of diagnostics and third-party alerts. Test rejected payloads too.

Before collecting contacts or releasing cross-border data, obtain responsible privacy and legal review for controller roles, notices, basis and proof, processors and transfer terms, minors, retention, erasure, complaint handling and incident escalation. These are planning defaults, not a legal determination.

## Rehearse staff enrollment and recovery

This procedure covers disposable synthetic fixtures. The private filesystem operator and the staff administrator have separate duties. Keep both roles distinct and use separate browser profiles for reviewers. The [independent identity decision](../decisions/06-independent-staff-identity.md) records the trust boundaries.

1. In **Staff authority**, enter a new authenticator code, then create an invitation using a synthetic address. The page shows the account reference. The private operator verifies the intended recipient and delivers only that recipient's file from `staff-invitations/<staff-id>.json` under the issuer's private data directory. Keep the file out of logs, chat and source control.
2. Within 24 hours the recipient selects **Accept a staff invitation** on the sign-in page. Enter the invitation code, choose a new password, store the setup key in the recipient's own authenticator and verify it. Wait for the next code before signing in. An expired invitation can be reissued. A consumed invitation cannot be reused.
3. Two assigned administrators open **My recovery assignments** independently, verify fresh codes and each seal their own single-use code. Reassignment under **Recovery custody** requires two administrators. Discard old handoffs and verify both replacement claims before relying on recovery.
4. In **Staff authority**, verify the member's organization, email and staff ID. The first administrator requests the exact role, scope and expiry. A different administrator reviews the same settings and reference. The requester applies the approved grant. Sign in again after an authority change. Cross-organization grants are denied.
5. To recover an account, the two custodians verify the recipient independently. The recipient enters both codes, rotates both factors, signs in again and requests fresh claims by both custodians. If recovery stops after both codes have been consumed, each custodian can claim a new code for the retry. Completed factor rotation replaces those handoffs again. Avoid overlapping recoveries of mutually dependent administrators. If neither can authenticate, follow the loss-of-quorum procedure. If a handoff is lost, obtain a new dual-approved assignment.

**Loss of quorum.** Check expiries and arrange a third active administrator before rotating or removing one of the initial two. Keep at least two independent administrators and two custodians available. If fewer than two administrators remain, freeze changes and record the incident. Have two independent operators verify ownership and recover the existing accounts using their assigned custodians. If their grants have expired, keep the workspace closed and rebuild only a disposable fixture after recording the scope and owner approval. The local adapter has no override for an initialized registry. A production emergency issuer, independently witnessed reinstatement and live recovery rehearsal are outstanding acceptance requirements.

**Review actions.** Verify both actors within five minutes of their respective actions. Page appearance requests await an independent administrator for 15 minutes. A changed page revision requires another request. An export requires the same content, language, purpose and host generation at request, second approval and download. [History export](../../src/release/migration/export.ts) authorization ends at the requester’s five-minute sign-in cutoff, session expiry or the first download, whichever comes first. The service streams the public JSON without storing a downloadable copy. Keep exported files private and erase local copies within 24 hours. Deletion review requires a fresh verification, the scoped privacy role and a named purpose. Its decision and audit event commit together.

## Packaged subscriber reviews

The [packaged controls](../../src/release/subscribers/operations.ts) require a current admin session, registered device and CSRF token. Decisions require verification within five minutes. Two distinct operations staff approve the same sender change or usage evidence, then approve resumption separately. The independent record remains restricted.

For backup erasure, both staff also need `privacy` and the exact platform domain in their `privacyDomains` array. Both confirm the named backup-erasure purpose and the same restricted evidence SHA-256. Recheck the first grant at approval. Persist receipt, page, original domain, purpose, digest, reviewer, time and the two audit events. A single reviewer can only record continued protection of a due withdrawal in their own scope. The separate `suppression` duty with operations permits review of global suppression without access to destinations. No review removes a suppression. Escalate unmapped historic records to Privacy and keep the protection in place.

## Portfolio visibility

A workforce user with `terms` manages service terms across the portfolio. An operations user without that duty needs the review role and a matching `reviewDomains` entry for each visible platform. Apply the same restriction to the list before pagination and to direct links. Owners and delegated billing members retain their platform access.

## Commercial access

Billing and privacy grants alone authorize their corresponding case categories. Service, access and closure cases require operational access within the selected platform or page. Statement downloads have a separate limit of 20 per actor in 15 minutes. Only a workforce administrator or Finance with the matching domain may confirm a transfer. Customer administrators have no transfer authority.

**Application transfers · 25 December 2026 UTC.** [Checkout v1](contracts.md#application-checkout-v1) adds `/applications` in the workforce portal. A current `finance` duty grants access only for an exact `financeDomains` match. The separate workforce `admin` duty grants global transfer review and approval. Both transfer duties may close unpaid orders within their scope after fresh verification. Closed orders stay searchable by reference for late credits. Neither duty grants technical approval. A sales, review or customer team role alone grants no transfer authority. Filter before pagination and check again on detail and confirmation. Confirmation requires an operations session less than five minutes old. A current application owner sees their order reference and status. Only the original buyer who still owns the platform and authorized finance can see that reference in platform billing.

**23 December 2026 UTC · [ADR-19](../decisions/19-zero-charge-agreements.md).** The [commercial routes](../../src/release/commerce/routes.ts) run in the isolated customer operations environment. Changes at `/billing` require a current session less than five minutes old and matching CSRF. Finance statement downloads also require a login less than five minutes old. Each scoped statement read through the download route is audited. This single synthetic record has no reusable export grant. Recheck the account, platform, role and transaction state at commit. [Procedure](../runbooks/cx33-production.md#commercial-rehearsal).

| Acting principal | Allowed | Boundary |
| --- | --- | --- |
| Current platform owner | View rights and usage, preview and accept the private Scale code, stop extensions at expiry | Ownership alone cannot read estimates or statements. An offer tied to an earlier owner or transfer generation is unusable. |
| Management platform member with explicit `billing` | View and acknowledge estimates, submit a request effective at term end, read statements and download the protected JSON | Require the current ownership generation. A page role or finance duty in another portal grants no delegate authority. |
| Workforce `finance` | Issue, revoke unused and review funded offers, issue estimates, record projected costs, inspect queues, assign reviews and dispose rejected evidence | Set `financeDomains` to 1–500 exact platform domains in the roster. The roster rejects missing, empty or duplicate scopes and a scope without the finance duty. Retired domains allow scoped finance history and review only. An expired or no longer eligible reviewer can be replaced. |
| Workforce `promotions` and `revokePromotions` | Issue ordinary campaigns and revoke unused capacity respectively | Assign duties explicitly. A reviewer may hold both roles. Issuance requires an available revocation role. Ordinary campaign changes at `/promotions` and redemption at `/redeem` require a login less than ten minutes old. Neither role grants a financial statement. |
| Workforce support | Work on authorized cases | Case access never grants an estimate, statement or finance export. Finance case access also requires an independent support scope. |

Use a private channel for the single display of a newly issued code. Keep the code, confirmation data, account IDs, internal case references and amounts out of tickets, URLs, analytics and public evidence. Never reuse an administrative session across portals.
