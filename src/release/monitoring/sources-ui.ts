import { decideDisclosure, disclosureControls } from './disclosure-command.ts';
import { dashboard as healthDashboard, readings } from './dashboard.ts';
import { destinationRow, views } from '../management-ui.ts';
import { authorized } from '../publication.ts';
import { limitMonitoring } from './monitoring-limit.ts';
import { isDeepStrictEqual } from 'node:util';
import type { Context, Hono } from 'hono';
import { formatUtc, minuteStartOf } from '../../domain/time.ts';
import { randomToken } from '../../lib/crypto.ts';
import { AppError } from '../../lib/errors.ts';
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
  lang,
  link,
  minute,
  page,
  t,
  url,
  type Store,
  type Actor,
} from '../core.ts';
import { displayServices } from '../branding/locale-data.ts';
import { controls } from './requests.ts';
import { connectionProblem } from './request-fields.ts';
import { connections, changeConnection, requestActions } from './connections.ts';
import { services } from '../identity.ts';
import { date, select } from '../setup.ts';
import {
  approveSource,
  latestJobs,
  sourceVersions,
  previewSource,
  submitSource,
  usage,
  type SourceJob,
} from './sources.ts';
import { parseDraft, registrations, sourceScope, targets, valid, type Draft } from './sources-policy.ts';

type Scope = ReturnType<typeof sourceScope>;
type Translate = ReturnType<typeof t>;
const title = (c: Context) => t(c)('Service monitoring', 'Hizmet izleme');
const path = (id: string) => '/sources?id=' + encodeURIComponent(id);
const signed = (n: number) => (n > 0 ? '+' + n : String(n));
function quota(n: ReturnType<typeof usage>, tr: Translate, checks = 0, series = 0) {
  return `HTTP(S) · ${n.checks}/${n.maxChecks} (${signed(checks)}) · ${tr('Aggregate series', 'Toplu veri serileri')} · ${n.series}/${n.maxSeries} (${signed(series)})`;
}
function list(c: Context, store: Store, user: Actor) {
  const tr = t(c),
    admin = user.portal === 'admin';
  const domains = admin
    ? store.person(user.email)?.monitorDomains
    : store.config.customers?.filter((x) => x.access === 'owner' && x.email === user.email).map((x) => x.domain);
  const portfolio = !admin && !!user.operations;
  check(portfolio || (domains?.length && (!admin || user.roles.includes('review'))), 403);
  const after = c.req.query('after') ?? '';
  const pending = admin && c.req.query('pending') === '1';
  const filters = admin
    ? views(c, tr('Page filters', 'Sayfa filtreleri'), [
        ['/sources', tr('All pages', 'Tüm sayfalar'), !pending],
        ['/sources?pending=1', tr('Connection requests', 'Bağlantı talepleri'), pending],
      ])
    : '';
  const rows = store.db.all<{
    host: string;
    id: string;
    pending: number;
    services: number;
    configured: number;
    verified: number;
    until: number;
  }>(
    `SELECT host,id,verified,json_array_length(settings,'$.services') services,
     (SELECT count(*) FROM source_registration g JOIN page_identity i ON i.page=g.page AND i.binding=g.binding
       JOIN service s ON s.page=g.page AND s.publicKey=g.key WHERE g.page=pages.id AND s.retiredAt IS NULL
       AND g.suspended=0 AND g.starts<=? AND (g.ends IS NULL OR g.ends>?)) configured,
     (SELECT until FROM platforms WHERE domain=pages.domain AND owner=pages.owner) until,(SELECT count(*) FROM monitor_request q JOIN page_identity pi ON pi.page=q.page AND pi.binding=q.binding WHERE q.page=pages.id AND q.owner=pages.owner AND q.payload IS NOT NULL) pending FROM pages WHERE state='active' AND domain IN
 (SELECT value FROM json_each(?) UNION SELECT domain FROM platform_term JOIN platforms USING(domain) WHERE ? AND retired IS NULL AND owner=?) AND (? OR owner=?) AND id>? ${pending ? 'AND pending>0' : ''} ORDER BY id LIMIT 21`,
    [
      store.now,
      store.now,
      JSON.stringify(portfolio ? [] : domains),
      Number(portfolio),
      user.id,
      Number(admin),
      user.id,
      after,
    ]
  );
  const emptyList = () => {
    const heading = pending
      ? tr('No pending connections', 'Bekleyen bağlantı yok')
      : tr('No pages here', 'Bu listede sayfa yok');
    let advice = tr(
      'Page owners can manage monitoring once the status page is open.',
      'Durum sayfası açıldığında sayfa sahibi izleme bağlantılarını yönetebilir.'
    );
    if (pending)
      advice = tr('New connection requests will appear here.', 'Yeni bağlantı talepleri burada görünecek.');
    else if (admin)
      advice = tr('No active pages in your assigned platforms.', 'Size atanan platformlarda etkin sayfa yok.');
    let back = '';
    if (after) back = link(c, '/sources', tr('First page', 'İlk sayfa'));
    else if (!admin) back = link(c, portfolio ? '/applications' : '/setup', tr('Review setup', 'Kurulumu incele'));
    return `<section class="work-panel"><h2>${heading}</h2><p>${advice}</p>${back}</section>`;
  };
  const content = rows.length
    ? '<p class="lead">' +
      (admin
        ? tr(
            'Check requested connections and test results before approving monitoring.',
            'İzlemeyi onaylamadan önce bağlantı taleplerini ve test sonuçlarını kontrol edin.'
          )
        : tr(
            'Choose a page to check service health, edit connections or follow test results.',
            'Hizmet durumunu görmek, bağlantıları yönetmek veya test sonuçlarını izlemek için sayfa seçin.'
          )) +
      '</p><ul class="work-list">' +
      rows
        .slice(0, 20)
        .map((r) => {
          const expired = r.until <= store.now;
          const ready = authorized(store, r) && r.verified <= store.now && !expired;
          let state = tr('Monitoring sources registered', 'Kayıtlı izleme kaynağı') + ' · ' + r.configured;
          if (expired) state = tr('Service term expired', 'Hizmet süresi doldu');
          else if (!ready) state = tr('Check domain verification', 'Alan adı doğrulamasını kontrol edin');
          const status = [
            r.services + tr(r.services === 1 ? ' service' : ' services', ' hizmet'),
            state,
            r.pending ? r.pending + tr(' pending', ' bekleyen talep') : '',
          ]
            .filter(Boolean)
            .join(' · ');
          if (!ready && admin)
            return `<li class="work-row"><div><strong>${esc(r.host)}</strong><small>${esc(status)}</small></div></li>`;
          return destinationRow(
            c,
            ready ? path(r.id) : '/page?id=' + encodeURIComponent(r.id),
            r.host,
            status,
            ready ? tr('View services', 'Hizmetleri gör') : tr('Review page', 'Sayfayı incele')
          );
        })
        .join('') +
      '</ul>'
    : emptyList();
  return c.html(
    page(
      c,
      user.portal,
      title(c),
      filters +
        content +
        (rows.length > 20
          ? link(
              c,
              '/sources?after=' + encodeURIComponent(rows[19]!.id) + (pending ? '&pending=1' : ''),
              tr('Next', 'Sonraki')
            )
          : ''),
      user
    )
  );
}
function choices(store: Store, s: Scope) {
  const versions = sourceVersions(store, s);
  const allowed = targets(store, s.r.id, s.binding);
  const items = services(store, s.r.id);
  return items.flatMap(({ publicKey: key, label }) => {
    const version = versions.get(key) ?? 0;
    return [...allowed.filter((x) => x.key === key), undefined].map((p) => {
      const draft: Draft = {
        pageId: s.r.id,
        binding: s.binding,
        version: '1.0',
        serviceId: key,
        expectedVersion: version,
        effectiveFrom: formatUtc(minuteStartOf(store.now) + 5 * minute),
        dependsOn: [],
        map: p?.map ?? 'manual',
        release: p?.release ?? 'manual',
        source: p?.source ?? { kind: 'manual' },
      };
      const token = store.hash('source-option', JSON.stringify([s.r.id, s.binding, key, version, p]));
      return { label, token, draft };
    });
  });
}

function describe(tr: Translate, src: Draft['source']) {
  if (src.kind === 'manual') return tr('Manual', 'Manuel');
  const regions =
    src.kind === 'probe'
      ? (src.url.startsWith('https:') ? 'HTTPS' : 'HTTP') + ' · a + b'
      : tr('Aggregate', 'Toplu veri') + ' · ' + src.region;
  return regions + ' · ' + esc(src.series) + ' · ' + esc(src.targetRevision);
}

// Only show allowlisted endpoint and producer details in scoped review.
function details(tr: Translate, src: Draft['source']) {
  if (src.kind === 'manual') return describe(tr, src);
  const identity =
    src.kind === 'probe' ? src.url + ' · A ' + src.producers.a + ' · B ' + src.producers.b : src.producer;
  return describe(tr, src) + ' · ' + esc(identity);
}
function previousMap(tr: Translate, old?: ReturnType<typeof registrations>[number]) {
  if (!old) return '';
  return (
    '<p>' +
    tr('Previous configuration', 'Önceki yapılandırma') +
    ' · ' +
    esc([old.map, old.release, old.owner, old.marker, date(old.from)].join(' · ')) +
    '</p>'
  );
}

function diff(store: Store, s: Scope, d: Draft, tr: Translate) {
  const info = previewSource(store, s, d);
  const labels = new Map(services(store, s.r.id).map((x) => [x.publicKey, x.label]));
  const labelsOf = (keys: string[]) => keys.map((x) => esc(labels.get(x) ?? '—')).join(', ') || '—';
  const html = `<h2>${esc(labels.get(d.serviceId)!)}</h2>
 <p>${esc(d.pageId)} / ${d.binding} · ${esc(d.serviceId)} · v${d.expectedVersion}</p>
 <p>${details(tr, info.previous?.source ?? { kind: 'manual' })} → ${details(tr, d.source)}</p>${previousMap(tr, info.previous)}
 <p>${tr('Dependencies', 'Bağımlılıklar')} · ${labelsOf(info.previous?.dependsOn ?? [])} → ${labelsOf(d.dependsOn)}</p>
 <p>M1 · ${esc(d.map)} · ${esc(d.release)} · ${esc(d.effectiveFrom)}</p>
 <p>${tr('Target owner', 'Hedef sahibi')} · ${esc(info.owner)} · ${tr('Expected marker', 'Beklenen işaret')} · ${esc(info.marker)}</p>
 <p>${quota(info.counts, tr, info.checks, info.series)}</p>`;
  return { html, stamp: info.stamp };
}
// Never reflect an unapproved endpoint, credentials or unknown fields into
// either an error response or a reusable template.
function preservedDraft(raw: string, s: Scope, options: ReturnType<typeof choices>) {
  if (!raw) return '';
  try {
    const value = parseDraft(raw.trim());
    if (
      value.pageId === s.r.id &&
      value.binding === s.binding &&
      options.some(({ draft }) => draft.serviceId === value.serviceId && isDeepStrictEqual(draft.source, value.source))
    )
      return JSON.stringify(value, null, 2);
  } catch {
    /* A rejected input cannot be safely reconstructed. */
  }
  return '';
}
function exampleSource(source: Draft['source']) {
  if (source.kind === 'manual') return source;
  if (source.kind === 'traffic') return { ...source, producer: 'example-exporter' };
  return { ...source, url: 'https://api.example.com/ready', producers: { a: 'example-a', b: 'example-b' } };
}

function editor(
  c: Context,
  store: Store,
  user: Actor,
  s: Scope,
  active: Dashboard['active'],
  options: ReturnType<typeof choices>,
  f?: URLSearchParams
) {
  if (user.portal === 'admin') return '';
  const tr = t(c);
  if (!options.length || (!active.length && !options.some((o) => o.draft.source.kind !== 'manual') && !f)) return '';
  const current = options.find(({ draft }) =>
    active.some((r) => r.key === draft.serviceId && isDeepStrictEqual(draft.source, r.source))
  );
  const first = current ?? options.find((o) => o.draft.source.kind !== 'manual') ?? options[0]!;
  const labels = Object.fromEntries(options.map((o) => [o.token, o.label + ' · ' + describe(tr, o.draft.source)]));
  const prior = active.find((r) => r.key === first.draft.serviceId)?.dependsOn ?? [];
  const checked = new Set(f?.get('action') === 'preview' ? f.getAll('dependsOn') : prior);
  const sample = JSON.stringify(
    { ...first.draft, dependsOn: prior, source: exampleSource(first.draft.source) },
    null,
    2
  );
  const ref = hidden('id', s.r.id);
  const pick = f?.get('option') ?? first.token;
  const preserved = preservedDraft(f?.get('manifest') ?? '', s, options);
  const invalid = ' aria-invalid="true" aria-describedby="source-error"';
  const guidedError = f?.get('action') === 'preview' ? invalid : '';
  const jsonError = f?.has('manifest') ? invalid : '';
  const guided =
    select(
      'option',
      tr('Service and approved source', 'Hizmet ve onaylı kaynak'),
      labels,
      pick,
      ' required' + guidedError
    ) +
    input(
      'effectiveFrom',
      tr('Activation minute in UTC', 'UTC etkinleştirme dakikası'),
      f?.get('effectiveFrom') ?? first.draft.effectiveFrom,
      'required' + guidedError
    ) +
    `<fieldset><legend>${tr('Depends on', 'Bağlı olduğu hizmetler')}</legend>${services(store, s.r.id)
      .map(
        (x) =>
          `<label><input type="checkbox" name="dependsOn" value="${esc(x.publicKey)}"${checked.has(x.publicKey) ? ' checked' : ''}> ${esc(x.label)}</label>`
      )
      .join('')}</fieldset>`;
  const example = `<details><summary>${tr('Example with sample endpoint and producer IDs', 'Örnek hedef ve üretici kimlikleriyle şablon')}</summary><label>JSON · v1.0<textarea rows="10" readonly>${esc(sample)}</textarea></label></details>`;
  return (
    `<h2>${tr('Change a source', 'Kaynağı değiştir')}</h2><p>${tr('Choose a minute within the next ten minutes. Only pre-approved targets are listed.', 'Önümüzdeki on dakika içinde bir dakika seçin. Yalnızca önceden onaylanmış hedefler listelenir.')}</p>` +
    form(c, '/sources', ref + guided + button(tr('Preview change', 'Değişikliği önizle'), 'preview'), user) +
    `<details${jsonError ? ' open' : ''}><summary>${tr('Advanced · import a service as JSON', 'Gelişmiş · JSON ile hizmeti içe aktar')}</summary>` +
    example +
    form(
      c,
      '/sources',
      ref +
        `<label>JSON · v1.0 · 64 KiB<textarea rows="7"${jsonError} name="manifest" required>${esc(preserved)}</textarea></label>` +
        button(tr('Preview JSON', 'JSON önizlemesi'), 'import'),
      user
    ) +
    '</details>'
  );
}
interface Dashboard {
  now: number;
  active: ReturnType<typeof registrations>;
  labels: Map<string, string>;
  counts: ReturnType<typeof usage>;
}
function diagnosticLabel(tr: Translate, result: string | null) {
  if (result === 'matched') return tr('Match', 'Eşleşti');
  if (result === 'dns') return tr('DNS lookup failed', 'DNS sorgusu başarısız');
  if (result === 'tls') return tr('TLS handshake or certificate failed', 'TLS bağlantısı veya sertifika doğrulanamadı');
  if (result === 'connect') return tr('Connection failed', 'Bağlantı kurulamadı');
  if (result === 'response') return tr('Unexpected response', 'Beklenmeyen yanıt');
  if (result === 'timeout') return tr('Timed out', 'Zaman aşımı');
  if (result === 'runner') return tr('Check could not run', 'Kontrol çalıştırılamadı');
  if (result === 'limits') return tr('Limit exceeded', 'Sınır aşıldı');
  if (result === 'mismatch') return tr('Marker mismatch', 'İşaret uyuşmuyor');
  return tr('Unavailable', 'Kullanılamıyor');
}
function heldLabel(tr: Translate, reason: string | null) {
  if (reason === 'source.quota') return tr('Capacity reached', 'Kota doldu');
  if (reason === 'authority' || reason === 'source.producer') return tr('Authorization changed', 'Yetki değişti');
  if (reason === 'effectiveFrom') return tr('Activation minute unavailable', 'Etkinleştirme dakikası uygun değil');
  if (reason === 'source.targetRevision') return tr('Target changed or expired', 'Hedef değişti veya süresi doldu');
  return tr('Review the configuration and submit a new test.', 'Yapılandırmayı kontrol edip yeni test gönderin.');
}
function approvalMessage(tr: Translate) {
  return tr(
    'Sign in again. Approval requires a session less than five minutes old.',
    'Yeniden giriş yapın. Onay için oturumun beş dakikadan yeni olması gerekir.'
  );
}
function jobCard(c: Context, user: Actor, job: SourceJob, { now, active, labels, counts }: Dashboard) {
  const tr = t(c);
  const states = {
    queued: tr('Awaiting diagnostic', 'Test bekleniyor'),
    failed: tr('Test failed', 'Test başarısız'),
    passed: tr('Test passed', 'Test başarılı'),
    approved: tr('Scheduled', 'Planlandı'),
    active: tr('Applied', 'Uygulandı'),
    held: tr('On hold', 'Beklemede'),
    superseded: tr('Replaced', 'Değiştirildi'),
  };
  const d = parseDraft(job.candidate);
  const result = diagnosticLabel(tr, job.result);
  const hold = job.state === 'held' ? '<p>' + heldLabel(tr, job.holdReason) + '</p>' : '';
  const seconds = Math.max(0, Math.floor((now - (job.tested ?? now)) / 1000));
  const when = seconds === 1 ? tr('second ago', 'saniye önce') : tr('seconds ago', 'saniye önce');
  const age =
    job.tested !== null
      ? `<p>${result} · ${seconds} ${when} · ${tr('Valid until', 'Geçerlilik sonu')} ${date(job.expires!)}</p>`
      : '';
  let action = '';
  const fresh = job.expires && job.expires > now && job.effective > now;
  if (job.state === 'passed' && fresh && user.portal === 'admin') {
    action =
      user.issued <= now - 5 * minute
        ? '<p>' + approvalMessage(tr) + '</p>'
        : form(
            c,
            '/sources',
            hidden('id', job.page) +
              hidden('job', job.id) +
              hidden('stamp', job.stamp) +
              hidden('operation', randomToken(18)) +
              button(tr('Approve activation', 'Etkinleştirmeyi onayla'), 'approve'),
            user
          );
  }
  const old = active.find((x) => x.key === job.key);
  const delta = (kind: 'probe' | 'traffic') => Number(d.source.kind === kind) - Number(old?.source.kind === kind);
  return `<section><h3>${esc(labels.get(job.key)!)} · ${states[job.state]}</h3>
 <p>${esc(d.pageId)} / ${d.binding} · ${esc(d.serviceId)}</p>
 <p>${details(tr, old?.source ?? { kind: 'manual' })} → ${details(tr, d.source)} · M1 · ${date(job.effective)}</p>
 ${previousMap(tr, old)}${hold}
 <p>${tr('Dependencies', 'Bağımlılıklar')} · ${d.dependsOn.map((key) => esc(labels.get(key) ?? '—')).join(', ') || '—'} · ${esc(d.map)} · ${esc(d.release)}</p>
 <p>${tr('Target owner', 'Hedef sahibi')} · ${esc(job.owner)} · ${tr('Expected marker', 'Beklenen işaret')} · ${esc(job.marker)}</p>
 <p>${quota(counts, tr, delta('probe'), delta('traffic'))}</p>
 <small>${esc(job.id)} · v${job.version}</small>${age}${!fresh && job.state === 'passed' ? tr('Expired. Submit a new check.', 'Süresi doldu. Yeni test gönderin.') : ''}${action}</section>`;
}
function view(c: Context, store: Store, user: Actor, s: Scope, alert = '', f?: URLSearchParams, issue = '') {
  const tr = t(c),
    jobs = latestJobs(store, s);
  const now = store.now;
  const active = registrations(store, s.r.id, s.binding, now);
  const events = readings(store, s.r.id, s.binding, now);
  const counts = usage(store, s, now);
  const labels = displayServices(store, s.r.id, JSON.parse(s.r.settings).primary, lang(c));
  const dashboard = { now, active, counts, labels: new Map(labels.map((x) => [x.publicKey, x.label])) };
  const versions = sourceVersions(store, s);
  const options = store.config.monitoring ? choices(store, s) : [];
  const health = healthDashboard(c, store, s.r.id, s.binding, dashboard.labels, active, events);
  const editing = requestActions.includes(f?.get('action') ?? '');
  return page(
    c,
    user.portal,
    title(c),
    alert +
      `<div class="work-toolbar">${link(c, '/sources', tr('← All pages', '← Tüm sayfalar'))}
      ${user.portal === 'management' ? link(c, '/page?id=' + encodeURIComponent(s.r.id), tr('Manage page', 'Sayfayı yönet')) : ''}</div>
      <div class="source-tools"><strong>${esc(s.r.host)}</strong><div>
      ${health ? '<a href="#connections">' + tr('Connections', 'Bağlantılar') + '</a>' : ''}
      ${user.portal === 'management' ? link(c, '/help?topic=monitoring', tr('Setup guide', 'Kurulum rehberi')) : ''}
      ${jobs.length ? '<a href="#diagnostics">' + tr('Tests', 'Testler') + '</a>' : ''}
      ${link(c, path(s.r.id) + (['1', '7', '30', '90'].includes(c.req.query('days') ?? '') ? '&days=' + c.req.query('days') : ''), tr('Refresh', 'Yenile'))}</div></div>` +
      health +
      connections(c, store, user, s, dashboard.labels, active, jobs, events, options, editing ? f : undefined, issue) +
      `<details><summary>${tr('Limits and service identifiers', 'Limitler ve hizmet kimlikleri')}</summary>
      <p>${quota(counts, tr)}</p><ul>${labels.map((x) => `<li>${esc(x.label)} · <code>${esc(x.publicKey)}</code> · v${versions.get(x.publicKey) ?? 0}</li>`).join('')}</ul>
      <small>${esc(s.r.id)} / ${s.binding} · ${tr('Diagnostics are excluded from uptime.', 'Testler erişilebilirlik hesabına dahil edilmez.')}</small></details>` +
      (jobs.length
        ? `<h2 id="diagnostics">${tr('Diagnostics and approvals', 'Testler ve onaylar')}</h2>` +
          jobs.map((j) => jobCard(c, user, j, dashboard)).join('')
        : '') +
      (store.config.monitoring ? disclosureControls(c, store, user, s, dashboard.labels) : '') +
      editor(c, store, user, s, active, options, editing ? undefined : f),
    user
  );
}
function fields(f: URLSearchParams, ...keys: string[]) {
  const allowed = new Set(['csrf', 'action', 'id', ...keys]);
  for (const key of f.keys()) check(allowed.has(key) && (key === 'dependsOn' || f.getAll(key).length === 1), 400);
}
function draft(store: Store, s: Scope, f: URLSearchParams) {
  if (field(f, 'action') === 'preview') {
    fields(f, 'option', 'effectiveFrom', 'dependsOn');
    const option = choices(store, s).find((o) => o.token === field(f, 'option'));
    valid(option, 'source', 409);
    return parseDraft(
      JSON.stringify({
        ...option.draft,
        effectiveFrom: field(f, 'effectiveFrom'),
        dependsOn: f.getAll('dependsOn'),
      })
    );
  }
  fields(f, 'manifest', ...(field(f, 'action') === 'submit' ? ['operation', 'stamp'] : []));
  return parseDraft(field(f, 'manifest'));
}

type FormStatus = 400 | 409 | 413 | 422;
export function sourceRoutes(management: Hono, admin: Hono, store: Store) {
  for (const surface of ['management', 'admin'] as const) {
    const app = surface === 'management' ? management : admin;
    app.get('/sources', (c) => {
      const user = account(c, store, surface);
      const id = c.req.query('id');
      if (!id) return list(c, store, user);
      return c.html(view(c, store, user, sourceScope(store, id, user, false, true)));
    });
    app.post('/sources', async (c) => {
      account(c, store, surface);
      const f = await body(c, 200 * 1024);
      const user = account(c, store, surface, f),
        id = field(f, 'id'),
        tr = t(c);
      const action = field(f, 'action');
      const requesting = requestActions.includes(action);
      const s = sourceScope(store, id, user, false, requesting);
      limitMonitoring(store, user.id, 'sources');
      try {
        if (requesting) {
          fields(
            f,
            'key',
            'ticket',
            ...(action === 'request' ? controls.map((x) => x + '0') : action === 'return-request' ? ['reason'] : [])
          );
          changeConnection(store, user, f);
          return c.redirect(url(c, path(id)) + '#connection-' + encodeURIComponent(field(f, 'key')), 303);
        }
        if (surface === 'admin') {
          if (action === 'daily') {
            fields(f, 'decision', 'code');
            if (user.issued <= store.now - 5 * minute)
              return c.html(view(c, store, user, s, '<p role="alert">' + approvalMessage(tr) + '</p>'), 403);
            decideDisclosure(store, user, id, f);
            return c.redirect(url(c, path(id)), 303);
          }
          check(action === 'approve', 403);
          fields(f, 'job', 'operation', 'stamp');
          if (user.issued <= store.now - 5 * minute)
            return c.html(
              view(c, store, user, s, '<p role="alert" tabindex="-1" autofocus>' + approvalMessage(tr) + '</p>'),
              403
            );
          approveSource(store, user, id, field(f, 'job'), field(f, 'operation'), field(f, 'stamp'));
        } else {
          check(['submit', 'preview', 'import'].includes(action), 403);
          const d = draft(store, s, f);
          check(d.pageId === id && d.binding === s.binding, 403);
          if (action === 'submit') submitSource(store, user, d, field(f, 'operation'), field(f, 'stamp'));
          else {
            const { html, stamp } = diff(store, s, d, tr);
            const confirm = form(
              c,
              '/sources',
              hidden('id', id) +
                hidden('manifest', JSON.stringify(d)) +
                hidden('operation', randomToken(18)) +
                hidden('stamp', stamp) +
                button(
                  store.config.monitoring?.mode === 'external'
                    ? tr('Send for verification', 'Doğrulamaya gönder')
                    : tr('Submit for offline testing', 'Çevrimdışı test için gönder'),
                  'submit'
                ),
              user
            );
            return c.html(
              page(
                c,
                surface,
                tr('Source preview', 'Kaynak önizlemesi'),
                `<p>${esc(s.r.host)} · ${tr('No changes saved', 'Değişiklik kaydedilmedi')}</p>` +
                  html +
                  confirm +
                  link(c, path(id), tr('Cancel', 'İptal')),
                user
              )
            );
          }
        }
        return c.redirect(url(c, path(id)), 303);
      } catch (error) {
        if (!(error instanceof AppError) || ![400, 409, 413, 422].includes(error.status)) throw error;
        if (requesting) {
          const issue = typeof error.detail?.path === 'string' ? error.detail.path : '';
          const hint =
            connectionProblem(c, issue) ||
            tr('Review the latest connection and try again.', 'Güncel bağlantıyı kontrol edip tekrar deneyin.');
          return c.html(
            view(
              c,
              store,
              user,
              s,
              '<p id="connection-error" role="alert" tabindex="-1" autofocus>' + hint + '</p>',
              error.status === 422 ? f : undefined,
              issue
            ),
            error.status as FormStatus
          );
        }
        if (f.get('action') === 'daily') {
          const hint =
            error.status === 422
              ? tr('Use a new code from the authenticator.', 'Doğrulama uygulamasından yeni bir kod kullanın.')
              : tr('The decision changed. Review its current status.', 'Karar değişti. Güncel durumu kontrol edin.');
          return c.html(
            view(c, store, user, s, '<p role="alert" tabindex="-1" autofocus>' + hint + '</p>'),
            error.status as FormStatus
          );
        }
        const msg =
          error.status === 409
            ? tr('Review the latest version, capacity and proof.', 'Son sürümü, kapasiteyi ve kanıtı kontrol edin.')
            : tr('Check this field and the approved example.', 'Bu alanı ve onaylı örneği kontrol edin.');
        const size = tr(
          'Use one JSON document up to 64 KiB.',
          'En fazla 64 KiB boyutunda tek bir JSON belgesi kullanın.'
        );
        const issue = error.detail?.path;
        const alert = `<p id="source-error" role="alert" tabindex="-1" autofocus>${error.status === 413 ? size : msg} · ${esc(typeof issue === 'string' ? issue : 'manifest')}</p>`;
        return c.html(view(c, store, user, s, alert, f), error.status as 400 | 409 | 413 | 422);
      }
    });
  }
}
