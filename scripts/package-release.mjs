import { build } from 'esbuild';
import { cpSync, writeFileSync, readdirSync, rmSync, mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
const shared = process.argv[2] === '--shared';
const root = shared ? 'artifacts/shared' : 'artifacts/production';
if (execFileSync('/usr/bin/git', ['status', '--porcelain'], { encoding: 'utf8' }).trim())
  throw new Error('A clean worktree is required');
const rev = execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (!/^[0-9a-f]{40}$/.test(rev)) throw new Error('Invalid Git revision');
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
if (shared) writeFileSync(root + '/PROFILE', 'shared-cx33\n');
cpSync(shared ? 'artifacts/shared-site' : 'artifacts/release-site', root + '/site', { recursive: true });
const landing = root + '/site/index.html';
writeFileSync(
  landing,
  readFileSync(landing, 'utf8').replace('</head>', `<meta name="release" content="${rev}"></head>`)
);
writeFileSync(root + '/REVISION', rev + '\n');
const { journalFingerprint } = await import('../src/release/subscribers/journal.ts');
writeFileSync(root + '/JOURNAL', journalFingerprint + '\n');
const { schemaFingerprint } = await import('../src/release/core.ts');
writeFileSync(root + '/SCHEMA', schemaFingerprint + '\n');
const { portalFiles } = await import('../src/web/portal-assets.ts');
writeFileSync(root + '/portal-assets.json', JSON.stringify(portalFiles()));
const bundled = new Set();
for (const name of ['writer', 'reader', 'validate', 'withdrawal', 'logo-worker']) {
  const source = name === 'logo-worker' ? 'branding/logo-worker' : name;
  const built = await build({
    entryPoints: ['src/release/' + source + '.ts'],
    bundle: true,
    metafile: true,
    minifySyntax: shared,
    platform: 'node',
    target: 'node22.23',
    format: 'esm',
    sourcemap: 'linked',
    sourcesContent: false,
    legalComments: 'eof',
    outfile: root + '/' + name + '.mjs',
    define: { 'import.meta.packagedPortal': 'true', 'import.meta.sharedCX33': String(shared) },
    banner: { js: "import {createRequire as load} from 'node:module';const require=load(import.meta.url);" },
  });
  for (const input of Object.keys(built.metafile.inputs)) {
    const dir = /^.*node_modules\/(?:@[^/]+\/)?[^/]+/u.exec(input)?.[0];
    if (dir) bundled.add(dir);
  }
  if (Object.keys(built.metafile.inputs).some((p) => /^(?:tests|fixtures|scripts|src\/journey)\//u.test(p)))
    throw new Error('Non-production dependencies');
  if (
    Object.keys(built.metafile.inputs).some((p) => p.startsWith('node_modules/@cf-wasm/')) !==
    (name === 'logo-worker')
  )
    throw new Error('Image codec must be isolated');
}
for (const name of [
  'hono',
  '@hono/node-server',
  'qrcode-generator',
  'tldts',
  'tldts-core',
  '@cf-wasm/photon',
  '@cf-wasm/internals',
]) {
  const dir = 'node_modules/' + name;
  bundled.delete(dir);
  const license = readdirSync(dir).find((f) => /^licen[sc]e(?:\..*)?$/iu.test(f));
  if (!license && name === 'qrcode-generator') {
    const mit = readFileSync('node_modules/hono/LICENSE', 'utf8');
    const header = readFileSync(dir + '/dist/qrcode.mjs', 'utf8')
      .split('\n')
      .slice(0, 14)
      .join('\n');
    writeFileSync(
      root + '/LICENSE-qrcode-generator',
      header + '\n\n' + mit.slice(mit.indexOf('Permission is hereby granted'))
    );
    continue;
  }
  if (!license) throw new Error('Missing license for ' + name);
  cpSync(join(dir, license), root + '/LICENSE-' + name.replace(/[@/]/gu, '-'));
}
const { compareIdentifiers } = await import('../src/domain/identifiers.ts');
const notices = [...bundled].sort(compareIdentifiers).map((dir) => {
  const { name, version } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const files = readdirSync(dir)
    .filter((p) => /^(?:licen[sc]e|notice)(?:\..*)?$/iu.test(p))
    .sort(compareIdentifiers);
  if (!files.some((p) => /^licen/iu.test(p))) throw new Error('Missing license for ' + name);
  return [name + ' ' + version, ...files.map((p) => readFileSync(join(dir, p), 'utf8'))].join('\n');
});
if (notices.length) writeFileSync(root + '/LICENSE-identity', notices.join('\n\n'));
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
    ((path === 'writer.mjs' && /qualification\.sqlite|api\.resend\.com/u.test(content.toString())) ||
      (path.startsWith('site/') &&
        (path.endsWith('preview.js') ||
          (path.endsWith('.html') &&
            /#demo|data-kind=|\/signup|action="\/contact|\.example\./iu.test(content.toString())))))
  )
    throw new Error('Unexpected shared-host dependency in ' + path);
  manifest.push(createHash('sha256').update(content).digest('hex') + '  ' + path);
}
writeFileSync(
  root + '/SHA256SUMS',
  manifest.toSorted((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))).join('\n') + '\n'
);
console.log('Built ' + rev + ' with ' + manifest.length + ' files');
