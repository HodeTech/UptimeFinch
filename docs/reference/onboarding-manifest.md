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
