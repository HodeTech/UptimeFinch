# From choosing a plan to running a status page

**Product and interaction design · 2026-12-20.** The [website guide](../../website/README.md) distinguishes the read-only preview from the invitation-based pilot. Use [the separate synthetic candidate](../runbooks/journey.md) for the executable flow and [the results register](../evidence/journey-evidence.md) for its limits. The following is the target experience. Use [the roadmap](../roadmap/current.md) for implementation status, [ADR-11](../decisions/11-customer-applications-and-trials.md) for transitions and trial rules, and [portal workspaces](portal-workspaces.md) for authorized actions.

Open the [offline Turkish prototype](portal-preview.html) in a browser. Select a plan, try the JSON repair, submit, switch to **UptimeFinch · İnceleme** and request corrections or simulate a second approval. Switch to **Müşteri · Yönetim** for the approved workspace or **UptimeFinch · Müşteriler** for portfolio examples. The view switcher is a design aid outside the intended portal UI. It changes fictional roles locally. No login, request, check, payment or persistent data is involved.

To start at the Turkish marketing home page instead, build a local review copy from the repository root.

```sh
node website/build.mjs
node docs/product/build-preview.mjs
```

Open the printed path and select **Paketleri gör**. The Turkish cards and calculator in that copy carry the selected plan to the fictional account. The ordinary website build keeps its read-only walkthrough. Keep the offline review copy out of public deployment.

## The experience in one view

The development package follows [application checkout v1](../reference/contracts.md#application-checkout-v1) from 25 December 2026. The historical prototype above predates checkout.

```mermaid
flowchart TD
  A[Compare plans] --> B[Sign up or sign in at management]
  B --> C[Verify email and enroll MFA]
  C --> D{Set up a platform}
  D --> E[Guided steps]
  D --> F[Import JSON v1]
  E --> G[Validate and preview]
  F --> G
  G --> R[Confirm and save draft]
  R --> X[Review first month and optional coupon]
  X --> H[Confirm total and submit]
  H -->|Zero due| I[Technical review queue]
  H -->|Balance due| Y[Wait for bank transfer or SWIFT]
  Y -->|Finance or admin confirms| I
  I -->|Needs changes| J[Edit own application]
  J --> G
  I -->|Independent approval| K[Prepare workspace]
  K --> L[Access ready and terms effective]
  L --> M[Invite team and rehearse]
  M --> N[Verify domain and release]
  N --> O[Operate published status]
  L --> P[Trial then covered first month. Renew explicitly or expire]
```

The customer should always know what is happening, who acts next and whether anything is public. Use distinct labels for **application status**, **workspace access**, **public address**, **notification authority** and **commercial term**. For example, “Team · 12 days left” and “DNS awaiting verification” can both be true.

## Site and signup

| Screen | Primary action and content | Continuity and exception |
| --- | --- | --- |
| Home and demo | Show a real example of partial impact, an unaffected service and the next update. Offer **View plans** and **Explore demo**. Keep contact, FAQ and returning customer sign-in easy to find. | Keep the account-free demo separate from trial eligibility. Until signup is qualified, keep the labeled local preview and a pilot contact option. |
| Pricing | Compare Launch, Team, Scale, seat and service limits, price basis, 15 days per customer and platform and explicit conversion. Explain that the clock starts at workspace readiness. Show **Start 15-day trial** on eligible offers. | Route the plan finder to the same selection. Above Scale, route to a quote. Quote-only extras and unavailable capabilities stay marked. No automatic paid conversion or card collection at signup. |
| Management signup | Show the selected plan and a change link. Ask for name, work email, organization, password and required terms with version. Offer sign in for existing users. Keep locale and timezone editable. | Use one column, password manager, paste and accessible show/hide. After authentication resume the existing application, offer a permitted new product or show an access request. No second account for a plan change. |
| Email | Show masked destination, **Enter verification code**, change address, resend with visible cooldown and delivery help. | A neutral response protects account existence. A new code invalidates previous challenges. An interrupted user signs back in and resumes at their last proven step. Delivery trouble holds progress with a reference. |
| MFA | Explain “Open Google Authenticator → Add account → Scan a QR code”. Render a local QR, offer a manual setup key for one device, accept a pasted six-digit code and confirm enrollment. Explain recovery before proceeding. | Expired setup, time mismatch, throttling and lost-device flows give a safe next step. Reissuing invalidates previous enrollment. Never require a user to wait for the next code just to enter setup after successful enrollment. |

**Destination contract.** After cutover, a Team click on the Turkish site goes to `https://management.uptimefinch.com/signup?plan=team&lang=tr`. Accept only `launch`, `team`, `scale` and `en` or `tr` on a fixed environment-specific origin. A missing, repeated, unknown or retired plan returns the user to a choice. Reject arbitrary redirect targets. Never accept price, permissions, funding, trial dates, organization ID or a credential from the URL. Resolve the current catalog server-side, show changes for confirmation and carry intent through sign-in, email and MFA server-side. The marketing site shares no cookies or applicant data with either portal. Use the test origin only for approved UAT builds. No production link to protected test.

**Identity criteria.** Unverified accounts have only a short-lived enrollment context. Propose 10-minute single-use email challenges, 60-second resend cooldown, five attempts per challenge and account, source and destination rate limits across retries. Store purpose-bound verification digests. Rotate the enrollment session after each proof. Email verification establishes address control. Require separate organization and platform proof. Keep transactional verification separate from marketing and incident consent.

Use a maintained local QR encoder for an issuer-labeled TOTP enrollment compatible with [Google Authenticator](https://github.com/google/google-authenticator/wiki/Key-Uri-Format). Test a real scan and same-device manual entry with disposable accounts. Keep the QR and key on a private, no-store response, out of URLs, telemetry, logs, exports and third-party services. Expire unconfirmed enrollment, protect factor secrets in managed custody, limit guesses and prevent code reuse. After fresh proof, rotate sessions and scope access. Offer single-use recovery codes for an applicant with verified ownership, then require re-enrollment and notify the owner. Privileged recovery uses the independent [custody procedure](../reference/access.md#staff-and-service-trust). Workforce keeps its separately managed phishing-resistant MFA. [OWASP MFA guidance](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html)

## Setup wizard

**Local update · 25 December 2026.** The [connection workflow](../runbooks/service-monitoring.md#owner-workflow) starts after account verification. The owner reviews service preferences before saving and can follow each request in Monitoring after opening. Show data arrival separately from service health. A manual service has no automatic evidence. Requesting changes never interrupts the existing live source.

**Local release portal · 25 December 2026 UTC.** Open Applications or continue the current draft from Overview. The default path needs one service name and no file. The portal can switch between English and Turkish without changing the visitor languages. The offline prototype and the separate bilingual journey rehearsal retain their earlier four screens.

| Step | Applicant action | Result |
| --- | --- | --- |
| 1 · Page | Enter the organization, public title and product domain. Confirm or replace the suggested status subdomain. Pick the default page language and plan. Expand additional languages or accent color if needed. | The browser can suggest `status.example.com` for `example.com`. The server checks scope and conflicts. Visitors with no matching language see the default. |
| 2 · Services | Name each independently affected feature once. Leave **Manual updates** selected for editorial updates. For [automatic monitoring](../runbooks/service-monitoring.md#owner-workflow), enter a public health endpoint and expected response, or an aggregate traffic series and region. Add more services as needed. | Only enabled languages need consideration. A blank translation uses the main name. Each language must have distinct names. Removing a row remains reversible until review. Neither review nor saving requests a check. |
| 3 · Review | Check the public names, address and private monitoring choices. Correct any issue using its field link, or edit the reviewed details. Accept the terms and select **Save and continue to payment**. | Saving binds the reviewed revision. No trial, public opening or active checks start here. |
| 4 · Payment and submission | Review the first month’s USD price, apply an optional percentage code, check the balance and confirm the displayed terms before submitting. | Recheck the exact revision and price. A zero balance goes straight to review. Otherwise wait for bank transfer or SWIFT approval. There is no card option. |

Before **Save and continue to payment**, edits stay in the form. Using Back within the form, switching the portal language or requesting a preview does not write the candidate. Leaving the form can discard unsaved changes. Without JavaScript, page and service controls appear together and Add service posts the form back for another row. A stale revision opens the current version for comparison. Never carry unsaved rows by position onto a new revision.

One applicant can complete a private trial setup. In the staging draft only, generate distinct opaque roster references for unfilled duties, display them as **Unassigned** and block public activation until each maps to a verified, staffed assignment. A pending reference grants no authority and consumes no seat. Explain seat reservations when an invitation is issued. Start with a single service and safe defaults. Reveal advanced fields only for the chosen source. Keep private staging host and requested public host distinct. Store language preference, theme, commercial intent and public hostname request alongside the v1 staging revision. Never add undocumented keys to v1. Require explicit confirmation of the separate production mapping before cutover. Pending domain control may enter review but cannot pass required ownership checks.

### JSON import and repair

Use the [v1 contract and import checks](../reference/onboarding-manifest.md#customer-import-contract). Offer a downloadable template populated with reserved references for this application. Accept one file via a keyboard-accessible picker. Show filename, limits, expected version and prohibited content before selection. A preview replaces the current draft only after an explicit confirmation of the diff. Wizard and file edits are two views of one draft. A rejected file leaves the last good draft intact.

**Example repair.** “Service 2 → Turkish name is missing. Add a name for customers who read Turkish.” Offer **Fix in wizard** and **Upload corrected file**. Link the summary to the field, announce the number of issues and retain the previous focus on return. Technical details may include a safe path such as `components[1].labels.tr`. Never echo rejected content. For malformed bytes or syntax, explain that parsing stopped and offer a fresh template. For over-limit imports show the exact metric and options to reduce usage or change plan.

## Application and handoff

| Customer state | Visible content and allowed action | Workforce action or system event |
| --- | --- | --- |
| Draft | Continue or correct only own draft. | No queue item until submission. |
| Awaiting transfer approval | Show the order reference and exact balance. Follow verified transfer instructions only. | Hold setup review until a scoped finance user or an explicit admin verifies the credited USD amount and reference. |
| Received for review | Reference, submission time and review status after full discount or confirmed transfer. | Release the task for setup review. The trial starts at workspace readiness. |
| Under review | Read submitted summary and timeline, **Edit application**. Explain that editing supersedes the submission. | Inspect ownership, plan, diff, checks and preview. A changed revision invalidates old decisions. |
| Changes requested | Highlight each customer-safe reason. Return to the first affected field and resubmit under the same reference. | Compare revisions, repeat invalidated checks and make a fresh decision. |
| Declined or eligibility disputed | Safe reason, resolution or appeal instructions attached to this application. No other customer details. | Record disposition. Reopen only by a reviewed decision. No grant or new trial. |
| Approved · preparing | Show current task and next update. No business actions until ready. | Resume the same placement after a failure. Keep the trial unstarted until access is usable. |
| Workspace ready | Offer **Open workspace**, verified trial deadline or sponsorship, first rehearsal and outstanding publication tasks. | Notify the verified account, refresh authorization and expose only granted workspace tools. |

**Turkish confirmation**

> Başvurunuzu aldık. Ödenecek tutar varsa havale onayından sonra kurulumu inceleyeceğiz. Güncel durumu Başvurular bölümünden takip edebilirsiniz. Bu sırada başvurunuzu düzenleyebilirsiniz. Deneme süreniz çalışma alanınız hazır olduğunda başlar.

**English confirmation**

> We received your application. If there is a balance due, review starts after transfer confirmation. Track progress in Applications. You can edit your application while you wait. Your trial starts when your workspace is ready.

Show a reference and the next expected update within published support hours. After approval, say explicitly “Your workspace is ready. Verify your domain to make your status page public.” Replace the trial line for a sponsored request. Keep external mail on hold. Once separately qualified, notify on submission, action required, decision, readiness and publication through a deduplicated account-message queue. A delayed message never changes the underlying state. A link returns to an authenticated view, with no private details in email.

Before approval the applicant's only business permission is to view, correct and resubmit their own application. Account security, sign-out and a way to resolve an enrollment problem remain available. Hide workspace navigation and enforce the same rule in APIs, downloads, direct links and workers. Do not remove legitimate existing grants on unrelated approved products when the same person applies for another one.

## First useful session

On first entry show one next action and a short checklist. Preview a manual service, complete the second administrator and publisher roster, verify a private signal where relevant, rehearse a bilingual incident with sending held, then follow DNS and independent bulletin checks. A partial failure should preserve every completed item. Show each blocker, owner, last attempt and remedy. Replace onboarding with daily operational tasks once ready. Follow [role and portal behavior](portal-workspaces.md), [commercial onboarding](../runbooks/commercial-onboarding.md) and [billing](billing-lifecycle.md).

Measure active time separately from email, customer DNS, platform review and provider waits. Record aggregated counts of plan selections, verified accounts, valid drafts by method, first-pass review, corrections, ready workspaces, first rehearsal, publication and explicit conversion. Use no raw emails, form contents, user identifiers in marketing URLs, session replay or cross-site tracking. Report conversion using eligible non-sponsored platform cohorts. [Quality gates](commercial-experience.md#quality-measures-and-release-evidence)
