# UptimeFinch website

The default build is a stand-alone bilingual product preview. The default site has no link to a tenant, operator identity, subscription system, status API or payment flow. The four demo states are a fictional sequence on 12 June 2026 UTC. The email preview is local. The preview contact form is disabled.

For the [local journey candidate](../docs/runbooks/journey.md), `npm run journey` builds a separate `artifacts/journey-site` and starts loopback services. Open `tr.html` or `index.html` there. The plan links and calculator use a fixed local management destination, with plan and locale only. Do not deploy this directory.

The private portals use the same logo, symbol, illustration and font sources as the website. The [interface review](../docs/reviews/portal-experience.md) records the responsive rules and checks. After changing shared artwork, rebuild and verify both the website and the portal package. The website test command also builds the local variant to verify signup handoff.

## Packaged website

Use `node website/build.mjs --release` for the six public destinations in `artifacts/release-site`. The home page uses the flying finch on narrow screens and the larger alpine print on wide screens. Pricing, FAQ and contact each have their own integrated landscape. The two management illustrations are served by the portal. Review desktop, tablet and mobile crops with the navigation visible.

The three demo stages illustrate maintenance, an incident and its resolution on 12 June 2026 UTC. The fictional notice calendar spans 14 May through 12 June 2026 UTC (30 days). It includes four earlier marked days for context. The final day changes from maintenance to incident and retains the incident after resolution. Unmarked days mean no report. The calendar makes no availability claim. Keep invite links, pricing per platform domain and published features aligned with the manual reader.

The packaged pricing page includes the plan finder and comparison. It counts pages, people and the busiest page’s service count. One page maps to one approved address. Switching language carries only those numeric choices in the URL fragment. Requesting an invite selects a plan on the contact form. Invited users can go directly to sign-in with the same plan. The wider calculator and quotas in the preview are proposed targets. See the [feature assessment](../docs/reviews/product-capabilities-tr.md).

Run `npm run check:release` with `UPTIMEFINCH_BROWSER` set to a Chromium executable. The browser checks all 18 generated HTML files (six destinations and three plan-specific contact forms per language) at 320 and 1280 pixels with 100% and 200% text. It uses local request handlers for the portal journey. The packaged server and Caddy have separate [release checks](../infra/release/verify.sh). Adding `UF_UI_CAPTURE=1` writes synthetic desktop and mobile screenshots to `artifacts/ux-check`. Keep this directory out of the deployment.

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
- `assets/brand` includes outlined SVG masters, transparent PNGs and two 1200 × 630 share cards.
- `assets/fonts` carries the English and Turkish web subsets from Fontsource Variable 5.3.1. Newsreader uses optical size 60 and weight 410. The wordmark uses custom spacing and outlines from DM Sans at 740. Both font licenses ship with the kit.

## Preview journeys

| English | Turkish | Purpose |
| --- | --- | --- |
| index.html | tr.html | Public page demo and publishing walkthrough |
| why.html | neden.html | Customer questions and incident examples for SaaS, API and education |
| pricing.html | fiyatlar.html | Proposed monthly offers, capacity check and comparison |
| setup-{plan}.html | kurulum-{plan}.html | Read-only walkthrough for launch, team or scale, preserving plan and locale without scripts |
| faq.html | sss.html | Searchable answers by topic |
| contact.html | iletisim.html | Topic-based, text-only inquiry |
| brand.html | marka.html | Downloadable artwork and visual guidance |

Update the commercial proposal and `offers.mjs` together when changing prices or limits. The calculator checks the smallest matching set of limits. It excludes taxes, support agreements and custom work. Team is the guided pilot proposal. Published drafts are for discussion only.

The home action, cards and plan finder lead to plan-specific setup previews. Above Scale the finder routes to a custom quote. All three plans use the single 15-day duration in `offers.mjs`. The contact page illustrates the form with disabled controls. This build collects no account details. Switch the plan actions to the [management signup route](../docs/product/customer-journey.md#site-and-signup) only with a qualified destination. The preview is the rollback destination.

The contact page accepts only known plan identifiers from the query string. Build with `node website/build.mjs --release` for the hosted site in `artifacts/release-site`. Route POST /contact and /ui resources to the release service on the same origin. This is the only variant with an active contact form and hosted sign-in. Pilot cards request an invitation. Registration requires an operator-verified address and platform. Manual release content is defined in `release.mjs`. Keep the strict-origin policy for native form submissions.

## Visual direction

The orange breast and two dark wing shapes link the small mark to the illustrated chaffinch. Pine carries the primary action. Use restrained italics for the second part of a headline. In service reports, prioritize specific actions and timestamps over the editorial voice of the marketing page.

The landscape illustrations were created with the built-in ImageGen tool. The [art briefs](art-direction.md) describe the original scenes and their five companions. All images and fonts are served locally.

## Preview boundary

Serve only the contents of `dist/` as static files. This preview is marked `noindex`. For a future public release, confirm availability and contact copy, set absolute social image URLs on the selected origin and update indexing. Keep private test portals and the public marketing domain separate.
