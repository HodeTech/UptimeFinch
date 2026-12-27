import { destinationRow, views } from '../management-ui.ts';
import { limitMonitoring } from './monitoring-limit.ts';
import { AppError } from '../../lib/errors.ts';
import type { Context, Hono } from 'hono';
import { randomToken } from '../../lib/crypto.ts';
import { formatPercentOf } from '../../domain/m1/metrics.ts';
import { escapeHtml as esc } from '../../web/html.ts';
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
  page,
  t,
  url,
  type Actor,
  type Store,
} from '../core.ts';
import { actions, activeCaseSource, caseQuery, pendingReviewer, recovered, respond, type Detail } from './cases.ts';
import { monthHistory } from './history.ts';

const utc = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
function labels(c: Context) {
  const tr = t(c);
  return {
    impact: tr('Service impact', 'Hizmet etkisi'),
    coverage: tr('Coverage gap', 'Kapsama boşluğu'),
    sparse: tr('Failure in low traffic', 'Düşük trafikte hata'),
    open: tr('Unacknowledged', 'Onay bekliyor'),
    acknowledged: tr('Acknowledged', 'Üstlenildi'),
    mitigating: tr('Mitigating', 'Müdahale ediliyor'),
    watching: tr('Watching', 'İzleniyor'),
    closed: tr('Closed', 'Kapatıldı'),
  };
}
function stats(c: Context, store: Store, r: Detail) {
  const tr = t(c);
  const month = Date.parse(new Date(r.lastSlot).toISOString().slice(0, 7) + '-01T00:00:00Z');
  return (
    '<details><summary>' +
    tr('Monthly evidence', 'Aylık kanıtlar') +
    ' · ' +
    utc(month).slice(0, 7) +
    ' UTC</summary>' +
    (['observed', 'revised'] as const)
      .map((edition) => {
        const m = monthHistory(store, r.page, r.binding, r.key, month, edition);
        const unavailable = tr('Unknown', 'Bilinmiyor');
        if (!m.E) return '<p>' + tr('Outside observation period', 'Ölçüm dönemi dışında') + '</p>';
        const title = edition === 'observed' ? tr('As observed', 'İlk ölçüm') : tr('Revised', 'Düzeltilmiş');
        return (
          '<h3>' +
          title +
          '</h3><p>' +
          (m.provisional ? tr('Provisional', 'Geçici') : tr('Sealed', 'Kesinleşti')) +
          (m.partial ? ' · ' + tr('Partial period', 'Kısmi dönem') : '') +
          '</p><p>' +
          tr('Known / expected minutes', 'Bilinen / beklenen dakika') +
          ' ' +
          m.K +
          ' / ' +
          m.E +
          ' · ' +
          tr('Coverage', 'Kapsama') +
          ' ' +
          (m.E ? m.coverageDisplay : unavailable) +
          ' · ' +
          tr('Availability', 'Erişilebilirlik') +
          ' ' +
          (m.K ? m.observedAvailabilityDisplay : unavailable) +
          '</p><p>' +
          tr('Down / degraded / healthy / unknown', 'Kesinti / aksama / sağlıklı / bilinmeyen') +
          ' ' +
          [m.D, m.G, m.H, m.U].join(' / ') +
          '</p><p>' +
          tr('Successful requests', 'Başarılı istekler') +
          ' ' +
          m.ok +
          ' / ' +
          m.attempts +
          ' · ' +
          (m.attempts ? formatPercentOf(m.ok, m.attempts) : unavailable) +
          '</p>'
        );
      })
      .join('') +
    '</details>'
  );
}

function coordination(c: Context, store: Store, user: Actor, r: Detail) {
  const tr = t(c);
  const parent = store.db.get<{ coordinator: number; edition: number }>(
    'SELECT coordinator,edition FROM case_link WHERE child=? AND generation=?',
    [r.id, r.generation]
  );
  if (parent)
    return (
      '<p>' +
      tr('Coordinating case', 'Koordinasyon kaydı') +
      ' · #' +
      parent.coordinator +
      ' / ' +
      parent.edition +
      '</p>'
    );
  const children = store.db.all<{ child: number; generation: number }>(
    'SELECT child,generation FROM case_link WHERE coordinator=? AND edition=? ORDER BY child LIMIT 150',
    [r.id, r.generation]
  );
  if (children.length)
    return (
      '<p>' +
      tr('Linked cases', 'Bağlı kayıtlar') +
      ' · ' +
      children.map((child) => '#' + child.child + ' / ' + child.generation).join(', ') +
      '</p>'
    );
  if (r.closed !== null) return '';
  const now = store.now;
  const options = store.db.all<Detail>(
    caseQuery +
      ` AND i.page=? AND i.binding=? AND i.closed IS NULL AND i.id<>? AND ${activeCaseSource}
    AND NOT EXISTS(SELECT 1 FROM case_link l WHERE l.child=i.id AND l.generation=i.generation) ORDER BY i.id DESC LIMIT 150`,
    [r.page, r.binding, r.id, now, now, now]
  );
  if (!options.length) return '';
  return form(
    c,
    '/cases',
    hidden('id', r.id) +
      hidden('version', r.version) +
      hidden('operation', randomToken(18)) +
      '<label>' +
      tr('Coordinating case', 'Koordinasyon kaydı') +
      '<select required name="reference"><option value="">—</option>' +
      options
        .map(
          (o) =>
            '<option value="' +
            o.id +
            '-' +
            o.generation +
            '">#' +
            o.id +
            ' / ' +
            o.generation +
            ' · ' +
            esc(o.label) +
            ' · ' +
            labels(c)[o.symptom] +
            '</option>'
        )
        .join('') +
      '</select></label>' +
      button(tr('Link cases', 'Kayıtları bağla'), 'link', true),
    user
  );
}

function reviewPanel(
  c: Context,
  store: Store,
  user: Actor,
  r: Detail,
  submit: (v: string) => string,
  f?: URLSearchParams
) {
  const tr = t(c);
  const pending = pendingReviewer(store, r);
  const note = pending
    ? '<p>' +
      tr('Pending second review', 'İkinci inceleme bekleniyor') +
      ' · ' +
      esc(pending.name || '—') +
      ' · ' +
      esc(r.reference!) +
      ' · ' +
      tr('Until', 'Son tarih') +
      ' ' +
      utc(r.requested! + 1800000) +
      '</p>'
    : '';
  const retry = f?.get('action') === 'dismiss';
  const ref = retry ? (f.get('reference') ?? '') : (r.reference ?? '');
  const attrs =
    String.raw`required pattern="false-alert-[a-z0-9\-]{1,40}" placeholder="false-alert-abc"` +
    (retry ? ' aria-invalid="true" aria-describedby="case-error"' : '');
  const control =
    pending && user.id === r.reviewer
      ? ''
      : submit(
          input('reference', tr('Review reference', 'İnceleme referansı'), ref, attrs) +
            button(tr('Record review', 'İncelemeyi kaydet'), 'dismiss', true)
        );
  return (
    '<details' +
    (pending || retry ? ' open' : '') +
    '><summary>' +
    tr('Review a false alert', 'Yanlış alarmı incele') +
    '</summary><p>' +
    tr(
      'Two responders must confirm the same reference within 30 minutes while the evidence is unchanged.',
      'Kanıt değişmeden iki görevli aynı referansı 30 dakika içinde onaylamalı.'
    ) +
    '</p>' +
    note +
    control +
    '</details>'
  );
}

function controls(c: Context, store: Store, user: Actor, r: Detail, ready: boolean, f?: URLSearchParams) {
  if (r.closed !== null) return '';
  const tr = t(c);
  const send = (content: string) =>
    form(
      c,
      '/cases',
      hidden('id', r.id) + hidden('version', r.version) + hidden('operation', randomToken(18)) + content,
      user
    );
  const move = {
    acknowledged: tr('Take ownership', 'Üstlen'),
    mitigating: tr('Start mitigation', 'Müdahaleye başla'),
    watching: tr('Watch recovery', 'İyileşmeyi izle'),
    closed: tr('Confirm recovery and close', 'İyileşmeyi doğrula ve kapat'),
  };
  const buttons = actions[r.state]
    .filter((stage) => stage !== 'closed' || ready)
    .map((stage) => send(button(move[stage as keyof typeof move], stage)))
    .join('');
  const retry = f?.get('action') === 'draft';
  const draft =
    f?.get('draft') ??
    r.draft ??
    tr(
      'We are checking the impact on ' + r.label + '. Next update by ',
      'Hizmete etkisini inceliyoruz. Etkilenen hizmet ' + r.label + '. Sonraki güncelleme '
    ) +
      utc(r.checkpoint) +
      '.';
  return (
    buttons +
    reviewPanel(c, store, user, r, send, f) +
    '<details' +
    (retry ? ' open' : '') +
    '><summary>' +
    tr('Private draft', 'Özel taslak') +
    '</summary><p>' +
    tr(
      'For the response team only. Publication needs separate approval.',
      'Yalnızca müdahale ekibi görebilir. Yayın için ayrı onay gerekir.'
    ) +
    '</p>' +
    send(
      '<label>' +
        tr('Affected service', 'Etkilenen hizmet') +
        ' · ' +
        esc(r.label) +
        '<textarea required name="draft" maxlength="1000" rows="5"' +
        (retry ? ' aria-invalid="true" aria-describedby="case-error"' : '') +
        '>' +
        esc(draft) +
        '</textarea></label>' +
        button(tr('Save private draft', 'Özel taslağı kaydet'), 'draft', true)
    ) +
    '</details>'
  );
}

function delivery(c: Context, s: { delivered: number | null; held: number; opened: number; attempts: number }) {
  const tr = t(c);
  if (s.delivered !== null)
    return tr('Delivered in ', 'Teslim süresi ') + Math.max(0, Math.ceil((s.delivered - s.opened) / 1000)) + ' s';
  if (s.held) return tr('Held', 'Durduruldu');
  return tr('Pending', 'Bekliyor') + ' · ' + s.attempts;
}
function detail(c: Context, store: Store, user: Actor, r: Detail, f?: URLSearchParams) {
  const tr = t(c),
    text = labels(c);
  const ready = recovered(store, r);
  const signals = store.db.all<{
    opened: number;
    delivered: number | null;
    reason: string;
    attempts: number;
    held: number;
  }>('SELECT * FROM staff_signal WHERE investigation=? AND generation=? ORDER BY id DESC LIMIT 10', [
    r.id,
    r.generation,
  ]);
  const impact = JSON.parse(r.impact) as { regions: string[]; state: string; inherited: boolean };
  const status =
    { down: tr('Down', 'Kesinti'), degraded: tr('Degraded', 'Aksama') }[impact.state] ?? tr('Unknown', 'Bilinmiyor');
  const end =
    r.disposition === 'scope-ended'
      ? tr('Monitoring scope ended. Recovery remains unverified.', 'Ölçüm kapsamı sona erdi. İyileşme doğrulanmadı.')
      : text.closed;
  const reason = (v: string) => {
    if (v.startsWith('review-')) return tr('Second review requested', 'İkinci inceleme istendi');
    if (v.startsWith('escalate-')) return tr('Escalation', 'Üst ekibe bildirim');
    if (v.startsWith('transition-'))
      return text[v.split('-').at(-1) as Detail['state']] ?? tr('Status changed', 'Durum değişti');
    return v === 'reopen' ? tr('Reopened', 'Yeniden açıldı') : tr('Investigation started', 'İnceleme başladı');
  };
  const roster = r.assigned && store.person(r.assigned);
  const evidence = (value: string) => esc((JSON.parse(value) as string[]).join(', ') || tr('No sample', 'Örnek yok'));
  return (
    link(c, '/cases', tr('All investigations', 'Tüm incelemeler')) +
    '<section class="panel"><h2>' +
    esc(r.label) +
    ' · ' +
    text[r.symptom] +
    '</h2><p>' +
    esc(r.host) +
    ' · ' +
    esc(r.series) +
    ' · #' +
    r.id +
    ' / ' +
    r.generation +
    '</p><p>' +
    text[r.state] +
    ' · ' +
    tr('Owner', 'Sorumlu') +
    ' ' +
    esc(roster ? roster.name : tr('Unassigned', 'Atanmadı')) +
    '</p><p>' +
    tr('Opened', 'Açılış') +
    ' ' +
    utc(r.opened) +
    ' · ' +
    (r.closed === null ? tr('Next check', 'Sonraki kontrol') + ' ' + utc(r.checkpoint) : end + ' ' + utc(r.closed)) +
    (r.escalated ? ' · ' + tr('Escalated', 'Üst ekibe aktarıldı') + ' ' + utc(r.escalated) : '') +
    '</p><p>' +
    tr('Last symptom', 'Son belirti') +
    ' ' +
    utc(r.lastSlot) +
    ' · ' +
    status +
    (impact.inherited ? ' · ' + tr('Dependency', 'Bağımlılık') : '') +
    ' ' +
    esc(impact.regions.join(', ').toUpperCase()) +
    '</p><p>' +
    tr('First evidence', 'İlk kanıt') +
    ' ' +
    evidence(r.firstEvidence) +
    '<br>' +
    tr('Last evidence', 'Son kanıt') +
    ' ' +
    evidence(r.lastEvidence) +
    '</p><p>' +
    tr('Clean checks', 'Sağlıklı kontroller') +
    ' ' +
    r.clean +
    '/3 · ' +
    utc(r.slot) +
    ' · ' +
    (ready ? tr('Ready for review', 'İncelemeye hazır') : tr('Fresh evidence required', 'Güncel kanıt gerekiyor')) +
    '</p>' +
    coordination(c, store, user, r) +
    controls(c, store, user, r, ready, f) +
    stats(c, store, r) +
    '<h3>' +
    tr('Duty inbox', 'Nöbetçi kutusu') +
    '</h3><ul>' +
    signals.map((s) => '<li>' + reason(s.reason) + ' · ' + utc(s.opened) + ' · ' + delivery(c, s) + '</li>').join('') +
    '</ul></section>'
  );
}
function list(c: Context, store: Store, domains: string) {
  const tr = t(c),
    text = labels(c);
  const before = Number(c.req.query('before') ?? Number.MAX_SAFE_INTEGER);
  check(Number.isSafeInteger(before) && before > 0);
  const queue = c.req.query('queue') ?? 'all';
  check(['all', 'active', 'closed'].includes(queue));
  const filter = { active: ' AND i.closed IS NULL', closed: ' AND i.closed IS NOT NULL' }[queue] ?? '';
  const beforeQuery = c.req.query('before') ? '&before=' + before : '';
  const suffix = queue === 'all' ? '' : '&queue=' + queue;
  const rows = store.db.all<Detail>(
    caseQuery +
      ' AND p.domain IN (SELECT value FROM json_each(?)) AND i.id<?' +
      filter +
      ' ORDER BY i.id DESC LIMIT 21',
    [domains, before]
  );
  const items = rows
    .slice(0, 20)
    .map((r) =>
      destinationRow(
        c,
        '/cases?id=' + r.id,
        '#' + r.id + ' · ' + r.label + ' · ' + text[r.symptom],
        [r.host, text[r.state], utc(r.lastSlot)].join(' · '),
        tr('Review case', 'İncelemeyi aç')
      )
    )
    .join('');
  const earlier = Number(c.req.query('warningBefore') ?? Number.MAX_SAFE_INTEGER);
  check(Number.isSafeInteger(earlier) && earlier > 0);
  const warnings = store.db.all<{
    id: number;
    label: string;
    host: string;
    reason: string;
    opened: number;
    delivered: number | null;
    attempts: number;
    held: number;
  }>(
    `SELECT a.id,v.label,p.host,a.reason,a.opened,a.delivered,a.attempts,a.held FROM staff_signal a
 JOIN page_identity USING(page,binding) JOIN pages p ON p.id=a.page JOIN service v ON v.page=a.page AND v.publicKey=a.key
 WHERE a.investigation IS NULL AND p.state='active' AND p.domain IN (SELECT value FROM json_each(?)) AND a.id<? ORDER BY a.id DESC LIMIT 11`,
    [domains, earlier]
  );
  return (
    '<p class="lead">' +
    tr(
      'Private alerts for your assigned platforms. No visitor notices are sent.',
      'Atandığınız platformlara ait özel uyarılar. Ziyaretçiye bildirim gönderilmez.'
    ) +
    '</p>' +
    views(c, tr('Investigation filters', 'İnceleme filtreleri'), [
      ['/cases', tr('All', 'Tümü'), queue === 'all'],
      ['/cases?queue=active', tr('In progress', 'Devam edenler'), queue === 'active'],
      ['/cases?queue=closed', tr('Closed', 'Kapatılanlar'), queue === 'closed'],
    ]) +
    (items
      ? '<ul class="work-list">' + items + '</ul>'
      : '<p class="empty-panel">' + tr('No investigations yet.', 'Henüz inceleme yok.') + '</p>') +
    (rows.length > 20
      ? link(
          c,
          '/cases?before=' +
            rows[19]!.id +
            suffix +
            (c.req.query('warningBefore') ? '&warningBefore=' + earlier : ''),
          tr('Older cases', 'Daha eski incelemeler')
        )
      : '') +
    (warnings.length
      ? '<h2>' +
        tr('Missing regional checks', 'Eksik bölgesel kontroller') +
        '</h2><ul>' +
        warnings
          .slice(0, 10)
          .map(
            (w) =>
              '<li data-reason="' +
              esc(w.reason) +
              '">' +
              esc(w.host + ' · ' + w.label) +
              ' · ' +
              tr('Region', 'Bölge') +
              ' ' +
              esc(w.reason.slice(-1).toUpperCase()) +
              ' · ' +
              utc(w.opened) +
              ' · ' +
              delivery(c, w) +
              '</li>'
          )
          .join('') +
        '</ul>' +
        (warnings.length > 10
          ? link(
              c,
              '/cases?warningBefore=' + warnings[9]!.id + suffix + beforeQuery,
              tr('Older warnings', 'Daha eski uyarılar')
            )
          : '')
      : '')
  );
}
export function caseRoutes(admin: Hono, store: Store) {
  admin.get('/cases', (c) => {
    const user = account(c, store, 'admin');
    const domains = store.person(user.email)?.monitorDomains;
    check(user.roles.includes('operations') && domains?.length, 403);
    const id = c.req.query('id');
    let content: string;
    if (id !== undefined) {
      const r = store.db.get<Detail>(caseQuery + ' AND i.id=? AND p.domain IN (SELECT value FROM json_each(?))', [
        id,
        JSON.stringify(domains),
      ]);
      check(r, 403);
      content = detail(c, store, user, r);
    } else content = list(c, store, JSON.stringify(domains));
    return c.html(page(c, 'admin', t(c)('Investigations', 'İncelemeler'), content, user));
  });
  admin.post('/cases', async (c) => {
    account(c, store, 'admin');
    const f = await body(c);
    const id = Number(field(f, 'id'));
    const user = account(c, store, 'admin', f);
    limitMonitoring(store, user.id, 'cases');
    try {
      store.db.transaction(() => {
        check(
          [...f.keys()].every((k) =>
            ['csrf', 'id', 'version', 'operation', 'action', 'reference', 'draft'].includes(k)
          ) && Number.isSafeInteger(id)
        );
        respond(store, user, {
          id,
          version: Number(field(f, 'version')),
          operation: field(f, 'operation'),
          action: field(f, 'action'),
          reference: field(f, 'reference'),
          draft: field(f, 'draft'),
        });
      });
    } catch (error) {
      if (!(error instanceof AppError) || ![409, 422].includes(error.status)) throw error;
      const item = store.db.get<Detail>(caseQuery + ' AND i.id=? AND p.domain IN (SELECT value FROM json_each(?))', [
        id,
        JSON.stringify(store.person(user.email)?.monitorDomains ?? []),
      ]);
      check(item && user.roles.includes('operations'), 403);
      const tr = t(c);
      const message =
        error.status === 409
          ? tr(
              'Evidence or status changed. Review the latest details before retrying.',
              'Kanıt veya durum değişti. Yeniden denemeden önce son bilgileri kontrol edin.'
            )
          : tr('Check the draft and review reference.', 'Taslağı ve inceleme referansını kontrol edin.');
      return c.html(
        page(
          c,
          'admin',
          tr('Review investigation', 'İncelemeyi kontrol et'),
          '<p id="case-error" autofocus tabindex="-1" role="alert">' +
            message +
            '</p>' +
            detail(c, store, user, item, f),
          user
        ),
        error.status as 409 | 422
      );
    }
    return c.redirect(url(c, '/cases?id=' + id), 303);
  });
}
