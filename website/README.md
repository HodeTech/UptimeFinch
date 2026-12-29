# UptimeFinch website

The default build is a stand-alone bilingual product preview. The default site has no link to a tenant, operator identity, subscription system, status API or payment flow. The four demo states are a fictional sequence on 12 June 2026 UTC. The email preview is local. The preview contact form is disabled.

For the [local journey candidate](../docs/runbooks/journey.md), `npm run journey` builds a separate `artifacts/journey-site` and starts loopback services. Open `tr.html` or `index.html` there. The plan links and calculator use a fixed local management destination, with plan and locale only. Do not deploy this directory.

The private portals use the same logo, symbol, illustration and font sources as the website. The [interface review](../docs/reviews/portal-experience.md) records the responsive rules and checks. After changing shared artwork, rebuild and verify both the website and the portal package. The website test command also builds the local variant to verify signup handoff.

## Packaged website

Use `node website/build.mjs --release` for the six public destinations in `artifacts/release-site`. All profiles use the same two-frame “Is it just me?” introduction, with visible status-page copy. Shared illustrations come from [the character](../src/web/comic.mjs) and [the theme set](../src/web/artwork.mjs). Include these modules when copying the website build inputs in isolation.

The packaged profiles contain no simulated incident sequence, visitor counts or subscriber example. Only the standalone and local journey previews include demonstrations. The [monitoring presentation](monitoring.mjs) is common to all profiles. It describes HTTP/HTTPS, real traffic, automatic detection, service history and visibility rules. Keep it aligned with [service monitoring](../docs/runbooks/service-monitoring.md). A website visit never starts a check.

- The invitation build links to the contact form and existing sign-in. Run `npm run build:applications` for the separate `artifacts/applications-site` build. It links to registration and explains [coupon and bank transfer checkout](../docs/reference/contracts.md#application-checkout-v1). Pair it with the customer operations portal. It never changes the invitation or maintenance build.
- The `--release --shared` build describes the same product with explicit holds. The support page offers guidance without collecting messages. The plan comparison is read-only, applications and live checks remain paused, and portal access remains closed. The Access link explains the hold at the management origin without displaying a form. Caddy serves the contact and FAQ documents from the static package.
- The plan finder uses pages, people, the busiest page’s service count, HTTP/HTTPS targets and traffic series. Manual setups may use zero for both monitoring inputs. Each page uses one address. The finder carries only numeric choices to the other language in the URL fragment. Closed subscriber delivery does not affect recommendations. The longer archive on Team and Scale requires an approved retention policy.
- FAQ links use stable `#q-…` identifiers across languages. With scripts, the linked answer opens and an incompatible filter clears. Without scripts, native summaries remain available. Only pages with interactive controls load the corresponding scripts.

Run `npm run check:release` with a locally installed Chromium browser. Set `UPTIMEFINCH_BROWSER` to override discovery. The browser checks all 18 generated HTML files (six destinations and three plan-specific contact forms per language) at 320 and 1280 pixels with 100% and 200% text. It uses local request handlers for the portal journey. The packaged server and Caddy have separate [release checks](../infra/release/verify.sh). Adding `UF_UI_CAPTURE=1` writes synthetic desktop and mobile screenshots to `artifacts/ux-check`. Keep this directory out of the deployment.

## Run

Use Node 22 and the system `/usr/bin/zip` command. Run from the repository root.

```sh
node website/build.mjs
node --test website/check.mjs
python3 -m http.server 43819 --directory website/dist --bind 127.0.0.1
```

Open `http://127.0.0.1:43819/` or `http://127.0.0.1:43819/tr.html`. The generated HTML files also work directly from disk. The clipboard button depends on browser permissions and offers manual copy on failure.

- `build.mjs` renders the six main destinations and one setup preview per plan in English and Turkish. It produces the downloadable brand kit from the local brand and fonts directories.
- `example.mjs` holds the service history, scenarios and notification examples.
- `identity.mjs` renders the two brand guides. Keep the palette in sync with `site.css` and `assets/brand/guide.txt`.
- `assets/brand` includes outlined SVG masters, transparent PNGs and two 1200 × 630 share cards. To refresh them, run `node website/build.mjs`, then `node --import tsx scripts/website-share.ts` from the repository root with a local Chromium browser. Review both images and rebuild the site and downloadable kit.
- `assets/fonts` carries the English and Turkish web subsets from Fontsource Variable 5.3.1. The kit distributes DM Sans for headings and body copy. The signature retains its own ink and pine colors. The wordmark uses custom spacing and outlines from DM Sans at 740. Both font licenses ship with the kit.

## Preview journeys

| English | Turkish | Purpose |
| --- | --- | --- |
| index.html | tr.html | Monitoring, public page demo and publishing walkthrough |
| why.html | neden.html | Service monitoring methods and sample incident communication |
| pricing.html | fiyatlar.html | Proposed monthly offers, capacity check and comparison |
| setup-{plan}.html | kurulum-{plan}.html | Read-only walkthrough for launch, team or scale, preserving plan and locale without scripts |
| faq.html | sss.html | Searchable answers by topic |
| contact.html | iletisim.html | Topic-based, text-only inquiry |
| brand.html | marka.html | Downloadable artwork and visual guidance |

Use the [product catalog](../src/domain/catalog.json) for prices and limits. `offers.mjs` exposes the catalog to the website. The calculator checks the smallest matching set of limits. It excludes taxes, support agreements and custom work. Team is the guided pilot proposal. Published drafts are for discussion only.

The home action, cards and plan finder lead to plan-specific setup previews. Above Scale the finder routes to a custom quote. All three plans use the single 15-day duration in `offers.mjs`. The contact page illustrates the form with disabled controls. This build collects no account details. Switch the plan actions to the [management signup route](../docs/product/customer-journey.md#site-and-signup) only with a qualified destination. The preview is the rollback destination.

The contact page accepts only known plan identifiers from the query string. Build with `node website/build.mjs --release` for the hosted site in `artifacts/release-site`. Route POST /contact and /ui resources to the release service on the same origin. The invitation profile requires an operator-verified address and platform. Packaged content is defined in `release.mjs` and the shared website modules. Keep the strict-origin policy for native form submissions.

## Visual direction

Keep the original finch logo and brand colors. Use bold DM Sans headings, dark outlines, lavender and peach on the website and in both portals. The four [customer themes](../docs/evidence/appearance-themes.md) are illustrated on the home page. Decoration carries no service state. Check the navigation, reading order and focus rings at narrow and wide sizes and with enlarged text.

The [original landscape briefs](art-direction.md) remain archived. The website package omits the unused WebP landscapes. The downloadable kit retains the historic fonts and logo masters. All current artwork is local.

## Preview boundary

Serve only the contents of `dist/` as static files. This preview is marked `noindex`. For a future public release, confirm availability and contact copy, set absolute social image URLs on the selected origin and update indexing. Keep private test portals and the public marketing domain separate.
