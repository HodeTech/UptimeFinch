# Website, portals and status themes

**29 December 2026 UTC · Local development, synthetic data.** The [local design record](../reviews/owner.md#local-design-and-uat-scope) covers the selection of concept 16 for the website, management and staff portals, and concepts 12, 16, 17 and 24 as customer choices. This extends [F03-01](../roadmap/phase03-branding-and-publishing.md#f03-01--publish-customer-branding) under the existing ownership and scope rules. [Customer instructions](../guides/customer-workspace-tr.md#marka-görünümünü-önizleyin-ve-uygulayın) cover selection, preview and reversal.

## Authority and representation

The management owner submits a single approved key. Launch applies it to the page, Team shares it across the platform and Scale can override the shared appearance per page. Titles, groups and service order remain local. The existing preview token, scope fingerprint, ownership checks, publication transaction and replay receipt still govern the change. The visitor never supplies a theme, asset path, CSS or markup. No schema migration or new browser script is needed.

The [writer](../../src/release/branding/model.ts) persists the selection with the existing branding revisions. The [independent reader](../../src/release/public.ts) consumes optional `brand.design` in its private root. The subscriber view uses the last visible appearance while publication is pending. Illustrations carry no status, customer identifiers or timing data. HTML and CSS include local artwork and styles. The status page needs no additional image request for this art. Logo delivery is unchanged.

The [public contract](../reference/contracts.md#public-read), [Relavium Portal v0.2 map](../integrations/relavium.md#cross-team-map), measurement rules and subscription proofs retain their versions. No producer payload, event identity or health classification changes. The private field is additive for the new decoder. The previous strict decoder rejects any new key.

## Local comparison

Two readers opened the same generated roots from a synthetic Launch fixture. The baseline was `c8bf856`. The second reader included the local changes. Each submitted appearance was confirmed twice using the same receipt. Values below describe HTTP responses unless marked as decoder checks.

| Input | Baseline reader | Updated reader |
| --- | --- | --- |
| Legacy root without branding | 200 | 200, Layers |
| 12 · Layers after repeated confirmation, key omitted | 200 | 200, Layers |
| 16 · Is it just me? · `comic` | 503 | 200, comic |
| 17 · Desktop 95 · `desktop` | 503 | 200, desktop |
| 24 · X-ray · `xray` | 503 | 200, xray |
| Unsupported key in otherwise valid branded data | Decoder rejected | Decoder rejected |
| Withdrawn root, fresh reader | 503 | 503 |

[Regression fixtures](../../tests/release-brand.test.ts) also exercise legacy forms, malformed and duplicate inputs, rollback, shared updates, Scale overrides, another owner and readback after publication. A duplicate form field returns 400 and an unsupported selection returns 422. Layout changes alone can require shared publication. The default is omitted to preserve compatibility with existing projections. [Browser checks](../../scripts/check-release.ts) exercise the four private previews and the live HTML path with synthetic data only.

## Verification on 29 December 2026

Historical intermediate measurements before the [customer panel checkpoint](customer-panel.md). No separate immutable revision was recorded for 966 tests and 189 scans. For the later offline demo see the [theme preview](../reviews/theme-preview.md).

- `npm run check` passed type checking, lint and 966 tests. The standalone website passed 19 tests.
- `npm run check:release` passed 189 automated accessibility scans, including private layout previews with enlarged text. The website checks covered 18 static pages at 320 and 1280 CSS pixels. The preview frames retained their 320 and 1360 pixel viewports.
- `npm run check:customer` and `npm run check:ui` passed local customer and staff journeys. The former also covered the eight combinations of application holds in English and Turkish.
- Shared and pilot reader and writer entry points bundled in memory. The reader remained independent of the portal asset loader and branding database. No deployable archive, real-device acceptance or hosted validation was produced.

## Activation and reversal

1. Operations must install and verify the updated reader on every serving instance before enabling writes of non-default layouts. Keep legacy roots readable throughout. Allow the old status stylesheet cache to expire before visual acceptance.
2. Update the writer and portal bundle together. Check previews and publication readback, history, subscription screens, language navigation and the fallback state on synthetic pages before any authorized cutover.
3. For reversal, keep the newer readers and writer available. Use the appearance controls to restore Layers on every affected shared scope and page override. Regenerate and verify each serving root. Confirm no pending jobs can republish another key and allow private previews to expire or replace them. Check restored and held roots before serving them. Only then revert the writer and lastly the readers. Check retained revisions before enabling a later rollback to a saved theme.

Hosted verification, real customer publication and deployment remain outside this local exercise. Operations owns release sequencing. Product review of the visual result remains open.
