import catalog from './catalog.json' with { type: 'json' };
export const PLANS = catalog.plans;
export type Plan = keyof typeof PLANS;
export const catalogRevision = catalog.revision;
export const policy = catalog.policy;
export const maxQuoteCents = 999_999_999;
export const trialDays = catalog.trialDays;
export function validateCatalog(value: typeof catalog) {
  const keys = (obj: object, expected: string[]) =>
    Object.keys(obj).length === expected.length && expected.every((k) => Object.hasOwn(obj, k));
  const names = ['launch', 'team', 'scale'];
  if (
    !keys(value, ['revision', 'currency', 'precision', 'trialDays', 'languages', 'plans', 'policy']) ||
    !keys(value.plans, names) ||
    !keys(value.policy, names) ||
    !/^\d{4}-\d\d-\d\d\.\d+$/u.test(value.revision) ||
    value.currency !== 'USD' ||
    value.precision !== 2 ||
    value.trialDays !== 15 ||
    value.languages.join(',') !== 'en,tr,de,fr,es'
  )
    throw new Error('Invalid catalog');
  for (const key of names as Plan[]) {
    const p = value.plans[key],
      rule = value.policy[key];
    const { name, ...amounts } = p;
    if (
      !keys(p, [
        'name',
        'monthlyCents',
        'pages',
        'hostnames',
        'components',
        'staff',
        'checks',
        'series',
        'subscribers',
        'email',
      ]) ||
      typeof name !== 'string' ||
      name.toLowerCase() !== key ||
      p.monthlyCents % 100 !== 0 ||
      p.monthlyCents > maxQuoteCents ||
      !keys(rule, ['archive', 'responseHours', 'quoteOnly']) ||
      rule.quoteOnly !== (key === 'scale') ||
      ![90, 365].includes(rule.archive) ||
      !Number.isSafeInteger(rule.responseHours) ||
      rule.responseHours < 1 ||
      Object.values(amounts).some((v) => !Number.isSafeInteger(v) || v < 1)
    )
      throw new Error('Invalid offer');
  }
}
validateCatalog(catalog);
for (const key of Object.keys(PLANS) as Plan[]) {
  Object.freeze(PLANS[key]);
  Object.freeze(policy[key]);
}
Object.freeze(PLANS);
Object.freeze(policy);
Object.freeze(catalog.languages);
export const catalogSnapshot = Object.freeze(catalog);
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
