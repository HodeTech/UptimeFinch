// The previews use the same renderer as the private writer. No network or credentials.
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { render, templateVersion, templateProfiles, classification } from '../src/release/hodeconnect/content.ts';
import templates from '../src/release/hodeconnect/templates.json' with { type: 'json' };
import { copy } from '../src/release/subscribers/views.ts';
import { escapeHtml as esc } from '../src/web/html.ts';

const directory = 'artifacts/hodeconnect';
mkdirSync(directory, { recursive: true });
const examples = [];
const drafts = [];
const samples = {
  'owner-invite': { plan: 'scale' },
  'sign-in-code': { code: '012345' },
  'verify-account': { code: '01234567' },
  'recover-access': { code: '01234567' },
  'monitor-change': { monitor: 'API', state: 'degraded', incidentId: '42-1' },
  'renewal-reminder': { plan: 'Team', renewalDate: '2027-02-01' },
};
for (const [kind, languages] of Object.entries(templates)) {
  assert.deepEqual(Object.keys(languages).sort((a, b) => a.localeCompare(b)), ['en-US', 'tr-TR']);
  for (const locale of ['tr-TR', 'en-US']) {
    const content = render(locale, { kind, ...samples[kind] });
    assert.ok(!/[{}]|undefined/u.test(content.subject + content.html + content.text));
    assert.ok(content.subject.length <= 120 && !/[\r\n]/u.test(content.subject));
    examples.push({ kind, version: templateVersion, ...content });
  }
}
const updates = {
  tr: 'Ekip ölçümleri kontrol ediyor. Bir sonraki güncelleme 12.30 UTC’de.',
  en: 'The team is checking measurements. Next update at 12:30 UTC.',
  de: 'Das Team prüft die Messwerte. Nächste Meldung um 12:30 UTC.',
  fr: 'L’équipe vérifie les mesures. Prochain point à 12 h 30 UTC.',
  es: 'El equipo está revisando las mediciones. Próximo aviso a las 12:30 UTC.',
};
for (const kind of ['confirm', 'incident', 'maintenance', 'correction', 'resolved']) {
  for (const lang of Object.keys(updates)) {
    const word = copy(lang);
    const lines =
      kind === 'confirm'
        ? [word.purpose, word.confirm, word.expiry, word.afterConfirmation]
        : [word[kind] + ' · API · 12:00 UTC', ...(kind === 'resolved' ? [] : [updates[lang]])];
    drafts.push({
      kind: 'subscriber-' + kind,
      locale: lang,
      subject: 'UptimeFinch · ' + word[kind],
      text: [...lines, word.preferences, word.unsubscribe, word.deletion].join('\n\n'),
    });
  }
}
function writeSamples(name, data) {
  writeFileSync(directory + '/' + name + '.json', JSON.stringify(data, null, 2) + '\n');
}
writeSamples('direct-v2', examples);
writeSamples('classifications-v2', Object.keys(templates).map((key) => ({
  profile: templateProfiles[key], ...classification(key),
})));
writeSamples('subscriber-copy', drafts);

function card(entry) {
  const { subject, locale, kind, text, html } = entry;
  const label = locale === 'tr-TR' ? 'Düz metin' : 'Plain text';
  const content = html
    ? html
        .split('<main')[1]
        .split('</main>')[0]
        .replace(/^[^>]*>/u, '')
    : '<h2>' + esc(subject) + '</h2>';
  return (
    '<article lang="' +
    locale +
    '"><small>' +
    kind +
    ' · ' +
    locale +
    '</small>' +
    content
      .replaceAll('<h1>', '<h2>')
      .replaceAll('</h1>', '</h2>')
      .replaceAll(/ href="[^"]+"/gu, '') +
    (html ? '<details><summary>' + label + '</summary>' : '') +
    '<p>' +
    esc(text).replaceAll('\n', '<br>') +
    '</p>' +
    (html ? '</details>' : '') +
    '</article>'
  );
}
writeFileSync(directory + '/preview.css', `body{font:16px/1.55 system-ui;background:#f4f7f6;color:#172e32;max-width:620px;margin:2em auto;padding:0 1em}article{margin:1.5em auto;background:white;border-radius:12px;padding:1.5em;box-shadow:0 1px 4px #1222;overflow-wrap:anywhere}small{display:block;color:#00645a;font-weight:600;margin-bottom:1em}h2{font-size:1.14em}p{margin-bottom:0}summary{margin-top:1em;cursor:pointer}a{color:#006257}`);
writeFileSync(
  directory + '/preview.html',
  `<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>UptimeFinch · E-posta önizlemeleri</title><link rel="stylesheet" href="preview.css"><main><h1>UptimeFinch</h1><p>REST v2 · 13 işlem türü · Türkçe ve İngilizce</p><p>Bu örneklerdeki veriler sentetiktir. Bağlantılar ve gerçek gönderim kapalıdır.</p><p><a href="#subscribers">Abone metinlerine geç</a></p>${examples.map(card).join('')}<h2 id="subscribers">Abone iletileri · Gönderim kapalı</h2><p>Beş dilde metin taslakları. Kişiye özel bağlantılar ve tek tıkla ayrılma başlıkları bu örneklere dahil değildir.</p>${drafts.map(card).join('')}</main></html>`
);
console.log(examples.length, 'REST v2 direct previews,', drafts.length, 'isolated subscriber copy samples');
