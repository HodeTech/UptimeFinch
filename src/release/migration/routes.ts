import { AppError } from '../../lib/errors.ts';
import type { Context, Hono } from 'hono';
import { randomToken } from '../../lib/crypto.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { freshActor } from '../accounts/sessions.ts';
import {
  account,
  body,
  button,
  check,
  field,
  form,
  hidden,
  input,
  link,
  minute,
  page,
  t,
  url,
  type Store,
  type Actor,
} from '../core.ts';
import { destinationRow } from '../management-ui.ts';
import { archiveLimit } from '../reader-data/archive.ts';
import { migrationAccess, type Access } from './access.ts';
import { batchItems, history, preview, type Batch } from './history.ts';
import { assess, exportLimit, exportRange, fileAction, type Grant } from './export.ts';

const path = '/migration';
const target = (id: string) => path + '?id=' + encodeURIComponent(id);
const rangeTarget = (id: string, after: string | null) =>
  target(id) + (after ? '&exportAfter=' + encodeURIComponent(after) : '');
const stamp = (ms: number) => new Date(ms).toISOString();
const fields = (a: Access) => hidden('id', a.page) + hidden('claim', a.alias);
function list(c: Context, store: Store, user: Actor) {
  const rows = store.db.all<{ id: string; host: string; owner: number; privacy: number; publisher: number }>(
    `SELECT p.id,p.host,p.owner=? owner,
       EXISTS(SELECT 1 FROM team_grant g WHERE g.domain=p.domain AND g.page IN ('',p.id) AND g.principal=? AND role='privacy') privacy,
       EXISTS(SELECT 1 FROM team_grant g WHERE g.domain=p.domain AND g.page IN ('',p.id) AND g.principal=? AND role IN ('publisher','backup')) publisher
     FROM pages p
 JOIN platform_term t ON t.domain=p.domain AND t.retired IS NULL
 WHERE p.state='active' AND (p.owner=? OR EXISTS(SELECT 1 FROM team_grant g WHERE g.domain=p.domain AND g.page IN('',p.id)
 AND g.principal=? AND g.role IN('privacy','publisher','backup'))) ORDER BY p.host`,
    [user.id, user.id, user.id, user.id, user.id]
  );
  const tr = t(c);
  return rows.length
    ? `<p class="lead">${tr('Choose a page. The available actions depend on your roles.', 'Sayfa seçin. Yapabileceğiniz işlemler her sayfanın altında gösterilir.')}</p>
       <ul class="work-list">${rows
         .map((r) =>
           destinationRow(
             c,
             target(r.id),
             r.host,
             [
               r.publisher ? tr('Import history', 'Geçmişi içe aktar') : '',
               r.owner ? tr('Request an export', 'Dışa aktarma iste') : '',
               r.privacy && !r.owner ? tr('Review exports', 'Dışa aktarımları incele') : '',
               r.privacy ? tr('Review consent', 'İzinleri incele') : '',
             ]
               .filter(Boolean)
               .join(' · '),
             tr('View options', 'İşlemleri gör')
           )
         )
         .join('')}</ul>`
    : '<section><h2>' +
        tr('No eligible pages', 'Henüz uygun sayfa yok') +
        '</h2><p>' +
        tr(
          'You need an active page and permission to import or export. Review your page status or ask the owner for access.',
          'Veri aktarımı için etkin bir sayfa ve aktarım yetkisi gerekir. Sayfanın durumunu kontrol edin veya sahibinden erişim isteyin.'
        ) +
        '</p>' +
        link(c, '/', tr('Open overview', 'Genel bakışa dön')) +
        '</section>';
}
function referenceInput(c: Context, key: string, label: string, example: string, required = true) {
  return input(
    key,
    label,
    '',
    String.raw`${required ? 'required ' : ''}pattern="[a-zA-Z0-9][a-zA-Z0-9_.\-]{0,63}" maxlength="64" placeholder="${t(c)('e.g. ', 'Örn. ')}${example}"`
  );
}
function importer(c: Context, store: Store, user: Actor, a: Access) {
  const tr = t(c),
    base = fields(a);
  const explanation = tr(
    'Publish historical notices without changing service health or sending notifications. A different publisher must check every translation and approve within 15 minutes.',
    'Hizmet durumunu değiştirmeden ve bildirim göndermeden eski duyuruları yayımlayın. Başka bir yayıncı 15 dakika içinde tüm çevirileri kontrol edip onaylamalıdır.'
  );
  const sample = JSON.stringify(
    {
      version: 1,
      rows: [
        {
          id: 'event-1',
          service: a.catalog[0]?.publicKey,
          published: store.now - minute,
          text: Object.fromEntries(a.settings.languages.map((l) => [l, '…'])),
        },
      ],
    },
    null,
    2
  );
  const catalog = a.catalog
    .map((s) => '<li>' + esc(s.label) + ' · <code>' + esc(s.publicKey) + '</code></li>')
    .join('');
  const usage = tr('reports in the current archive window', 'geçerli arşiv aralığındaki kayıtlar');
  const upload = a.active
    ? form(
        c,
        path,
        base +
          hidden('context', a.context) +
          referenceInput(c, 'source', tr('Source system ID', 'Kaynak sistem kimliği'), 'status-archive') +
          referenceInput(c, 'evidence', tr('Approval reference', 'Onay kaydının referansı'), 'review-42') +
          `<div hidden data-file-picker>
            <button type="button" class="secondary" aria-describedby="file-status">${tr('Choose a JSON file', 'JSON dosyası seç')}</button>
            <input type="file" hidden accept=".json,application/json" aria-label="${tr('JSON file', 'JSON dosyası')}">
            <small role="status" id="file-status"></small></div>
           <label>${tr('History JSON · paste or review the content', 'Geçmiş kayıtları · JSON metnini yapıştırın veya kontrol edin')}
           <textarea rows="8" required name="history" spellcheck="false" aria-describedby="format"></textarea></label>
           <script src="/ui/import-history.js" defer></script>` +
          button(tr('Preview import', 'Aktarımı önizle'), 'stage'),
        user
      )
    : '<p>' +
      tr(
        'Confirm the host and renew the term before importing.',
        'Aktarmadan önce alan adını doğrulayın ve süreyi yenileyin.'
      ) +
      '</p>';
  const errors: Record<string, string> = {
    fields: tr('Use only the fields in the example.', 'Yalnız örnekteki alanları kullanın.'),
    id: tr('Use a stable external ID.', 'Kalıcı dış kimlik kullanın.'),
    duplicate: tr('Duplicate ID in this batch.', 'Bu pakette yinelenen kimlik.'),
    service: tr('Choose a current service key.', 'Geçerli bir hizmet anahtarı seçin.'),
    date: tr('Choose a past date within the archive window.', 'Arşiv aralığında geçmiş bir tarih seçin.'),
    text: tr(
      'Provide reviewed text for each enabled language, up to 1,500 characters.',
      'Açık her dil için en fazla 1.500 karakterlik onaylı metin girin.'
    ),
    imported: tr('This source ID has already been imported.', 'Bu kaynak kaydı daha önce aktarılmış.'),
    capacity: tr('The archive would exceed its limit.', 'Arşiv sınırı aşılır.'),
  };
  const state = {
    staged: tr('Awaiting review', 'İnceleme bekliyor'),
    invalid: tr('Correct errors and resubmit the whole batch', 'Hataları düzeltip paketin tamamını yeniden gönderin'),
    expired: tr('Expired', 'Süresi doldu'),
    applied: tr('Approved for publication', 'Yayın için onaylandı'),
    reversed: tr('Reversal recorded · check held rows', 'Geri alma kaydedildi · bekleyen satırları kontrol edin'),
  };
  const selected = c.req.query('batch');
  const before = c.req.query('before');
  const anchor = before
    ? store.db.get<{ created: number; seq: number }>(
        'SELECT created,rowid seq FROM migration_batch WHERE page=? AND binding=? AND id=?',
        [a.page, a.binding, before]
      )
    : undefined;
  check(before === undefined || anchor, 404);
  const batches = store.db.all<Batch>(
    'SELECT id,source,state,expires FROM migration_batch WHERE page=? AND binding=? AND (created,rowid)<(?,?) ORDER BY created DESC,rowid DESC LIMIT 26',
    [a.page, a.binding, anchor?.created ?? Number.MAX_SAFE_INTEGER, anchor?.seq ?? Number.MAX_SAFE_INTEGER]
  );
  const more = batches.length > 25;
  if (more) batches.pop();
  const expired = (b: Batch) => b.state === 'staged' && b.expires <= store.now;
  const links = batches
    .map(
      (b) =>
        '<li>' +
        link(
          c,
          target(a.page) + '&batch=' + b.id,
          b.source + ' · ' + b.id + ' · ' + state[expired(b) ? 'expired' : b.state]
        ) +
        '</li>'
    )
    .join('');
  let detail = '';
  if (selected) {
    const b = store.db.get<Batch>('SELECT * FROM migration_batch WHERE page=? AND binding=? AND id=?', [
      a.page,
      a.binding,
      selected,
    ]);
    check(b, 404);
    if (expired(b)) b.state = 'expired';
    const rows = b.state === 'staged' ? preview(b) : [];
    const lines = batchItems(store, b.id)
      .map((i) => {
        const copy = rows[i.position - 1];
        const text = copy
          ? Object.entries(copy.text)
              .map(([lang, value]) => '<p lang="' + esc(lang) + '">' + esc(lang) + ' · ' + esc(value) + '</p>')
              .join('')
          : '';
        const decision = i.error
          ? esc(errors[i.error] ?? i.error)
          : i.held
            ? tr('Changed since import. Review manually.', 'Aktarımdan sonra değişmiş. Elle kontrol edin.')
            : esc(i.report ?? '');
        return (
          '<li>' +
          esc(i.external ?? '—') +
          ' · ' +
          esc(i.service ?? '—') +
          ' · ' +
          (i.published ? stamp(i.published) : '—') +
          ' ' +
          decision +
          text +
          '</li>'
        );
      })
      .join('');
    const command = base + hidden('batch', b.id) + hidden('digest', b.digest);
    const apply =
      b.state === 'staged' && a.active && b.context === a.context && b.author !== user.id && b.expires > store.now;
    const stale = b.state === 'staged' && b.context !== a.context;
    const action = stale
      ? '<p>' +
        tr(
          'The page or team has changed. Preview this file again.',
          'Sayfa veya ekip değişti. Dosyayı tekrar önizleyin.'
        ) +
        '</p>'
      : apply
        ? form(c, path, command + button(tr('Approve and publish', 'Onayla ve yayımla'), 'apply'), user)
        : b.state === 'applied'
          ? form(
              c,
              path,
              command + button(tr('Reverse unchanged reports', 'Değişmeyen kayıtları geri al'), 'reverse', true),
              user
            )
          : '';
    detail =
      '<section><h2>' +
      esc(state[b.state]) +
      '</h2><p>' +
      esc(b.source) +
      ' · ' +
      esc(b.evidence) +
      ' · ' +
      esc(b.id) +
      '</p><code>' +
      esc(b.digest) +
      '</code><p>' +
      b.occupied +
      ' + ' +
      b.rows +
      ' / ' +
      archiveLimit +
      ' · ' +
      (b.state === 'staged' ? stamp(b.expires) : stamp(b.created)) +
      '</p><ol>' +
      lines +
      '</ol>' +
      action +
      '</section>';
  }
  return (
    detail +
    '<section><h2>' +
    tr('Import history', 'Geçmişi içe aktar') +
    '</h2><p>' +
    explanation +
    '</p><p>' +
    a.occupied +
    ' / ' +
    archiveLimit +
    ' ' +
    usage +
    ' · ' +
    a.days +
    ' ' +
    tr('days', 'gün') +
    '</p><details><summary>' +
    tr('Service keys for the JSON file', 'JSON dosyasında kullanılacak hizmet anahtarları') +
    '</summary><ul>' +
    catalog +
    '</ul></details><details><summary>' +
    tr('JSON example', 'JSON örneği') +
    '</summary><pre>' +
    esc(sample) +
    '</pre></details><p id="format">' +
    tr(
      'Use UTC milliseconds. Maximum 25 rows and 48 KiB. Use letters, digits, dots, underscores and hyphens in references. Never paste subscriber details.',
      'UTC milisaniye kullanın. En fazla 25 satır ve 48 KiB. Referanslarda harf, rakam, nokta, alt çizgi ve tire kullanın. Abone bilgisi girmeyin.'
    ) +
    '</p>' +
    upload +
    (links ? '<h3>' + tr('Recent imports', 'Son aktarımlar') + '</h3><ul>' + links + '</ul>' : '') +
    (more ? link(c, target(a.page) + '&before=' + batches.at(-1)!.id, tr('Older batches', 'Önceki paketler')) : '') +
    '</section>'
  );
}
function files(c: Context, store: Store, user: Actor, a: Access) {
  const tr = t(c),
    base = fields(a);
  const after = c.req.query('exportAfter') || null;
  const range = exportRange(store, a, after);
  const first = link(c, target(a.page), tr('First file', 'İlk dosya'));
  if (!range) {
    c.status(409);
    return (
      '<p role="alert">' +
      tr(
        'This report range is no longer available. Start from the first file to review the current archive.',
        'Bu kayıt aralığı artık kullanılamıyor. Güncel arşivi incelemek için ilk dosyadan başlayın.'
      ) +
      '</p>' +
      first
    );
  }
  const start = range.rows[0],
    end = range.rows.at(-1);
  const summary =
    start && end
      ? tr('Reports in this file', 'Bu dosyadaki kayıt sayısı') +
        ' · ' +
        range.rows.length +
        ' · ' +
        stamp(start.published) +
        ' – ' +
        stamp(end.published) +
        '<br><code>' +
        esc(start.report) +
        '</code> – <code>' +
        esc(end.report) +
        '</code>'
      : tr(
          'No retained reports. This file includes settings and service keys.',
          'Saklanan kayıt yok. Bu dosyada ayarlar ve hizmet anahtarları var.'
        );
  const grants = store.db.all<Grant>(
    `SELECT * FROM migration_export WHERE page=? AND binding=? AND owner=? AND revoked=0 AND redeemed IS NULL AND expires>? ORDER BY created DESC,rowid DESC LIMIT 25`,
    [a.page, a.binding, a.r.owner, store.now]
  );
  const rows = grants
    .map((g) => {
      const approve = !g.reviewer && a.privacy && !a.owner,
        download = g.reviewer && a.owner;
      const current = g.context === a.context;
      const action = !current
        ? ''
        : approve
          ? button(tr('Approve export', 'Aktarımı onayla'), 'approve')
          : download
            ? button(tr('Download once', 'Bir kez indir'), 'download')
            : '';
      return form(
        c,
        path,
        base +
          hidden('grant', g.id) +
          hidden('digest', g.digest) +
          '<p>' +
          esc(g.purpose) +
          ' · ' +
          link(
            c,
            rangeTarget(a.page, g.afterReport),
            g.afterReport ? tr('After ', 'Şu kayıttan sonra ') + g.afterReport : tr('First file', 'İlk dosya')
          ) +
          ' · ' +
          (current
            ? g.reviewer
              ? tr('Approved', 'Onaylandı')
              : tr('Awaiting review', 'İnceleme bekliyor')
            : tr('Page changed. Request a new export.', 'Sayfa değişti. Yeniden dışa aktarma isteyin.')) +
          ' · ' +
          tr('Expires', 'Bitiş') +
          ' ' +
          stamp(g.expires) +
          '</p><code>' +
          esc(g.digest) +
          '</code>' +
          action +
          button(tr('Revoke', 'İptal et'), 'revoke', true),
        user
      );
    })
    .join('');
  return (
    '<section><h2>' +
    (a.owner
      ? tr('Export public content', 'Yayımlanan içeriği dışa aktar')
      : tr('Review export requests', 'Dışa aktarma taleplerini incele')) +
    '</h2><p>' +
    tr(
      'The JSON file includes approved page settings, service keys and retained reports.',
      'JSON dosyası onaylı sayfa ayarlarını, hizmet anahtarlarını ve saklanan kayıtları içerir.'
    ) +
    '</p><ol class="work-steps"><li>' +
    tr('The owner requests one file.', 'Sayfa sahibi tek bir dosya için talep oluşturur.') +
    '</li><li>' +
    tr(
      'A separate privacy reviewer approves within five minutes of the owner signing in. Keep both sessions open.',
      'Ayrı bir gizlilik sorumlusu, sahibin girişinden itibaren beş dakika içinde onay verir. İki oturumu da açık tutun.'
    ) +
    '</li><li>' +
    tr(
      'Within the same five minutes, the owner can download once. Keep the file private and delete it within 24 hours.',
      'Sayfa sahibi aynı beş dakika içinde dosyayı bir kez indirir. Dosyayı gizli tutun ve 24 saat içinde silin.'
    ) +
    '</li></ol><p>' +
    tr(
      `Each file contains up to ${exportLimit} reports, oldest first. Request and approve each file separately.`,
      `Her dosyada en eskiden başlayarak en fazla ${exportLimit} kayıt bulunur. Her dosyayı ayrı ayrı isteyin ve onaylayın.`
    ) +
    '</p><p>' +
    summary +
    '</p>' +
    (after ? first + ' ' : '') +
    (range.next ? link(c, rangeTarget(a.page, range.next), tr('Next file', 'Sonraki dosya')) : '') +
    (a.owner
      ? form(
          c,
          path,
          base +
            hidden('context', a.context) +
            hidden('afterReport', after ?? '') +
            hidden('operation', randomToken(18)) +
            input(
              'purpose',
              tr('Reason for exporting', 'Dışa aktarma nedeni'),
              '',
              `required maxlength="100" placeholder="${tr('e.g. Moving the public archive', 'Örn. Herkese açık arşivi taşıma')}"`
            ) +
            button(tr('Request export', 'Dışa aktarma iste'), 'request'),
          user
        )
      : '') +
    (rows
      ? '<h3>' + tr('Export requests', 'Dışa aktarma talepleri') + '</h3>' + rows
      : a.owner
        ? ''
        : '<p class="empty-panel">' + tr('No requests to review.', 'İnceleme bekleyen talep yok.') + '</p>') +
    '</section>'
  );
}
function consent(c: Context, store: Store, user: Actor, a: Access) {
  const tr = t(c);
  const results = store.db.all<{ source: string; result: string }>(
    'SELECT source,result FROM migration_consent WHERE page=? AND binding=? ORDER BY recorded DESC,rowid DESC LIMIT 10',
    [a.page, a.binding]
  );
  return (
    '<section><h2>' +
    tr('Review subscriber consent', 'Abone iznini incele') +
    '</h2><p>' +
    tr(
      'Use references only. No addresses or subscriptions transfer. Each subscriber must confirm a new opt-in for this page.',
      'Yalnız referans girin. Adres veya abonelik taşınmaz. Her abone bu sayfa için yeniden onay vermelidir.'
    ) +
    '</p>' +
    form(
      c,
      path,
      fields(a) +
        referenceInput(c, 'source', tr('Source ID', 'Kaynak kimliği'), 'subscriptions-1') +
        referenceInput(c, 'evidence', tr('Optional consent reference', 'Varsa izin referansı'), 'consent-14', false) +
        button(tr('Assess evidence', 'Kanıtı değerlendir'), 'assess'),
      user
    ) +
    '<ul>' +
    results
      .map(
        (row) =>
          '<li>' +
          esc(row.source) +
          ' · ' +
          (row.result === 'missing'
            ? tr('Missing evidence', 'Kanıt yok')
            : tr('New opt-in required', 'Yeni onay gerekli')) +
          '</li>'
      )
      .join('') +
    '</ul></section>'
  );
}

export function migrationRoutes(management: Hono, _admin: Hono, store: Store) {
  if (!store.config.operations) return;
  management.get(path, (c) => {
    const user = account(c, store, 'management'),
      tr = t(c);
    const id = c.req.query('id');
    if (!id) return c.html(page(c, 'management', tr('Data transfer', 'Veri aktarımı'), list(c, store, user), user));
    const a = migrationAccess(store, id, user);
    const message = tr(
      'Complete each action within five minutes of signing in. Signing out cancels pending requests.',
      'Her işlemi giriş yaptıktan sonra beş dakika içinde tamamlayın. Çıkış yapmak bekleyen talepleri iptal eder.'
    );
    const parts = [
      { id: 'import', label: tr('Import history', 'İçe aktar'), html: a.publisher ? importer(c, store, user, a) : '' },
      {
        id: 'export',
        label: tr('Exports', 'Dışa aktarım'),
        html: a.owner || a.privacy ? files(c, store, user, a) : '',
      },
      { id: 'consent', label: tr('Consent', 'Abone izinleri'), html: a.privacy ? consent(c, store, user, a) : '' },
    ].filter((part) => part.html);
    const content =
      `<div class="work-toolbar">${link(c, path, tr('← All pages', '← Tüm sayfalar'))}
       ${parts.length > 1 ? '<div>' + parts.map((part) => `<a href="#transfer-${part.id}">${part.label}</a>`).join('') + '</div>' : ''}</div>
       <p class="work-notice">${message}</p>` +
      parts
        .map((part) => `<div id="transfer-${part.id}" class="transfer-block" tabindex="-1">${part.html}</div>`)
        .join('');
    return c.html(page(c, 'management', a.r.host, content, user));
  });
  management.post(path, async (c) => {
    account(c, store, 'management');
    const f = await body(c, 160 * 1024),
      actor = account(c, store, 'management', f),
      id = field(f, 'id'),
      action = field(f, 'action');
    freshActor(store, actor);
    store.limit('migration', actor.id, 60);
    const execute = () =>
      store.db.transaction(() => {
        const a = migrationAccess(store, id, actor);
        check(field(f, 'claim') === a.alias, 409);
        check(!store.onHold() || ['reverse', 'revoke'].includes(action), 503);
        if (['stage', 'apply', 'reverse'].includes(action)) return { batch: history(store, a, actor, f) };
        if (action === 'assess') {
          assess(store, a, actor, f);
          return {};
        }
        return { file: fileAction(store, a, actor, f) };
      });
    let response;
    try {
      response = execute();
    } catch (error) {
      if (!(error instanceof AppError) || action !== 'stage' || ![400, 413, 422].includes(error.status)) throw error;
      const tr = t(c);
      const message =
        error.status === 413
          ? tr(
              'The JSON must fit within 48 KiB. Split the file into smaller batches.',
              'JSON boyutu en fazla 48 KiB olabilir. Dosyayı daha küçük paketlere bölün.'
            )
          : error.status === 400
            ? tr(
                'Check the JSON syntax and remove duplicate keys.',
                'JSON biçimini kontrol edin ve yinelenen anahtarları kaldırın.'
              )
            : tr(
                'Check both references and the example format. Include one to 25 reports.',
                'İki referansı ve örnekteki JSON biçimini kontrol edin. 1 ile 25 arasında kayıt ekleyin.'
              );
      return c.html(
        page(
          c,
          'management',
          tr('Review the import', 'İçe aktarımı kontrol edin'),
          `<p role="alert">${message}</p>${link(c, target(id), tr('Return to data transfer', 'Veri aktarımına dön'), true)}`,
          actor
        ),
        error.status as 400 | 413 | 422
      );
    }
    if (response.file) {
      c.header('Content-Type', 'application/json; charset=utf-8');
      c.header('Content-Disposition', 'attachment; filename="public-history.json"');
      return c.body(response.file);
    }
    const location = action === 'request' ? rangeTarget(id, field(f, 'afterReport')) : target(id);
    return c.redirect(url(c, location + (response.batch ? '&batch=' + response.batch : '')), 303);
  });
}
