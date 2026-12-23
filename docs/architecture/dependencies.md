# Dependency manifest

**For maintainers and reviewers · 2026-12-19.** Which third-party code does the local reference service use? Keep the runtime surface small, pin exact versions in `package-lock.json`, and review licenses before adding or upgrading a dependency. This is a local synthetic reference manifest, not approval for distribution or a production deployment.

| Package | Version | Role | License | Notes |
| --- | --- | --- | --- | --- |
| [openid-client](https://www.npmjs.com/package/openid-client) | 6.9.1 | OpenID Connect code exchange and validation | MIT | Optional portal integration. No issuer enabled by default |
| [jose](https://www.npmjs.com/package/jose) | 6.3.1 | Sign synthetic issuer fixtures | MIT | Direct development dependency. Also resolved by openid-client |
| [pg](https://www.npmjs.com/package/pg) and @types/pg | 8.23.1 each | Disposable PostgreSQL comparison and declarations | MIT | Development only |
| [Kysely](https://www.npmjs.com/package/kysely) | 0.29.10 | Compile two typed queries for comparison with direct SQL | MIT | Development only |
| tldts and tldts-core | 7.6.4 and 7.6.10 | DNS scope classification | MIT | Included in the writer |
| playwright-core | 1.66.0 | Browser checks | Apache-2.0 | Development only |
| [@cf-wasm/photon](https://www.npmjs.com/package/@cf-wasm/photon/v/0.4.2) and [@cf-wasm/internals](https://www.npmjs.com/package/@cf-wasm/internals/v/0.2.1) | 0.4.2 and 0.2.1 | Raster decoding, resizing and PNG encoding | Apache-2.0 and MIT | [Dedicated logo worker](#logo-worker-review). Both licenses ship in the bundle |
| sharp and platform libvips | 0.35.5 and 1.3.4 | Simulator dependency, asset optimization and independent synthetic logo tests | Apache-2.0 and LGPL-3.0-or-later | Direct development use of sharp. Exclude native libraries from the release |
| [Miniflare](https://www.npmjs.com/package/miniflare) | 5.20261216.0 | Disposable D1 simulator using workerd | MIT | Development only. Requires Node 22.19+ on the 22 line and the matching workerd platform package (Apache-2.0). |
| [qrcode-generator](https://www.npmjs.com/package/qrcode-generator) | 2.0.4 | Local QR matrix for enrollment in the isolated candidate | MIT | No remote request or transitive runtime dependency |
| [hono](https://www.npmjs.com/package/hono) | 5.0.3 | HTTP routing on the Workers-compatible adapter | MIT | No fork; routing only, no mutable authority |
| [@hono/node-server](https://www.npmjs.com/package/@hono/node-server) | 2.1.13 | Node HTTP adapter for local reference serving | MIT | Local reference only |
| [axe-core](https://www.npmjs.com/package/axe-core) | 4.12.1 | Browser accessibility checks on local synthetic pages | MPL-2.0 | Development only. No distribution in the production bundle |
| [v8-to-istanbul](https://www.npmjs.com/package/v8-to-istanbul) | 9.3.0 | Remap V8 ranges for LCOV | ISC | Development only |
| [@bcoe/v8-coverage](https://www.npmjs.com/package/@bcoe/v8-coverage) | 1.0.2 | Merge per-process test ranges | MIT | Development only |
| [typescript](https://www.npmjs.com/package/typescript) | 7.1.2 | Type checking and compiler | Apache-2.0 | Development only; `noEmit`; platform-specific optional packages |
| [esbuild](https://www.npmjs.com/package/esbuild) | 0.28.2 | Bundle the Linux reader and private test services | MIT | Direct development dependency with platform-specific binaries |
| [tsx](https://www.npmjs.com/package/tsx) | 4.23.16 | TypeScript execution for local server/tests | MIT | Development only; pulls `esbuild` 0.28.2 with platform-specific optional binary and install script |
| [@types/node](https://www.npmjs.com/package/@types/node) | 22.20.8 | Node 22 type definitions | MIT | Development only; matches the Node 22 engine line |
| [oxlint](https://www.npmjs.com/package/oxlint) | 1.98.0 | Fast lint checks | MIT | Development only; platform-specific optional binary |

The optional CI analysis step pins [SonarSource's v9.0.0 action](https://github.com/SonarSource/sonarqube-scan-action/commit/df8fcbf68e4d0aa897a60b23717c13dec6bfe079) by commit. The [configuration procedure](../runbooks/journey.md#quality-and-release-evidence) keeps the scanner outside the release artifact.

## Runtime and lockfile policy

- Target Node 22 (`>=22.13.0 <23`) for runtime and 22.19+ for development on this line. The reference uses the built-in `node:sqlite` module, which is marked experimental on Node 22 and requires suppressing only the `ExperimentalWarning` in scripts. If Node 22 is upgraded or `node:sqlite` changes incompatibly, replace it behind the database wrapper with a vetted pinned SQLite driver; never silently change storage behavior.
- `package-lock.json` pins integrity hashes for every package. Install with `npm ci --ignore-scripts` in clean verification. Review new dependencies, install scripts and platform binaries before adding them.
- Purpose-scoped application keys are derived with HKDF labels from one operator-supplied local master secret for this synthetic harness; production must use separate managed keys per purpose, environment and rotation interval. Never commit `.env` or a real secret.
- Browser checks may add pinned Playwright and axe development dependencies in a later step; record version, license, browser cache requirements and removal path here when added.
- No Gatus, OpenStatus, Uptime Kuma or other reference code or assets are imported. Gatus remains a qualification candidate only after separate license and runtime review.

## Logo worker review

**22 December 2026 UTC · Isolated engineering for [F03-01](../roadmap/phase03-branding-and-publishing.md#f03-01--publish-customer-branding).** The pinned npm packages above contain the WebAssembly build of [Photon](https://github.com/silvia-odwyer/photon/tree/e913bc48cf9609f149d3dbabbc94b43d337fc6a4) and its JavaScript helpers. The package reports an upstream sync on 13 December 2026. Neither dependency declares an installation hook or platform-specific binary. Review upstream changes, package integrity, license files and memory consumption before upgrading.

The [package script](../../scripts/package-release.mjs) isolates the codec in a self-contained worker of about 2.1 MiB inside the 16 MiB archive budget. The [jSquash PNG](https://www.npmjs.com/package/@jsquash/png/v/3.1.1) and [WebP](https://www.npmjs.com/package/@jsquash/webp/v/1.5.0) packages are smaller but require separate codecs and resizing. The [ImageMagick WebAssembly](https://www.npmjs.com/package/@imagemagick/magick-wasm/v/0.0.47) distribution includes a much wider set of formats. Photon covers both inputs, resizing and PNG export in one portable worker.

The [writer](../../src/release/branding/codec.ts) permits eight concurrent body reads for up to ten seconds each, with at most two per actor. The management routes limit each actor to 20 uploads per minute and 120 brand actions per 15 minutes. Failed actions count after session and CSRF validation. Only management `POST /brand/upload` allows a 1 MiB file and 32 KiB of additional multipart data. One decoder at a time runs with a five-second deadline, 64 MiB V8 old-space limit and 128 MiB WebAssembly linear memory limit. One other actor can wait for the decoder. These are separate limits within the writer service budget. The packaged worker receives bytes over local IPC with an empty environment and Node read permission for its executable. [Container validation](../../src/release/branding/logo-raster.ts) bounds both sides at 2048 pixels and rejects animation. The [worker](../../src/release/branding/logo-worker.ts) verifies decoded dimensions before re-encoding 64 and 192 pixel PNG variants capped at 160 KiB each.

On a decoder failure, leave the applied theme intact. Disable imports and restore a compatible package if necessary. The reader only needs previously approved PNGs. [Focused tests](../../tests/release-logo.test.ts) exercise malformed files, exact limits and concurrency. The [edge rehearsal](../../infra/release/check-edge.sh) checks the installed worker and route scope. Hosted capacity remains unverified.

## Customer identity adapters

**22 December 2026 UTC · [ADR-18](../decisions/18-customer-operations.md).** The opt-in writer reuses `openid-client` 6.9.1 with separate injected offline transports. Two new direct runtime dependencies are pinned in the [lockfile](../../package-lock.json).

| Package | Version | License | Boundary |
| --- | --- | --- | --- |
| [SimpleWebAuthn server](https://www.npmjs.com/package/@simplewebauthn/server) | 14.2.1 | MIT | Verify WebAuthn registration and challenge responses against the active origin, user verification and stored credential counter. No hosted service. |
| [Node SAML](https://www.npmjs.com/package/@node-saml/node-saml) | 5.2.0 | MIT | Validate signed responses and assertions. The [adapter](../../src/release/restricted/federation.ts) separately checks the exact response destination, subject confirmation, issuer and assertion timing. Management requires its own audience and MFA context. |

Keep signature verification inside the maintained libraries. Review parser API compatibility, bundled licenses and the signed two-tenant fixtures on every change. The qualification profile uses only pinned synthetic issuers. Neither dependency supplies hosted identity, enterprise acceptance or a processor agreement. Re-run the [release package and recovery checks](../evidence/phase04-operations.md#observed-checks) before approving a change.
