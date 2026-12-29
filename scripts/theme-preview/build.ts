import { existsSync, renameSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hono } from 'hono';
import { designPicker } from '../../src/release/branding/picker.ts';
import { defaultDesign } from '../../src/release/branding/design.ts';
import { lang, page, t } from '../../src/release/core.ts';
import { portalFiles } from '../../src/web/portal-assets.ts';
import { applicationSite } from '../../tests/support/application-site.ts';
import { renderExamples } from './render.ts';

const root = fileURLToPath(new URL('../../artifacts/', import.meta.url));

async function generate(output: string) {
  const site = join(output, 'site');
  const panel = join(output, 'panel');
  const assets = join(panel, 'ui');
  mkdirSync(assets, { recursive: true });
  mkdirSync(join(output, 'view'), { recursive: true });

  // Only use a private copy of the offline site. Leave website/dist and all release profiles alone.
  const scratch = mkdtempSync(join(output, 'build-'));
  try {
    cpSync(applicationSite(scratch)(undefined, 'preview'), site, { recursive: true });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  // Render the real theme picker with no account, session, submission target or customer data.
  const app = new Hono();
  app.get('/brand', (c) => {
    const tr = t(c);
    const locale = tr(
      '<a href="m-brand-tr.html" lang="tr">Türkçe</a>',
      '<a href="m-brand-en.html" lang="en">English</a>'
    );
    const title = tr('Theme preview', 'Tema önizlemesi');
    const content =
      '<p class="lead">Atlas · ' +
      tr('Local example. Nothing is published.', 'Yerel örnek. Hiçbir değişiklik yayımlanmaz.') +
      '</p>' +
      designPicker(c, defaultDesign);
    const home = '../site/' + tr('index', 'tr') + '.html';
    const html = page(c, 'management', title, content, undefined, false, locale)
      .replaceAll('"/ui/', '"ui/')
      .replace('href="/?lang=' + lang(c) + '"', 'href="' + home + '"')
      .replace(/<footer>.*?<\/footer>/s, '');
    return c.html(html);
  });
  const files = portalFiles();
  for (const name of [
    'comic.svg',
    'workspace.css',
    'portal.css',
    'logo.svg',
    'symbol.svg',
    'dm-sans.woff2',
    'dm-sans-ext.woff2',
    'dm-sans-license.txt',
  ]) {
    writeFileSync(join(assets, name), Buffer.from(files[name]!, 'base64'));
  }

  // file: documents cannot consistently load sibling fonts across browsers.
  for (const file of [join(site, 'site.css'), join(assets, 'portal.css')]) {
    const css = readFileSync(file, 'utf8').replace(
      /url\("([^"]+\.woff2)"\)/g,
      (_, name: string) =>
        'url("data:font/woff2;base64,' + readFileSync(join(dirname(file), name)).toString('base64') + '")'
    );
    writeFileSync(file, css);
  }
  for (const name of ['quick.css', 'quick.js']) cpSync(new URL(name, import.meta.url), join(output, name));

  function enhance(path: string, input: string, target: string, turkish: boolean) {
    if (!input.includes(target)) throw new Error('Theme cards missing from ' + path);
    const html = input
      .replace(target, target.replace('class=', 'id="temalar" class='))
      .replace(/<link [^>]*\.woff2[^>]*>/g, '')
      .replace(
        '</head>',
        '<link rel="stylesheet" href="../quick.css"><script defer src="../quick.js"></script></head>'
      );
    writeFileSync(path, html);
    if (turkish) writeFileSync(join(dirname(path), 'temalar.html'), html);
  }

  for (const language of ['tr', 'en']) {
    const turkish = language === 'tr';
    const home = join(site, turkish ? 'tr.html' : 'index.html');
    enhance(home, readFileSync(home, 'utf8'), '<section class="wrap themes">', turkish);
    const response = await app.request('/brand?lang=' + language);
    enhance(
      join(panel, 'm-brand-' + language + '.html'),
      await response.text(),
      '<fieldset class="design-picker">',
      turkish
    );
  }
  await renderExamples(output);
}

// Stage on the same filesystem. Never mix old output with the new generation.
mkdirSync(root, { recursive: true });
const work = mkdtempSync(join(root, 'theme-stage-'));
const current = join(root, 'theme-preview');
const previous = join(work, 'previous');
const next = join(work, 'next');
try {
  await generate(next);
  if (existsSync(current)) renameSync(current, previous);
  try {
    renameSync(next, current);
  } catch (error) {
    if (existsSync(previous)) renameSync(previous, current);
    throw error;
  }
  rmSync(previous, { recursive: true, force: true });
} finally {
  // Keep the previous copy for recovery if a filesystem error also prevented rollback.
  if (!existsSync(previous)) rmSync(work, { recursive: true, force: true });
}
console.log('Local theme previews in artifacts/theme-preview/{site,panel}/temalar.html');
