// @ts-check
import catalog from './catalog.json' with { type: 'json' };

export const maxQuoteCents = 999_999_999;

/** @param {typeof catalog} value */
export function validateCatalog(value) {
  /**
   * @param {object} obj
   * @param {string[]} expected
   */
  const keys = (obj, expected) =>
    Object.keys(obj).length === expected.length && expected.every((k) => Object.hasOwn(obj, k));
  /** @type {(keyof typeof catalog.plans)[]} */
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
  for (const key of names) {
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
for (const plan of Object.values(catalog.plans)) Object.freeze(plan);
for (const rule of Object.values(catalog.policy)) Object.freeze(rule);
Object.freeze(catalog.plans);
Object.freeze(catalog.policy);
Object.freeze(catalog.languages);
export const catalogSnapshot = Object.freeze(catalog);
