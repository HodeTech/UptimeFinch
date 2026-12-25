import { isDeepStrictEqual } from 'node:util';
import { formatUtc, minuteStartOf } from '../../domain/time.ts';
import type { Context } from 'hono';
import { escapeHtml as esc } from '../../web/html.ts';
import { button, check, field, form, hidden, minute, t, type Actor, type Store } from '../core.ts';
import { select } from '../setup.ts';
import { services } from '../identity.ts';
import { connectionFields, describePreference } from './request-fields.ts';
import {
  checkDestination,
  invalid,
  normalizePreference,
  preference,
  readPreference,
  requestRows,
  saveRequest,
  type Preference,
  type StoredRequest,
} from './requests.ts';
import { invalidateSchedule, latestJobs, usage, type SourceJob } from './sources.ts';
import { currentTargets, registrations, sourceScope, targets, type Draft } from './sources-policy.ts';
import { granted } from './intake-grants.ts';
import type { Registration } from './types.ts';
import type { readings } from './dashboard.ts';

type Scope = ReturnType<typeof sourceScope>;
type Tr = ReturnType<typeof t>;
type Events = ReturnType<typeof readings>;
export const requestActions = ['request', 'withdraw-request', 'return-request'];

function ticket(store: Store, s: Scope, key: string, row?: StoredRequest, r?: Registration, job?: SourceJob) {
  return store.hash(
    'connection-request',
    JSON.stringify([s.r.id, s.r.owner, s.binding, key, row?.version, r?.revision, job?.id, job?.state])
  );
}

function reasons(tr: Tr): Record<string, string> {
  return {
    address: tr(
      'Check the public health address and domain.',
      'Herkese açık sağlık kontrolü adresini ve alan adını kontrol edin.'
    ),
    predicate: tr('Confirm the expected HTTP 200 response.', 'Beklenen HTTP 200 yanıtını doğrulayın.'),
    series: tr(
      'Confirm the traffic series and region with your developer.',
      'Trafik serisini ve bölgeyi geliştiricinizle doğrulayın.'
    ),
    scope: tr(
      'Confirm ownership and monitoring permission with support.',
      'Sahipliği ve izleme iznini destek ekibiyle doğrulayın.'
    ),
  };
}

export function changeConnection(store: Store, user: Actor, f: URLSearchParams) {
  store.db.transaction(() => {
    const id = field(f, 'id'),
      key = field(f, 'key'),
      action = field(f, 'action');
    const s = sourceScope(store, id, user, false, true);
    check(!store.onHold() && services(store, id).some((x) => x.publicKey === key), 409);
    const rows = requestRows(store, id, s.binding, s.r.owner);
    const row = rows.get(key);
    const active = registrations(store, id, s.binding, store.now);
    const current = active.find((x) => x.key === key);
    const job = latestJobs(store, s).find((x) => x.key === key);
    check((action === 'return-request') === (user.portal === 'admin'), 403);
    check(field(f, 'ticket') === ticket(store, s, key, row, current, job), 409);
    let next: Preference | undefined,
      reason = '';
    if (action === 'request') {
      const raw = readPreference(f, '0');
      if (!raw) invalid('kind0');
      next = normalizePreference(raw, s.r.domain, s.r.host, '0');
      checkDestination(store, next, '0');
      const quota = usage(store, s, store.now);
      // Pending replacements consume no capacity. Check each planned addition
      // against actual pool usage plus other additions requested on this page.
      const kind = next.kind;
      if (current?.source.kind !== kind) {
        const additions = [...rows.values()].filter(
          (q) =>
            q.key !== key &&
            q.payload &&
            JSON.parse(q.payload).kind === kind &&
            !active.some((r) => r.key === q.key && r.source.kind === kind)
        ).length;
        if (kind === 'probe' && quota.checks + additions >= quota.maxChecks) invalid('checks');
        if (kind === 'traffic' && quota.series + additions >= quota.maxSeries) invalid('series');
      }
      if (next.kind === 'traffic') {
        const { series } = next;
        if (
          active.some((x) => x.key !== key && x.source.series === series) ||
          [...rows.values()].some((x) => x.key !== key && x.payload && JSON.parse(x.payload).series === series)
        )
          invalid('series0');
      }
    } else {
      check(row?.payload, 409);
      if (action === 'return-request') {
        reason = field(f, 'reason');
        check(['address', 'predicate', 'series', 'scope'].includes(reason), 422);
        next = JSON.parse(row.payload);
      }
    }
    // A change replaces outstanding tests, never the live registration.
    if (job && ['queued', 'passed', 'approved'].includes(job.state)) {
      if (job.state === 'approved') invalidateSchedule(store, id);
      store.db.run("UPDATE source_draft SET state='superseded' WHERE id=?", [job.id]);
    }
    saveRequest(store, id, s.binding, s.r.owner, key, next, reason);
    store.event(
      user.id,
      action === 'request'
        ? 'connection_requested'
        : action === 'return-request'
          ? 'connection_returned'
          : 'connection_withdrawn',
      id
    );
  });
}

function signal(tr: Tr, r: Registration | undefined, allowed: Set<string>, events: Events, store: Store) {
  const labels = {
    manual: tr('Manual updates', 'Elle güncelleme'),
    authority: tr('Authorization required', 'Yetki gerekiyor'),
    waiting: tr('Waiting for data', 'Veri bekleniyor'),
    stale: tr('No recent data', 'Güncel veri yok'),
    partial: tr('Incomplete data', 'Eksik veri'),
    failed: tr('Check unavailable', 'Kontrol yapılamadı'),
    missing: tr('One region missing', 'Bir bölgeden ölçüm eksik'),
    receiving: tr('Receiving data', 'Veri alınıyor'),
  };
  const display = (state: keyof typeof labels) => {
    const guidance =
      state === 'authority'
        ? tr(
            'Ask your operator to check source approval and producer access.',
            'Operasyon ekibinden kaynak onayını ve veri gönderme yetkisini kontrol etmesini isteyin.'
          )
        : r?.source.kind === 'traffic' && state !== 'receiving'
          ? tr(
              'Check that the exporter sends one closed bucket each minute.',
              'Ürünün her dakika kapanan aralık için toplu veri gönderdiğini doğrulayın.'
            )
          : ['missing', 'failed', 'stale'].includes(state)
            ? tr(
                'Check the regional collectors with your operator.',
                'Operasyon ekibiyle bölgesel ölçüm noktalarını kontrol edin.'
              )
            : '';
    return { state, status: labels[state], guidance };
  };

  if (!r) return display('manual');
  if (!allowed.has(r.revision) || !granted(store, r)) return display('authority');
  const recent = (events.get(r.revision) ?? []).filter(
    (e) => e.observedAt <= store.now && store.now - e.observedAt < 4 * minute
  );
  const last = recent[0];
  if (!last) return display(store.now - r.from < 4 * minute ? 'waiting' : 'stale');
  if (last.kind === 'traffic' && !last.complete) return display('partial');
  if (last.kind === 'probe') {
    const usable = ['a', 'b'].filter((region) => {
      const e = recent.find((item) => item.region === region);
      return e?.kind === 'probe' && e.result !== 'runner';
    });
    if (!usable.length) return display('failed');
    if (usable.length === 1) return display('missing');
  }
  return display('receiving');
}

function availablePreference(r: Registration | undefined, s: Scope, allowed: Set<string>) {
  if (!r || !allowed.has(r.revision)) return;
  if (r.source.kind === 'probe') {
    const hostname = new URL(r.source.url).hostname;
    if (hostname !== s.r.domain && !hostname.endsWith('.' + s.r.domain)) return;
  }
  return preference(r.source, r.marker);
}

export function connections(
  c: Context,
  store: Store,
  user: Actor,
  s: Scope,
  labels: Map<string, string>,
  active: Registration[],
  jobs: SourceJob[],
  events: Events,
  options: { draft: Draft; token: string }[],
  f?: URLSearchParams,
  issue = ''
) {
  const tr = t(c),
    admin = user.portal === 'admin',
    id = s.r.id;
  const rows = requestRows(store, id, s.binding, s.r.owner);
  const policies = targets(store, id, s.binding);
  const allowed = currentTargets(store, id, s.binding, store.now);
  const cards = [...labels].map(([key, label], index) => {
    const row = rows.get(key),
      r = active.find((x) => x.key === key),
      job = jobs.find((x) => x.key === key);
    const current = availablePreference(r, s, allowed);
    const p: Preference | undefined = row?.payload ? JSON.parse(row.payload) : undefined;
    const request = hidden('id', id) + hidden('key', key) + hidden('ticket', ticket(store, s, key, row, r, job));
    const post = (controls: string) => form(c, '/sources', request + controls, user);
    const revision =
      job &&
      (job.state === 'approved' ||
        (job.effective > store.now &&
          (job.state === 'queued' || (job.state === 'passed' && (job.expires ?? 0) > store.now))));
    let info = '';
    if (p && row) {
      const activation = minuteStartOf(store.now) + 2 * minute;
      const matches = policies.filter(
        (x) =>
          x.key === key &&
          isDeepStrictEqual(preference(x.source, x.marker), p) &&
          x.expires > activation &&
          s.contract.until > activation &&
          granted(store, x) &&
          granted(store, x, activation)
      );
      const approved = matches.length === 1 ? matches[0] : undefined;
      const option =
        approved &&
        options.find(
          ({ draft: d }) =>
            d.serviceId === key &&
            d.map === approved.map &&
            d.release === approved.release &&
            isDeepStrictEqual(d.source, approved.source)
        );
      const state = row.correction
        ? tr('Changes requested', 'Düzeltme istendi')
        : revision
          ? tr('Verification in progress', 'Doğrulama sürüyor')
          : option
            ? tr('Ready to test', 'Teste hazır')
            : tr('Waiting for operator verification', 'Operasyon ekibinin doğrulaması bekleniyor');
      info =
        '<div class="connection-request"><strong>' + state + '</strong><p>' + describePreference(c, p) + '</p>';
      if (row.correction) info += '<p>' + reasons(tr)[row.correction] + '</p>';
      else if (admin) {
        info +=
          '<small>' +
          esc(id) +
          ' / ' +
          s.binding +
          ' · ' +
          esc(key) +
          '</small>' +
          post(
            select('reason', tr('Correction needed', 'Gereken düzeltme'), {
              address: tr('Health address', 'Kontrol adresi'),
              predicate: tr('Expected response', 'Beklenen yanıt'),
              series: tr('Series or region', 'Seri veya bölge'),
              scope: tr('Permission', 'Yetki'),
            }) + button(tr('Return for correction', 'Düzeltme iste'), 'return-request', true)
          );
      } else if (option && !revision) {
        info += form(
          c,
          '/sources',
          hidden('id', id) +
            hidden('option', option.token) +
            hidden('effectiveFrom', formatUtc(activation)) +
            (r?.dependsOn ?? []).map((k) => hidden('dependsOn', k)).join('') +
            button(tr('Preview verification', 'Doğrulamayı önizle'), 'preview'),
          user
        );
      }
      if (!admin) info += post(button(tr('Withdraw request', 'Talebi geri çek'), 'withdraw-request', true));
      info += '</div>';
    }
    const edit = f?.get('key') === key ? f : undefined;
    const manual =
      !admin &&
      r &&
      !p &&
      !revision &&
      options.find((x) => x.draft.serviceId === key && x.draft.source.kind === 'manual');
    const stop = manual
      ? form(
          c,
          '/sources',
          hidden('id', id) +
            hidden('option', manual.token) +
            hidden('effectiveFrom', manual.draft.effectiveFrom) +
            button(tr('Preview switch to manual updates', 'Elle güncellemeye geçişi önizle'), 'preview', true),
          user
        )
      : '';
    const summary = p || r ? tr('Edit connection', 'Bağlantıyı düzenle') : tr('Add connection', 'Bağlantı ekle');
    const controls = admin
      ? ''
      : '<details' +
        (edit ? ' open' : '') +
        '><summary>' +
        summary +
        '</summary>' +
        post(
          '<small>' + tr('Connection details stay private. Never enter credentials or customer data.', 'Bağlantı bilgileri gizli kalır. Parola, erişim anahtarı veya müşteri verisi girmeyin.') + '</small>' +
          connectionFields(c, '0', p ?? current, edit, issue, '', true, String(index)) +
            (revision
              ? '<p>' +
                tr(
                  'Changing this request cancels the pending test or activation.',
                  'Talebi değiştirmek bekleyen testi veya etkinleştirmeyi iptal eder.'
                ) +
                '</p>'
              : '') +
            button(tr('Send connection request', 'Bağlantı talebi gönder'), 'request')
        ) +
        stop +
        '</details>';
    const { state: connectionState, status, guidance } = signal(tr, r, allowed, events, store);
    return (
      '<section class="measure-card connection" id="connection-' +
      esc(key) +
      '"><div class="measure-heading"><h3>' +
      esc(label) +
      '</h3><strong class="connection-status" data-state="' + connectionState + '">' +
      status +
      '</strong></div>' +
      (guidance ? '<small>' + guidance + '</small>' : '') +
      (current
        ? '<p>' + describePreference(c, current) + '</p>'
        : r
          ? '<p>' +
            esc(r.source.kind === 'traffic' ? tr('Real traffic', 'Gerçek trafik') : 'HTTP / HTTPS') +
            '</p>'
          : '') +
      info +
      controls +
      '</section>'
    );
  });
  return (
    '<h2 id="connections">' +
    tr('Service connections', 'Hizmet bağlantıları') +
    '</h2>' +
    '<p class="monitor-note">' +
    tr(
      'Requests do not start checks or change live monitoring. Verification, testing and approval come first.',
      'Talep göndermek kontrol başlatmaz ve mevcut izlemeyi değiştirmez. Önce doğrulama, test ve onay gerekir.'
    ) +
    '</p>' +
    cards.join('')
  );
}
