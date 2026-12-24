import { check, type Settings } from '../core.ts';
import type { DatabaseSync } from 'node:sqlite';
import { validateTargets } from './sources-policy.ts';
import { validateGrants } from './intake-grants.ts';
import { validateDisclosures } from './disclosure.ts';
import { validateRegions } from './observer.ts';

// Runtime and recovery must reject the same configuration before effects.
export function validateMonitoringSettings(settings: Settings, hosts: readonly string[]) {
  if (!settings.monitoring) return;
  validateTargets(settings.monitoring, hosts);
  validateGrants(settings.monitoring.grants);
  validateRegions(settings.monitoring);
  validateDisclosures(settings.monitoring.publicDays ?? []);
}

export function validateDutyRoster(db: DatabaseSync, settings: Pick<Settings, 'monitoring' | 'staff'>) {
  if (!settings.monitoring) return;
  const pages = [...new Set(settings.monitoring.targets.map((t) => t.page))];
  const domains = db
    .prepare('SELECT DISTINCT domain FROM pages WHERE id IN (SELECT value FROM json_each(?))')
    .all(JSON.stringify(pages)) as { domain: string }[];
  for (const { domain } of domains) {
    const responders = settings.staff.filter(
      (s) => s.roles.includes('operations') && s.monitorDomains?.includes(domain)
    );
    check(new Set(responders.map((s) => s.identity)).size >= 2, 503);
  }
}
