import { catalogSnapshot as catalog, maxQuoteCents } from './catalog.mjs';

export { catalogSnapshot, maxQuoteCents, validateCatalog } from './catalog.mjs';
export const PLANS = catalog.plans;
export type Plan = keyof typeof PLANS;
export const catalogRevision = catalog.revision;
export const policy = catalog.policy;
export const trialDays = catalog.trialDays;

export function estimate(plan: Plan, percent = 0, negotiated?: number) {
  const base = negotiated ?? PLANS[plan].monthlyCents;
  if (
    !Number.isSafeInteger(base) ||
    base < PLANS[plan].monthlyCents ||
    base > maxQuoteCents ||
    negotiated === null ||
    (negotiated !== undefined && !policy[plan].quoteOnly) ||
    !Number.isInteger(percent) ||
    percent < 0 ||
    percent > 100
  )
    throw new RangeError('Invalid estimate');
  const total = Math.floor((base * (100 - percent) + 50) / 100);
  return {
    revision: catalogRevision,
    plan,
    quantity: 1,
    currency: catalog.currency,
    precision: catalog.precision,
    base,
    percent,
    discount: base - total,
    total,
    credit: 0,
    tax: null,
    quoteOnly: policy[plan].quoteOnly && negotiated === undefined,
    limits: PLANS[plan],
    policy: policy[plan],
    languages: catalog.languages,
  };
}
