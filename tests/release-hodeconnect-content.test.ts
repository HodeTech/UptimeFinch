import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { sha256Hex } from '../src/lib/crypto.ts';
import { origins } from '../src/release/core.ts';
import { edition, knownEdition, render, templateVersion, type Variables } from '../src/release/hodeconnect/content.ts';
import templates from '../src/release/hodeconnect/templates.json' with { type: 'json' };

const examples: Variables[] = [
  { kind: 'sign-in-code', code: '012345' },
  { kind: 'verify-account', code: '01234567' },
  { kind: 'recover-access', code: '01234567' },
  { kind: 'monitor-change', monitor: 'API', state: 'degraded', incidentId: '42-1' },
  { kind: 'renewal-reminder', plan: 'Team', renewalDate: '2027-02-01' },
  { kind: 'owner-invite', plan: 'scale' },
  { kind: 'application-decision' },
  { kind: 'application-received' },
  { kind: 'workspace-ready' },
  { kind: 'team-invite' },
  { kind: 'support-reply' },
  { kind: 'term-correction' },
  { kind: 'staff-inquiry' },
];

test('all direct previews match the writer, reviewed edition, language, fields and fixed destinations', (t) => {
  const dir = mkdtempSync(tmpdir() + '/uf-preview-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = fileURLToPath(new URL('../scripts/hodeconnect-templates.mjs', import.meta.url));
  execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', import.meta.resolve('tsx'), script], { cwd: dir });
  const previews = JSON.parse(readFileSync(dir + '/artifacts/hodeconnect/direct-v2.json', 'utf8'));
  const subscribers = JSON.parse(readFileSync(dir + '/artifacts/hodeconnect/subscriber-copy.json', 'utf8'));
  assert.equal(subscribers.length, 25);
  assert.equal(previews.length, 26);
  assert.deepEqual(new Set(examples.map((v) => v.kind)), new Set(Object.keys(templates)));
  for (const sample of examples) {
    const { kind } = sample;
    for (const locale of ['tr-TR', 'en-US'] as const) {
      const content = render(locale, sample);
      assert.deepEqual(previews.find((p: { kind: string; locale: string }) => p.kind === kind && p.locale === locale),
        { kind, version: templateVersion, ...content });
      assert.ok(content.html.startsWith('<!doctype html><html lang="' + locale + '"><head><meta charset="utf-8">'));
      assert.ok(content.html.includes('<meta name="viewport"'));
      assert.ok(content.html.includes('<title>' + content.subject + '</title>'));
      assert.doesNotMatch(content.text + content.html + content.subject, /[{}]|undefined/u);
      assert.doesNotMatch(content.html, /<style\b|\sstyle=|<link\b/iu);
      if ('code' in sample) {
        assert.ok(content.text.includes(sample.code));
        assert.ok(content.html.includes('>' + sample.code + '</strong>'));
        assert.doesNotMatch(content.html + content.text, /https?:|href=/u);
        continue;
      }
      const portal = kind === 'staff-inquiry' || kind === 'monitor-change' ? origins.admin : origins.management;
      const target = portal + (kind === 'owner-invite' ? '/signup?plan=scale&' : '/?') + 'lang=' + locale.slice(0, 2);
      assert.ok(content.text.endsWith(target));
      assert.ok(content.html.includes('href="' + target.replace('&', '&amp;') + '"'));
      if (kind === 'monitor-change') assert.match(content.text, /API.*(degraded|Aksaklık var).*42-1/u);
      if (kind === 'renewal-reminder') assert.match(content.text, /Team.*2027-02-01/u);
      if (kind === 'owner-invite') assert.doesNotMatch(content.text, /sign in|giriş yap/iu);
    }
  }
  // A change to either the reviewed copy or generated HTML needs a new product edition.
  const reviewed: Record<number, string> = {
    3: '03a0d1b03608f8062f75517ff5c6cb9e4e0f785875986133b9a9c8694407d352',
    2: 'bc0cf195b13f611ee1baa2371db2648cf11ce04b6563bfa303857115abdb5a35',
  };
  assert.equal(sha256Hex(JSON.stringify(previews)), reviewed[templateVersion]);
});

test('sealed editions remain scoped to their profile and unsupported editions fail closed', () => {
  for (const [kind, profile] of [
    ['sign-in-code', 'accounts'], ['monitor-change', 'alerts'],
    ['renewal-reminder', 'billing'], ['team-invite', 'operations'],
  ] as const) {
    assert.ok(knownEdition(kind + '/1', profile));
    assert.ok(knownEdition(kind + '/2', profile));
    assert.ok(knownEdition(edition(kind), profile));
    assert.ok(!knownEdition(edition(kind), profile === 'accounts' ? 'operations' : 'accounts'));
    for (const value of [null, kind + '/0', kind + '/4', kind + '/2/2', 'unknown/2'])
      assert.ok(!knownEdition(value, profile));
  }
});

test('missing or repeated fields, unknown copy and unsafe input fail without falling back', () => {
  const invalid = { status: 422, code: 'invalid' };
  for (const sample of [
    { kind: 'owner-invite' }, { kind: 'owner-invite', plan: 'unknown' },
    { kind: 'owner-invite', plan: 'team&x=1' }, { kind: 'unknown' },
    { kind: 'monitor-change', state: 'down', monitor: '<script>', incidentId: '1-1' },
    { kind: 'monitor-change', state: 'unknown', monitor: 'Service', incidentId: '1-1' },
    { kind: 'renewal-reminder', plan: 'Team', renewalDate: '2027-13-01' },
    { kind: 'renewal-reminder', plan: 'Team\r\nBcc', renewalDate: '2027-01-01' },
    { kind: 'sign-in-code', code: '123456\n' },
  ]) assert.throws(() => render('en-US', sample as Variables), invalid);
  const sample = { kind: 'sign-in-code', code: '012345' } as const;
  assert.throws(() => render('en' as 'en-US', sample), invalid);
  const copy = templates['sign-in-code']['en-US'];
  const original = { ...copy };
  try {
    for (const body of ['Missing', '{{code}} {{code}}', '{{code}} {{extra}}', '{{code}} {{bad-token}}']) {
      copy.body = body;
      assert.throws(() => render('en-US', sample), invalid);
    }
    copy.body = '012345 & <test> {{code}}';
    assert.match(render('en-US', sample).html, /012345 &amp; &lt;test&gt; <strong>012345<\/strong>/u);
    for (const subject of ['{{code}}', 'Header\r\nExtra', '', 'Tab\t', 'Line\u2028break', 'Bidi\u2067',
      'Invisible\u200b', '\ufeffPrefix', 'Unpaired\ud800']) {
      copy.subject = subject;
      assert.throws(() => render('en-US', sample), invalid);
    }
  } finally {
    Object.assign(copy, original);
  }
});
