import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkDependencies, checkWorktree, packageManifest } from '../scripts/package-checks.mjs';

test('Release packaging requires a clean candidate and production dependencies', () => {
  checkWorktree('');
  for (const status of [' M src/release/writer.ts', '?? extra.txt', 'A  scripts/tool.ts'])
    assert.throws(() => checkWorktree(status), /clean worktree/u);
  checkDependencies(['src/release/writer.ts', 'node_modules/hono/dist/index.js']);
  for (const dir of ['fixtures', 'scripts', 'tests', 'src/journey'])
    assert.throws(() => checkDependencies(['src/release/writer.ts', dir + '/tool.ts']), /Non-production/u);
});

test('Package manifests reject links, unexpected files, preview content and shared-only exclusions', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'uf-package-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const site = join(root, 'site');
  mkdirSync(site);
  const home = join(site, 'index.html');
  writeFileSync(home, 'Welcome');
  const build = () => packageManifest(root, true);
  assert.match(build()[0]!, /^[a-f0-9]{64}  site\/index\.html$/u);
  const link = join(site, 'linked.html');
  symlinkSync(home, link);
  assert.throws(build, /Unexpected link/u);
  unlinkSync(link);
  const extra = join(site, 'private.sqlite');
  writeFileSync(extra, '');
  assert.throws(build, /Unexpected file/u);
  unlinkSync(extra);
  writeFileSync(home, 'synthetic mailbox');
  assert.throws(() => packageManifest(root, false), /preview marker/u);
  writeFileSync(home, '<a href="/signup">Apply</a>');
  assert.equal(packageManifest(root, false).length, 1);
  assert.throws(build, /shared-host dependency/u);
  writeFileSync(home, 'Welcome');
  writeFileSync(join(root, 'writer.mjs'), 'qualification.sqlite');
  assert.throws(build, /shared-host dependency/u);
});
