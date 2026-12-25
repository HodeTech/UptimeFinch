import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function checkWorktree(status) {
  if (status.trim()) throw new Error('A clean worktree is required');
}

export function checkDependencies(inputs) {
  if (inputs.some((p) => /^(?:tests|fixtures|scripts|src\/journey)\//u.test(p)))
    throw new Error('Non-production dependencies');
}

export function packageManifest(root, shared) {
  if (lstatSync(join(root, 'site')).isSymbolicLink()) throw new Error('Unexpected link');
  const files = readdirSync(root, { recursive: true, withFileTypes: true });
  const manifest = [];
  for (const f of files) {
    if (f.isDirectory()) continue;
    if (!f.isFile()) throw new Error('Unexpected link');
    const path = join(f.parentPath, f.name).slice(root.length + 1);
    if (!/^[a-zA-Z0-9_./-]+$/u.test(path) || /\.(?:test|sqlite|env|ts)$|^site\/(?:setup|kurulum)-/u.test(path))
      throw new Error('Unexpected file ' + path);
    const content = readFileSync(root + '/' + path);
    if (
      /\.(?:m?js|html|css)$/u.test(path) &&
      /(?:\.test\b(?!(?:\(|\s*=))|test-(?:admin|management|status)\.uptimefinch|private test|synthetic mailbox|localhost:\d+)/iu.test(
        content.toString()
      )
    )
      throw new Error('Unexpected preview marker in ' + path);
    if (
      shared &&
      ((path.endsWith('.mjs') && /qualification\.sqlite|api\.resend\.com/u.test(content.toString())) ||
        (path.startsWith('site/') &&
          /\.(?:html|js)$/u.test(path) &&
          /#demo|data-kind=|\/signup|action="\/contact|\.example\./iu.test(content.toString())))
    )
      throw new Error('Unexpected shared-host dependency in ' + path);
    manifest.push(createHash('sha256').update(content).digest('hex') + '  ' + path);
  }
  return manifest;
}
