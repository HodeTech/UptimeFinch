// @ts-check
import reviewedHolds from './application-holds.json' with { type: 'json' };

/** @typedef {keyof typeof import('./catalog.mjs').catalogSnapshot.plans} Plan */

/**
 * Only an isolated rehearsal supplies its own set. The website, writer and evidence
 * command use the same reviewed list. The shared maintenance profile denies intake first.
 * @param {readonly Plan[]} [rehearsal]
 */
export function applicationPlans(rehearsal) {
  /** @type {Plan[]} */
  const ids = ['launch', 'team', 'scale'];
  const holds = rehearsal === undefined ? reviewedHolds : rehearsal;
  if (!Array.isArray(holds) || new Set(holds).size !== holds.length || holds.some((id) => !ids.some((allowed) => allowed === id)))
    throw new Error('Invalid application holds');
  return ids.filter((id) => !holds.includes(id));
}
