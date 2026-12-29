# Service history and customer display preferences · 29 December 2026 UTC

**Local prototype only.** Synthetic Atlas fixtures. The website and panel share a reader layout for Layers, Comic, Desktop 95 and X-ray. The prior editorial report strip and announcement history are absent from this demonstration. Website visitors see the example with both options enabled. In the customer copy the switches below the theme cards control charts and availability for the preview. Browser-local storage retains the choice for the local panel document where available. The second switch is suspended while charts are off. Disabling both leaves current status visible.

## Reproduce the preview

Run `npm run preview:themes` with the [local development prerequisites](../../CONTRIBUTING.md#reference-implementation). Open one of these files under `artifacts/theme-preview/`. There is no server or login.

| Entry | Turkish | English |
| --- | --- | --- |
| Website theme cards | `site/temalar.html` | `site/index.html?tema=1` |
| Customer theme picker | `panel/temalar.html` | `panel/m-brand-en.html?tema=1` |

The [builder](../../scripts/theme-preview/build.ts) uses a private website build and renders the real management theme picker in a standalone page without an account. Choosing a theme updates the radio selection on that page. The two visibility switches use browser storage where available. The website always shows the full example. Re-enabling history restores the previous percentage choice. If percentages were off, enable them separately to return to the full example.

Open a theme and switch between the active and resolved API incident. Compare 90 days with 30 days. In the customer view, turn off percentages and confirm the bars remain. Turn off history and confirm that the current status remains, with no chart or percentage. Compare the underlying minute totals in `availability-checks.json` with the table below.

Run `npm run check:themes` to rebuild and run the [browser checks](../../scripts/theme-preview/check.mjs). The default and the [pull request workflow](../../.github/workflows/production.yml) use a Chromium-family browser for 128 history cases and 12 preference checks. Each additional engine must match both counts. Set `UPTIMEFINCH_BROWSER` to override its executable and `UPTIMEFINCH_WEBKIT` to add a local Playwright WebKit executable. The checks reject network requests from the preview pages. Generated files remain outside version control. The entire example can be removed by deleting only the generated `artifacts/theme-preview/` directory.

## Measurement comparison

The [synthetic clock](../../scripts/theme-preview/health.ts) is 2026-12-29 09:10:01 UTC. M1 accepts receipts through t + 120 seconds inclusive for a minute starting at t. The first tick after the cutoff closes the minute. The last finalized minute ends at 09:09 UTC. The 30-day view begins 30 November and the 90-day view begins 1 October, both at midnight UTC. These are calendar-day windows with a partial final day. Four independent service nodes each have two synthetic regional observations every minute. This is a closed example with no late revisions, so the observed and revised series agree. The sample current day is provisional.

At exactly 09:10:00 the 09:08 minute is still open. The [boundary test](../../tests/theme-preview.test.ts) checks the transition. The known totals rise from 42,308 to 42,309 and from 128,708 to 128,709. For the ongoing incident the 30-day API downtime rises from 32 to 33 minutes. In the resolved example downtime stays at 30 minutes and the third recovery observation becomes available. The table uses the later clock.

Green denotes a measured operational day. Orange identifies planned work. Red marks any measured full outage, including downtime during maintenance. A service can be operational now even when its history includes an earlier outage. Missing observations are never inferred as uptime. The separate current indicator uses M1 confirmation streaks. No real customer reports or requests are involved.

| Service | Scenario | 30 days · down / known minutes | Observed | 90 days · down / known minutes | Observed |
| --- | --- | ---: | ---: | ---: | ---: |
| Web | both | 8 / 42,309 | 99.981% | 27 / 128,709 | 99.979% |
| API | issue | 33 / 42,309 | 99.922% | 69 / 128,709 | 99.946% |
| Mobile | both | 0 / 42,309 | 100.000% | 11 / 128,709 | 99.991% |
| Checkout | both | 12 / 42,309 | 99.972% | 46 / 128,709 | 99.964% |
| API | resolved | 30 / 42,309 | 99.929% | 66 / 128,709 | 99.949% |

All fixtures have 100% sample coverage. Durations use the union of down minutes. The API incident starts at 08:45. In the resolved scenario it ends at 09:06 and all three subsequent recovery checks pass. A planned window does not deduct any minutes by itself. Availability uses known minutes less down minutes, divided by known minutes, rounded once to three decimals. The display requires at least 20 known minutes.

## Verification and disposition

The browser review covered 256 combinations across Chromium and WebKit, two surfaces, two languages, two widths, four themes, two incident states and two periods. The extra 24 preference checks cover hidden rates, current state only, restore, reload and keyboard operation. No script is needed in the sandboxed reader. The browser check waits for each reader document to load. Chromium uses pointer input and WebKit uses native radio keyboard navigation because its automated click helper tries to inject a script into the sandbox. Both runs completed without console errors. The byte comparison against the original prototype applied to `d3b201e` only. The 30 December review in Istanbul changed the clock, focus styling and test assertions. The builder now stages a complete directory, replaces the previous generation and attempts to restore it if the second rename fails. Readers can observe a short gap between renames.

All 62 repository M1 tests passed, including overlapping outages, missing evidence, empty samples, stream interruption, maintenance, the 120-second boundary and late correction. No extra live probes, paid requests, notification decisions, ingestion, public data or operational deployment. Synthetic computation is local and linear in sample minutes.

Product and reliability review are outstanding. This demonstration does not change the production contract, M1 or customer data. The [public numeric approval decision](../decisions/07-public-numeric-approval.md) remains applicable. A real owner display preference may hide a metric but cannot independently authorize numeric publication. Rolling periods need explicit authorization before external use. Existing service history and publication controls remain unchanged.
