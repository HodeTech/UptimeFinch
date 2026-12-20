# Rehearse the commercial workspace locally

Use a disposable data directory and synthetic accounts. Keep the customer writer and back-office processes on loopback. The back office uses the shared placement registry and an independent workforce registry, secret and origin. It exposes setup review, with no permission to act as a customer publisher. The public reader and bulletin can still run independently. [Portal design](../architecture/commercial-portals.md) · [Commercial implementation](../roadmap/commercial-implementation.md)

## Start the two portals

```sh
export UPTIMEFINCH_DATA_DIR="$(mktemp -d -t uptimefinch-commercial)"
export UPTIMEFINCH_SECRET="$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')"
export UPTIMEFINCH_PLATFORM_SECRET="$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')"
export UPTIMEFINCH_STAFF_ORIGIN='http://management.uptimefinch.localhost:8787'
export UPTIMEFINCH_PLATFORM_ORIGIN='http://admin.uptimefinch.localhost:8788'

node --import tsx scripts/commercial-enrollment.ts capacity slot-a slot-b
node --import tsx scripts/commercial-enrollment.ts platform
npm start
```

In another terminal with the same environment run `node --import tsx src/platform-server.ts`. Open `http://admin.uptimefinch.localhost:8788/staff`. Enrollment prepares two administrators and a third custodian. Each receives a private account file and separate files for the recovery codes they hold for the other operators. Hand each file only to its named recipient. The command stages the files before the identity transaction commits and prints the directory after completion. The user with an active workforce grant uses the approved origin and a host-only cookie. Cross-portal submission checks use the exact origin and a session-bound token. [Browser cookie attributes](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie) · [OWASP request protection](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)

## Create and inspect a customer workspace

1. The first workforce operator saves a review request using a [local manifest](../../fixtures/onboarding/relavium.json). Use a distinct test organization ID when exercising cross-organization boundaries. The supplied Relavium and LearnStack manifests share the original test organization `review`.
2. Another workforce operator signs in and checks the organization, environment, proposed hostname and bilingual service preview. Confirm synthetic ownership and enter a fresh authenticator code to apply. If capacity or a resource is unavailable, leave the request pending and retry the same reference after correcting that prerequisite.
3. After the request shows **Private workspace ready**, run `node --import tsx scripts/commercial-enrollment.ts customer review` with the organization used in the manifest. Use `http://management.uptimefinch.localhost:8787/staff` to sign in as a customer administrator and open **Integration setup**. Save a JSON draft and compare alternate service labels in English and Turkish. Saving a draft never changes the active configuration. A conflicting edit preserves local wording and requires explicit review before replacing the newer saved version.
4. Run `node --import tsx scripts/commercial-signals.ts rehearse REQUEST MANIFEST.json` with the approved request reference and original local manifest. The command prepares the initial map and validates sample observations for that exact private environment after its first UTC minute closes. Retries use the same minute. Refresh **Integration setup** for the receipt time. Fixture credentials and receipts stay separate from measurement and are unavailable for new submissions after publication. An initial page without qualified observations shows unknown. No declared target is contacted and no producer secret is printed. Use `prepare` in place of `rehearse` to reserve the map without submitting samples.
5. Run `node --import tsx scripts/commercial-enrollment.ts bulletin relavium-review` with the environment used in the manifest. Read the independent bulletin and give its custody file to the designated custodian. Then inspect the reserved hostname in **Domain bindings**. Rehearse the separate publication decision with synthetic proof and approval. A reserved hostname stays unavailable through the scheduled projection loop. The public and bulletin hosts stay under `.localhost` throughout the rehearsal.

Customer and workforce identity provider integration, hardware-backed workforce authentication, live proof and certificate verification and the actual deployment are hosted acceptance cases. The local platform queue records its own approver. The customer registry records the placement and its stable request reference. Retain those references together when reviewing a synthetic incident or rollout.

Public notice links use the scoped report key. They show visible open notices and the retained public timeline entries. The reference limits that timeline to 90 days and 300 page-level updates. Expired, withdrawn and out-of-scope links show a localized unavailable page and a link to status history.

## Review public appearance

Open **Page appearance** in the customer workspace. Set a plain-text brand name and create bilingual groups from existing services. A service can belong to one group and remains on the page when its group is removed. Brand and group edits apply to the selected page and advance its editing revision. If another operator saved first, load the current settings and review the changes again. The public HTML uses the approved appearance after projection. The v1 JSON keeps its existing structure.

## Rehearse sponsorship and billing state

Prepare the two HodeTech fixture environments with distinct organization IDs. The selected organization must own the product ID used for sponsorship, and each beneficiary has one agreement. Choose a future review time in UTC.

```sh
node --import tsx scripts/commercial-billing.ts sponsor relavium-fixture relavium internal-finance 2027-06-01T00:00:00Z
node --import tsx scripts/commercial-billing.ts sponsor learnstack-fixture learnstack internal-finance 2027-06-01T00:00:00Z
node --import tsx scripts/commercial-billing.ts order buyer-fixture fixture-team-order
```

Create the separate buyer workspace before recording the synthetic Team order. To rehearse reconciliation, save this document as `event.json` in the private rehearsal directory. Set `period` to the current UTC calendar month.

```json
{
  "id": "fixture-activation-1",
  "agreement": "fixture-team-order",
  "version": 1,
  "period": "2026-12",
  "plan": "team",
  "state": "active"
}
```

Run `node --import tsx scripts/commercial-billing.ts reconcile buyer-fixture event.json`. The identical replay returns `replayed`. Smaller versions are obsolete, conflicting facts at the same version are held and a closed agreement cannot reopen through a delayed event. A plan change takes effect in a newly effective test period. All price amounts are fixture terms. The command has no checkout, invoice submission, charge or provider callback route.

In the customer portal open the organization’s **Plan and usage** page. It shows the catalog revision, charge or fixture price, allocated pages and hostnames, active staff, registered evidence and verified subscriptions. A missing private store marks affected usage counts unavailable. Compare another package’s limits before modeling a future-period change. The reference checks placement, domain, staff grants, evidence registration and verified subscriptions. A registered check series includes both regional votes. Billing state and quota checks leave existing public content and withdrawal links available. Provider-accepted email and production cost still require their scoped ledgers.

Open **Public data transfer** in a workspace to export approved visible components and recent public updates. The preview compares imported component keys with the selected workspace and reports the public revisions present in the file. It applies no change to history, subscriptions or consent. Vendor-specific parsers and approved historical apply require separate qualification.
