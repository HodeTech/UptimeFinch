# StatusTide by HodeTech

StatusTide is a planned shared service for checking product health and communicating incidents. Its first page is intended for `status.relavium.ai`. A developer should be able to see that one model family is failing while the gateway and other families work. LearnStack tests the same idea with a disrupted classroom and working learning resources.

**Planning only · 2026-12-19.** This repository contains documentation. No application, monitored target, domain binding, subscription service, live operator channel or reliability result is established here.

## Start here

- Working on Relavium? Read the [Portal handoff v0.2](docs/integrations/relavium.md) and [interface draft](docs/reference/contracts.md). Both teams can use fixtures independently.
- Making the decision? Read the [owner brief](docs/reviews/owner.md), [comparisons](docs/research/selection.md) and [monthly arithmetic](docs/research/cost.md).
- Preparing to build? Follow the [product requirements](docs/product/requirements.md), [architecture](docs/architecture/overview.md) and [roadmap](docs/roadmap/README.md).
- Reviewing failure response? Start with [continuity](docs/runbooks/continuity.md) and [paper walkthroughs](docs/reviews/review.md).

HodeTech owns StatusTide. The recommended design keeps the page and publisher outside the product deployment. A failed status service cannot stop product traffic. Relavium's 99.9% monthly gateway objective is internal. No customer uptime promise or commercial launch is authorized.

[Documentation map and evidence legend](docs/README.md) · [Contributing](CONTRIBUTING.md) · [Safe reporting](SECURITY.md) · [Agent guidance](AGENTS.md)
