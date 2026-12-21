export const PLANS = {
  launch: { name: 'Launch', monthlyCents: 1900, pages: 1, hostnames: 1, components: 15, staff: 3, checks: 3, series: 5, subscribers: 250, email: 1500 },
  team: { name: 'Team', monthlyCents: 5900, pages: 3, hostnames: 3, components: 35, staff: 10, checks: 8, series: 15, subscribers: 2000, email: 10000 },
  scale: { name: 'Scale', monthlyCents: 19900, pages: 10, hostnames: 10, components: 50, staff: 25, checks: 25, series: 40, subscribers: 10000, email: 60000 },
} as const;

export type Plan = keyof typeof PLANS;
