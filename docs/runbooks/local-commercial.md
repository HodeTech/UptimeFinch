# Rehearse the commercial workspace locally

Use disposable directories, separate browser profiles and synthetic accounts. The back office sends setup requests over a [private socket](../decisions/10-private-placement-channel.md). It has its own registry, origin and secret. The reader and bulletin can run independently. [Portal design](../architecture/commercial-portals.md) · [Commercial implementation](../evidence/commercial-implementation.md)

## Start the two portals

Use two clean shells in the repository. In the management shell, create a private short path, register three slots and print the path to copy to the second shell. Keep keys only in their respective shells.

```sh
umask 077
root=$(mktemp -d /tmp/uf-XXXXXXXX)
printf '%s\n' "$root"
export UPTIMEFINCH_DATA_DIR="$root/customer"
export UPTIMEFINCH_SECRET="$(openssl rand -hex 32)"
export UPTIMEFINCH_PLACEMENT_SOCKET="$root/place.sock"
export UPTIMEFINCH_STAFF_ORIGIN=http://localhost:8787
export UPTIMEFINCH_PLATFORM_ORIGIN=http://127.0.0.1:8788
node --import tsx scripts/commercial-enrollment.ts capacity slot-a slot-b slot-c
node --import tsx src/server.ts &
management_pid=$!
```

In the workforce shell, replace the placeholder with that printed path. Keep the socket path identical. The process rejects inherited customer configuration.

```sh
umask 077
root=/tmp/uf-REPLACE
unset UPTIMEFINCH_DATA_DIR UPTIMEFINCH_SECRET
export UPTIMEFINCH_PLATFORM_DATA_DIR="$root/workforce"
export UPTIMEFINCH_PLATFORM_SECRET="$(openssl rand -hex 32)"
export UPTIMEFINCH_PLACEMENT_SOCKET="$root/place.sock"
export UPTIMEFINCH_PLATFORM_ORIGIN=http://127.0.0.1:8788
node --import tsx scripts/commercial-enrollment.ts platform
node --import tsx src/platform-server.ts
```

Open `http://127.0.0.1:8788/staff`. Enrollment prepares two administrators and a third custodian. Give each private account and custody file only to the named holder, then remove the staged copies after receipt. The third holder can claim replacement codes but has no setup permission. [Staff enrollment and recovery](../reference/access.md#rehearse-staff-enrollment-and-recovery)

Run all following commands from the management shell. To end the rehearsal, interrupt the workforce process, run `kill "$management_pid"` in the management shell and dispose of the private fixture directory. Reuse the original keys for any restart before disposal.

## Create and inspect a customer workspace

1. The first workforce operator saves a review request using a [local manifest](../../fixtures/onboarding/relavium.json). Use a distinct test organization ID when exercising cross-organization boundaries. The supplied Relavium and LearnStack manifests share the original test organization `review`.
2. Another workforce operator signs in and checks the organization, environment, proposed hostname and bilingual service preview. Confirm synthetic ownership and enter a fresh authenticator code to apply. If capacity or a resource is unavailable, leave the request pending and retry the same reference after correcting that prerequisite.
3. After the request shows **Private workspace ready**, run `node --import tsx scripts/commercial-enrollment.ts customer review` with the organization used in the manifest. Use `http://localhost:8787/staff` to sign in as a customer administrator and open **Integration setup**. Save a JSON draft and compare alternate service labels in English and Turkish. Saving a draft never changes the active configuration. A conflicting edit preserves local wording and requires explicit review before replacing the newer saved version.
4. Run `node --import tsx scripts/commercial-signals.ts rehearse REQUEST MANIFEST.json` with the approved request reference and original local manifest. The command prepares the initial map and validates sample observations for that exact private environment after its first UTC minute closes. Retries use the same minute. Refresh **Integration setup** for the receipt time. Fixture credentials and receipts stay separate from measurement and are unavailable for new submissions after publication. An initial page without qualified observations shows unknown. No declared target is contacted and no producer secret is printed. Use `prepare` in place of `rehearse` to reserve the map without submitting samples.
5. Run `node --import tsx scripts/commercial-enrollment.ts bulletin relavium-review` with the environment used in the manifest. Read the independent bulletin and give its custody file to the designated custodian. Then inspect the reserved hostname in **Domain bindings**. Rehearse the separate publication decision with synthetic proof and approval. A reserved hostname stays unavailable through the scheduled projection loop. The public and bulletin hosts stay under `.localhost` throughout the rehearsal.

Customer and workforce identity provider integration, hardware-backed workforce authentication, live proof and certificate verification and the actual deployment are hosted acceptance cases. The local platform queue records its own approver. The customer registry records the placement and its stable request reference. Retain those references together when reviewing a synthetic incident or rollout.

Public notice links use the scoped report key. They show visible open notices and the retained public timeline entries. The reference limits that timeline to 90 days and 300 page-level updates. Expired, withdrawn and out-of-scope links show a localized unavailable page and a link to status history.

## Review public appearance

Open **Page appearance** in the customer workspace. Set a plain-text brand name and create bilingual groups from existing services. A service can belong to one group and remains on the page when its group is removed. Verify a fresh authenticator code before proposing a change. A different administrator reviews the exact pending change within 15 minutes with fresh verification. Only the approved edit advances the page revision. If another operator saved first, load the current settings and review the changes again. The public HTML uses the approved appearance after projection. The v1 JSON keeps its existing structure.

## Rehearse sponsorship and billing state

Start with a **fresh pair of stores** using the steps above. The basic example assigns the product IDs to `review`, so it cannot be reused for three different buyers. Make three independent copies without changing tracked manifests.

```sh
for product in relavium learnstack; do
  sed "s/\"orgId\": \"review\"/\"orgId\": \"$product-fixture\"/" \
    "fixtures/onboarding/$product.json" > "$root/$product.json"
done
sed -e 's/relavium/buyer/g' -e 's/Relavium/Buyer/g' "$root/relavium.json" > "$root/buyer.json"
npm run onboarding:check -- "$root/relavium.json" "$root/learnstack.json" "$root/buyer.json"
```

Submit those three files in the back office using separate references, for example `setup-relavium`, `setup-learnstack` and `setup-buyer`. Have the second operator review each request. Wait for all three private workspaces to be ready. Run the customer enrollment command for each of `relavium-fixture`, `learnstack-fixture` and `buyer-fixture`. Each beneficiary must own its product and can have one agreement. Choose a future review time in UTC.

```sh
node --import tsx scripts/commercial-billing.ts sponsor relavium-fixture relavium internal-finance 2027-06-01T00:00:00Z
node --import tsx scripts/commercial-billing.ts sponsor learnstack-fixture learnstack internal-finance 2027-06-01T00:00:00Z
node --import tsx scripts/commercial-billing.ts order buyer-fixture fixture-team-order
```

To rehearse reconciliation, save this document as `$root/event.json` in the private rehearsal directory. Set `period` to the current UTC calendar month.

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

Run `node --import tsx scripts/commercial-billing.ts reconcile buyer-fixture "$root/event.json"`. The identical replay returns `replayed`. Smaller versions are obsolete, conflicting facts at the same version are held and a closed agreement cannot reopen through a delayed event. A plan change takes effect in a newly effective test period. All price amounts are fixture terms. The command has no checkout, invoice submission, charge or provider callback route.

In the customer portal open the organization’s **Plan and usage** page. It shows the catalog revision, charge or fixture price, allocated pages and hostnames, active staff, registered evidence and verified subscriptions. A missing private store marks affected usage counts unavailable. Compare another package’s limits before modeling a future-period change. The reference checks placement, domain, staff grants, evidence registration and verified subscriptions. A registered check series includes both regional votes. Billing state and quota checks leave existing public content and withdrawal links available. The email limit counts local handoffs. Actual provider-accepted mail and production costs still require scoped ledgers.

Open **Public data transfer** in a workspace to export approved visible components and recent public updates. Choose the language and purpose, request approval and have a different administrator approve the same published content. Use fresh verification for both actors. The requester can download once within 15 minutes. A changed public version requires new approval. The preview compares imported component keys with the selected workspace and reports the public revisions present in the file. It applies no change to history, subscriptions or consent. Vendor-specific parsers and approved historical apply require separate qualification.
