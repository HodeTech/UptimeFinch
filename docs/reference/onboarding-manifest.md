# Integration manifest · v1.0

**For product teams and UptimeFinch operators.** Submit a versioned JSON document for the initial page in each isolated environment. Start from the working [Relavium](../../fixtures/onboarding/relavium.json) or [LearnStack](../../fixtures/onboarding/learnstack.json) example. Use a restricted repository when the desired inventory contains private target names. Store credentials, raw telemetry and real subscriber records in their authorized systems.

## Fields

| Field | Meaning |
| --- | --- |
| `version` | Onboarding format version. Use the string `1.0`. |
| `scope` | `orgId`, `productId`, `envId` and `stage` of `local`, `staging` or `production`. The registry assigns the runtime page ID and host generation. A product ID belongs to one organization and an environment ID identifies one store. |
| `page` | Public `key`, `productName`, `environmentName`, localized `titles.en` and `titles.tr`, desired `hostname` and `fallbackUrl`. Confirm DNS and independent fallback control in the onboarding record. |
| `owners` | Opaque references for `product`, `responder`, `publisher`, `backupPublisher`, `domain` and `privacy`. Link them to a staffed roster in restricted evidence. Publisher and alternate use distinct references. |
| `map` and `release` | Candidate map and producer release identifiers used in the [v1 envelope](contracts.md#private-observation-submission). Pin the actual repository revisions separately in the onboarding record. |
| `components` | One to 50 ordered entries. Supply a stable `key`, `labels.en` and `labels.tr`, a single `source` and `dependsOn` with component keys from the same manifest. Use an empty array for no dependencies. |

All fields are required. Identifiers follow the existing v1 lowercase ID rules and the environment ID is limited to 51 characters. Titles and labels contain plain text and are limited to 240 characters. Unknown fields, duplicate JSON keys, reused series, duplicate dependencies and dependency cycles fail validation. Manual services are outside the automated dependency graph. Cast two regional probe votes through separate identities. A producer can cover more than one series within the same runner region or exporter role.

| `source.kind` | Required fields in addition to `kind` | Typical use |
| --- | --- | --- |
| `manual` | None | Billing or another service with an approved editorial path. |
| `probe` | `series`, `targetRevision`, fixed `url`, `producers.a` and `producers.b` | Readiness or an approved public marker. Keep success criteria and target ownership in the qualification evidence. |
| `traffic` | `series`, `targetRevision`, `producer` and `region` of `all`, `a` or `b` | Qualified aggregate outcomes submitted by the product. Each component has one series. Define separately scoped components for distinct regional outcomes. |

Local manifests use synthetic `.localhost` hosts and a separate `-bulletin.localhost` host. Staging and production targets and fallback URLs use HTTPS on the default port. URLs have no credentials, query or fragment. Product probes cannot target any status page or bulletin in the submitted set. Static URL checks cover shape. The operator still verifies target ownership, DNS, TLS, safe egress, network independence and bounded response behavior. The [permissions reference](access.md#prevent-cross-product-disclosure) governs connected probes.

## Check and rehearse

```sh
npm run onboarding:check -- fixtures/onboarding/relavium.json fixtures/onboarding/learnstack.json
npm run onboarding:check -- --rehearse fixtures/onboarding/relavium.json fixtures/onboarding/learnstack.json
```

The first command validates declared scope, schema and cross-file conflicts among the submitted manifests. The rehearsal accepts local manifests and creates disposable registry, bindings, history and bulletin stores. It registers configured components and writers, submits synthetic events and identical retries, and checks the rendered state for each host and rejection of an unknown host. It uses in-process requests and test evidence. It neither contacts declared targets nor reads the credentials or the data directory of an existing installation.

Record the checked file revision and scope, command result, staging evidence, approval and rollback boundary in an [onboarding record](../templates/onboarding.md). For real activation and subsequent changes use the [onboarding and retirement runbook](../integrations/onboarding.md).

The [local commercial rehearsal](../runbooks/local-commercial.md#create-and-inspect-a-customer-workspace) uses this same parser for a saved draft and independent workforce review. After placement, pass the same request reference and approved manifest to `node --import tsx scripts/commercial-signals.ts rehearse REQUEST MANIFEST.json`. The first scoped receipt appears in the private workspace. The receipt stays separate from the measurement used by public readers. A saved customer draft does not replace the approved manifest or the selected scope.

## Existing page source draft

**22 December 2026 UTC · [Local release package](../evidence/phase02-monitoring.md).** The owner opens `/sources?id=p` for an admitted page. The guided selector and pasted JSON use the same [draft parser](../../src/release/monitoring/sources-policy.ts) and [source definition](../../src/integrations/onboarding.ts). This operation changes one existing service. Full tenant import remains under F04-02.

Use the page ID, binding, immutable service key and last draft version displayed in the authorized workspace. Supply exactly ten fields in UTF-8 JSON of at most 65,536 bytes. The following synthetic example assumes a matching policy, a new draft and an aligned effective minute less than ten minutes ahead.

```json
{
  "version": "1.0",
  "pageId": "p",
  "binding": 1,
  "serviceId": "s00000000000000000000000000000001",
  "expectedVersion": 0,
  "effectiveFrom": "2026-12-22T12:00:00Z",
  "map": "map-seven",
  "release": "build-nine",
  "source": {
    "kind": "probe",
    "series": "entry",
    "targetRevision": "target-one",
    "url": "https://api.example.com/ready",
    "producers": {"a": "runner-a", "b": "runner-b"}
  },
  "dependsOn": []
}
```

Use distinct producer IDs for the two regions. List dependencies by existing service key. A manual source uses `{"kind":"manual"}` with no dependencies. The preview checks the registered target, ownership, quota and graph without dispatch, measurement, alerting or public changes. Submission schedules a diagnostic. The isolated rehearsal uses recorded results. The [external collector](../runbooks/service-monitoring.md) requires both assigned probe regions or a fresh complete export. Only an existing service with explicit operator `allowHttp` may select a credential-free HTTP target on port 80. The onboarding manifest retains its HTTPS rule. Its proof expires after ten minutes. An independent scoped reviewer uses the Admin Portal for approval. Approval of a near-term switch invalidates the old projection. Activation rechecks the exact target, proof, map, authority, capacity and aligned minute. A failed check holds the change. Never put a token or real request in a draft.

Expand Limits and service identifiers below the current service list to see the service key and draft version. A sample template uses synthetic producer identifiers and endpoint. Match it to the approved target before preview. The owner and domain-scoped reviewer can inspect the requested endpoint and the current verified product-domain endpoint. Unselected policies stay out of the example and connection form. Protect the page, admitted hosts and the optional independent `monitoring.bulletinHosts` list from probe selection. Each authenticated actor gets 120 attempts per rolling minute on each of `/sources` and `/cases`. After session and CSRF checks, attempts that reach the limiter count even if validation fails or a conflict prevents the change. Source approval requires a session less than five minutes old. Refresh proof after expiry. See the [review and recovery results](../evidence/pr-4-remediation.md).

## Private monitoring preferences

The guided application may include one private request per manually managed component. A probe request contains the public product-domain HTTP or HTTPS URL and expected marker. Traffic requests contain a unique series identifier and region `all`, `a` or `b`. The [operator procedure](../runbooks/service-monitoring.md#owner-workflow) defines the verification gates. These preferences live outside v1. Downloading the manifest omits them. Importing a replacement resets the service selection, including any guided preferences. A measured v1 import still needs its full producer, graph and evidence checks.

A valid request for `https://api.example.com/ready` on product domain `example.com` and marker `ready` expects HTTP 200 with only `{"ready":true}`. It creates no probe. A request for the status host or an address with a query is rejected. The authenticated owner can correct it before resubmission. A plain HTTP target requires explicit operator permission and cannot report TLS expiry.

## Customer import contract

**Guided application · 25 December 2026 UTC.** The [application editor](../../src/release/admissions/editor.ts) collects one public title, one primary visitor language and a unique service name in that language. Select any subset of `en`, `tr`, `de`, `fr` and `es` including the primary language. A blank translation reuses the main name at review. For a new guided service the wizard fills both required v1 labels, using the primary name for an unselected English or Turkish column. An imported file starts with its two v1 languages. The applicant can edit the preview before saving.

The [private candidate](../../src/release/admissions/proposal.ts) can carry an `audience` object outside v1. Its `languages` list selects the visitor languages. Its `names` object has one ordered label column for each selected language beyond English and Turkish. Every column follows manifest component order and has exactly one name per component. The signed candidate covers all selections. The [opening workflow](../../src/release/operations/opening.ts) receives only enabled labels mapped by component key. As of 29 December 2026 UTC (`cef4cd4`), for [new customer application previews](../../src/release/admissions/routes.ts), the default bilingual audience is explicit with `languages` set to `["en","tr"]` and an empty `names` object. Equivalent v1 imports and guided entries therefore share the same reviewed bytes. Existing candidates without `audience` keep the original English and Turkish settings and digest. Saving or submitting an earlier valid review does not rewrite it. The v1 parser still rejects extra fields.

For example, a Turkish-only manual service named *Arama* has both v1 labels set to *Arama* and opens only in Turkish. If English is also selected and another service already uses *Arama* in English, leaving the first English translation blank creates a duplicate. The editor identifies the conflicting field and keeps the saved revision unchanged. See [verification and rollback](../reviews/portal-experience.md#service-applications-and-languages--25-december-2026).

For a Phase 04 application, `page.productName` and `page.titles` describe the reviewed import. The separate public title is shared across languages. Opening maps each component key to a persistent service key. Publication and report forms display approved service labels in the requested language, falling back to the primary language. Change visitor-facing names under **Languages and service names**. Replacing a shared identifier can retire an audience. Use single-line NFC text without padding, repeated whitespace, replacement characters or isolated surrogates. Preview sorts dependency keys within each service and preserves service order. Existing witnessed candidates retain their original order.

**Locally verified · 22 December 2026 UTC.** The [wizard](../product/customer-journey.md#setup-wizard) and [application preview](../../src/release/admissions/proposal.ts) share the [v1 parser](../../src/integrations/manifest.ts), [duplicate-key check](../../src/lib/strict-json.ts) and graph validation with the CLI. Use the assigned staging template on `/applications`. The [multipart reader](../../src/release/admissions/upload.ts) accepts one 65,536-byte manifest inside a 786,432-byte application request. The serialized candidate is limited to 327,680 UTF-8 bytes. This allows the editable basis and five languages of 50 service labels to round-trip. The larger form limit does not increase the file or CLI limit. A successful preview grants no rights. Labels and stable component keys survive opening. Keep manual numeric version 1 settings separate. The [qualification](../evidence/phase04-operations.md) does not approve hosted proof or issuer integration.

| Gate | Rule and failure handling |
| --- | --- |
| Upload | Accept one bounded UTF-8 JSON document up to 65,536 bytes, matching v1. Limit the outer request and enforce the file cap while streaming, including requests with no declared length. Reject malformed encoding, archives, extra parts, empty input and excessive depth before materialization. Maximum nesting is 16. Ignore client paths, reject unsupported file types and never trust MIME or extension alone. No public file storage or fetch-by-URL. |
| Parse | Validate raw input before parsing into a map. Reject duplicate decoded names at any level, malformed syntax, trailing content, unsupported versions, unknown properties, absent fields and incorrect types. Enforce label and identifier constraints. Bound errors and never record the raw rejected content. |
| Semantics | Check distinct owner references where required, component cardinality, uniqueness, dependency closure and cycles, manual isolation, series and producer scopes, distinct regions, normalized hostname, independent fallback and fixed HTTPS endpoint policy. Reject credentials, arbitrary fields, subscriber records, private metadata and non-approved disclosure. Route free text to human review. |
| Context | Check authenticated application owner and reserved identifiers against server-issued template values. Accept only the intended staging scope on the customer application route. Reject local fixtures and production grants there. Enforce current plan, existing and reserved capacity, conflicts with other submitted or active hosts and all service or bulletin hosts. Never grant membership or target ownership from the file. Resolve [pending duty references](../product/customer-journey.md#setup-wizard) to staffed roles before any production apply. |
| Preview and commit | Normalize using the shared implementation. Return component counts, warnings, blocking field paths, old/new choices and a digest of the candidate and related application settings. Render text safely. Preview is side-effect free. Recheck revision, authorization, plan, ownership and current conflicts on submit, decision and apply. Require a fresh confirmation for any change. |

Acceptance includes the same normalized result for guided and imported configurations, 65,536 and 65,537 bytes, nested duplicate keys including escaped equivalents, unrelated scopes, duplicate hosts, unknown sources, cycles, excessive capacity and two competing edits. Preserve the previous draft and make zero outbound requests for every rejected upload. Keep validation separate from [authorized checks](../product/portal-workspaces.md#review-and-automatic-checks). [OWASP file upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
