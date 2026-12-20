# Rehearse the commercial workspace locally

Use a disposable data directory and synthetic accounts. Keep the customer writer and back-office processes on loopback. The back office uses the shared placement registry and an independent workforce registry, secret and origin. It exposes setup review, with no permission to act as a customer publisher. The public reader and bulletin can still run independently. [Portal design](../architecture/commercial-portals.md) · [Commercial implementation](../roadmap/commercial-implementation.md)

## Start the two portals

```sh
export STATUSTIDE_DATA_DIR="$(mktemp -d -t statustide-commercial)"
export STATUSTIDE_SECRET="$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')"
export STATUSTIDE_PLATFORM_SECRET="$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')"
export STATUSTIDE_STAFF_ORIGIN='http://management.statustide.localhost:8787'
export STATUSTIDE_PLATFORM_ORIGIN='http://admin.statustide.localhost:8788'

node --import tsx scripts/commercial-enrollment.ts capacity slot-a slot-b
node --import tsx scripts/commercial-enrollment.ts platform
npm start
```

In another terminal with the same environment run `node --import tsx src/platform-server.ts`. Open `http://admin.statustide.localhost:8788/staff`. The enrollment command gives each synthetic operator their own private file with a password and authenticator enrollment key. Keep each file private and set up the two TOTP accounts separately. The user with an active workforce grant uses the approved origin and a host-only cookie. Cross-portal submission checks use the exact origin and a session-bound token. [Browser cookie attributes](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie) · [OWASP request protection](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)

## Create and inspect a customer workspace

1. The first workforce operator saves a review request using a [local manifest](../../fixtures/onboarding/relavium.json). Use a distinct test organization ID when exercising cross-organization boundaries. The supplied Relavium and LearnStack manifests share the original test organization `review`.
2. Another workforce operator signs in and checks the organization, environment, proposed hostname and bilingual service preview. Confirm synthetic ownership and enter a fresh authenticator code to apply. If capacity or a resource is unavailable, leave the request pending and retry the same reference after correcting that prerequisite.
3. After the request shows **Private workspace ready**, run `node --import tsx scripts/commercial-enrollment.ts customer review` with the organization used in the manifest. The command creates the initial organization administrator pair for the local rehearsal. Use `http://management.statustide.localhost:8787/staff` to sign in as one of them and open **Integration setup**. Save a JSON draft and compare alternate service labels in English and Turkish. Saving a draft never changes the active configuration.
4. Inspect the reserved hostname in **Domain bindings**. Use the existing synthetic proof and approval controls to rehearse the separate publication decision. A reserved hostname stays unavailable through the scheduled projection loop. Use the [manifest rehearsal](../reference/onboarding-manifest.md#check-and-rehearse) for registered synthetic signals and a separate test bulletin. No target listed in the fixture is contacted.

Customer and workforce identity provider integration, hardware-backed workforce authentication, live proof and certificate verification and the actual deployment are hosted acceptance cases. The local platform queue records its own approver. The customer registry records the placement and its stable request reference. Retain those references together when reviewing a synthetic incident or rollout.
