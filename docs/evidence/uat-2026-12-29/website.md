# Website and publishing observations

[Case book](cases.md) · Development `5db667a` · 29 December 2026 UTC. Lead reviewer. Local generated HTML and intercepted origins only. No product or installed configuration edits.

## W01–W10 · Website

The [website source](../../../website/README.md) supplied five separately generated profiles. The [19 website tests](../../../website/check.mjs) passed. There were 18 HTML documents each in standalone preview, local journey, invitation and applications, plus 12 in shared hold. The EN/TR pairs cover home, Why, pricing, FAQ, contact, brand and, where present, per-offer setup or contact.

The independent Playwright run checked every generated document. Chromium 159 used 320 CSS pixels, 1360 without scripts, and 320 at 200% root text with an extra 120 ms per script and stylesheet. Reduced motion was requested. WebKit 27.2 repeated standard mobile and wide no-script cases for operations and shared. A view is a document under one configuration. Internal link counts include repeated links. External handoffs were inspected separately and never followed to the internet.

| Control | Chromium | WebKit |
| --- | --- | --- |
| Document views, correct language, one main and H1, distinct IDs, completed images and meaningful rendered values | 252/252 | 60/60 |
| Layout fits viewport | 248/252 | 60/60 |
| Local file and named fragment resolutions | 5,574 | 1,296 |
| Mobile menu and Escape focus restoration | 10/10 | 4/4 |
| Empty FAQ results, clear and targeted hidden question reopened | 10/10 | 4/4 |
| No-script FAQ disclosure | 10/10 | 4/4 |
| Finder result and translated fragment checks | 424 of each | 106 of each |
| No active forms or signup destination on shared | 36/36 | 24/24 |

- The finder oracle used an independent five-column matrix from the [catalog](../../../src/domain/catalog.json). Per interactive pricing document it tested 45 single-axis values immediately below, at and above each plan limit, three exact whole plans, one manual minimum and four invalid combinations. It checked the visible recommendation, CTA destination or hidden action, and numeric language-switch fragment. It includes both above-Scale and invalid input. The [customer browser suite](../../../scripts/check-customer.ts) separately checked the eight offer holds for both languages.
- All 16 scripted scenario selections showed the selected demo report only. All four email preview toggles and Escape closures worked. The packaged pages had no demo. The standalone brand ZIP passed archive integrity, including licenses. Four Turkish mobile captures were visually inspected at 320 px. The accessible headings, pricing text, support fields and FAQ controls fit the first viewport. See [customer](customer.md) and [workforce](workforce.md) for real local form actions.
- Additional axe-core checks for WCAG A/AA tags from 2.0 through 2.2 reported no violations across 84 standard mobile documents. Full-page reflow was assessed independently. Automated checks do not measure user comprehension. The cached Firefox build failed to initialize a disposable profile on four attempts, including isolated temporary paths. There is no Firefox result.

### W10 · Reproduced reflow issue

Open the [standalone](../../../website/README.md) or journey home in EN or TR with scripts at 320 CSS pixels. Set the document root text size to 200% and wait for fonts. Expected width ≤320. The document became 407 px in EN and 361 in TR. The off-screen elements included the history tooltip. Its [style](../../../website/site.css) uses a single non-wrapping line and [the demo](../../../website/preview.js) fills the value even before inspection.

In clean contexts, both Chromium and WebKit showed the same 320 px measurements. Each engine reproduced overflow in seven of ten language/width combinations per demo profile at 320, 360, 375, 390 and 412 px. Without JavaScript all 20 demo combinations per engine fit. The applications build also fit all 20 combinations per engine including both script modes. This is limited to demonstration pages in the tested profiles. Retest at the five widths with the first, middle and last day focused after constraining and wrapping the label.

## E02, E04, V07, V12 · Team publishing to independent read and sink

One disposable [timeline fixture](../../../tests/release-timeline.test.ts) at 21 December 2026 00:00 UTC contained two services, a second page, a separate editor and a confirmed Turkish subscriber for the first service. The confirmation used the isolated HTTP route and in-memory transport. Two Playwright contexts used the release sign-in helper, real management form submissions with scripts disabled and local follow-up GETs for 303 responses.

1. At 320 px the author chose both services, a next checkpoint 30 minutes later, five localized statements of slow search and an instruction to check the current request before retrying. The notification decision was explicit. Save and submission each returned 303. No private text appeared on the public page and no new message reached the sink. The author's screen had no approve action.
2. At 1360 px the second publisher reviewed every translation, confirmed the scope and approved, then published. Both returned 303. Before projection no notification could fan out. After projection the five home pages, five histories and five report details resolved through the feed all returned 200 and contained the matching locale. One current JSON notice listed two services. The other page did not show the incident.
3. The sink recorded one Turkish incident message following the earlier confirmation, with no English message body. Reprojection queued zero extra recipients. A first harness check incorrectly looked for prose in the feed itself. Following [the replacement path and report link](../../reference/public-updates.md) produced the expected results on a fresh run. This exercise stopped at the investigating state. Correction, resolution, reopening and withdrawal use separate regression fixtures.

## C07, O06 · Upgrade and rollback

Loaded the previous independent reader from `c8bf8560a600d2271019e80fa337757c3ed24a63` and the candidate side by side against identical synthetic Launch projections. Used the [brand fixture](../../../tests/release-brand.test.ts), reviewed each supported selection and repeated acceptance twice. Reused both reader instances across replacements. For each pair below the results held on home, history and current JSON, 21 comparisons in total.

| Input | Prior | Candidate |
| --- | --- | --- |
| Unbranded or Layers with omitted key | 200 | 200 |
| comic, desktop or xray | 503 | 200 |
| Unsupported value or withdrawn file | 503 | 503 |

This confirms the [existing compatibility warning](../appearance-themes.md#activation-and-reversal). Qualify and update every reader before a writer can emit a non-default design. Before reader rollback reproject compatible defaults and verify every affected host and endpoint. No currently installed reader was inspected or changed.

## E06 · Daylight saving review

The same release form fixture exercised maintenance through a Turkish 320 px browser and an English 1360 px browser, both without scripting. Start with two services, all five translations and page-only delivery in America/New_York. On 14 March 2027 the nonexistent 02:30 start with −05:00 produced 422. On 7 November the repeated 01:30 with invalid −06:00 also produced 422. Both rejections retained the zone and Turkish text and kept the version at zero. A valid first 01:30 at −04:00 ending at 02:30 −05:00 saved a 120-minute window. The second 01:30 at −05:00 gave 60 minutes with the same end. Both accepted saves redirected to the review. Neither form flow added a delivery. [Clock and restart regressions](../../../tests/release-maintenance.test.ts) separately exercise execution.

## W07–09 and I08 · Supplement

In each of five generated builds and each language, a native Chromium click downloaded the brand kit from a local static HTTP listener. All ten ZIPs equaled the generated bytes. An initial intercepted download was canceled and the first listener attempt blocked loopback. The final isolated run allowed only the loopback listener for local downloads. The Team invitation form in EN and TR preserved the chosen plan. Short text failed browser validation and corrected submissions each returned 201 from the intercepted site handler. The disposable inbox held exactly two items.

For both languages, 228 held-profile GET and POST handler calls covered the two portals and site contact. Public access explanations returned 200. Protected and submission paths returned 503 with a 3,600-second retry hint. No tested response contained a form or issued a cookie. Pilot management and admin sessions each returned 200 one millisecond before 30 minutes and 401 exactly at expiry.
