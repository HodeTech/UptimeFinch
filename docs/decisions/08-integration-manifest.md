# ADR-08 · Product integration manifest and qualification

**Proposed · 2026-12-20 · Platform and product owners.** Record the desired integration in a versioned file. Qualify the file, measurement behavior and accountable operators before admitting production traffic. The portable reference uses this decision for synthetic fixtures.

## Context

The observation contract defines what producers submit after registration. The onboarding runbook defines what operators approve. The original Relavium and LearnStack fixtures duplicated registration in product code. A new product had no common file to hand to operators and validate before an isolated run.

Commercial and open source references checked on 2026-12-20:

| Reference | Configuration workflow | Implication for UptimeFinch |
| --- | --- | --- |
| Atlassian Statuspage | Create the page and components, link an automation or call the component API, and manage incidents, maintenance and subscriptions at the page. [User guide](https://support.atlassian.com/statuspage/docs/read-the-statuspage-user-guide/) · [API](https://developer.statuspage.io/) | Give each service a stable identity and keep publication separate from signal intake. |
| Better Stack | Configure monitors, attach resources to the page, and use the API or Terraform to manage provider resources. The provider is authenticated separately. [Monitoring guide](https://betterstack.com/docs/uptime/monitoring-start/) · [Terraform provider](https://betterstack.com/docs/terraform/) | A reviewed configuration can be repeatable. Credentials and activation belong to the operator environment. |
| Upptime | Define monitored endpoints and site settings in repository YAML. GitHub Actions runs checks and GitHub Pages publishes the result. [Getting started](https://upptime.js.org/docs/get-started/) | Keep the integration definition in version control so that scope and endpoint changes can be reviewed. |
| Gatus | Configure endpoints with targets, conditions and alert providers. The open source engine accepts configuration in YAML. [Engine and configuration](https://github.com/TwiN/gatus#configuration) · [Endpoint model](https://gatus.io/docs/endpoints) | Record the intended evidence source explicitly and qualify the actual success condition before connecting a live probe. |

With a hosted provider, the product team would still identify the services, approve check targets, create monitoring and publication scopes, prove control of the public hostname and stage test notifications. A provider-specific adapter would translate our approved component map and signal semantics. Provider decisions on reporting intervals, partial outages, subscriber withdrawal and missing data require explicit compatibility evidence.

## Decision

Use one [onboarding manifest](../reference/onboarding-manifest.md) for each initial page and environment. Use strict JSON with the existing duplicate-key parser. A versioned document carries the proposed owner references, component labels, evidence sources and desired hosts. The local command validates this proposal and can register it in a disposable synthetic runtime using the existing registry and intake services.

The manifest version tracks intake configuration. The observation and public read contracts remain v1, and M1 still determines measured state. Changes to the desired map require a new reviewed revision. Existing retirement, host generation and withdrawal procedures govern live changes. Operators issue grants and approve domain control, publication and delivery through their established authorities. An offline check yields no evidence of production ownership or eligibility.

## Alternatives and consequences

Manual console setup can use existing controls, but the desired inventory has to be extracted separately to review drift. A provider-specific Terraform module would be useful after selecting production adapters and would couple the onboarding artifact to one runtime. YAML can express the same model. JSON uses the parser already available here and keeps its semantics consistent with the other v1 fixtures.

Relavium and LearnStack now load their local page and signal registration from the same format. Each product still owns its source-side aggregation. The change has no storage migration. To reverse the local change, revert the manifest, fixture-loader and command changes together. For a staged or production mismatch, pause the proposed exporter and use the approved previous binding and map under the [release procedure](../runbooks/release.md).
