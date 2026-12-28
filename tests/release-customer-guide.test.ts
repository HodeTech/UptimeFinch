import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseManifest, template } from '../src/release/admissions/proposal.ts';
import { validate } from '../src/release/publication.ts';
import { parseStrictJson } from '../src/lib/strict-json.ts';
import catalog from '../src/domain/catalog.json' with { type: 'json' };

const guide = readFileSync('docs/guides/customer-start-tr.md', 'utf8');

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
