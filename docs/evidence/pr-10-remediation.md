# PR 10 · Review decisions and verification

**30 December 2026, Istanbul · Development into Master.** [PR 10](https://github.com/HodeTech/UptimeFinch/pull/10) was reviewed at `d3b201e` against `9b3ad52`. Inputs were the two owner-supplied reviews, seven inline notes, the actual code and both Sonar scopes. Changes in `11b1417`, `8a05f57` and `64485a9` cover implementation, guides, acceptance evidence and regression tests. The [release holds](uat-2026-12-29/gates.md) remain in effect.

## What changed

| Review | Verification and disposition |
| --- | --- |
| P0-2, H8 | The overview illustration left room for a single letter at 320 CSS px with enlarged text. The [narrow layout](../../src/web/workspace.css) removes the reserved space. The [customer check](../../scripts/check-customer.ts) verifies at most four heading lines. Both browser suites check computed root size, including 32 px at 200%. |
| H1 | The cited [test proxy](../../infra/hetzner/uptimefinch-test.caddy) and [public reader](../../infra/release/uptimefinch.caddy) strip cookies. Neither provides a working restricted host. Kept their isolation rules. The restricted reader uses same-origin referrers. Local HTTPS follows real redirects, checks the landing page, session removal and the approved download. Confirm the effective headers and private routing on a separately approved host before opening. |
| H2, O-01 | [Pricing](../../website/pricing.mjs) describes service status reports. Both visibility choices are labeled as local examples. The [M1 boundary comparison](../reviews/theme-preview.md#measurement-comparison) now finalizes a minute strictly after the inclusive deadline. The same calculation supplies the last check. No external numeric publication or new saved tenant policy under [ADR 07](../decisions/07-public-numeric-approval.md). |
| H3–H5, O-10 | [Browser defaults](../../src/release/display-defaults.ts) start after Management authentication. The shared portfolio route does not share a cookie with Admin. Explicit zones survive menu navigation. A pilot language save preserves a stored zone. New content and correspondence no longer inherit the implicit UI language. Settings, overview and page design use consistent term, verification, plan and hold checks. |
| H6–H9, O-07–08 | [Theme checks](../../scripts/theme-preview/check.mjs) require exactly 48 generated documents and 128 history plus 12 preference cases per engine. Chromium runs in [CI](../../.github/workflows/production.yml). WebKit uses a separately installed executable. Reload depends on a successful storage probe. The builder stages a complete generation and attempts rollback on rename failure. The release suite requires at least 193 scans, reports the total and uses a controlled application clock. SAML library time stays on its real clock. |
| H10, Y-03, O-05 | [Onboarding](../guides/customer-start-tr.md) identifies the owner-only opening action and both recovery windows. [Workspace guidance](../guides/customer-workspace-tr.md) distinguishes direct viewer attachments from a separately approved, single-use JSON export. It covers appearance prerequisites, the quick form and timeline approvals. The restricted page hint and [product inventory](../reviews/product-capabilities-tr.md) now agree with the controls. Invitation copy describes the current channel and recheck at approval. |
| H11–H13, O-02–04, O-09 | Aligned pricing variants, text, controls and portal surfaces. Kept the original logo colors distinct from UI colors in the [brand guide](../../website/assets/brand/guide.txt). Restored status accents and a visible Desktop 95 skip link. Darkened planned work indicators. Removed unused image and font entries from packaged assets and included the comic in preview and smoke checks. The subscription form article is a form wrapper without incident status classes. |
| Y-01–02, O-06, O-11 | [Owner scope](../reviews/owner.md#local-design-and-uat-scope) identifies the source for concept selection and the limit on local work. [Baseline outcomes](uat-2026-12-29/results.md) keep the original results, mark browser evidence limits on I06, I08, A11 and A12, and link the [targeted retests](uat-2026-12-29/remediation.md). No carry-forward of 90 passes to a changed candidate. |

## Additional review notes

- **Settings and navigation.** Checked POST field names and multiplicity, request limits, foreign page selection, caller origin, reset feedback and pilot behavior. Checked stored Tokyo and default Istanbul against the displayed billing deadline. Restricted application instructions by profile and enterprise linkage. The enterprise POST guard stays in place. Corrected the retirement parent, settings return and telemetry classification. Exercised guide search redaction, topic links in both profiles and combining-mark-only queries.
- **Staff and customer instructions.** Matched the conditional service action and the request for details to the UI. The [data file](../../src/release/admin-guide-content.json) contains ordered bilingual copy. The loader checks routes and translation pairs, and the offline generator uses a module-relative destination. The tests compare the manual and topic sets in both languages. Kept role, list and retention limits scoped to their actual handlers.
- **Website.** Separate pattern IDs prevent the cover and theme card colliding. Rejected applications without the release flag, added share-card checks, and required revalidation of unversioned assets in the website proxy. Labels wrap below the track at narrow widths and retain focus across a compact-layout change. The regression checks positions, slider values, accessible text and dismissal. Existing valid picture dimensions and the manually generated JPG sources were retained.
- **Preview limitations.** Synthetic outage and maintenance timelines still use complete samples. Unit tests exercise unknown, degraded, insufficient and overlapping states. No additional scenario picker or invented service history was added. A chart toggle remembers the prior percentage selection. Browser checks use actual localized dates, focus colors, device selection, failed requests and console errors. A byte match across different ICU releases is not assumed.
- **Test scope.** A wrong-portal attempt on a fresh challenge tests the portal boundary. Its repeated use tests consumption only. The separate success uses a new challenge. Preserved the mixed-language branding header because the management chrome and visitor content each declare their language. Kept the system OpenSSL path to avoid executable lookup through an uncontrolled PATH. Broad test harness rewrites, exhaustive role/state permutations, invalid historical row combinations and timeout standardization were suggestions without a demonstrated product failure. They are not claimed as tested combinations.

## Evidence corrections

The seven inline requests are covered by the [PR 9 pairing](pr-9-remediation.md#merge-and-verification), [linked baseline failures](uat-2026-12-29/gates.md#phase-comparison), [November input](../../tests/release-metrics-month.ts) in both the [requirement](uat-2026-12-29/requirements.md#f02-03--integrate-m1-and-reproduce-the-month) and [phase](../roadmap/phase02-monitoring-history-and-api.md#f02-03--integrate-m1-and-reproduce-the-month), [coupon heading](../guides/customer-start-tr.md#coupon-types), [dated preference contract](../reference/access.md) and [roadmap](../roadmap/current.md#acceptance-register). P1-UAT includes PR 6 and PR 7 carryovers. The journal remains v4 and still needs a separate compatibility check. No migration was introduced.

| Observation | Tests | Accessibility scans |
| --- | ---: | ---: |
| [Guide checkpoint](portal-guides.md) · `c8bf856` | 964 | 177 |
| [Intermediate appearance run](appearance-themes.md) · no separate recorded revision | 966 | 189 |
| [Panel and UAT baseline](customer-panel.md) · `5db667a` | 970 | 193 |
| [Corrective candidate](uat-2026-12-29/remediation.md#revisions-and-reproducibility) · source matched `cef4cd4` | 974 | 193 |
| Original PR review · `d3b201e` | 974 | 193 |
| Review follow-up · `64485a9` | 981 | 193 |

The 97-case run at `5db667a` recorded 90 passes and seven failures across six findings. Only those seven were retested as a set on the corrected candidate. The automated suite counts above are independent of the 97 cases. Package digests in the individual records identify their own builds.

## Sonar scope and decisions

**P0-1 · PR 10.** The [original check](https://github.com/HodeTech/UptimeFinch/runs/162744045242) failed. The [PR issues](https://sonarcloud.io/project/issues?id=HodeTech_StatusTide&pullRequest=10) returned 41 open records, including one unhandled promise and 40 code smells. The gate reported reliability C and 756 duplicated lines in the staff guide, 19.3% of new code. No exclusions or threshold changes were made.

| Rule family | Original records | Change |
| --- | ---: | --- |
| S3358, S4624 | 20 | Extracted conditional rendering, navigation and display helpers |
| S3776 | 6 | Split the preview runner, measurement, rendering, account and settings responsibilities |
| S4658, S4666 | 7 | Removed an empty rule and consolidated selectors |
| S7721, S7723, S7765, S7778 | 7 | Corrected helper placement, error construction, collection operations and membership checks |
| S9383 | 1 | Provided both completion and rejection handling for font readiness |

The next analysis closed 38 original records. It kept three open and added six. The follow-up simplified the remaining guide, settings and preview logic, replaced in-place sorting with an exact set comparison, extracted session validation, separated the pending count label and restored the trusted TLS tool path. New duplication fell to 0.1%. The [quality gate at `ccc44c7`](https://github.com/HodeTech/UptimeFinch/runs/162848322293) passed. At that revision all 47 distinct records, including every original key, were closed with resolution `FIXED`. No unresolved findings or security hotspots remained. Reliability, security and maintainability each received A. For a later head, compare its commit with the [PR analysis](https://sonarcloud.io/dashboard?id=HodeTech_StatusTide&pullRequest=10) before relying on these results.

### Existing Master findings

The [PR 9 merge analysis](pr-9-remediation.md#merge-and-verification) and [Master issue list](https://sonarcloud.io/project/issues?id=HodeTech_StatusTide&branch=Master) cover `9b3ad52`. Both pages of records were checked for distinct keys and mapped against tracked paths and line numbers. All 501 records in 129 files are code smells, with 118 critical, 301 major and 82 minor. The earlier 512 count concerns another revision. No existing issue was marked resolved remotely.

| Group across languages | Count | Disposition |
| --- | ---: | --- |
| Nested conditionals and templates · S3358, S4624 | 285 | Separate changed expressions. Review remaining text and branch behavior per feature. |
| Complexity · S3776 | 112 | Keep behavior tests around each extraction. Handle remaining functions by module. |
| Optional chaining and nullish values · S6582, S6606 | 53 | Preserve zero and empty-value handling when changing older call sites. |
| Explicit network ranges · S1313 | 12 | The [gateway](../../scripts/monitor.ts) and [collector](../../src/collector/http.ts) define intentional network boundaries. Retain these constants. |
| Parameters and nesting · S107, S2004 | 13 | Review affected callers and contracts together. |
| Duplicated branches, literals and selectors · S1871, S1192, S4666 | 4 | The previous landscape selector is gone. Keep unrelated branches for module review. |
| Regular expressions · S5843, S6353, S6397 | 3 | Keep the existing input language until examples and error cases are compared. |
| Iteration and lookup · S4138, S7754, S7755, S7765, S7776 | 7 | Review data shape and order at each use. |
| Re-exports and remaining style · S7763, S1066, S1121, S7503, S7721, S7780 | 12 | Defer unrelated module, shell and expression changes to focused maintenance. |

Nine original locations intersect changed lines in Help, navigation, workspace links, website history and CSS. Their nested expressions or obsolete selector were removed. Another 93 are on unchanged lines of touched files and 399 are in other files. This is a source comparison. A future Master analysis must confirm actual closures. Keep owner disposition and the separate [PR 6](phase04-operations.md#merge-and-verification) and [PR 7](phase05-commerce.md#merge-and-verification) carryovers open under P1-UAT.

## Local verification and remaining work

**30 December 2026, Istanbul · Synthetic data.** On the `64485a9` code, Node 22.23.1 passed type checking, lint and 981 tests without skips. Reproduce the local groups from a clean checkout using the [prerequisites](../../CONTRIBUTING.md#reference-implementation).

| Check | Observed result |
| --- | --- |
| `npm run check:release` and `npm run check:customer` | 18 static pages, 193 scan executions, six customer browser tests and native form journeys passed. The scans are executions across views and states. |
| `node website/build.mjs --journey` and `npm run check:ui` | Keyboard, maintenance, account and draft journeys passed across both languages and three plans. |
| `node website/build.mjs` and `node --test website/check.mjs` | 21 tests passed. In an isolated copy the localized 1200 × 630 share cards also regenerated byte for byte. |
| `npm run check:themes` with local WebKit enabled | Chromium and WebKit each passed 128 history and 12 preference cases. A stale file seeded in the disposable destination did not survive the rebuild. |
| Supplemental W10 replay | 144 page widths passed. The 48 interactive views produced 144 label checks covering pointer and keyboard movement, bounds, accessible values and dismissal. Narrow labels cleared the bars. The [original matrix](uat-2026-12-29/remediation.md#uat-06) documents the sizes. |
| `npm run build:production`, `bash infra/release/verify.sh production`, `npm run check:shared` | Both isolated verifiers passed on 59-file production and 54-file shared bundles, including startup holds, rollback and recovery. |
| `npm run test:month` | All 43,200 finalized minutes passed in the separate November replay during this review. The [test input](../../tests/release-metrics-month.ts) and production measurement code were unchanged. |

The first clean run at `11b1417` still had the old guide files. Both guide failures cleared with `8a05f57`. The [gate at `64485a9`](https://github.com/HodeTech/UptimeFinch/runs/162846071955) passed with one remaining complexity finding. The follow-up separated the team destination in [customer settings](../../src/release/customer-settings.ts). All 36 focused settings, experience and team tests passed. A clean copy at `ccc44c7` also passed type checking, lint, all 981 tests and both package verifiers.

**Still held.** No public activation, production notices, live probes, provider qualification, sibling changes or participant sign-off. No repeat of the complete 97-case campaign or the paired HodeConnect qualification. Keep F06 external acceptance at 0 of 11. Recheck the full candidate before promotion. For rollback revert the dependent guide, code and test changes together, rebuild both profiles and rerun the affected checks. No data migration or change to installed settings is required.
