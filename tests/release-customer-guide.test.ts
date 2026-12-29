import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseManifest, template } from '../src/release/admissions/proposal.ts';
import { validate } from '../src/release/publication.ts';
import { parseStrictJson } from '../src/lib/strict-json.ts';
import catalog from '../src/domain/catalog.json' with { type: 'json' };

const guide = readFileSync(new URL('../docs/guides/customer-start-tr.md', import.meta.url), 'utf8');

test('Customer guide examples import into the application template and invited pilot respectively', () => {
  const examples = guide.split('```json\n').slice(1).map(section => section.split('```')[0]!);
  assert.equal(examples.length, 2);
  const { manifest } = template('example', 'team', 'tr');
  const components = JSON.parse(examples[0]!);
  const page = parseManifest(JSON.stringify({ ...manifest, components }));
  assert.deepEqual(page.components.map(c => c.key), ['sign-in', 'content-api']);
  const pilot = validate(parseStrictJson(examples[1]!, 32768, 5));
  assert.equal(pilot.settings.host, 'status.example.com');
});

test('Customer guide pricing and limits follow the active catalog', () => {
  assert.ok(guide.includes(catalog.revision));
  for (const plan of Object.values(catalog.plans)) {
    const caps = [plan.monthlyCents / 100, plan.pages, plan.staff, plan.components, plan.checks,
      plan.series, plan.hostnames, plan.subscribers, plan.email].map(n => n.toLocaleString('tr-TR'));
    assert.ok(guide.includes(`| ${plan.name} | ${caps.join(' | ')} |`));
  }
});

test('All Turkish customer guide links resolve and invitation and export instructions agree', () => {
  const docs = new URL('../docs/guides/', import.meta.url);
  for (const path of ['customer-tr.md','customer-start-tr.md','customer-workspace-tr.md','customer-monitoring-tr.md']) {
    const body = readFileSync(new URL(path, docs),'utf8');
    for (const m of body.matchAll(/\]\(([^)]+)\)/gu)) {
      const url = new URL(m[1]!, new URL(path, docs));
      if (url.protocol !== 'file:') continue;
      const target = readFileSync(url,'utf8');
      const anchor = decodeURIComponent(url.hash.slice(1));
      if (!anchor || target.includes('id="' + anchor + '"')) continue;
      const headings = [...target.matchAll(/^#+ (.+)$/gmu)].map(h =>
        h[1]!.toLowerCase().replace(/[^\p{L}\p{N}\p{M} _-]/gu,'').replaceAll(' ','-'));
      assert.ok(headings.includes(anchor),path + ' ' + m[1]);
    }
  }
  const workspace = readFileSync(new URL('customer-workspace-tr.md',docs),'utf8');
  assert.doesNotMatch(workspace,/Eki indir → Bir kez indir/u);
  for(const body of [workspace,readFileSync(new URL('../reviews/product-capabilities-tr.md',docs),'utf8')])
    assert.doesNotMatch(body,/Davet e-postası gönderilmez/u);
});
