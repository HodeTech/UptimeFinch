// Local handoff builder only. No network, editor permission, recipient or credential.
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { copy } from '../src/release/subscribers/views.ts';
import { escapeHtml } from '../src/web/html.ts';
import { contracts, profiles } from '../src/release/hodeconnect/catalog.ts';
import templates from '../src/release/hodeconnect/templates.json' with { type: 'json' };

const directory = 'artifacts/hodeconnect';
mkdirSync(directory, { recursive: true });
const drafts = profiles.map((p) => {
  const { key, version } = contracts[p];
  return { profile: p, key, version, id: 'custom.uf-' + p, base: 'uf-' + p + '-1', copy: templates[p] };
});
const labels = ['en-US', 'tr-TR', 'de-DE', 'fr-FR', 'es-ES'];
const requests = [];
function request(key, profile, translations, fields) {
  const copy = {};
  for (const [index, [subject, body]] of translations.entries()) {
    assert.ok(subject.length <= 120 && body.length <= 1000);
    const tokens = Array.from(body.matchAll(/\{\{([a-zA-Z]+)\}\}/gu), (match) => match[1]);
    assert.deepEqual(tokens.sort(), fields.toSorted());
    copy[labels[index]] = { subject, body };
  }
  requests.push({ key, profile, version: 1, copy, fields });
}
request(
  'verify-account',
  'accounts',
  [
    [
      'Verify your UptimeFinch email',
      'Use {{code}} to verify your email address within 10 minutes. Never share this code. If you did not start registration, ignore this message.',
    ],
    [
      'UptimeFinch e-posta adresinizi doğrulayın',
      'Adresinizi doğrulamak için 10 dakika içinde {{code}} kodunu girin. Kodu kimseyle paylaşmayın. Kaydı siz başlatmadıysanız bu iletiyi yok sayın.',
    ],
  ],
  ['code']
);
request(
  'recover-access',
  'accounts',
  [
    [
      'UptimeFinch account recovery',
      'Your recovery verification code is {{code}}. It expires in 10 minutes. Do not share it. If you did not request recovery, contact your administrator.',
    ],
    [
      'UptimeFinch hesap kurtarma',
      'Erişim kurtarma kodunuz {{code}}. Kod 10 dakika geçerlidir. Kimseyle paylaşmayın. Talep size ait değilse yöneticinize bildirin.',
    ],
  ],
  ['code']
);
for (const [key, en, tr, action, eylemi] of [
  [
    'application-decision',
    'Your application has been updated',
    'Başvurunuz güncellendi',
    'Review the decision and next steps',
    'Kararı ve sonraki adımları inceleyin',
  ],
  [
    'application-received',
    'We received your application',
    'Başvurunuzu aldık',
    'Track the review in your workspace',
    'İncelemeyi panelden takip edin',
  ],
  [
    'workspace-ready',
    'Your private workspace is ready',
    'Özel çalışma alanınız hazır',
    'Sign in to finish setup',
    'Kurulumu tamamlamak için giriş yapın',
  ],
  [
    'owner-invite',
    'You are invited to manage a platform',
    'Platform yönetimine davet edildiniz',
    'Sign in with the invited work address to review the invitation',
    'Daveti incelemek için davet edilen iş adresinizle giriş yapın',
  ],
  [
    'team-invite',
    'You have a team invitation',
    'Ekip davetiniz var',
    'Review the requested roles before accepting',
    'Kabul etmeden önce istenen rolleri inceleyin',
  ],
  [
    'support-reply',
    'Your support request has a reply',
    'Destek talebiniz yanıtlandı',
    'Read the reply in the support portal',
    'Yanıtı destek bölümünde okuyun',
  ],
  [
    'term-correction',
    'Your service dates have changed',
    'Hizmet tarihleriniz değişti',
    'Review the new dates in your portfolio',
    'Güncel tarihleri portföyünüzde inceleyin',
  ],
  [
    'staff-inquiry',
    'A new inquiry needs review',
    'Yeni bir talep geldi',
    'Open the admin inbox to review the request',
    'Talebi incelemek için yönetici panelindeki iletişim kutusunu açın',
  ],
])
  request(
    key,
    'operations',
    [
      ['UptimeFinch · ' + en, en + '. ' + action + '. {{portalUrl}}'],
      ['UptimeFinch · ' + tr, tr + '. ' + eylemi + '. {{portalUrl}}'],
    ],
    ['portalUrl']
  );
for (const purpose of ['confirm', 'incident', 'maintenance', 'correction', 'resolved']) {
  const confirmation = purpose === 'confirm';
  const fields = [
    'product',
    'preferencesUrl',
    'unsubscribeUrl',
    'deletionUrl',
    ...(confirmation ? ['confirmUrl', 'pageUrl'] : ['stage', 'published', 'services', 'update', 'reportUrl']),
  ];
  request(
    'subscriber-' + purpose,
    'subscribers',
    labels.map((lang) => {
      const word = copy(lang.slice(0, 2));
      const content = confirmation
        ? [word.purpose, word.confirm, '{{confirmUrl}}', word.expiry, '{{pageUrl}}', word.afterConfirmation]
        : ['{{stage}}', '{{published}}', '{{services}}', '{{update}}', '{{reportUrl}}'];
      return [
        'UptimeFinch · ' + word[purpose],
        [
          '{{product}}',
          ...content,
          word.preferences,
          '{{preferencesUrl}}',
          word.unsubscribe,
          '{{unsubscribeUrl}}',
          word.deletion,
          '{{deletionUrl}}',
        ].join(' '),
      ];
    }),
    fields
  );
}
const output = (name, value) => writeFileSync(directory + '/' + name, JSON.stringify(value, null, 2) + '\n');
output('contract-requests.json', requests);
for (const { id, base, copy } of drafts) output(id + '.json', { id, base, copy });
const samples = {
  code: '012345',
  monitor: 'API',
  state: 'degraded',
  incidentId: '42-1',
  plan: 'Team',
  renewalDate: '2027-02-01',
  product: 'Status',
  published: '12:00 UTC',
};
const cards = [];
for (const [phase, list] of [
  ['REST v1', drafts],
  ['Contract request', requests],
]) {
  for (const { key, copy } of list)
    for (const [lang, { subject, body }] of Object.entries(copy)) {
      const text = body.replace(/\{\{(\w+)\}\}/gu, (_, name) => {
        if (name === 'code' && key !== 'sign-in-code') return '01234567';
        if (name === 'state' && lang === 'tr-TR') return 'performans düştü';
        return samples[name] ?? (name.endsWith('Url') ? 'https://example.invalid/' + name : '[' + name + ']');
      });
      cards.push(
        `<article lang="${lang}"><small>${phase} · ${key} · ${lang}</small><h2>${escapeHtml(subject)}</h2><p>${escapeHtml(text)}</p></article>`
      );
    }
}
writeFileSync(
  directory + '/preview.html',
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>UptimeFinch · Email review</title><style>body{font:16px/1.55 system-ui;background:#f4f7f6;color:#172e32;max-width:620px;margin:2em auto;padding:0 1em}article{margin:1.5em auto;background:white;border-radius:12px;padding:1.5em;box-shadow:0 1px 4px #1222;overflow-wrap:anywhere}small{color:#00645a;font-weight:600}h2{font-size:1.14em}p{margin-bottom:0}</style><main><h1>UptimeFinch</h1><p>Local copy review · Synthetic examples · Unpublished</p>${cards.join('')}</main></html>`
);
console.log(
  drafts.length,
  'REST v1 drafts,',
  requests.length,
  'contract requests,',
  cards.length,
  'localized previews'
);
