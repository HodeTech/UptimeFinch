# Customer and staff guides · 2026-12-28 UTC

## Scope

The [Turkish customer guide](../guides/customer-tr.md) covers the workflows in the PR 9 merge (`9b3ad52`). The [staff reference](../guides/admin-tr.md) includes the new Admin guide in this change. Both use the existing release profiles, role checks, catalog, timing rules and measurement contract. This work supports [customer and staff acceptance](../roadmap/current.md#acceptance-register). It does not change the status of [hosted qualification](../roadmap/phase06-continuity-and-production-acceptance.md#f06-06--hosted-qualification).

## Review and maintenance

| Independent review | Scope compared with implementation | Corrections incorporated |
| --- | --- | --- |
| First pass, three reviewers | Customer setup and workspace, product integration, staff operations | Multi-product ownership, connection cutover, feed catch-up, subscriber consent, reviewer sessions, support and billing rights, private access withdrawal |
| Second pass, three new reviewers | Full customer flow, bilingual staff instructions, handoffs and guide integration | Maintenance window changes, first-order and sponsor codes, interrupted placement, statement access, verification deadlines, offline tests and publication commands |

For a menu or policy change, check the named controls, the action handler and the applicable profile together. Update both languages in the [staff topics](../../src/release/admin-guide-content.json), run `npm run docs:admin` from the repository root and review the generated diff. Check the corresponding customer steps and examples. [Staff guide tests](../../tests/release-admin-guide.test.ts) compare menu coverage and generated text and exercise scoped access and search. [Customer guide tests](../../tests/release-customer-guide.test.ts) use the actual import validators and offer catalog. These checks cannot verify every sentence or replace user acceptance.

## Local observations

Historical guide checkpoint · `c8bf856`. Counts below predate the [theme work](appearance-themes.md).

- `npm run check` passed type checking, lint and 964 tests. `npm run test:month` passed the separate synthetic month. The traffic example ran against the local collector bundle with complete, incomplete and prematurely closed minute inputs.
- `npm run check:customer`, `npm run check:ui` and `npm run check:release` passed with synthetic data. The release journey recorded 177 accessibility scans, including the signed-in guide. The shared admin guide returned 503 with a one-hour retry interval. The website suite passed 19 tests.
- Production-package verification and `npm run check:shared` passed in an isolated local copy using disposable containers. The shared profile remained held. No installed settings, schema, sender, real billing, DNS or external identity provider changed.
- No live onboarding, external delivery, hosted customer or staff UAT, deployment or public launch was performed. The design studies awaited selection at this checkpoint. See the [later selection](../reviews/owner.md#local-design-and-uat-scope). They are excluded from the release.

## Rollback

Remove the guide route, menu entry, navigation registration and presentation changes together with their guide-specific checks, or revert the change as a unit. This adds no persistent customer data or migration. The existing management help route is independent.
