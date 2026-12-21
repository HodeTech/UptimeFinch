// Capacity per platform domain, except for components, which are counted per page.
// Keep these in sync with docs/product/commercialization.md.
export const trialDays = 15;
export const plans = [
  { id: 'launch', name: 'Launch', price: 19,
    pages: 1, hosts: 1, components: 15, seats: 3, subscribers: 250, emails: 1500, targets: 3, series: 5, archive: 90 },
  { id: 'team', name: 'Team', price: 59,
    pages: 3, hosts: 3, components: 35, seats: 10, subscribers: 2000, emails: 10000, targets: 8, series: 15, archive: 365 },
  { id: 'scale', name: 'Scale', price: 199, startingAt: true,
    pages: 10, hosts: 10, components: 50, seats: 25, subscribers: 10000, emails: 60000, targets: 25, series: 40, archive: 365 },
];
