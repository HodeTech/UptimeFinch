import catalog from './catalog.json' with { type: 'json' };
export const PLANS = catalog.plans;
export type Plan = keyof typeof PLANS;
export const catalogRevision = catalog.revision;
export const policy = catalog.policy;
for (const key of Object.keys(PLANS) as Plan[]) {
  const { name, ...amounts } = PLANS[key];
  if (
    !name ||
    !policy[key] ||
    Object.values(amounts).some((v) => !Number.isSafeInteger(v) || v < 1) ||
    catalog.currency !== 'USD' ||
    catalog.precision !== 2 ||
    catalog.trialDays !== 15
  )
    throw new Error('Invalid offer');
  Object.freeze(PLANS[key]);
  Object.freeze(policy[key]);
}
Object.freeze(PLANS);
Object.freeze(policy);
export function estimate(plan: Plan, percent = 0, negotiated?: number) {
  const base = negotiated ?? PLANS[plan].monthlyCents;
  if (
    !Number.isSafeInteger(base) ||
    base < 1 ||
    base > 1_000_000_000 ||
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
