# Customer management panel

**29 December 2026 UTC · Historical development checkpoint `5db667a` before UAT corrections.** This follows the [portal design](appearance-themes.md) and [customer operations](../roadmap/phase04-customer-and-support-operations.md) work. The [customer guide](../guides/customer-workspace-tr.md#panel-tercihleri) describes the controls. [Hosted acceptance](../roadmap/current.md) remains open.

## Scope and decisions

| Situation | Previous experience | Reviewed behavior |
| --- | --- | --- |
| Account and display | Security and page controls were scattered. Language links changed the individual URL. | Settings shows the signed-in identity, sign-in method and session time limit. Customer operations links to account security. Local passkey management controls require a fresh verification. |
| Multiple pages | A customer could lose sight of a draft or pending transfer after opening another page. | Overview also shows ongoing applications. Page settings identifies the selected address, tools, page roles and plan. Links from page cards and owner portfolio details carry the page ID. |
| Different duties | Opening a workspace did not explain why some tools were unavailable. | Owners see whether they need a publishing assignment. Publishers, responders and viewers receive different tools. Page grants remain separate from platform-wide access. Each destination checks authority again. |
| Browser defaults | Display settings were repeated on links. | An explicit save sets a [browser preference](../reference/access.md#management-display-preferences). Explicit links take priority. The page selector stays in the URL. The cookie holds neither the page selection nor the account. |

The [settings page](../../src/release/customer-settings.ts) uses the same page selector scope as overview. The [shared scope helper](../../src/release/customer-access.ts) avoids permission lookups per listed page. Only overview requests pending monitoring counts. The selected page uses current authority and effective branding. No new public read, entitlement, subscription, authentication method or provider behavior is introduced.

## Local evidence

- `npm run check` passed type checking, lint and 970 tests. The [settings tests](../../tests/release-customer-settings.test.ts), [team tests](../../tests/release-team.test.ts) and [identity tests](../../tests/release-accounts-federation.test.ts) cover scoped destinations, an application alongside an existing page, billing approval waiting, device defaults, federated identity and the five-minute boundary for managing passkeys.
- `node website/build.mjs` and `node --test website/check.mjs` passed 19 website tests. `npm run check:ui` passed keyboard, form and layout checks.
- `npm run check:customer` passed three synthetic browser journeys. The two-page journey changes the selected address, saves English and Tokyo, checks the billing view and resets to Turkish browser preferences and Istanbul. It runs with scripts both enabled and disabled. Layout checks include 320, 360 and 1360 CSS pixels and enlarged text.
- `npm run check:release` passed the shared hold checks, 18 static pages, the pilot journeys and 193 automated accessibility scans across the suite. A held management origin returned 503 on both settings reads and submissions.

These checks used local fixtures. Physical devices, assistive technology sessions with users, live customer data and hosted infrastructure were outside the exercise. No deployment was performed.

## Reversal

Restore the previous management bundle, its styles, help and privacy copy together. The previous panel ignores `__Host-uf-display`. The customer can clear it using Reset before reversal or remove it from the browser afterward. There is no data migration. For a combined reversal including the earlier status themes, follow the [reader compatibility procedure](appearance-themes.md#activation-and-reversal).
