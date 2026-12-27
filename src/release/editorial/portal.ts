import { randomBytes } from 'node:crypto';
import type { Context, Hono } from 'hono';
import { isContractId } from '../../domain/contracts.ts';
import { randomToken } from '../../lib/crypto.ts';
import { AppError } from '../../lib/errors.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { displayServices } from '../branding/locale-data.ts';
import { lang, account, body, check, field, link, page, t, url, type Store, type Actor } from '../core.ts';
import { date } from '../setup.ts';
import { locales } from '../public.ts';
import { execute, getReport, listReports, scope } from './engine.ts';
import { candidateFrom, editFields, editForm, isWork, labels, type Scope } from './portal-form.ts';
import { review, path, status, summary, holdLabel } from './portal-review.ts';
import type { Action, Command, Report } from './types.ts';

function header(c: Context, user: Actor, state: Scope, index = false) {
  const tr = t(c),
    { role, r, s } = state;
  let grant = tr('Responder', 'Müdahale sorumlusu');
  if (role === 'owner') grant = tr('Owner', 'Sahip');
  else if (role === 'editor') grant = tr('Publisher', 'Yayıncı');
  return `<div class="workspace-meta">${link(c, '/page?id=' + encodeURIComponent(r.id), r.host)}<small>${esc(user.email)} · ${grant}</small></div>
 <nav class="row workspace-tabs" aria-label="${tr('Publishing', 'Yayın')}">
 ${link(c, path(r.id), tr('All reports', 'Tüm kayıtlar'))}
 ${
   index
     ? `<a id="new-incident" href="${esc(url(c, path(r.id) + '&new=incident'))}">${tr('New incident', 'Yeni olay')}</a>
 <a id="new-maintenance" href="${esc(url(c, path(r.id) + '&new=maintenance'))}">${tr('Schedule maintenance', 'Bakım planla')}</a>`
     : ''
 }
 ${s.plan === 'launch' || role === 'responder' ? '' : link(c, '/templates?id=' + encodeURIComponent(r.id), tr('Templates', 'Şablonlar'))}</nav>`;
}
function indexView(c: Context, store: Store, user: Actor, state: Scope) {
  const tr = t(c),
    id = state.r.id;
  const before = c.req.query('before');
  check(before === undefined || (/^[1-9]\d*$/u.test(before) && Number.isSafeInteger(Number(before))), 400);
  const rows = listReports(store, id, state.binding, before ? Number(before) : undefined);
  const cards = rows
    .slice(0, 20)
    .map((r) => {
      const entry = r.draft ?? r.live;
      const title = entry ? labels(c).stage[entry.candidate.stage] : tr('Report', 'Kayıt');
      const detail = entry && !r.withdrawn ? entry.candidate.text[state.s.primary] : '';
      return `<article class="record"><div><h3>${link(c, path(id, r.report), title + ' · v' + r.version)}</h3>
 ${detail ? `<p class="editorial-snippet">${esc(detail)}</p>` : ''}
 <small>${entry ? date(entry.at) : esc(r.report)}</small></div><span class="tag">${status(c, r)}${r.held ? ' · ' + holdLabel(c) : ''}</span></article>`;
    })
    .join('');
  const empty = `<p>${tr('No reports here yet. Start an incident or schedule maintenance.', 'Henüz kayıt yok. Olay başlatın veya bakım planlayın.')}</p>`;
  const older =
    rows.length > 20 ? link(c, path(id) + '&before=' + rows[19]!.id, tr('Older reports', 'Önceki kayıtlar')) : '';
  return c.html(
    page(
      c,
      'management',
      tr('Incident and maintenance reports', 'Olay ve bakım kayıtları'),
      header(c, user, state, true) +
        `<section><h2>${tr('Reports and saved drafts', 'Kayıtlar ve kayıtlı taslaklar')}</h2>
 <p>${tr('Resume a saved draft here after signing in. Subscribers receive no email while delivery is paused.', 'Tekrar giriş yaptıktan sonra kayıtlı taslağa buradan devam edebilirsiniz. Gönderim duraklatıldığı için abonelere e-posta gitmez.')}</p>
 ${cards || empty}${older}</section>`,
      user
    )
  );
}
function issue(c: Context, code: number, key: string) {
  const tr = t(c);
  if (code === 412)
    return tr(
      'This version changed. Compare the saved revision below before continuing.',
      'Bu sürüm değişti. Devam etmeden önce aşağıdaki kayıtlı sürümle karşılaştırın.'
    );
  if (code === 409)
    return tr(
      'This change conflicts with the current stage, approval or delivery. Check the latest revision and outstanding notifications.',
      'Değişiklik mevcut aşama, onay veya gönderimle çakışıyor. Son sürümü ve bekleyen bildirimleri kontrol edin.'
    );
  if (code === 429)
    return tr(
      'Too many changes. Wait a minute before trying again.',
      'Çok fazla değişiklik. Tekrar denemeden önce bir dakika bekleyin.'
    );
  return fieldIssue(c, key);
}
function fieldIssue(c: Context, key: string) {
  const tr = t(c);
  if (key === 'note')
    return tr(
      'Enter a plain-text reason of up to 240 characters without links or private details.',
      'En fazla 240 karakterlik, bağlantı ve özel bilgi içermeyen düz metin bir gerekçe yazın.'
    );
  if (key === 'templateNext')
    return tr(
      'Set a next update time. For scheduled or closed stages, choose a template without {next}.',
      'Sonraki güncelleme saatini girin. Planlanmış veya kapanmış aşamalar için {next} içermeyen bir şablon seçin.'
    );
  if (key === 'templateService')
    return tr(
      'These service names cannot be inserted as plain text. Choose a template without {service} or write the message manually.',
      'Bu hizmet adları düz metin olarak eklenemiyor. {service} içermeyen bir şablon seçin veya metni elle yazın.'
    );
  if (key === 'template')
    return tr(
      'Check the template after substitution. Each message must fit 1,000 plain characters without links.',
      'Değişkenleri ekledikten sonra şablonu kontrol edin. Her metin en fazla 1.000 karakter olmalı ve bağlantı içermemelidir.'
    );
  if (['zone', 'start', 'end', 'startOffset', 'endOffset', 'interval'].includes(key))
    return tr(
      'Check the zone, local dates and UTC offsets. Choose an existing time, specify the offset for repeated hours and end after the start.',
      'Saat dilimini, yerel tarihleri ve UTC farklarını kontrol edin. Geçerli bir saat seçin, tekrarlanan saatlerin farkını belirtin ve bitişi başlangıçtan sonraya ayarlayın.'
    );
  if (key === 'reason')
    return tr(
      'Choose confirmed impact for a known outage. Use possible impact only while investigating.',
      'Bilinen kesintide doğrulanmış etkiyi seçin. Olası etkiyi yalnızca inceleme sırasında kullanın.'
    );
  if (key === 'next') return tr('Choose a future UTC update time.', 'İleri bir UTC güncelleme saati seçin.');
  if (key === 'until')
    return tr(
      'Choose an impact and expiry within the next 60 minutes, or clear both.',
      'Etki ve sonraki 60 dakika içinde bir bitiş saati seçin ya da ikisini de temizleyin.'
    );
  if (key === 'keys') return tr('Select at least one current service.', 'En az bir geçerli hizmet seçin.');
  if (key === 'verified')
    return tr(
      'Record responder verification before proceeding.',
      'Devam etmeden önce müdahale sorumlusunun doğrulamasını kaydedin.'
    );
  if (key === 'translation')
    return tr(
      'For a translation change, select Translation only and Page only. A repeat notification needs a new update.',
      'Çeviri değişikliği için Yalnızca çeviri ve Yalnızca sayfa seçeneklerini seçin. Tekrar bildirim için yeni bir güncelleme gerekir.'
    );
  if (key === 'notify')
    return tr(
      'Check your notification decision. Translations must keep the original primary text, scope and timing and use page only.',
      'Bildirim kararını kontrol edin. Çevirilerde ana metin, kapsam ve zaman aynı kalmalı, yalnızca sayfa seçilmelidir.'
    );
  const supported: readonly string[] = locales;
  if (key === 'text' || supported.includes(key))
    return tr(
      'Check every enabled language for complete plain text without links.',
      'Etkin tüm dillerde metinlerin eksiksiz, düz ve bağlantısız olduğunu doğrulayın.'
    );
  return tr(
    'Check the stage, reason and required confirmations. Save edits as a new draft before review.',
    'Aşamayı, gerekçeyi ve gerekli onayları kontrol edin. İnceleme öncesinde değişiklikleri yeni bir taslak olarak kaydedin.'
  );
}
function languageToggle(c: Context, r: Report, edit: boolean, work: boolean) {
  const tr = t(c);
  const alternate = tr('tr', 'en');
  const report = path(r.page, r.report);
  if (!edit || r.withdrawn)
    return `<a hreflang="${alternate}" href="${esc(report)}&amp;lang=${alternate}">${tr('Türkçe', 'English')}</a>`;
  // Unsaved drafts have no report GET until the first successful save.
  const category = work ? 'maintenance' : 'incident';
  const target = r.version ? report + '&edit=1' : path(r.page) + '&new=' + category;
  // The first submitter in document order handles Enter in a text input.
  return `<input type="submit" hidden form="draft" name="action" value="save">
  <button class="secondary" form="draft" name="action" value="language" formnovalidate formaction="${esc(target)}&amp;lang=${alternate}" lang="${alternate}">${tr('Türkçe', 'English')}</button>`;
}
function detail(
  c: Context,
  store: Store,
  user: Actor,
  state: Scope,
  r: Report,
  { edit, work, f, error }: { edit: boolean; work: boolean; f?: URLSearchParams; error?: AppError }
) {
  const tr = t(c);
  const fieldKey = error?.detail?.key;
  const key = typeof fieldKey === 'string' ? fieldKey.replace(/^text_/u, '') : '';
  const stale =
    f?.get('conflict') === '1' ||
    (!!error && ([409, 412].includes(error.status) || r.version !== Number(f?.get('version'))));
  const notice = error
    ? `<p id="field-error" role="alert" tabindex="-1" autofocus>${issue(c, error.status, key)}</p>`
    : '';
  let content: string;
  if (r.withdrawn) {
    content = `<section><h2>${tr('Withdrawn', 'Geri çekildi')}</h2><p>${tr('All copies are restricted. Check the public page and reconcile previous deliveries.', 'Tüm kopyalar kısıtlandı. Herkese açık sayfayı ve önceki gönderimleri kontrol edin.')}</p></section>`;
  } else if (edit) {
    const latest = r.draft ?? r.live;
    const previous =
      stale && latest
        ? `<section><h2>${tr('Latest saved revision', 'Son kayıtlı sürüm')}</h2>${summary(c, state, latest)}</section>`
        : '';
    content = previous + editForm(c, store, user, state, r, { work, f, problem: key, stale });
  } else content = review(c, store, user, state, r, f, error?.status === 422 && !stale);
  return c.html(
    page(
      c,
      'management',
      edit ? tr('Prepare an update', 'Duyuru hazırla') : tr('Review and publish', 'İncele ve yayımla'),
      header(c, user, state) + notice + content,
      user,
      false,
      languageToggle(c, r, edit, work)
    ),
    (error?.status ?? 200) as 200
  );
}

function parseFields(f: URLSearchParams, action: Action, editing: boolean) {
  const fields = ['csrf', 'id', 'binding', 'version', 'report', 'operation', 'action'];
  if (editing) fields.push(...editFields);
  else if (['submit', 'approve', 'publish'].includes(action))
    fields.push('confirm', ...locales.map((l) => 'review_' + l), ...(action === 'submit' ? ['note'] : []));
  else fields.push('note', 'confirm');
  for (const name of f.keys()) {
    check(fields.includes(name), 400);
    if (name !== 'keys') field(f, name);
  }
  check(/^\d+$/u.test(field(f, 'version')) && Number.isSafeInteger(Number(field(f, 'version'))), 400);
}
// A replay must keep its original decision even after impact expiry or a new publication.
// The engine still compares the entire command digest before returning a receipt.
function savedChoice(store: Store, r: Report, f: URLSearchParams, actor: string) {
  if (Number(field(f, 'version')) === r.version || field(f, 'notify') !== 'policy') return;
  const previous = store.db.get<{ notify: number }>(
    `SELECT json_extract(v.entry,'$.candidate.notify') notify FROM editorial_receipt h
     JOIN editorial_revision v ON v.page=h.page AND v.binding=h.binding
       AND v.report=json_extract(h.receipt,'$.report') AND v.revision=json_extract(h.receipt,'$.revision')
     WHERE h.page=? AND h.binding=? AND h.actor=? AND h.operation=? AND v.report=? AND v.entry IS NOT NULL`,
    [r.page, r.binding, actor, field(f, 'operation'), r.report]
  );
  return previous && !!previous.notify;
}
function command(
  store: Store,
  r: Report,
  f: URLSearchParams,
  action: Action,
  apply: boolean,
  state: Scope,
  actor: string
): Command {
  const cmd: Command = {
    action,
    page: r.page,
    report: r.report,
    operation: field(f, 'operation'),
    version: Number(field(f, 'version')),
  };
  if (action === 'save') {
    cmd.candidate = candidateFrom(store, r, f, apply, savedChoice(store, r, f, actor));
    return cmd;
  }
  if (cmd.version === r.version && ['submit', 'approve', 'publish'].includes(action)) {
    const text = r.draft?.candidate.text;
    for (const l of locales) if (state.s.languages.includes(l) || text?.[l]) check(field(f, 'review_' + l) === 'on');
  }
  if (['submit', 'approve', 'publish', 'withdraw'].includes(action)) check(field(f, 'confirm') === 'on');
  if (field(f, 'confirm') === 'on') cmd.confirm = true;
  if (field(f, 'note').trim()) cmd.reason = field(f, 'note').trim();
  return cmd;
}

export function editorialRoutes(management: Hono, store: Store) {
  management.get('/updates', (c) => {
    const user = account(c, store, 'management');
    const id = c.req.query('id') ?? '';
    const state = scope(store, id, user);
    state.catalog = displayServices(store, id, state.s.primary, lang(c), state.catalog);
    const report = c.req.query('report'),
      kind = c.req.query('new');
    if (!report && !kind) return indexView(c, store, user, state);
    check(!kind || (!report && ['incident', 'maintenance'].includes(kind)), 400);
    const key = report ?? 'r' + randomBytes(16).toString('hex');
    check(isContractId(key), 400);
    const r = getReport(store, id, state.binding, key);
    check(kind || r.version, 404);
    const entry = r.draft ?? r.live;
    return detail(c, store, user, state, r, {
      edit: !!kind || c.req.query('edit') === '1',
      work: entry ? isWork(entry.candidate.stage) : kind === 'maintenance',
    });
  });
  management.post('/updates', async (c) => {
    account(c, store, 'management');
    const f = await body(c, 80 * 1024);
    const user = account(c, store, 'management', f);
    const id = field(f, 'id'),
      report = field(f, 'report');
    const state = scope(store, id, user);
    state.catalog = displayServices(store, id, state.s.primary, lang(c), state.catalog);
    check(field(f, 'binding') === String(state.binding), 403);
    check(isContractId(report), 400);
    const apply = field(f, 'action') === 'apply';
    const language = field(f, 'action') === 'language';
    const action = (apply || language ? 'save' : field(f, 'action')) as Action;
    check(['save', 'submit', 'approve', 'return', 'reject', 'cancel', 'publish', 'withdraw'].includes(action), 400);
    const editing = action === 'save';
    parseFields(f, action, editing);
    const json = editing && !apply && c.req.header('accept') === 'application/json';
    const r = getReport(store, id, state.binding, report);
    try {
      if (language) {
        check(Number(field(f, 'version')) === r.version, 412);
        return detail(c, store, user, state, r, { edit: true, work: isWork(field(f, 'stage')), f });
      }
      if (editing && field(f, 'conflict') === '1') check(field(f, 'reconcile') === 'on', 412);
      const receipt = execute(store, user, command(store, r, f, action, apply, state, user.id));
      const target = path(id, receipt.report);
      if (json)
        return c.json({
          version: receipt.version,
          operation: randomToken(18),
          location: url(c, target + '&edit=1'),
        });
      return c.redirect(url(c, target), 303);
    } catch (error) {
      if (!(error instanceof AppError) || ![409, 412, 422, 429].includes(error.status)) throw error;
      if (error.status === 429) c.header('Retry-After', '60');
      if (json) return c.json({ error: error.code }, error.status as 422);
      return detail(c, store, user, state, r, { edit: editing, work: isWork(field(f, 'stage')), f, error });
    }
  });
}
