import { Hono, type Context } from 'hono';
import { isContractId } from '../domain/contracts.ts';
import { parseOnboardingManifest, type OnboardingManifest } from '../integrations/onboarding.ts';
import { sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import { PLATFORM_SCOPE, type createPlatformRuntime } from '../platform-runtime.ts';
import { utcNow } from '../services/registry.ts';
import type { StaffSession } from '../services/staff.ts';
import { escapeHtml, timeTag } from './html.ts';
import { readForm } from './http.ts';
import { field, hidden, mountStaffSession } from './staff-session.ts';

const MAX_SETUP_FORM = 224 * 1024;

interface SetupRequest {
  id: string;
  org_id: string;
  product_id: string;
  env_id: string;
  requested_by: string;
  created_at: string;
  completed_at: string | null;
  placement_slot: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  requester_grant_id: string | null;
}

export function createPlatformApp({ access, audit, placement }: ReturnType<typeof createPlatformRuntime>): Hono {
  const db = access.stores.registry;
  const app = new Hono();
  const { user, staffHtml } = mountStaffSession(app, access, 'UptimeFinch back office', 'uptimefinch-platform');

  function language(c: Context) {
    const lang = c.req.query('lang') === 'tr' ? 'tr' : 'en';
    const copy = (en: string, tr: string) => lang === 'tr' ? tr : en;
    const suffix = copy('', '?lang=tr');
    const alternate = copy('tr', 'en');
    const switcher = `<p><a href="?lang=${alternate}" lang="${alternate}">${copy('Türkçe', 'English')}</a></p>`;
    const page = (title: string, content: string, session: StaffSession) => staffHtml(title, switcher + content, session, lang);
    return { copy, lang, suffix, page };
  }

  function operator(c: Context): StaffSession {
    const session = user(c);
    access.requireGrant(session, PLATFORM_SCOPE, ['org_admin']);
    return session;
  }

  function record(row: SetupRequest, session: StaffSession, action: string) {
    audit.record({ scope: { orgId: row.org_id, productId: row.product_id, envId: row.env_id }, action,
      actor: { type: 'staff', id: session.userId }, targetType: 'setup-request', targetId: row.id, outcome: 'allowed' }, 'registry');
  }

  function setupForm(c: Context, session: StaffSession, input?: { reference: string; manifest: string }, issue = '') {
    const { copy, suffix } = language(c);
    return `<section class="card"><h2>${copy('Prepare a private workspace', 'Özel çalışma alanı hazırlayın')}</h2>
      <p>${copy('Use the agreed synthetic request reference and the customer’s local integration manifest.', 'Test talebinin kodunu ve müşterinin yerel entegrasyon manifestini kullanın.')}</p>
      ${issue ? `<p class="alert" id="setup-error" tabindex="-1" autofocus>${escapeHtml(issue)}</p>` : ''}
      <form method="post" action="/staff/setup${suffix}">${hidden('csrf', session.csrf)}
      <div class="field"><label for="request-reference">${copy('Request reference', 'Talep kodu')}</label><input id="request-reference" name="reference"
        value="${escapeHtml(input?.reference ?? '')}" maxlength="64" required></div>
      <div class="field"><label for="manifest">${copy('Integration manifest', 'Entegrasyon manifesti')}</label><textarea id="manifest" name="manifest" rows="8" ${issue ? 'aria-invalid="true" aria-describedby="setup-error"' : ''}
        spellcheck="false" required>${escapeHtml(input?.manifest ?? '')}</textarea></div>
      <button>${copy('Save for review', 'İncelemeye gönder')}</button></form></section>`;
  }

  app.get('/', (c) => c.redirect('/staff' + language(c).suffix, 303));
  app.get('/staff', (c) => {
    const { copy, suffix, page } = language(c);
    let session: StaffSession;
    try { session = user(c); } catch (error) {
      if (error instanceof AppError && error.status === 401) return c.redirect('/staff/login' + suffix, 303);
      throw error;
    }
    if (session.recoveryRequired) return c.redirect('/staff/rotate' + suffix, 303);
    if (!access.grants(session.userId).some(grant => grant.orgId === PLATFORM_SCOPE.orgId && grant.role === 'org_admin')) {
      return c.redirect('/staff/custody/claim' + suffix, 303);
    }
    access.requireGrant(session, PLATFORM_SCOPE, ['org_admin']);
    const requests = db.all<SetupRequest>(`SELECT id,org_id,product_id,env_id,requested_by,created_at,completed_at,placement_slot,reviewed_by,reviewed_at
      FROM platform_setup_requests ORDER BY completed_at IS NOT NULL,created_at DESC,id LIMIT 30`);
    return c.html(page(copy('Workspace setup', 'Çalışma alanı kurulumu'), `<section class="card"><h2>${copy('Setup queue', 'Kurulum talepleri')}</h2>
      <form class="filters" action="/staff/setup" method="get">${suffix ? hidden('lang', 'tr') : ''}<div class="field"><label for="lookup">${copy('Find a request by reference', 'Talep koduyla ara')}</label>
      <input id="lookup" name="reference" maxlength="64" required></div><button class="secondary">${copy('Find request', 'Talebi bul')}</button></form>
      ${requests.length ? `<ul class="rows">${requests.map((row) => `<li><a href="/staff/setup/${escapeHtml(row.id)}${suffix}">${escapeHtml(row.id)}</a>
        <span class="muted"> · ${escapeHtml(row.org_id)} / ${escapeHtml(row.env_id)} · ${row.completed_at ? copy('Placement completed', 'Kurulum tamamlandı')
          : row.reviewed_at ? copy('Approved · placement pending', 'Onaylandı · kaynak bekleniyor') : copy('Awaiting review', 'İnceleme bekleniyor')}</span></li>`).join('')}</ul>`
        : copy('<p>No setup requests yet.</p>', '<p>Henüz kurulum talebi yok.</p>')}</section>${setupForm(c, session)}`, session));
  });

  app.get('/staff/setup', (c) => {
    const { copy, suffix, page } = language(c);
    const session = operator(c);
    const reference = c.req.query('reference')?.trim();
    if (!isContractId(reference) || !db.get('SELECT id FROM platform_setup_requests WHERE id=?', [reference])) {
      return c.html(page(copy('Request unavailable', 'Talep bulunamadı'), `<p>${copy('Check the request reference.', 'Talep kodunu kontrol edin.')} <a href="/staff${suffix}">${copy('Return to queue', 'Listeye dön')}</a></p>`, session), 404);
    }
    return c.redirect(`/staff/setup/${reference}${suffix}`, 303);
  });

  app.post('/staff/setup', async (c) => {
    const session = operator(c);
    const { copy, suffix, page } = language(c);
    const form = await readForm(c, MAX_SETUP_FORM);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const input = { reference: field(form, 'reference').trim(), manifest: field(form, 'manifest') };
    try {
      if (!isContractId(input.reference)) throw new AppError(422, 'invalid', 'Use a lowercase reference with letters, numbers and hyphens.');
      let manifest: OnboardingManifest;
      try { manifest = parseOnboardingManifest(input.manifest); }
      catch (error) { throw new AppError(422, 'invalid', error instanceof Error ? error.message : 'Check the manifest format.'); }
      if (manifest.scope.stage !== 'local') throw new AppError(422, 'invalid', 'Use a synthetic local manifest.');
      const origin = new URL(access.stores.config.staffOrigin);
      if (manifest.scope.orgId === PLATFORM_SCOPE.orgId || manifest.page.hostname === origin.hostname) {
        throw new AppError(422, 'scope', 'This organization or hostname is reserved for the back office.');
      }
      await placement('validate', input.reference, input.manifest);
      const { orgId, productId, envId } = manifest.scope;
      const digest = sha256Hex(JSON.stringify(manifest));
      db.transaction(() => {
        const grant = access.requireGrant(session, PLATFORM_SCOPE, ['org_admin']);
        const prior = db.get<{ digest: string; requester_grant_id: string | null }>(
          'SELECT digest,requester_grant_id FROM platform_setup_requests WHERE id=?', [input.reference]);
        if (prior?.digest === digest && prior.requester_grant_id) return;
        if (prior) throw new AppError(409, 'conflict', 'This reference belongs to another manifest. Open the original request or use a new reference.');
        const createdAt = utcNow(access.stores.config.clock);
        db.run(`INSERT INTO platform_setup_requests (id,org_id,product_id,env_id,manifest_json,digest,requested_by,created_at,requester_grant_id)
          VALUES (?,?,?,?,?,?,?,?,?)`, [input.reference, orgId, productId, envId, input.manifest, digest, session.userId, createdAt, grant.id]);
        record({ id: input.reference, org_id: orgId, product_id: productId, env_id: envId, requested_by: session.userId,
          created_at: createdAt, completed_at: null, placement_slot: null, reviewed_by: null, reviewed_at: null, requester_grant_id: grant.id }, session, 'setup.request');
      });
      return c.redirect(`/staff/setup/${input.reference}${suffix}`, 303);
    } catch (error) {
      if (!(error instanceof AppError) || ![409, 422, 503].includes(error.status)) throw error;
      if (error.status === 503) return c.html(page(copy('Try again', 'Yeniden deneyin'), setupForm(c, session, input, copy('Setup service unavailable.', 'Kurulum hizmetine erişilemiyor.')), session), 503);
      return c.html(page(copy('Review setup details', 'Kurulum bilgilerini kontrol edin'), setupForm(c, session, input, copy(error.message, error.status === 409 ? 'Bu talep kodu kullanımda.' : 'Talep kodunu, yerel manifesti ve alan adlarını kontrol edin.')), session), error.status === 409 ? 409 : 422);
    }
  });

  function request(id: string) {
    const row = db.get<SetupRequest & { manifest_json: string; digest: string }>('SELECT * FROM platform_setup_requests WHERE id=?', [id]);
    if (!row) throw new AppError(404, 'missing', 'setup request unavailable');
    return row;
  }

  async function review(c: Context, session: StaffSession, row: ReturnType<typeof request>, issue = '', status: 200 | 403 | 409 | 422 | 503 = 200) {
    const { copy, suffix, page } = language(c);
    const manifest = parseOnboardingManifest(row.manifest_json);
    const canReview = !row.completed_at && session.userId !== row.requested_by && (!row.reviewed_by || row.reviewed_by === session.userId);
    const state = row.completed_at ? (await placement('state', row.id, row.manifest_json)).state : 'pending';
    const available = state === 'ready';
    const retired = row.completed_at && state === 'retired';
    return c.html(page(manifest.page.productName, `<section class="card"><p><a href="/staff${suffix}">${copy('Back to setup queue', 'Kurulum taleplerine dön')}</a></p>
      <h2>${retired ? copy('Workspace retired', 'Çalışma alanı kapatıldı') : row.completed_at ? (available ? copy('Private workspace ready', 'Özel çalışma alanı hazır') : copy('Workspace unavailable', 'Çalışma alanına erişilemiyor')) : copy('Review private workspace', 'Özel çalışma alanını inceleyin')}</h2>
      ${issue ? `<p class="alert" id="setup-error" tabindex="-1" autofocus>${escapeHtml(issue)}</p>` : ''}
      <dl><dt>${copy('Reference', 'Talep kodu')}</dt><dd>${escapeHtml(row.id)}</dd><dt>${copy('Organization', 'Kuruluş')}</dt><dd>${escapeHtml(row.org_id)}</dd>
      <dt>${copy('Product environment', 'Ürün ortamı')}</dt><dd>${escapeHtml(row.product_id)} / ${escapeHtml(row.env_id)}</dd>
      <dt>${copy('Proposed status hostname', 'Önerilen durum sayfası alan adı')}</dt><dd>${escapeHtml(manifest.page.hostname)}</dd>
      <dt>${copy('Requested', 'Talep tarihi')}</dt><dd>${timeTag(row.created_at)}</dd>${row.completed_at ? `<dt>${copy('Placement', 'Kaynak')}</dt><dd>${escapeHtml(row.placement_slot ?? '')}</dd>` : ''}</dl>
      <h3>${copy('Service preview', 'Hizmet önizlemesi')}</h3><ul>${manifest.components.map(({ labels }) => `<li>${escapeHtml(labels.en)} <span lang="tr">· ${escapeHtml(labels.tr)}</span></li>`).join('')}</ul>
      ${retired ? copy('<p>Placement is retained as historical evidence. Start a new request for an approved replacement environment.</p>', '<p>Kaynak bilgileri kayıt amacıyla saklanır. Yeni ortam için ayrı bir talep başlatın.</p>')
        : row.completed_at ? available ? copy('<p>Issue the customer’s local enrollment if needed. Review domain proof and publication in the customer workspace.</p>', '<p>Gerekirse müşteri için yerel kayıt oluşturun. Alan adı doğrulamasını ve yayın kararını müşteri panelinde inceleyin.</p>')
          : copy('<p>Review the scoped restore record before retrying setup or issuing access.</p>', '<p>Yeniden denemeden veya erişim vermeden önce geri yükleme kaydını kontrol edin.</p>') : canReview
        ? `<form method="post">${hidden('csrf', session.csrf)}${hidden('digest', row.digest)}
          <label><input type="checkbox" name="verified" value="yes" required> ${copy('I verified the synthetic organization and intended workspace.', 'Test kuruluşunu ve hedef çalışma alanını doğruladım.')}</label>
          <div class="field"><label for="code">${copy('Current authenticator code', 'Güncel doğrulama kodu')}</label><input id="code" name="code" inputmode="numeric" pattern="[0-9]{6}"
          autocomplete="one-time-code" required></div><button>${copy('Approve and prepare workspace', 'Onayla ve çalışma alanını hazırla')}</button></form>`
        : copy('<p>Ask another workforce administrator to review this request.</p>', '<p>Talebi incelemesi için başka bir yöneticiye başvurun.</p>')}</section>`, session), status);
  }

  app.get('/staff/setup/:id', (c) => review(c, operator(c), request(c.req.param('id'))));
  app.post('/staff/setup/:id', async (c) => {
    const session = operator(c);
    const { copy, suffix } = language(c);
    const form = await readForm(c, 4096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const row = request(c.req.param('id'));
    if (session.userId === row.requested_by || field(form, 'verified') !== 'yes' || field(form, 'digest') !== row.digest) {
      return review(c, session, row, copy('An independent reviewer must confirm the current request.', 'Talebi başka bir yönetici onaylamalıdır.'), 403);
    }
    if (row.completed_at) return c.redirect(`/staff/setup/${row.id}${suffix}`, 303);
    const requireCurrentRequester = () => {
      if (!row.requester_grant_id || !access.matchesGrant(row.requested_by, row.requester_grant_id, PLATFORM_SCOPE, 'org_admin')) {
        throw new AppError(409, 'conflict', 'Requester authority changed. Submit a new request from an active administrator.');
      }
    };
    try {
      requireCurrentRequester();
      await placement('validate', row.id, row.manifest_json);
      access.reverify(session, field(form, 'code'));
      db.transaction(() => {
        access.requireFresh(session);
        access.requireGrant(session, PLATFORM_SCOPE, ['org_admin']);
        requireCurrentRequester();
        const previous = request(row.id).reviewed_by;
        if (previous && previous !== session.userId) throw new AppError(409, 'conflict', 'Ask the original reviewer to resume this request.');
        if (db.run('UPDATE platform_setup_requests SET reviewed_by=?,reviewed_at=? WHERE id=? AND reviewed_at IS NULL',
          [session.userId, utcNow(access.stores.config.clock), row.id]).changes) record(row, session, 'setup.approve');
      });
      const { slotId } = await placement('place', row.id, row.manifest_json);
      if (!slotId) throw new AppError(503, 'unavailable', 'Check the workspace status and retry.');
      db.transaction(() => {
        if (db.run(`UPDATE platform_setup_requests SET completed_at=?,placement_slot=? WHERE id=? AND completed_at IS NULL`,
          [utcNow(access.stores.config.clock), slotId, row.id]).changes) record(row, session, 'setup.place');
      });
      return c.redirect(`/staff/setup/${row.id}${suffix}`, 303);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      if (error.status === 403) return review(c, session, row, copy('Use a new authenticator code before retrying.', 'Tekrar denemek için yeni doğrulama kodu girin.'), 403);
      if (error.status === 422) return review(c, session, row, copy(error.message, 'Alan adlarını ve ortamı kontrol edin.'), 422);
      if (error.status === 409) return review(c, session, row, copy(error.message, 'Talep sahibinin yetkisini ve mevcut rezervasyonu kontrol edin.'), 409);
      if (error.status === 503) return review(c, session, row, copy(error.message, 'Kurulum hizmeti veya kapasite sağlandığında aynı talebi yeniden deneyin.'), 503);
      throw error;
    }
  });
  return app;
}
