# Compare the registry candidates

**A1.1 · 2026-12-21 · Synthetic only.** Follow [ADR-13](../decisions/13-production-runtime.md) and the [comparison method](../architecture/operations.md#comparison-method). Use Node 22.23.1, a local Docker engine and a clean checkout. The comparison looks for an executable Docker CLI at `/usr/local/bin/docker`, `/opt/homebrew/bin/docker` or `/Applications/Docker.app/Contents/Resources/bin/docker` on macOS. On Linux it checks `/usr/bin/docker`, `/usr/local/bin/docker` and `/snap/bin/docker`. Docker may download the official PostgreSQL image. The command accepts no database address. It creates disposable databases, binds to loopback and removes the container on normal exit or a handled failure.

```sh
npm ci --ignore-scripts
npm run compare:local
```

Both paths use the same two verified fixture scopes and a fixed clock. The [D1 batch API](https://developers.cloudflare.com/d1/worker-api/d1-database/) runs in Miniflare. The portable path uses PostgreSQL 18.6 with [one client per transaction](https://node-postgres.com/features/transactions), scoped roles and [row policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html). The dedicated history database is a logical boundary within the test process or cluster. Production needs independent recovery custody.

1. Assert placement failure, transaction rollback and expired approval leave no term. Race eight attempts. Recover an original receipt after a lost response, reject an overlapping lineage and hold restores missing the original term both before and after independent confirmation. Race job leases and reject stale completions. Hold a restored job until its fence and delivery state match independent acceptance. Verify that a completed job cannot be leased again.
2. Stage revision 1 privately. Measure a first write to the second scope after activation. Collect 50 sequential writes and 160 writes in batches of eight, including repeated revisions. Write and read the second page in every batch, including batches with fresh editions. Report its latency distribution separately. Restore 161 editions into a separate database after an intentionally failed import. Check its neighbor.
3. Check PostgreSQL connection reuse, rollback, absent scope, denied writes and cross-database permissions. Compare a generated historical query and a conditional update against direct SQL expectations. The D1 adapter uses separate environment bindings and explicit tenant filters.

Inspect attempted counts, timings in milliseconds and the clean revision flag. Assertions abort the report on error. The cost model excludes mail and archival volume in this run. It uses the [original sizing assumptions](../research/cost.md). The timings include different client and local transport costs. They exclude public HTTPS, CDN, real approval workflows, backup storage, provider outages, duty costs and multi-region behavior. The restore exercise copies selected logical records and cannot establish point-in-time recovery.

The local journey now includes the applicant subject in the approval proof. Unfinished synthetic reviews created before this change need a fresh review. Hold previously staged work for reconciliation if placement has begun. Existing ready records must have exactly one matching owner.

For a hosted comparison obtain separate candidate environments, approved costs and credentials through the provider owners. Repeat with the actual identity, backup, storage and delivery paths and the full load profile. Record each missing result. Maintain the existing writer until both options have a dated disposition. Disabling the CI comparison removes no customer data. A failed custody check requires scoped recovery and reconciliation before allowing grants.
