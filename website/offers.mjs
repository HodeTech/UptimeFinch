import { catalogSnapshot as catalog } from '../src/domain/catalog.mjs';
export { catalog };

export const languages = catalog.languages;
export const trialDays = catalog.trialDays;
export const plans = Object.entries(catalog.plans).map(([id, p]) => ({
  id, name: p.name, price: p.monthlyCents / 100,
  ...(catalog.policy[id].quoteOnly ? { startingAt: true } : {}),
  pages: p.pages, hosts: p.hostnames, components: p.components, seats: p.staff,
  subscribers: p.subscribers, emails: p.email, targets: p.checks, series: p.series,
  archive: catalog.policy[id].archive,
}));
