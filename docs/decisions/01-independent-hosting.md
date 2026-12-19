# ADR-01 · Serve snapshots outside the product site

**Proposed · 2026-12-19 · Platform owner.** How can people read and publish through site loss? Use the [separate read and write paths](../architecture/overview.md), two fixed external runners and an independently administered provider bulletin.

**Context.** Portal and its identity can disappear together. A second hostname pointing at the same origin would still share that failure. A live database query on every status view would amplify an incident spike.

**Choice.** Workers serve versioned R2 objects from a dedicated account. D1 holds authoritative product records. Cron wakes ordered jobs. Keep the manual AWS origin outside normal identity, database, queue, DNS and deployment paths. Announce it before reliance.

**Alternatives and consequences.** The [portable design](../research/selection.md) offers more database control at higher operating burden. Outsourced probes require raw-result proof. Edge storage reduces operations but shares one control plane and introduces consistency checks. A second provider adds credential custody and bulletin reconciliation.

**Validate.** Require ST-00-02 and ST-04-04 limit and continuity evidence, then ST-05-01 combined loss. Reopen if zone rights, privacy, [cost](../research/cost.md), independent access or measured recovery fail.
