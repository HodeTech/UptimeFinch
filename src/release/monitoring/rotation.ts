import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { parseStrictJson } from '../../lib/strict-json.ts';
import { validateGrants } from './intake-grants.ts';
import type { MachineGrant, MonitoringSettings } from './types.ts';

function scope(g: MachineGrant) {
  return JSON.stringify([
    g.page,
    g.binding,
    g.producer,
    g.certificate,
    ...g.series.toSorted((a, b) => a.localeCompare(b)),
  ]);
}

// A root-managed, atomically replaced file may rotate bearer hashes only.
// Keep the deployment roster immutable. Never fall back to an old credential
// after a read failure, explicit revocation or partial file.
export function rotation(settings: MonitoringSettings, file = '/etc/uptimefinch/monitoring/grants.json', owner = 0) {
  if (settings.mode !== 'external' || !settings.rotateGrants) throw new Error('Rotation disabled');
  validateGrants(settings.grants);
  const allowed = new Set(settings.grants.filter((g) => g.revoked === undefined).map(scope));
  settings.grants = [];
  let last = '';
  return () => {
    try {
      const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      let content: string;
      try {
        const stat = fstatSync(fd);
        if (
          !stat.isFile() ||
          stat.size > 524288 ||
          (stat.mode & 0o7137) !== 0 ||
          stat.nlink !== 1 ||
          stat.uid !== owner
        )
          throw new Error('Invalid grant file');
        content = readFileSync(fd, 'utf8');
      } finally {
        closeSync(fd);
      }
      if (content && content === last) return 'idle';
      const next = parseStrictJson(content, 524288, 5) as MachineGrant[];
      validateGrants(next);
      if (next.some((g) => !allowed.has(scope(g)))) throw new Error('Unexpected workload');
      settings.grants = next;
      last = content;
      return 'rotated';
    } catch {
      settings.grants = [];
      last = '';
      throw new Error('Monitoring credentials unavailable');
    }
  };
}
