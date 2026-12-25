// @ts-check
import { catalogSnapshot } from './catalog.mjs';

/** @typedef {keyof typeof catalogSnapshot.plans} Plan */
// A reviewed build can pause new applications without revising existing agreements.
// The shared maintenance profile always blocks access before this policy is reached.
/** @type {readonly Plan[]} */
const reviewedHolds = Object.freeze([]);

/** @param {readonly Plan[]} [additionalHolds] */
export function applicationPlans(additionalHolds = []) {
  /** @type {Plan[]} */
  const ids = ['launch', 'team', 'scale'];
  for (const holds of [reviewedHolds, additionalHolds]) {
    if (!Array.isArray(holds) || holds.length > ids.length || holds.some((id) => !ids.includes(id)))
      throw new Error('Unknown application hold');
  }
  return ids.filter((id) => !reviewedHolds.includes(id) && !additionalHolds.includes(id));
}
