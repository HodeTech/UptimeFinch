import type { Context } from 'hono';
import { randomToken } from '../../lib/crypto.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { button, check, form, hidden, input, lang, link, minute, t, url, type Actor, type Store } from '../core.ts';
import {
  assigned,
  categories,
  customerDomains,
  inactiveDue,
  list,
  notes,
  recipient,
  staffAccess,
  states,
  ticket,
  transcript,
  transcriptLimit,
  transcriptRange,
  type Summary,
  type Ticket,
} from './model.ts';

function names(c: Context) {
  const tr = t(c);
  return {
    service: tr('Service', 'Hizmet'),
    access: tr('Access', 'Erişim'),
    billing: tr('Billing', 'Faturalama'),
    privacy: tr('Privacy', 'Gizlilik'),
    closure: tr('Account closure', 'Hesap kapatma'),
    urgent: tr('Urgent', 'Acil'),
    normal: tr('Normal', 'Normal'),
    open: tr('Open', 'Açık'),
    assigned: tr('Assigned', 'Atandı'),
    waiting: tr('Waiting for customer', 'Müşteri yanıtı bekleniyor'),
    investigating: tr('Investigating', 'İnceleniyor'),
    resolved: tr('Resolved', 'Çözüldü'),
    closed: tr('Closed', 'Kapalı'),
    overdue: tr('Overdue', 'Gecikmiş'),
    reply: tr('Reply', 'Yanıtla'),
    reopen: tr('Reopen', 'Yeniden aç'),
    close: tr('Close', 'Kapat'),
    resolve: tr('Resolve', 'Çöz'),
    investigate: tr('Wait for platform', 'Platformu bekle'),
    wait: tr('Ask customer', 'Müşteriye sor'),
    note: tr('Save private note', 'Özel not kaydet'),
    escalate: tr('Escalate to incident review', 'Olay incelemesine ilet'),
  };
}
function select(name: string, label: string, options: string[][], value = '') {
  return `<label>${esc(label)}<select name="${name}"${name === 'topic' ? ' required' : ''}>${options
    .map(([id, text]) => `<option value="${esc(id!)}"${value === id ? ' selected' : ''}>${esc(text!)}</option>`)
    .join('')}</select></label>`;
}
function message(c: Context, draft?: URLSearchParams, key = 'message') {
  const tr = t(c);
  const label =
    key === 'note'
      ? tr('Staff only · reason and next action', 'Sadece personel · gerekçe ve sonraki adım')
      : tr('Message · describe the impact and next step', 'Mesaj · etkiyi ve sonraki adımı açıklayın');
  return `<label>${label}<textarea required name="${key}" rows="5" maxlength="3000">${esc(draft?.get(key)?.slice(0, 3000) ?? '')}</textarea></label>`;
}
function command(c: Context, user: Actor, fields: string, r?: Pick<Ticket, 'id' | 'version' | 'publicVersion'>) {
  return form(
    c,
    '/support',
    hidden('operation', randomToken(18)) +
      (r ? hidden('id', r.id) + hidden('version', user.portal === 'admin' ? r.version : r.publicVersion) : '') +
      fields,
    user
  );
}
function compose(c: Context, store: Store, user: Actor, draft?: URLSearchParams) {
  const tr = t(c),
    labels = names(c);
  const domains = customerDomains(store, user.id);
  if (!domains.length)
    return (
      `<p>${tr('For questions before approval, open your application.', 'Onay öncesi sorular için başvurunuzu açın.')}</p>` +
      link(c, '/applications', tr('Applications', 'Başvurular'))
    );
  const options = domains.flatMap((d) =>
    categories
      .filter((k) => (k !== 'billing' && k !== 'privacy') || d[k])
      .map((k) => [k + '/' + d.domain + '/' + d.page, (d.host ?? d.domain) + ' · ' + labels[k]])
  );
  const selection = draft?.get('topic') ?? (draft ? draft.get('category') + '/' + draft.get('scope') : '');
  const title = tr('Open a case', 'Destek talebi oluştur');
  return (
    `<section><h2>${title}</h2><p>${tr(
      'Use plain text. Remove secrets, personal information and subscriber data. Only you and assigned staff can read this thread.',
      'Düz metin kullanın. Gizli bilgileri, kişisel bilgileri ve abone verilerini çıkarın. Yazışmayı sadece siz ve atanan personel okuyabilir.'
    )}</p>` +
    command(
      c,
      user,
      select(
        'topic',
        tr('Platform or page and topic', 'Platform veya sayfa ve konu'),
        [['', tr('Choose where to open the case', 'Talep için bir konu ve kapsam seçin')], ...options],
        selection
      ) +
        select(
          'priority',
          tr('Impact', 'Etki'),
          ['normal', 'urgent'].map((k) => [k, k === 'normal' ? labels.normal : labels.urgent]),
          draft?.get('priority') ?? ''
        ) +
        select(
          'locale',
          tr('Reply language', 'Yanıt dili'),
          [
            ['en', 'English'],
            ['tr', 'Türkçe'],
          ],
          draft?.get('locale') ?? lang(c)
        ) +
        input(
          'subject',
          tr('Service and issue', 'Hizmet ve sorun'),
          draft?.get('subject')?.slice(0, 100),
          'required maxlength="100"'
        ) +
        message(c, draft) +
        `<details><summary>${tr('Link a previous inquiry (optional)', 'Önceki iletiyi bağla (isteğe bağlı)')}</summary>
    <p>${tr(
      'Use your original receipt and the same verified address. The case will record the link without copying the inquiry.',
      'İlk alındı belgenizi ve aynı doğrulanmış adresi kullanın. Talepte ileti kopyalanmadan bağlantı kaydedilir.'
    )}</p>` +
        input('contact', tr('Inquiry reference', 'İleti referansı'), '', 'maxlength="24"') +
        input(
          'proof',
          tr('Single-use code', 'Tek kullanımlık kod'),
          '',
          'maxlength="32" autocomplete="off" type="password"'
        ) +
        '</details>' +
        button(title, 'open')
    ) +
    '</section>'
  );
}
const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
function timing(c: Context, store: Store, r: Ticket | Summary) {
  const tr = t(c);
  const elapsed = (end: number) => Math.floor((end - r.opened) / minute) + ' ' + tr('min', 'dk');
  return `<small>${tr('Opened', 'Başlangıç')} ${stamp(r.opened)} · ${tr('Age', 'Geçen süre')} ${elapsed(r.closed ?? store.now)}
  ${r.resolved !== null ? ' · ' + tr('Time to resolution', 'Çözüm süresi') + ' ' + elapsed(r.resolved) : ''}
  ${r.due === inactiveDue ? '' : ' · ' + tr('Response due', 'Yanıt hedefi') + ' ' + stamp(r.due) + (r.due <= store.now ? ' · ' + names(c).overdue : '')}</small>`;
}
export function queue(c: Context, store: Store, user: Actor, draft?: URLSearchParams) {
  const tr = t(c),
    labels = names(c);
  const staff = user.portal === 'admin';
  const f = {
    state: c.req.query('state') ?? '',
    domain: c.req.query('domain') ?? '',
    reference: c.req.query('reference') ?? '',
    after: c.req.query('after') ?? '',
  };
  const rows = list(store, user, f);
  const filters =
    `<form method="get" action="/support">` +
    hidden('lang', lang(c)) +
    input('domain', tr('Platform', 'Platform'), f.domain, 'maxlength="238"') +
    input('reference', tr('Reference starts with', 'Referans başlangıcı'), f.reference, 'maxlength="24"') +
    select(
      'state',
      tr('State', 'Durum'),
      [
        ['', tr('All', 'Tümü')],
        ['overdue', labels.overdue],
        ...(staff ? [['escalated', tr('Escalated', 'İletildi')]] : []),
        ...states.map((k) => [k, labels[k]]),
      ],
      f.state
    ) +
    '<button>' +
    tr('Filter', 'Filtrele') +
    '</button></form>';
  const items = rows
    .slice(0, 25)
    .map((r) => {
      const canRead = !staff || r.assignee === user.id;
      const title = r.domain + ' · ' + labels[r.category] + ' · ' + r.id;
      const claim =
        staff && !r.assignee
          ? command(
              c,
              user,
              hidden('purpose', r.category) + button(tr('Take this case for 30 min', 'Talebi 30 dk üstlen'), 'claim'),
              r
            )
          : '';
      return `<section><h3>${canRead ? link(c, '/support?id=' + r.id, title) : esc(title)}</h3>
   <p>${labels[r.state]} · ${labels[r.priority]} · ${esc(r.locale)} · ${tr('Messages', 'Mesajlar')} ${r.publicVersion}</p>
   ${r.notice ? '<p>' + tr('Latest reply', 'Son yanıt') + ' · ' + stamp(r.notice) + '</p>' : ''}
   ${r.escalated ? '<p>' + tr('Incident review requested', 'Olay incelemesi istendi') + ' · ' + stamp(r.escalated) + '</p>' : ''}
   ${r.assignee ? '<p>' + tr('Assigned to', 'Görevli') + ' · ' + esc(r.assigneeName ?? r.assignee) + '</p>' : ''}
   ${timing(c, store, r)}${claim}</section>`;
    })
    .join('');
  const last = rows[24];
  const next =
    last && rows.length > 25
      ? link(c, '/support?' + new URLSearchParams({ ...f, after: last.due + '.' + last.id }), tr('Next', 'Sonraki'))
      : '';
  return (
    filters +
    (items || '<p>' + tr('No cases in this view.', 'Bu görünümde talep yok.') + '</p>') +
    next +
    (staff ? '' : compose(c, store, user, draft))
  );
}
function exportOffset(c: Context, r: Ticket) {
  const offset = Number(c.req.query('exportAfter') ?? 0);
  return Number.isSafeInteger(offset) && offset >= 0 && offset < r.publicVersion && offset % transcriptLimit === 0
    ? offset
    : 0;
}
function customerActions(c: Context, store: Store, user: Actor, r: Ticket) {
  const tr = t(c);
  const { after, next, total } = transcriptRange(r.publicVersion, exportOffset(c, r));
  const cursor = hidden('exportAfter', after);
  const jump = (start: number, label: string) => {
    const href = url(c, '/support?id=' + r.id + '&exportAfter=' + start);
    return `<a href="${esc(href)}#transcript">${esc(label)}</a>`;
  };
  const parts =
    total > transcriptLimit
      ? `<p>${tr('Messages in this file', 'Bu dosyadaki mesajlar')} · ${after + 1}–${next ?? total} / ${total}. ` +
        tr('Request each file separately.', 'Her dosyayı ayrı ayrı isteyin.') +
        '</p>' +
        (after ? jump(after - transcriptLimit, tr('Previous file', 'Önceki dosya')) + ' ' : '') +
        (next ? jump(next, tr('Next file', 'Sonraki dosya')) : '')
      : '';
  const grant = store.db.get<{ id: string; expires: number }>(
    `SELECT id,expires FROM support_export
 WHERE ticket=? AND actor=? AND version=? AND afterOrdinal=? AND session=? AND redeemed IS NULL AND expires>?
 ORDER BY expires DESC,rowid DESC LIMIT 1`,
    [r.id, user.id, r.publicVersion, after, user.sessionId!, store.now]
  );
  return (
    '<section id="transcript"><h2>' +
    tr('Transcript', 'Yazışma') +
    '</h2><p>' +
    tr(
      'Request and download in the same session within five minutes of verification. If time runs out, verify again and request a new transcript.',
      'Doğrulamadan sonraki beş dakika içinde aynı oturumda isteyin ve indirin. Süre dolarsa tekrar doğrulama yapıp yeni bir yazışma kopyası isteyin.'
    ) +
    '</p>' +
    parts +
    (grant
      ? '<p>' +
        tr('Expires', 'Bitiş') +
        ' ' +
        new Date(grant.expires).toISOString() +
        '</p>' +
        command(
          c,
          user,
          cursor + hidden('grant', grant.id) + button(tr('Download once', 'Bir kez indir'), 'download'),
          r
        )
      : command(c, user, cursor + button(tr('Request transcript', 'Yazışmayı iste'), 'export'), r)) +
    '</section>'
  );
}
function staffActions(c: Context, store: Store, user: Actor, r: Ticket, draft?: URLSearchParams) {
  const tr = t(c),
    labels = names(c);
  const a = assigned(store, r, user);
  const before = Number(c.req.query('before') ?? Number.MAX_SAFE_INTEGER);
  check(Number.isSafeInteger(before) && before > 0);
  const privateRows = notes(store, r, user, before);
  const next =
    privateRows.length > 25
      ? link(c, '/support?id=' + r.id + '&before=' + privateRows[24]!.revision, tr('Older notes', 'Önceki notlar'))
      : '';
  const staff = store.db
    .all<{ email: string; id: string }>(
      `SELECT p.id,p.email FROM principals p JOIN account_state a ON p.id=a.principal
   WHERE p.portal='admin' AND a.status='active' AND p.id<>? ORDER BY p.id`,
      [user.id]
    )
    .filter((p) => staffAccess(store, p.email, r.domain, r.category))
    .map((p) => [p.id, store.person(p.email)!.name]);
  return (
    `<section><h2>${tr('Private notes', 'Özel notlar')}</h2>
    <p>${tr(
      'For urgent operational failures, escalate and start the separate incident process. No alert is sent automatically.',
      'Acil hizmet sorunlarını iletin ve ayrıca olay sürecini başlatın. Otomatik uyarı gönderilmez.'
    )}</p>` +
    (r.escalated ? '<p>' + tr('Escalated', 'İletildi') + ' · ' + stamp(r.escalated) + '</p>' : '') +
    command(
      c,
      user,
      message(c, draft, 'note') + button(labels.note, 'note') + button(labels.escalate, 'escalate', true),
      r
    ) +
    privateRows
      .slice(0, 25)
      .map((n) => `<article><small>${stamp(n.at)}</small><p class="verbatim">${esc(n.body)}</p></article>`)
      .join('') +
    next +
    '</section><section><h2>' +
    tr('Assignment', 'Atama') +
    '</h2><p>' +
    labels[r.category] +
    ' · ' +
    tr('Access ends', 'Erişim bitişi') +
    ' ' +
    stamp(a.expires) +
    '</p>' +
    (staff.length
      ? command(
          c,
          user,
          select('target', tr('New assignee', 'Yeni görevli'), staff) + button(tr('Hand off', 'Devret'), 'handoff'),
          r
        )
      : '') +
    command(c, user, button(tr('End access', 'Erişimi bitir'), 'release', true), r) +
    '</section>'
  );
}
export function detail(c: Context, store: Store, user: Actor, id: string, draft?: URLSearchParams) {
  const r = ticket(store, user, id),
    staff = user.portal === 'admin';
  if (staff) assigned(store, r, user);
  const tr = t(c),
    labels = names(c);
  const after =
    !staff && draft && ['reply', 'reopen'].includes(draft.get('action') ?? '')
      ? Math.max(0, r.publicVersion - 25)
      : Number(c.req.query('after') ?? (staff ? 0 : exportOffset(c, r)));
  check(Number.isSafeInteger(after) && after >= 0);
  const rows = transcript(store, r, user, after);
  const next =
    rows.length > 25
      ? link(
          c,
          '/support?id=' +
            id +
            '&after=' +
            rows[24]!.ordinal +
            (staff ? '' : '&exportAfter=' + Math.floor(rows[24]!.ordinal / transcriptLimit) * transcriptLimit),
          tr('More messages', 'Diğer mesajlar')
        )
      : '';
  const finished = r.state === 'closed' || r.state === 'resolved';
  const guidance = {
    waiting: tr(
      'Next step · the author replies with the requested details. The response clock is paused.',
      'Sonraki adım · talep sahibi istenen bilgileri iletir. Yanıt süresi duraklatıldı.'
    ),
    investigating: tr(
      'Next step · support investigates and shares progress before the target.',
      'Sonraki adım · destek, hedef zamandan önce incelemeyi yapar ve bilgi verir.'
    ),
    resolved: tr('Check the resolution and reopen if needed.', 'Çözümü kontrol edin ve gerekirse yeniden açın.'),
    closed: tr('Reopen with new details if the issue returns.', 'Sorun tekrarlanırsa yeni bilgilerle yeniden açın.'),
    open: tr('Next step · support reviews the request.', 'Sonraki adım · destek talebi inceler.'),
    assigned: tr(
      'Next step · support replies before the target.',
      'Sonraki adım · destek hedef zamandan önce yanıtlar.'
    ),
  };
  const actions = staff
    ? r.state === 'closed'
      ? []
      : finished
        ? (['close'] as const)
        : (['reply', 'wait', 'investigate', 'resolve'] as const)
    : finished
      ? (['reopen'] as const)
      : (['reply'] as const);
  const audience = staff
    ? `<label><input type="checkbox" required name="audience" value="${recipient(store, r)}">
 ${tr('Visible to the author of this case', 'Bu talebin sahibine görünür')} · ${esc(r.domain)} · ${esc(id)}</label>`
    : '';
  const inquiry = store.db.get<{ contact: string }>('SELECT contact FROM support_link WHERE ticket=?', [id]);
  const notice =
    !staff &&
    store.db.get<{ at: number }>(
      'SELECT at FROM support_notice WHERE ticket=? AND recipient=? ORDER BY ordinal DESC LIMIT 1',
      [id, user.id]
    );
  return (
    link(c, '/support', tr('All cases', 'Tüm talepler')) +
    `<section><h2>${esc(store.open('support/subject/' + id, r.subject))}</h2>
    <p>${esc(r.domain)} · ${esc(id)} · ${labels[r.category]} · ${labels[r.state]} · ${labels[r.priority]} · ${esc(r.locale)}</p>
    ${timing(c, store, r)}<p>${esc(r.calendar)} · ${tr('Weekdays 09:00–17:00 UTC', 'Hafta içi 09:00–17:00 UTC')}</p>
    ${inquiry ? '<p>' + tr('Linked inquiry', 'Bağlı ileti') + ' · ' + esc(inquiry.contact) + '</p>' : ''}
    ${notice ? '<p>' + tr('Latest reply', 'Son yanıt') + ' · ' + stamp(notice.at) + '</p>' : ''}
    <p>${guidance[r.state]}</p><h3>${tr('Shared history', 'Paylaşılan yazışma')} · ${r.publicVersion}</h3>` +
    rows
      .slice(0, 25)
      .map(
        (
          m
        ) => `<article><small>${m.author === 'support' ? tr('Support', 'Destek') : tr('Customer', 'Müşteri')} · ${stamp(m.at)} · ${labels[m.action as keyof typeof labels]}</small>
     <p class="verbatim">${esc(m.body)}</p></article>`
      )
      .join('') +
    next +
    (actions.length
      ? command(c, user, message(c, draft) + audience + actions.map((k, i) => button(labels[k], k, i > 0)).join(''), r)
      : '') +
    '</section>' +
    (staff ? staffActions(c, store, user, r, draft) : customerActions(c, store, user, r))
  );
}
