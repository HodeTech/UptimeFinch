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
import { actions, caseQuery, recovered, respond, type Detail } from './cases.ts';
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

function controls(c: Context, user: Actor, r: Detail, ready: boolean) {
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
  const draft =
    r.draft ??
    tr(
      'We are checking the impact on ' + r.label + '. Next update by ',
      'Hizmete etkisini inceliyoruz. Etkilenen hizmet ' + r.label + '. Sonraki güncelleme '
    ) +
      utc(r.checkpoint) +
      '.';
  return (
    buttons +
    '<details><summary>' +
    tr('Review a false alert', 'Yanlış alarmı incele') +
    '</summary><p>' +
    tr(
      'Two responders must confirm the same reference within 30 minutes while the evidence is unchanged.',
      'Kanıt değişmeden iki görevli aynı referansı 30 dakika içinde onaylamalı.'
    ) +
    '</p>' +
    send(
      input(
        'reference',
        tr('Review reference', 'İnceleme referansı'),
        r.reference ?? '',
        'required pattern="false-alert-[a-z0-9\\-]{1,40}" placeholder="false-alert-abc"'
      ) + button(tr('Record review', 'İncelemeyi kaydet'), 'dismiss', true)
    ) +
    '</details>' +
    '<details><summary>' +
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
        '<textarea required name="draft" maxlength="1000" rows="5">' +
        esc(draft) +
        '</textarea></label>' +
        button(tr('Save private draft', 'Özel taslağı kaydet'), 'draft', true)
    ) +
    '</details>'
  );
}

function detail(c: Context, store: Store, user: Actor, r: Detail) {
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
    impact.state === 'down'
      ? tr('Down', 'Kesinti')
      : impact.state === 'degraded'
        ? tr('Degraded', 'Aksama')
        : tr('Unknown', 'Bilinmiyor');
  const reason = (v: string) => {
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
    (r.closed === null
      ? tr('Next check', 'Sonraki kontrol') + ' ' + utc(r.checkpoint)
      : text.closed + ' ' + utc(r.closed)) +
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
    controls(c, user, r, ready) +
    stats(c, store, r) +
    '<h3>' +
    tr('Duty inbox', 'Nöbetçi kutusu') +
    '</h3><ul>' +
    signals
      .map(
        (s) =>
          '<li>' +
          reason(s.reason) +
          ' · ' +
          utc(s.opened) +
          ' · ' +
          (s.delivered !== null
            ? tr('Delivered in ', 'Teslim süresi ') + (s.delivered - s.opened) / 1000 + ' s'
            : s.held
              ? tr('Held', 'Durduruldu')
              : tr('Pending', 'Bekliyor') + ' · ' + s.attempts) +
          '</li>'
      )
      .join('') +
    '</ul></section>'
  );
}
function list(c: Context, store: Store, domains: string) {
  const tr = t(c),
    text = labels(c);
  const before = Number(c.req.query('before') ?? Number.MAX_SAFE_INTEGER);
  check(Number.isSafeInteger(before) && before > 0);
  const rows = store.db.all<Detail>(
    caseQuery + ' AND p.domain IN (SELECT value FROM json_each(?)) AND i.id<? ORDER BY i.id DESC LIMIT 21',
    [domains, before]
  );
  const items = rows
    .slice(0, 20)
    .map(
      (r) =>
        '<li>' +
        link(c, '/cases?id=' + r.id, '#' + r.id + ' · ' + r.label + ' · ' + text[r.symptom]) +
        '<p>' +
        esc(r.host) +
        ' · ' +
        text[r.state] +
        ' · ' +
        utc(r.lastSlot) +
        '</p></li>'
    )
    .join('');
  const earlier = Number(c.req.query('warningBefore') ?? Number.MAX_SAFE_INTEGER);
  check(Number.isSafeInteger(earlier) && earlier > 0);
  const warnings = store.db.all<{ id: number; label: string; host: string; reason: string; opened: number }>(
    `SELECT a.id,v.label,p.host,a.reason,a.opened FROM staff_signal a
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
    (items ? '<ul>' + items + '</ul>' : '<p>' + tr('No investigations yet.', 'Henüz inceleme yok.') + '</p>') +
    (rows.length > 20 ? link(c, '/cases?before=' + rows[19]!.id, tr('Older cases', 'Daha eski incelemeler')) : '') +
    (warnings.length
      ? '<h2>' +
        tr('Missing regional checks', 'Eksik bölgesel kontroller') +
        '</h2><ul>' +
        warnings
          .slice(0, 10)
          .map((w) => '<li>' + esc(w.host + ' · ' + w.label + ' · ' + w.reason) + ' · ' + utc(w.opened) + '</li>')
          .join('') +
        '</ul>' +
        (warnings.length > 10
          ? link(c, '/cases?warningBefore=' + warnings[9]!.id, tr('Older warnings', 'Daha eski uyarılar'))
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
    const f = await body(c);
    const id = Number(field(f, 'id'));
    const user = account(c, store, 'admin', f);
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
      const draft = field(f, 'draft');
      const message =
        error.status === 409
          ? tr(
              'Evidence or status changed. Review the latest details before retrying.',
              'Kanıt veya durum değişti. Yeniden denemeden önce son bilgileri kontrol edin.'
            )
          : tr('Check the draft and review reference.', 'Taslağı ve inceleme referansını kontrol edin.');
      const previous = draft
        ? '<label>' +
          tr('Your unsaved text', 'Kaydedilmemiş metniniz') +
          '<textarea readonly>' +
          esc(draft) +
          '</textarea></label>'
        : '';
      return c.html(
        page(
          c,
          'admin',
          tr('Review investigation', 'İncelemeyi kontrol et'),
          '<p autofocus tabindex="-1" role="alert">' + message + '</p>' + previous + detail(c, store, user, item),
          user
        ),
        error.status as 409 | 422
      );
    }
    return c.redirect(url(c, '/cases?id=' + id), 303);
  });
}
