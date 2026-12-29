import { execFileSync } from 'node:child_process';
import { cpSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plan } from '../../src/domain/plans.ts';

// Use a private source tree so even a full hold never changes the reviewed build inputs.
export function applicationSite(cwd: string) {
  cpSync(new URL('../../website/', import.meta.url), join(cwd, 'website'), {
    recursive: true,
    filter: (source) => !source.endsWith('/dist'),
  });
  for (const name of ['artwork.mjs', 'comic.mjs'])
    cpSync(new URL('../../src/web/' + name, import.meta.url), join(cwd, 'src/web/' + name));
  for (const name of ['catalog.json', 'catalog.mjs', 'application-intake.mjs', 'application-holds.json'])
    cpSync(new URL('../../src/domain/' + name, import.meta.url), join(cwd, 'src/domain/' + name));
  return (holds?: readonly Plan[], mode: 'applications' | 'release' | 'preview' = 'applications') => {
    if (holds) writeFileSync(join(cwd, 'src/domain/application-holds.json'), JSON.stringify(holds));
    const flags = { preview: [], release: ['--release'], applications: ['--release', '--applications'] }[mode];
    execFileSync(process.execPath, ['website/build.mjs', ...flags], { cwd });
    return join(cwd, mode === 'preview' ? 'website/dist' : 'artifacts/' + mode + '-site');
  };
}
