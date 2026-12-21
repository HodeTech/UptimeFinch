// Assemble an offline Turkish design review separately from the marketing build.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { plans } from '../../website/offers.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
execFileSync(process.execPath,['website/build.mjs'],{cwd:root});
const artifacts = join(root, 'artifacts');
mkdirSync(artifacts, { recursive: true });
const out = mkdtempSync(join(artifacts, 'journey-'));
const site = join(out, 'website');
const product = join(out, 'docs/product');
cpSync(join(root, 'website/dist'), site, { recursive: true });
mkdirSync(product, { recursive: true });
for (const type of ['html','js','css']) {
  const file = 'portal-preview.' + type;
  cpSync(join(root, 'docs/product', file), join(product, file));
}

// A crossorigin preload is rejected by Chromium on file URLs. Keep the
// regular stylesheet font declarations and the normal HTTP site unchanged.
for (const name of readdirSync(site).filter(name => name.endsWith('.html'))) {
  const path = join(site, name);
  const page = readFileSync(path, 'utf8');
  writeFileSync(path, page.replace(/<link rel="preload"[^>]* as="font"[^>]*>/g, ''));
}

const pricing = join(site, 'fiyatlar.html');
let html = readFileSync(pricing, 'utf8');
for (const {id} of plans) {
  const preview = `href="kurulum-${id}.html"`;
  if (!html.includes(preview)) throw new Error(`Rebuild the marketing preview for ${id}`);
  html = html.replaceAll(preview, `href="../docs/product/portal-preview.html?plan=${id}&amp;lang=tr"`);
}
if(!html.includes('<div class="trial-strip">')) throw new Error('Missing trial strip');
html = html.replace('<div class="trial-strip">', '<p class="overline">Tasarım prototipi · Paket seçerek örnek hesapla devam edin</p><div class="trial-strip">');
writeFileSync(pricing, html);
console.log(join(site, 'tr.html'));
