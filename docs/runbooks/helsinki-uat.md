# Test the Helsinki release

**Owner UAT · 2026-12-20.** Use [the deployed revision and verified scope](../reviews/helsinki-uat-2026-12-20.md). The operator has tested startup and sign-in. Record user acceptance separately. Use only synthetic accounts and fixture data.

## Open the three surfaces

| Start here | What to do | Expected result |
| --- | --- | --- |
| [Status reader](https://test-status.uptimefinch.com/?lang=tr) | Review Turkish and English, open service history, change the time zone and inspect the [bulletin](https://test-status.uptimefinch.com/bulletin). | Relavium shows a fixed synthetic incident and maintenance example. The overview shows 30 days on a narrow phone and 90 on desktop. Unmeasured time stays distinguishable. |
| [HodeTech back office](https://test-admin.uptimefinch.com/staff/login?lang=tr) | Sign in with a workforce account. Open the completed request, inspect the service preview and return to the queue. | The existing private workspace shows as ready. A requester can save a new manifest for separate review. |
| [Customer management](https://test-management.uptimefinch.com/staff/login?lang=tr) | Sign in with the assigned customer test account. Check the existing status page, integration setup, appearance, transfer, plan and incident draft. | Only the assigned organization is visible. Preview a draft and cancel. A saved integration draft does not change the active configuration. |

Each HTTPS address has its own browser password for `preview`. Use the corresponding [operator handoff](helsinki-preview.md#test-addresses). For either portal, continue with the assigned synthetic staff email, password and current six-digit authenticator code. A browser password prompt and the application sign-in are separate. Use a different browser profile for the reviewer. Sign out after testing.

The hosted reader intentionally serves a fixed export. It has no subscription, staff or observation endpoint. A management edit or approved new workspace will never replace this export. Exercise subscription and verification with the [local synthetic service](../reference/delivery.md#local-implementation-and-recovery). The [bilingual marketing preview](../../website/README.md) runs separately.

## Rehearse a new workspace

The two checked-in examples share the local organization `review`. For the UAT pair, generate separate organizations from the reviewed manifests. From the repository root run the following once for this release.

```sh
umask 077
out=artifacts/uat-ec6216f
mkdir -p "$out"
for product in relavium learnstack; do
  sed "s/\"orgId\": \"review\"/\"orgId\": \"uat-$product\"/" \
    "fixtures/onboarding/$product.json" > "$out/$product.json"
done
npm run onboarding:check -- --rehearse "$out/relavium.json" "$out/learnstack.json"
```

The offline rehearsal should report two pages, 22 stored observations, 22 duplicate receipts and zero sends. It creates no hosted requests.

1. In the back office, use `uat-relavium-01` as the request reference. Paste the entire contents of the generated `relavium.json` into **Integration manifest**. Choose **Save for review**. Keep the reference for any retry. The requester should see the request without an approval button.
2. Another authorized workforce administrator opens the same reference. Compare the organization `uat-relavium`, environment `relavium-review`, proposed hostname and service labels with the file. Confirm the synthetic workspace and use a new authenticator code after the sign-in code rotates. Choose **Approve and prepare workspace**.
3. Verify **Private workspace ready**, refresh and find the same reference in the queue. If placement is pending, ask the operator to inspect the existing request and capacity before retrying. Never create a second reference to work around a stalled request.
4. The [operator enrolls the first customer users](helsinki-commercial.md#rehearse-adding-a-customer) under `uat-relavium` with a private credential handoff. A new placement does not grant the existing smoke-test user access. Use the newly assigned account for this workspace. Verify the original workspace remains accessible to its own user.
5. For a second organization use `uat-learnstack-01` and `learnstack.json`. Check `uat-learnstack` and `learnstack-review`. Leave DNS, publication, payments and outbound notices disabled. Do not reuse an occupied product, hostname or environment for another customer.

## Record the decision

| Check | Owner result |
| --- | --- |
| History, incident wording, mobile and keyboard use in both languages | Pending |
| Workforce request, second-person approval, retry and placement | Pending |
| Customer enrollment, organization isolation, integration draft and incident preview | Pending |
| Final decision, date and remaining issues | Pending |

Report the revision, portal, language, viewport, reference, expected and observed behavior. Exclude credentials, codes, private manifests, cookies and identifiable details. Stop acceptance on crossed scopes, unexpected publication, missing history or a lost draft. Use the [recovery procedure](../reviews/helsinki-uat-2026-12-20.md#acceptance-and-recovery) for operator intervention.
