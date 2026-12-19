# Glossary

**For new contributors.** Which terms have a specific meaning here? Use the [map](README.md) to find the governing rules.

| Term | Meaning |
| --- | --- |
| Organization, product, environment | Administrative owner, service brand and isolated deployment context such as staging or production |
| Page, component, group | Public audience and host bindings, one user-visible capability, and an arrangement of capabilities |
| Tenant | Isolation boundary. In this design a product environment is the operational boundary inside an organization. A school's application tenant is separate. |
| Monitor, probe, vote | Registered signal source, scheduled check at one location and its eligible outcome |
| Series, bucket, watermark | Stable measurement scope, one time interval and the end of the last fully processed interval |
| Observation, indicator, projection | Received evidence, computed measure and screened public representation |
| Gateway, route, family | Shared Managed entry, a private end-to-end execution path and an approved public grouping |
| BYOK | Bring your own key. A direct client connection that remains independent of Managed access |
| Incident, report, update | Internal investigation, public narrative and one immutable editorial revision |
| Outbox, lease, fence | Durable intent awaiting processing, time-limited claim and increasing version rejecting a previous worker |
| Idempotency | Repeating the same valid intent preserves its original effect |
| ADR, PRD | Architecture decision record and product requirements document |
| SLI, SLO, SLA | Service level indicator, objective and agreement. A measurement differs from a target and a contractual commitment. |
| DNS, TLS, CDN | Domain Name System, Transport Layer Security and content delivery network |
| API, UTC, TTL | Application programming interface, Coordinated Universal Time and time to live |
| SES, SNS, S3 | Amazon Simple Email Service, Simple Notification Service and Simple Storage Service |
| EN/TR | English and Turkish |
