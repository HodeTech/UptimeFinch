# Customer request to live operation

**Proposed · 2026-12-20 · Sales, customer onboarding and platform operators.** Use one tracked onboarding record for trial, paid and sponsored workspaces. For the technical controls see [product onboarding](../integrations/onboarding.md), [commercial operations](../product/commercial-operations.md) and [deployment](../architecture/commercial-deployment.md). The current manifest command exercises synthetic environments. Real domain, sender and activation operations require the documented authority.

## Isolated rehearsal

The [Phase 04 evidence](../evidence/phase04-operations.md) covers application, approval, private readiness and exit using synthetic records. Use the [disposable writer](cx33-production.md#customer-operations-rehearsal) and [private commands](../reference/contracts.md#customer-operations). The public intake and commercial targets below still need approval. Keep invitations on the installed pilot.

## Intake and qualification

Use the [management application](../product/customer-journey.md) as the standard intake. Gather the following progressively. A sales-assisted quote can collect additional context with the same reference and privacy policy.

- Intended product, organization, admin and DNS contact, operating region and languages, expected launch window, and the current status page vendor if migrating.
- Number of pages, named operators, checkpoints and regional needs, approximate verified audience and notification volume. Identify services that can be described manually, services with approved HTTP targets and any aggregate event adapter needed.
- Public or restricted audience, whether any history or subscriber migrations are requested, custom hostname needs and ownership, support expectations and who can publish during a product identity outage.

Provide a restricted follow-up channel for details and authorized secret transfer. At intake keep credentials, real subscriber lists, raw observability data and school or account identifiers out of tickets and manifests. Ask the owner, engineering and privacy reviewers about nonstandard targets, residency, subscriber migration, private pages and contractual service levels. Refer unsupported cases for a dated decision with a clear owner. Show scope and approximate price before signing a pilot agreement.

## Workflow and completion criteria

Proposed internal targets are one business day to acknowledge and route a qualified request and around 15 minutes of active operator setup for a basic staged page. Measure DNS, certificate, integration review and customer waiting separately. Use staffed windows for cutover. These are planning targets and need actual trials before making a service promise.

| Stage shown to the customer | Customer action | UptimeFinch action and exit record |
| --- | --- | --- |
| **Plan and account** | Choose a plan on the website or accept an approved sponsored route. Register on management, verify email and complete authenticator enrollment. | Retain a server-validated preference. No charges, trial time or workspace grants. [Customer journey](../product/customer-journey.md) |
| **Configuration drafted** | Follow the guided steps or import v1 JSON. Check the diff, roster, proposed hosts, plan and preview. | Validate application scope and capacity. Keep all previews private. |
| **Submitted and under review** | Track the reference and correct the application if needed. | Enqueue automatically. Check identity, trial history, authorized targets and proposed scope. A reviewer and independent approver decide the current revision. Explain corrections without exposing internal notes. |
| **Approved and preparing** | Wait for readiness under the original reference. | Reconcile partial placement. Prepare the staging workspace and a held sender. Do not start a trial while placement is incomplete. |
| **Workspace ready** | Open the workspace, complete roster review and approved invitations, confirm publishing and recovery coverage and rehearse an incident. | Grant scoped access. Record the [15-day entitlement](../decisions/11-customer-applications-and-trials.md#exactly-one-bounded-trial) when eligible, a paid agreement or a separate zero-charge Scale sponsorship. |
| **Proof and authorized staging** | Configure the displayed DNS proof, supply approved targets and use the staged exporter credential when active. Test normal, degraded and missing observations and rehearse publication in both languages. | Verify registration, region diversity, binding generation, certificate, recovery publisher and safe outside reads. Use a test sender or approved test recipients. Verify intended audience, withdrawal and old binding denial. Record expected and observed results and assign an owner for each open item. |
| **Ready for cutover** | Confirm the public URL, fallback, runbook, planned date and approved commercial start. Keep the previous provider active during the overlap. | Require the hosting and tenant release records, active plan terms or sponsor evidence, proof, first readback plan, rollback contacts and a separate authorized sender release. For a paid workspace reconcile the accepted order, billing eligibility and effective date. |
| **Live** | Set the agreed subdomain's DNS record to the [UptimeFinch public reader target](../architecture/commercial-portals.md#customer-domain-and-dns) in the approved change window. Open the page from the customer network and update approved product links once verified. | Activate the scoped binding, verify main and fallback from independent locations, check correct labels and dated evidence, then admit approved production emitters. Enable real sends only after provider and audience acceptance. Record versions and give the customer the signed-off runbook and support path. |
| **Operating and reviewing** | Publish incidents, review delivery and capacity, rotate grants and report issues. Approve any new service or domain change. | Offer first-day readback and a first-period review of methods, cost, usage, support and delivery. Track capacity and changes in the workspace. Renew or amend the plan after reconciling the approved terms. |
| **Closing and retired** | Choose cancellation effective date or request withdrawal. Confirm requested export and retention instructions. Update links and DNS in the agreed order. | Reconcile final billing independently. Stage export, retire scoped writers and delivery, remove unsafe bindings and keep authorized withdrawal and deletion paths. Audit cleanup and ensure a restore or late billing event cannot revive the retired host. |

Make blocking reasons visible in the workspace with an owner, next action, last observed time and safe diagnostic reference. Show paused, pending approval and failed verification using plain text. A published page, an approved billing relationship and active notification authority are separately observable facts. A customer can have a staged working page before paying, and a completed checkout can still await technical activation.

## Migration and handoff

For migrations from another status vendor, define which public components, incidents, maintenance, dates and subscriptions the customer is authorized to move. Use a revisioned import preview. Map stable IDs and record gaps in history. Make a retry idempotent through the original source ID and scoped import record. Enforce capacity before applying the import. Keep the origin operating and hold the new sender during cutover. Process subscriber proof separately from incident history. A list or CSV alone does not prove active consent. Preserve component, language, removal and suppression facts, and ask for a fresh verification when the evidence is insufficient. See [delivery rules](../reference/delivery.md).

Customer handoff includes the live and fallback URLs, support and duty contact, who can publish, test of the emergency procedure, expected first review date, scope and plan limits, approved migration outcomes and a redacted activation reference. Train at least a responder and the authorized publisher or alternate. Give operators direct links to evidence gaps, incidents, sender queue and plan usage. Close the handoff when the customer can reproduce their first incident update or the agreed rehearsal. Record any unverified outcomes explicitly.

**Example · normal Team intake.** A three-service SaaS team needs a subdomain, one monitor and one aggregate Web API. It chooses Team, verifies the applicant, supplies a manifest, passes review, completes staging and adds the DNS proof. The exact plan, candidate and cutover are reviewed. The public page and independent bulletin are read back. The responder rehearses a partial incident and the publisher approves the correct localized update. Satisfy verified consent before opening mail.

**Example · cutover blocked.** The new certificate is still pending and the former vendor supplied a list without service-specific consent provenance. Keep the former verified page and sender active as agreed. Withhold the proposed binding and imported audience. Report separately who must finish DNS and which recipients need re-verification. Recheck both before a later change window.

## Relavium example

This walkthrough describes a future authorized production onboarding. The [Relavium handoff](../integrations/relavium.md) controls the proposed service and evidence mapping. Start with the standard [onboarding record](../templates/onboarding.md), one intake reference and one nominated product owner. A new customer follows the same sequence with their own scope and approved plan.

| Step | Relavium does | UptimeFinch or HodeTech does |
| --- | --- | --- |
| 1. Agree scope | Name the owner, publishers and DNS custodian. Request `status.relavium.ai` and identify the first public services. | Verify the applicant and nominate Scale with zero recurring charge under the HodeTech sponsorship. Record the existing product identity and proposed roles. Keep role and publication approvals independent of sponsorship. |
| 2. Configure and preview | Sign in at `management.uptimefinch.com` once available. Submit the manifest, approve service names and check the private Turkish and English preview. | Validate the versioned manifest, obtain independent approval, then prepare an isolated environment, activate the sponsorship and invite named operators. Stage Gateway readiness and approved Family A and Family B aggregates. Keep Billing manual and add website probing only after the marker is approved. |
| 3. Connect and rehearse | Supply the reviewed readiness endpoint and configure the asynchronous exporter with staging credentials. Practice an incident and confirm that Portal can continue when UptimeFinch is unavailable. | Register independently hosted observers and scoped streams, rehearse an isolated Family A interruption with Family B as a control, confirm the unknown state after evidence expires, and test approval, consent via a sink and fallback. Pin Portal and UptimeFinch evidence. |
| 4. Prepare the live address | Add the exact DNS ownership record shown in the workspace. In the agreed cutover window, set the `status` CNAME in the `relavium.ai` zone to the approved UptimeFinch reader target, for example `edge.uptimefinch.com` once configured. | Prepare a clean production environment, verify ownership and TLS, approve the initial snapshot and publish the verified host binding. From two outside locations confirm the Relavium page and separately operated bulletin. The shared reader selects the page by hostname and keeps serving other customers. |
| 5. Enable and hand off | Confirm public readback, add the approved status and fallback links to the product, and accept the incident duty and support handoff. | Admit the approved production emitters, keep real mail held until sender and consent checks pass, and record active revision, support routing and rollback. Rehearse rollback by withdrawing only Relavium's affected binding or returning to its still-verified predecessor. |

LearnStack follows the same workflow with a separate organization, environment stores, credentials, audience, billing usage and fallback scope. Qualify its own classroom data and disclosure controls before use. [LearnStack handoff](../integrations/learnstack.md) · [Shared tenant provisioning](../architecture/tenant-provisioning.md)

## Close the request

Record the owner, environment, trial and approved plan, candidate revision, onboarding duration versus waiting, impact of any limits, DNS/TLS results, successful independent reads, mail acceptance state and final support handoff in the [onboarding record](../templates/onboarding.md). Retain the related [release record](../templates/release.md). Collect activation, setup effort, retained usage and first review outcomes for the [pricing experiment](../product/commercialization.md#unit-economics-and-pricing-tests).

## Customer-led trial order

Apply [ADR-11](../decisions/11-customer-applications-and-trials.md) to new trial requests. Verify the product and its lineage before authorization. Public status-host DNS and TLS can follow private readiness. Keep both public and sender activation separately held.
