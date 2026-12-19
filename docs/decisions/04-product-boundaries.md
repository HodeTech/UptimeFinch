# ADR-04 · Separate products from application tenants

**Proposed · 2026-12-19 · Product and privacy owners.** Does each school need a status tenant? Give each HodeTech product independent environments and page audiences. Keep schools inside the education product.

**Context.** A single global status tree would expose private relationships. A separate deployment for every school would multiply credentials and create identifying low-volume rows.

**Choice.** Use [scoped stores](../architecture/data.md), page-specific public keys and consent, and independent product translations. Model shared impact through reviewed inputs. Put service semantics and cohort gates in adapters. Authorize each audience separately.

**Alternatives and consequences.** A pooled database simplifies operations but widens mistakes. A separate stack per product increases cost and change drift. A shared runtime still creates correlated failure risk. Narrow bindings and a synthetic second product are mandatory pilot evidence.

**Validate.** Require ST-05-02 and [classroom](../integrations/learnstack.md) ST-06-03 isolation tests. Revisit for external organizations, customer-managed pages, a private audience or incompatible residency obligations.
