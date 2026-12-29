import { views } from '../management-ui.ts';
import type { Context } from 'hono';
import { randomToken } from '../../lib/crypto.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { button, check, form, hidden, input, contentLanguage, lang, link, minute, t, url, type Actor, type Store } from '../core.ts';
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
function replyLanguage(locale: string) {
  return locale === 'tr' ? 'Türkçe' : 'English';
}
function select(name: string, label: string, options: string[][], value = '') {
  return `<label>${esc(label)}<select name="${name}"${name === 'topic' ? ' required' : ''}${name === 'priority' ? ' aria-describedby="priority-hint"' : ''}>${options
    .map(([id, text]) => `<option value="${esc(id!)}"${value === id ? ' selected' : ''}>${esc(text!)}</option>`)
    .join('')}</select></label>`;
}
function message(c: Context, draft?: URLSearchParams, key = 'message') {
  const tr = t(c);
  const label =
    key === 'note'
      ? tr('Staff only · reason and next action', 'Sadece personel · gerekçe ve sonraki adım')
      : tr('Message', 'Mesaj');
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
function compose(c: Context, domains: ReturnType<typeof customerDomains>, user: Actor, draft?: URLSearchParams) {
  const tr = t(c),
    labels = names(c);
  if (!domains.length)
    return `<section class="work-panel"><h2>${tr('When can I open a case?', 'Ne zaman talep oluşturabilirim?')}</h2>
       <p>${tr('You need access to a platform. For a new application, check its review status. If a teammate invited you, check your invitations.', 'Talep oluşturmak için bir platforma erişiminiz olmalı. Başvuru yaptıysanız inceleme durumuna, bir ekibe katılacaksanız davetlerinize bakın.')}</p>
       <div class="work-actions">${link(c, '/applications', tr('Applications', 'Başvurular'))}${link(c, '/team?view=mine', tr('My invitations', 'Davetlerim'))}</div></section>`;
  const requested = draft ? undefined : c.req.query('for');
  const focused = domains.filter((d) => d.domain === requested);
  const available = focused.length ? focused : domains;
  const single = available.length === 1 ? available[0] : undefined;
  const options = available.flatMap((d) =>
    categories
      .filter((k) => (k === 'billing' || k === 'privacy' ? d[k] : d.general))
      .map((k) => [
        k + '/' + d.domain + '/' + d.page,
        single ? labels[k] : labels[k] + ' · ' + (d.host ?? d.domain),
      ])
  );
  const selection = draft?.get('topic') ?? (draft ? draft.get('category') + '/' + draft.get('scope') : '');
  const title = tr('Open a case', 'Destek talebi oluştur');
  const scope =
    focused.length || single
      ? `<div class="work-toolbar"><strong>${esc(single?.host ?? available[0]!.domain)}</strong>
      ${available.length < domains.length ? link(c, '/support', tr('All platforms', 'Tüm platformlar')) : ''}</div>`
      : '';
  const incidents = tr(
    'Include when the problem started, which page or service was affected and what you tried.',
    'Sorunun ne zaman başladığını, etkilenen sayfa veya hizmeti ve denediğiniz adımları yazın.'
  );
  return (
    `<section id="new-case" tabindex="-1"><h2>${title}</h2>
     ${requested && !focused.length ? `<p class="work-notice">${tr('That platform is unavailable. Check the platform before sending your case.', 'Seçilen platforma ulaşılamıyor. Talebinizi göndermeden önce platformu kontrol edin.')}</p>` : ''}
     ${scope}<p>${tr(
       'Describe what happened and who was affected. Only you and assigned staff can read this thread. Omit passwords, personal details and subscriber data.',
       'Ne olduğunu ve kimlerin etkilendiğini açıklayın. Yazışmayı yalnızca siz ve görevlendirilen ekip üyesi okuyabilir. Şifre, kişisel bilgi veya abone verisi paylaşmayın.'
     )}</p>` +
    command(
      c,
      user,
      select(
        'topic',
        single ? tr('Support topic', 'Destek konusu') : tr('Topic and platform', 'Konu ve platform'),
        [['', tr('Choose a topic', 'Konu seçin')], ...options],
        selection
      ) +
        '<div class="case-options">' +
        select(
          'priority',
          tr('Priority', 'Öncelik'),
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
          draft?.get('locale') ?? contentLanguage(c)
        ) +
        '</div><small id="priority-hint">' +
        tr(
          'Choose Urgent if visitors cannot reach the page or your team cannot post an active incident.',
          'Ziyaretçiler sayfaya ulaşamıyorsa veya devam eden kesintiyi duyuramıyorsanız Acil seçin.'
        ) +
        '</small>' +
        input(
          'subject',
          tr('Subject', 'Konu başlığı'),
          draft?.get('subject')?.slice(0, 100),
          'required maxlength="100" placeholder="' +
            tr('e.g. My page is waiting for DNS verification', 'Örn. Sayfam DNS doğrulaması bekliyor') +
            '"'
        ) +
        `<label>${tr('Message', 'Mesaj')}<textarea required name="message" rows="5" aria-describedby="case-hint" maxlength="3000">${esc(draft?.get('message')?.slice(0, 3000) ?? '')}</textarea></label>
         <small id="case-hint">${incidents}</small>` +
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
    domain: c.req.query('domain')?.trim().toLowerCase() ?? '',
    reference: c.req.query('reference')?.trim() ?? '',
    after: c.req.query('after') ?? '',
  };
  const rows = list(store, user, f);
  const filtered = !!(f.domain || f.reference || f.state || f.after);
  const filters =
    `<details class="case-filters"${filtered ? ' open' : ''}><summary>${tr('Filter cases', 'Talepleri filtrele')}</summary>
    <form method="get" action="/support">` +
    hidden('lang', lang(c)) +
    input('domain', tr('Platform domain', 'Platform alan adı'), f.domain, 'maxlength="238" autocapitalize="none"') +
    input(
      'reference',
      tr('Reference starts with', 'Talep numarasının başlangıcı'),
      f.reference,
      String.raw`maxlength="24" autocapitalize="none" pattern="[a-zA-Z0-9_\-]*"`
    ) +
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
    '</button></form>' +
    (filtered ? link(c, '/support', tr('Clear filters', 'Filtreleri temizle')) : '') +
    '</details>';
  const items = rows
    .slice(0, 25)
    .map((r) => {
      const canRead = !staff || r.assignee === user.id;
      const scope = r.domain + ' · ' + labels[r.category];
      const title = r.subject ? store.open('support/subject/' + r.id, r.subject) : scope;
      const messages = tr('Messages ' + r.publicVersion, r.publicVersion + ' mesaj');
      const claim =
        staff && !r.assignee
          ? command(
              c,
              user,
              hidden('purpose', r.category) + button(tr('Take this case for 30 min', 'Talebi 30 dk üstlen'), 'claim'),
              r
            )
          : '';
      return `<section class="case-row"><h2>${canRead ? link(c, threadPath(r, staff), title) : esc(title)}</h2>
   <small>${r.subject ? esc(scope) + ' · ' : ''}<span class="case-id">${esc(r.id)}</span></small>
   <p><strong>${labels[r.state]}</strong> · ${labels[r.priority]} · ${replyLanguage(r.locale)} · ${messages}</p>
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
  const domains = staff ? [] : customerDomains(store, user.id);
  const editor = staff ? '' : compose(c, domains, user, draft);
  if (!staff && !filtered && !items) return editor;
  const create =
    domains.length && !draft ? `<a class="button" href="#new-case">${tr('New case', 'Yeni talep')}</a>` : '';
  const empty = filtered
    ? tr(
        'No matching cases. Change or clear your filters.',
        'Eşleşen talep yok. Filtreleri değiştirin veya temizleyin.'
      )
    : tr(
        'No cases yet. New requests for your platforms will appear here.',
        'Henüz talep yok. Sorumlu olduğunuz platformlara gelen yeni talepler burada görünecek.'
      );
  const queueUrl = (state: string) =>
    '/support?' + new URLSearchParams({ domain: f.domain, reference: f.reference, state });
  const quick = staff
    ? views(c, tr('Case queues', 'Talep kuyrukları'), [
        [queueUrl(''), tr('All cases', 'Tüm talepler'), !f.state],
        [queueUrl('open'), labels.open, f.state === 'open'],
        [queueUrl('assigned'), labels.assigned, f.state === 'assigned'],
        [queueUrl('overdue'), labels.overdue, f.state === 'overdue'],
        [queueUrl('escalated'), tr('Escalated', 'İletildi'), f.state === 'escalated'],
      ])
    : '';
  const queue =
    quick +
    `<div class="case-tools">${create}${filters}</div>${items || '<p class="empty-panel">' + empty + '</p>'}${next}`;
  return draft || (!staff && domains.some((d) => d.domain === c.req.query('for'))) ? editor + queue : queue + editor;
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
const messageLimit = 25;

function latestPage(total: number) {
  return Math.floor((total - 1) / messageLimit) * messageLimit;
}

export function threadPath(
  r: Pick<Ticket, 'id' | 'publicVersion'>,
  staff: boolean,
  after = latestPage(r.publicVersion)
) {
  const path = '/support?id=' + r.id;
  if (!after) return path;
  const file = Math.floor(after / transcriptLimit) * transcriptLimit;
  return path + '&after=' + after + (!staff && file ? '&exportAfter=' + file : '');
}

function threadPages(c: Context, r: Ticket, staff: boolean, after: number) {
  if (r.publicVersion <= messageLimit) return '';
  const tr = t(c);
  const jump = (offset: number, label: string) =>
    `<a href="${esc(url(c, threadPath(r, staff, offset)))}#messages">${esc(label)}</a>`;
  const end = Math.min(after + messageLimit, r.publicVersion);
  const latest = latestPage(r.publicVersion);
  return `<nav aria-labelledby="messages"><small>${after + 1}–${end} / ${r.publicVersion}</small>
    ${after ? jump(Math.max(0, after - messageLimit), tr('Previous messages', 'Önceki mesajlar')) : ''}
    ${end < latest ? jump(end, tr('Next messages', 'Sonraki mesajlar')) : ''}
    ${end < r.publicVersion ? jump(Math.max(latest, end), tr('Latest messages', 'Son mesajlar')) : ''}</nav>`;
}

export function detail(c: Context, store: Store, user: Actor, id: string, draft?: URLSearchParams) {
  const r = ticket(store, user, id),
    staff = user.portal === 'admin';
  if (staff) assigned(store, r, user);
  const tr = t(c),
    labels = names(c);
  const after = draft ? latestPage(r.publicVersion) : Number(c.req.query('after') ?? (staff ? 0 : exportOffset(c, r)));
  check(Number.isSafeInteger(after) && after >= 0 && after < r.publicVersion);
  const rows = transcript(store, r, user, after, messageLimit);
  const finished = r.state === 'closed' || r.state === 'resolved';
  const guidance = {
    waiting: tr(
      'Next step · the author replies with the requested details. The response clock is paused.',
      'Destek ekibi talep sahibinden bilgi bekliyor. Yanıt süresi duraklatıldı.'
    ),
    investigating: tr(
      'Next step · support investigates and shares progress before the target.',
      'Destek ekibi sorunu inceliyor. Belirtilen süre içinde bilgi verecek.'
    ),
    resolved: tr('Check the resolution and reopen if needed.', 'Çözümü kontrol edin ve gerekirse yeniden açın.'),
    closed: tr('Reopen with new details if the issue returns.', 'Sorun tekrarlanırsa yeni bilgilerle yeniden açın.'),
    open: tr('Next step · support reviews the request.', 'Talep alındı. Destek ekibi inceleyecek.'),
    assigned: tr(
      'Next step · support replies before the target.',
      'Destek ekibi talebi üstlendi. Belirtilen süre içinde yanıt verecek.'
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
  const activity: Record<string, string> = {
    open: tr('Case opened', 'Talep açıldı'),
    reply: tr('Reply', 'Yanıt'),
    reopen: tr('Reopened', 'Yeniden açıldı'),
    resolve: labels.resolved,
    close: labels.closed,
    wait: labels.waiting,
    investigate: labels.investigating,
  };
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
    `<section class="case-thread"><h2>${esc(store.open('support/subject/' + id, r.subject))}</h2>
    <small>${esc(r.domain)} · ${labels[r.category]} · <span class="case-id">${esc(id)}</span></small>
    <p><strong>${labels[r.state]}</strong> · ${labels[r.priority]} · ${replyLanguage(r.locale)}</p>
    ${timing(c, store, r)}<small>${tr('Pilot calendar · Weekdays 09:00–17:00 UTC', 'Pilot takvimi · Hafta içi 09:00–17:00 UTC')}</small>
    ${inquiry ? '<p>' + tr('Linked inquiry', 'Bağlı ileti') + ' · ' + esc(inquiry.contact) + '</p>' : ''}
    ${notice ? '<p>' + tr('Latest reply', 'Son yanıt') + ' · ' + stamp(notice.at) + '</p>' : ''}
    <p>${guidance[r.state]}</p><h3 id="messages">${tr('Shared history', 'Paylaşılan yazışma')} · ${r.publicVersion}</h3>` +
    threadPages(c, r, staff, after) +
    rows
      .map(
        (
          m
        ) => `<article><small><strong>${m.author === 'support' ? tr('Support', 'Destek') : tr('Customer', 'Müşteri')}</strong> · ${stamp(m.at)} · ${activity[m.action]}</small>
     <p class="verbatim">${esc(m.body)}</p></article>`
      )
      .join('') +
    (actions.length
      ? command(
          c,
          user,
          message(c, draft) +
            audience +
            '<div class="row">' +
            actions.map((k, i) => button(labels[k], k, i > 0)).join('') +
            '</div>',
          r
        )
      : '') +
    '</section>' +
    (staff ? staffActions(c, store, user, r, draft) : customerActions(c, store, user, r))
  );
}
