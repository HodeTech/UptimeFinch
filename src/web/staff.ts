import { randomBytes } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { EDITORIAL_STAGES, EDITORIAL_REASONS, ContractError, validateEditorialCommandV1 } from '../domain/contracts.ts';
import type { StoreManager } from '../db/stores.ts';
import { formatUtc, parseUtc, TimeFormatError } from '../domain/time.ts';
import { AuditService } from '../services/audit.ts';
import { reviewDeletionRequest } from '../services/consent.ts';
import type { Controls } from '../services/controls.ts';
import { AppError } from '../lib/errors.ts';
import { parseStrictJson } from '../lib/strict-json.ts';
import type { Archives } from '../services/archive.ts';
import type { Delivery } from '../services/delivery.ts';
import type { Domains } from '../services/domains.ts';
import type { Retirement } from '../services/retirement.ts';
import type { NumericApproval } from '../services/numeric.ts';
import type { Editorial, EditorialReceipt } from '../services/editorial.ts';
import { CASE_TRANSITIONS, type CaseState, type Evaluator } from '../services/evaluator.ts';
import { covers, pageFor, pageScope, type PageRow } from '../services/registry.ts';
import { ROLES, type StaffAccess, type StaffSession, type Role } from '../services/staff.ts';
import { escapeHtml, stageLabel, timeTag } from './html.ts';
import { readForm, readJson } from './http.ts';
import { field, hidden, mountStaffSession } from './staff-session.ts';
import { mountCustomerSetup } from './customer-setup.ts';
import { mountCommercialView } from './commercial.ts';
import { mountPresentation } from './presentation.ts';

const MAX_FORM = 16 * 1024;

function version(value: string): number {
  const match = /^"(0|[1-9]\d{0,9})"$/u.exec(value);
  if (!match) throw new AppError(412, 'version', 'editorial version required');
  return Number(match[1]);
}

export function createStaffApp(stores: StoreManager, access: StaffAccess, editorial: Editorial, controls: Controls, evaluator: Evaluator,
  numeric: NumericApproval, delivery: Delivery, domains: Domains, archives: Archives, retirement: Retirement): Hono {
  const config = stores.config;
  const audit = new AuditService(stores, config.clock);
  const app = new Hono();
  const sessionRoutes = mountStaffSession(app, access);
  const { user, staffHtml } = sessionRoutes;
  mountCustomerSetup(app, access, sessionRoutes);
  mountCommercialView(app, access, sessionRoutes, controls);
  mountPresentation(app, access, sessionRoutes);
  app.get('/', (c) => c.redirect('/staff', 303));

  function scopeFor(session: StaffSession, envId: string, pageId: string) {
    const target = pageFor(stores, envId, pageId);
    if (!target) throw new AppError(403, 'scope', 'access denied for this page');
    const grant = access.requireGrant(session, target.scope, ['org_admin', 'product_operator', 'responder', 'communications_owner', 'privacy_reviewer']);
    return { ...target, grant };
  }

  app.get('/staff/authority', (c) => {
    const session = user(c);
    const grants = access.grants(session.userId).filter((grant) => grant.role === 'org_admin');
    if (grants.length === 0 || session.recoveryRequired) throw new AppError(403, 'scope', 'administration grant required');
    const directory = [...new Set(grants.filter(({ productId, envId, pageId }) => !productId && !envId && !pageId)
      .map(({ orgId }) => orgId))].flatMap((orgId) => stores.registry.all<{ id: string; email: string; status: string }>(
        "SELECT id,email,status FROM staff_users WHERE home_org_id=? AND status<>'removed' ORDER BY email", [orgId])
      .map((item) => `<li>${escapeHtml(orgId)} · ${escapeHtml(item.email)} · ${escapeHtml(item.status)}<br><code>${escapeHtml(item.id)}</code>
        <ul>${access.grants(item.id).map((grant) => `<li>${escapeHtml(grant.role)} · ${escapeHtml([grant.productId, grant.envId, grant.pageId].filter(Boolean).join(' / ') || 'organization')} · <code>${escapeHtml(grant.id)}</code></li>`).join('')}</ul></li>`));
    return c.html(staffHtml('Staff authority', `<section class="card"><h2>Fresh verification</h2>
      <form method="post" action="/staff/reverify">${hidden('csrf', session.csrf)}
      <div class="field"><label for="reauth-code">Current authenticator code</label><input id="reauth-code" name="code" inputmode="numeric" required></div>
      <button>Verify for five minutes</button></form></section>
      <section class="card"><h2>Invite staff</h2><form method="post" action="/staff/invite">${hidden('csrf', session.csrf)}
      <div class="field"><label for="invite-org">Organization key</label><input id="invite-org" name="org" value="${escapeHtml(grants[0]!.orgId)}" required></div>
      <div class="field"><label for="new-address">Synthetic staff email</label><input id="new-address" type="email" name="email" required></div>
      <div class="field"><label for="name">Display name</label><input id="name" name="displayName" required></div>
      <button>Create enrollment</button></form></section>
      <section class="card"><h2>Enrolled staff</h2><p>Check the account and organization before approving any change.</p>
      <ul class="rows">${directory.join('')}</ul></section>
      <section class="card"><h2>Role approval</h2><form method="post" action="/staff/authority">${hidden('csrf', session.csrf)}
      <div class="grid"><div class="field"><label for="org">Organization key</label><input id="org" name="org" value="${escapeHtml(grants[0]!.orgId)}" required></div>
      <div class="field"><label for="product">Product key</label><input id="product" name="product"></div>
      <div class="field"><label for="env">Environment key</label><input id="env" name="env"></div>
      <div class="field"><label for="page">Page ID</label><input id="page" name="page"></div></div>
      <div class="field"><label for="subject">Staff ID</label><input id="subject" name="subject" required></div>
      <div class="field"><label for="role">Role</label><select id="role" name="role">${ROLES.map((role) => `<option value="${role}">${role.replaceAll('_', ' ')}</option>`).join('')}</select></div>
      <div class="field"><label for="until">Grant expires in UTC</label><input id="until" name="until" placeholder="${formatUtc(Math.floor(config.clock() / 1000) * 1000 + 86_400_000)}"></div>
      <div class="field"><label for="approval">Approval ID</label><input id="approval" name="approval"></div>
      <button name="action" value="request">Request review</button> <button name="action" value="approve">Second approval</button>
      <button name="action" value="grant">Apply approved grant</button>
      <h3>Revoke a grant or disable an account</h3>
      <p>Enter the staff ID and organization above. Administrator revocation and account changes require a second administrator and two remaining administrators.</p>
      <label for="authority-change">Action</label><select name="change" id="authority-change">
      <option value="revoke">Revoke one grant</option><option value="suspended">Suspend account and revoke access</option>
      <option value="removed">Remove account and revoke access</option></select>
      <label for="grant-id">Existing grant ID for revocation</label><input id="grant-id" name="grant">
      <button name="action" value="request-removal">Request review</button>
      <button name="action" value="approve-removal">Second approval</button>
      <button name="action" value="apply-removal">Apply selected action</button></form></section>
      <section class="card"><h2>Recovery custody</h2><form method="post" action="/staff/custody">${hidden('csrf', session.csrf)}
      <div class="field"><label for="custody-subject">Staff ID</label><input id="custody-subject" name="subject" required></div>
      <div class="field"><label for="custodian-one">First custodian staff ID</label><input id="custodian-one" name="first" required></div>
      <div class="field"><label for="custodian-two">Second custodian staff ID</label><input id="custodian-two" name="second" required></div>
      <div class="field"><label for="custody-approval">Approval ID</label><input id="custody-approval" name="approval"></div>
      <button name="action" value="request">Request review</button> <button name="action" value="approve">Second approval</button>
      <button name="action" value="assign">Issue separate custody codes</button></form></section>`, session));
  });
  app.post('/staff/reverify', async (c) => {
    const session = user(c);
    const form = await readForm(c, 4096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    try { access.reverify(session, field(form, 'code')); }
    catch (error) {
      if (error instanceof AppError && error.status === 403) {
        return c.html(staffHtml('Authenticator code could not be verified', `<p>Wait for a new code if you just signed in.</p>
          <p><a href="/staff">Return to status pages</a></p>`, session), 403);
      }
      throw error;
    }
    return c.redirect(field(form, 'return') === 'workspace' ? '/staff' : '/staff/authority', 303);
  });
  app.post('/staff/invite', async (c) => {
    const session = user(c);
    const form = await readForm(c, 4096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const account = await access.invite(session, field(form, 'org'), field(form, 'email'), field(form, 'displayName'));
    return c.html(staffHtml('Staff invitation created', `<p>Account reference <code>${escapeHtml(account.id)}</code></p>
      <p>The private operator must deliver the single-use invitation to the recipient within 24 hours. Access requires separate approval after enrollment.</p>
      <a href="/staff/authority">Return to staff authority</a>`, session));
  });
  app.post('/staff/authority', async (c) => {
    const session = user(c);
    const form = await readForm(c, 4096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    access.requireFresh(session);
    const scope = { orgId: field(form, 'org'), productId: field(form, 'product') || undefined,
      envId: field(form, 'env') || undefined, pageId: field(form, 'page') || undefined };
    access.requireGrant(session, scope, ['org_admin']);
    const staffId = field(form, 'subject');
    let id = field(form, 'approval');
    const action = field(form, 'action');
    if (action === 'request-removal' || action === 'approve-removal' || action === 'apply-removal') {
      const selected = field(form, 'change');
      if (selected !== 'revoke' && selected !== 'suspended' && selected !== 'removed') throw new AppError(422, 'invalid', 'choose a removal action');
      const grantId = field(form, 'grant');
      const change = selected === 'revoke' ? controls.revokeChange(grantId, staffId) : controls.statusChange(scope.orgId, staffId, selected);
      if (change.scope.orgId !== scope.orgId) throw new AppError(403, 'scope', 'staff account unavailable');
      if (action === 'request-removal') id = controls.request(session, change);
      else if (action === 'approve-removal') controls.approve(session, id, change);
      else if (selected === 'revoke') controls.revokeGrant(session, grantId, staffId, id);
      else controls.disable(session, id, scope.orgId, staffId, selected);
    } else {
      const role = field(form, 'role') as Role;
      if (!ROLES.includes(role)) throw new AppError(422, 'invalid', 'choose a staff role');
      let until: number;
      try { until = parseUtc(field(form, 'until')); }
      catch { throw new AppError(422, 'invalid', 'provide a valid expiry in UTC'); }
      const change = controls.roleGrantChange(staffId, role, scope, until);
      if (action === 'request') id = controls.request(session, change);
      else if (action === 'approve') controls.approve(session, id, change);
      else if (action === 'grant') id = controls.grant(session, id, staffId, role, scope, until);
      else throw new AppError(422, 'invalid', 'choose an authority action');
    }
    return c.html(staffHtml('Staff authority updated', `<p>Reference <code>${escapeHtml(id)}</code></p>
      <p><a href="/staff/authority">Return to staff authority</a></p>`, session));
  });
  app.post('/staff/custody', async (c) => {
    const session = user(c);
    const form = await readForm(c, 4096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    access.requireFresh(session);
    const subject = field(form, 'subject');
    const custodians = [field(form, 'first'), field(form, 'second')] as const;
    const change = controls.custodyChange(subject, custodians);
    access.requireGrant(session, change.scope, ['org_admin']);
    let id = field(form, 'approval');
    const action = field(form, 'action');
    if (action === 'assign') {
      controls.assignCustody(session, id, subject, custodians);
      return c.html(staffHtml('Recovery custody assigned', `<p>Each custodian must sign in separately and claim their own code under My recovery assignments.</p>
        <a href="/staff/authority">Return to staff authority</a>`, session));
    }
    if (action === 'request') id = controls.request(session, change);
    else if (action === 'approve') controls.approve(session, id, change);
    else throw new AppError(422, 'invalid', 'choose a custody action');
    return c.html(staffHtml('Recovery custody review', `<p>Reference <code>${escapeHtml(id)}</code></p>
      <p><a href="/staff/authority">Return to staff authority</a></p>`, session));
  });
  app.get('/staff', (c) => {
    const lang = c.req.query('lang') === 'tr' ? 'tr' : 'en';
    const copy = (en: string, tr: string) => lang === 'tr' ? tr : en;
    const suffix = copy('', '?lang=tr');
    let session: StaffSession;
    try { session = user(c); } catch (error) {
      if (error instanceof AppError && error.status === 401) return c.redirect(`/staff/login${suffix}`, 303);
      throw error;
    }
    if (session.recoveryRequired) return c.redirect(`/staff/rotate${suffix}`, 303);
    const grants = session.recoveryRequired ? [] : access.grants(session.userId);
    const links = stores.listActiveEnvironmentIds().flatMap((id) => {
      const info = stores.getEnvironmentInfo(id);
      if (!info || !grants.some((grant) => grant.orgId === info.orgId &&
          (!grant.productId || grant.productId === info.productId) && (!grant.envId || grant.envId === id))) return [];
      let pages: PageRow[];
      try { pages = stores.environment(id).all<PageRow>('SELECT * FROM pages WHERE env_id = ? AND active = 1 ORDER BY key', [id]); }
      catch { return [`<li>${escapeHtml(info.name)} <span class="muted">· ${copy('Workspace unavailable. Review its recovery record.', 'Çalışma alanı kullanılamıyor. Kurtarma kaydını inceleyin.')}</span></li>`]; }
      return pages
        .filter((page) => grants.some((grant) => covers(grant, pageScope(info, page.id))))
        .map((page) => {
          const link = `/staff/pages/${escapeHtml(id)}/${escapeHtml(page.id)}`;
          const canConfigure = grants.some((grant) => ['org_admin', 'product_operator'].includes(grant.role) && covers(grant, pageScope(info, page.id)));
          return `<li><a href="${link}${suffix}">${escapeHtml(copy(page.title_en, page.title_tr))}${copy('', ' (İngilizce)')}</a><span class="muted"> · ${escapeHtml(info.name)}</span>
            ${
              canConfigure
                ? `<a class="muted" href="${link}/setup${suffix}">${copy('Integration setup', 'Entegrasyon kurulumu')}</a>
            · <a class="muted" href="${link}/presentation${suffix}">${copy('Page appearance', 'Sayfa görünümü')}</a>`
                : ''
            }
            ${
              grants.some((grant) => grant.role === 'org_admin' && covers(grant, pageScope(info, page.id)))
                ? `· <a class="muted" href="${link}/transfer${suffix}">${copy('Public data transfer', 'Herkese açık veri aktarımı')}</a>`
                : ''
            }</li>`;
        });
    });
    const settings = grants.some((grant) => grant.role === 'org_admin')
      ? `<a class="button secondary" href="/staff/authority${suffix}">${copy('Staff authority', 'Personel yetkileri (İngilizce)')}</a>`
      : '';
    const planLinks = [...new Set(grants.filter(({ role, productId, envId, pageId }) => role === 'org_admin' && !productId && !envId && !pageId)
      .map(({ orgId }) => orgId))].map((orgId) => `<li><a href="/staff/organizations/${escapeHtml(orgId)}/plan${suffix}">${escapeHtml(orgId)} · ${copy('Plan and usage', 'Paket ve kullanım')}</a></li>`);
    const retirementLinks = stores.listActiveEnvironmentIds().flatMap((envId) => {
      const info = stores.getActiveEnvironmentInfo(envId);
      if (!info || info.isProduction || !grants.some((grant) => grant.role === 'org_admin' && covers(grant, { orgId: info.orgId }))) return [];
      return [
        `<li><a href="/staff/environments/${escapeHtml(envId)}/retire${suffix}">${escapeHtml(info.name)}${copy('', ' (İngilizce)')} · ${escapeHtml(envId)}</a></li>`,
      ];
    });
    const retiredPrivacy = stores.registry.all<{ env_id: string }>('SELECT env_id FROM environment_retirements ORDER BY env_id').flatMap(({ env_id: envId }) => {
      const info = stores.getEnvironmentInfo(envId);
      if (!info || !grants.some((grant) => grant.role === 'privacy_reviewer' && covers(grant, { orgId: info.orgId, productId: info.productId, envId }))) return [];
      return [
        `<li><a href="/staff/environments/${escapeHtml(envId)}/retired-privacy${suffix}">${escapeHtml(info.name)}${copy('', ' (İngilizce)')} · ${escapeHtml(envId)}</a></li>`,
      ];
    });
    const verify = !settings && grants.some((grant) => grant.role === 'privacy_reviewer' || grant.role === 'product_operator') ? `<section class="card"><h2>${copy('Fresh verification', 'Kimliği yeniden doğrula')}</h2>
      <form method="post" action="/staff/reverify">${hidden('csrf', session.csrf)}${hidden('return', 'workspace')}
      <label for="fresh-code">${copy('Current authenticator code', 'Güncel doğrulama kodu')}</label><input id="fresh-code" name="code" inputmode="numeric" required>
      <p><button>${copy('Verify for five minutes', 'Beş dakika süreyle doğrula')}</button></p></form></section>` : '';
    return c.html(staffHtml(copy('Status pages', 'Durum sayfaları'), `<p><a href="?lang=${copy('tr', 'en')}" lang="${copy('tr', 'en')}">${copy('Türkçe', 'English')}</a></p><section class="card"><div class="row"><h2>${copy('Your workspaces', 'Çalışma alanlarınız')}</h2>${settings}</div>
      ${links.length ? `<ul class="rows service-list">${links.join('')}</ul>` : `<p>${copy('No pages are available with your current access.', 'Mevcut yetkilerinizle erişebileceğiniz sayfa yok.')}</p>`}</section>` + verify +
      (planLinks.length ? `<section class="card"><h2>${copy('Organization plans', 'Kuruluş paketleri')}</h2><ul class="rows">${planLinks.join('')}</ul></section>` : '') + (retirementLinks.length
      ? `<section class="card"><h2>${copy('Environment retirement', 'Ortamı kullanımdan kaldırma')}</h2><ul>${retirementLinks.join('')}</ul></section>` : '') + (retiredPrivacy.length
      ? `<section class="card"><h2>${copy('Deletion requests for retired environments', 'Kullanımdan kaldırılan ortamlar için silme talepleri')}</h2><ul>${retiredPrivacy.join('')}</ul></section>` : ''), session, lang));
  });

  function retirementPage(c: Context, session: StaffSession, envId: string, message = '', approval = '', status: 200 | 409 | 412 = 200) {
    const target = retirement.inspect(session, envId);
    const name = stores.getEnvironmentInfo(envId)!.name;
    const state = target.retiredAt === null ? `<p>Retirement withdraws all pages in this environment, revokes its writers and stops new mail.
      Prepare the independent withdrawal bulletin before applying the approved change.</p>
      <h2>Addresses in this environment</h2>${target.hosts.length ? `<ul>${target.hosts.map((host) => `<li>${escapeHtml(host.hostname)}</li>`).join('')}</ul>` : '<p>No active addresses.</p>'}
      <form method="post">${hidden('csrf', session.csrf)}
      <label for="approval">Approval reference</label><input id="approval" name="approval" value="${escapeHtml(approval)}">
      <p><button name="action" value="request">Request retirement</button> <button name="action" value="approve">Approve retirement</button>
      <button name="action" value="apply">Retire environment</button></p></form>`
      : `<p>Retirement authorized at ${timeTag(formatUtc(target.retiredAt))}.</p><p>${target.cleanupComplete ? 'Local cleanup complete.' :
        target.publicationWithdrawn ? 'Publication is withdrawn. Local cleanup is pending.' : 'Staff and producer access is disabled. Publication withdrawal is pending.'}</p>`;
    return c.html(staffHtml(`Retire ${name}`, `<p>Environment <code>${escapeHtml(envId)}</code></p>
      ${message ? `<p role="${status === 200 ? 'status' : 'alert'}">${escapeHtml(message)}</p>` : ''}${state}
      <p><a href="/staff">Back to status pages</a></p>`, session), status);
  }
  app.get('/staff/environments/:env/retire', (c) => retirementPage(c, user(c), c.req.param('env')));
  app.post('/staff/environments/:env/retire', async (c) => {
    const session = user(c);
    const form = await readForm(c, 4_096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const envId = c.req.param('env');
    const action = field(form, 'action');
    const approvalId = field(form, 'approval');
    if (action === 'request') {
      const approval = controls.request(session, retirement.change(session, envId));
      return retirementPage(c, session, envId, 'Give the reference to the second administrator for fresh approval.', approval);
    }
    if (action === 'approve') {
      controls.approve(session, approvalId, retirement.change(session, envId));
      return retirementPage(c, session, envId, 'Retirement approved. The requester can apply it.', approvalId);
    }
    if (action !== 'apply') throw new AppError(422, 'invalid', 'retirement action unavailable');
    try {
      retirement.apply(session, envId, approvalId);
      return retirementPage(c, session, envId);
    } catch (error) {
      if (!(error instanceof AppError) || (error.status !== 409 && error.status !== 412)) throw error;
      return retirementPage(c, session, envId, error.message, approvalId, error.status);
    }
  });

  app.get('/staff/environments/:env/retired-privacy', (c) => {
    const session = user(c);
    const env = c.req.param('env');
    const items = retirement.privacyRequests(session, env);
    const rows = items.map((item) => `<li>${escapeHtml(item.title_en)} · ${timeTag(formatUtc(Math.floor(item.requested_at / 1_000) * 1_000))}
      <form method="post">${hidden('csrf', session.csrf)}${hidden('request', item.id)}<label>Review purpose<select name="purpose" required><option value="">Choose purpose</option>
      <option value="erasure">Verify erasure</option><option value="retention">Verify retention requirements</option></select></label>
      <button>Record deletion review</button></form></li>`);
    return c.html(staffHtml('Deletion requests for a retired environment', `<p>${escapeHtml(env)}</p>
      ${rows.length ? `<ul class="rows">${rows.join('')}</ul>` : '<p>No pending deletion requests.</p>'}
      <p><a href="/staff">Back to status pages</a></p>`, session));
  });
  app.post('/staff/environments/:env/retired-privacy', async (c) => {
    const session = user(c);
    const form = await readForm(c, 4_096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const env = c.req.param('env');
    retirement.reviewDeletion(session, env, field(form, 'request'), field(form, 'purpose'));
    return c.redirect(`/staff/environments/${env}/retired-privacy`, 303);
  });
  function workspace(c: Context, session: StaffSession, env: string, pageId: string, submitted?: Record<string, unknown>, message?: string, conflict = false) {
    const { page, scope } = scopeFor(session, env, pageId);
    const grants = access.grants(session.userId).filter((grant) => covers(grant, scope));
    const mayPublish = grants.some((grant) => grant.role === 'communications_owner');
    const mayDraft = mayPublish || grants.some((grant) => grant.role === 'responder');
    const info = stores.getEnvironmentInfo(env);
    const db = stores.environment(env);
    const items = db.all<{ key: string; label: string }>(`SELECT public_key AS key,label_en AS label
      FROM page_items WHERE env_id=? AND page_id=? AND active=1 AND (visible_until IS NULL OR visible_until>?)
      AND EXISTS(SELECT 1 FROM components WHERE id=page_items.component_id AND env_id=page_items.env_id AND active=1)
      ORDER BY sort_order`, [env, pageId, config.clock()]);
    const pending = db.get<{ count: number }>(`SELECT COUNT(*) AS count FROM projection_requests WHERE page_id = ? AND status = 'pending'`, [pageId]);
    const timeline = mayDraft ? db.all<{
      report: string; revision: number; action: string; stage: string; keys_json: string; text: string; lang: 'en' | 'tr';
      impact: string | null; until_at: string | null; reason: string; next_at: string | null; created_at: string; source_revision: number | null; begins_at: string | null; ends_at: string | null;
    }>(`SELECT r.key AS report, u.* FROM updates u JOIN reports r ON u.report_id = r.id
      WHERE u.env_id = ? AND u.page_id = ? ORDER BY u.created_at DESC, u.rowid DESC LIMIT 50`, [env, pageId]) : [];
    const selected = timeline.find((entry) => entry.action === 'draft' && entry.report === c.req.query('report') &&
      String(entry.revision) === c.req.query('draft'));
    const template = c.req.query('template');
    const templateLang = c.req.query('lang') === 'tr' ? 'tr' : 'en';
    const initial: Record<string, unknown> = template === 'incident' ? { lang: templateLang, stage: 'investigating', reason: 'confirmed-impact',
      text: templateLang === 'tr' ? 'Hizmeti etkileyen bir sorunu inceliyoruz. Doğrulanan kapsamı bir sonraki güncellemede paylaşacağız.'
        : 'We are investigating a service issue. We will share the verified impact in the next update.' }
      : template === 'maintenance' ? { lang: templateLang, stage: 'scheduled', reason: 'maintenance',
        text: templateLang === 'tr' ? 'Planlı bakım sırasında seçili hizmetlerde kesinti yaşanabilir.'
          : 'The selected services may be interrupted during planned maintenance.' } : {};
    const draft = submitted ?? (selected ? {
      stage: selected.stage, report: selected.report, keys: JSON.parse(selected.keys_json) as string[], lang: selected.lang,
      impact: selected.impact, until: selected.until_at, reason: selected.reason, text: selected.text, next: selected.next_at,
      sourceRevision: selected.source_revision, begins: selected.begins_at, ends: selected.ends_at,
    } : initial);
    const showExtras = draft.impact || draft.until || draft.begins || draft.ends || draft.sourceRevision != null ||
      draft.stage === 'scheduled' || draft.action === 'correct' || draft.action === 'translate';
    const value = (key: string) => escapeHtml(typeof draft[key] === 'string' || typeof draft[key] === 'number' ? String(draft[key]) : '');
    const pick = (key: string, match: string) => draft[key] === match ? ' selected' : '';
    const intent = c.req.query('intent');
    const storedReceipt = mayDraft && intent && /^[a-z][a-z0-9-]{0,63}$/u.test(intent)
      ? db.get<{ response_json: string }>('SELECT response_json FROM editorial_commands WHERE env_id = ? AND page_id = ? AND command_id = ? AND actor_id = ?',
        [env, pageId, intent, session.userId]) : undefined;
    const receipt = storedReceipt ? JSON.parse(storedReceipt.response_json) as EditorialReceipt : undefined;
    const workspace = `/staff/pages/${escapeHtml(env)}/${escapeHtml(pageId)}`;
    const sendState = db.get<{ enabled: number; hold_reason: string | null }>('SELECT enabled,hold_reason FROM send_authority WHERE id=1');
    const pendingMail = db.get<{ count: number }>("SELECT COUNT(*) AS count FROM delivery_intents WHERE page_id=? AND state='pending'", [pageId])?.count ?? 0;
    const canConfigure = grants.some((grant) => grant.role === 'org_admin' || grant.role === 'product_operator');
    const context = `<nav class="workspace-context actions" aria-label="Page context"><a href="/staff">All status pages</a>
      ${canConfigure ? `<a href="${workspace}/setup">Integration setup</a>` : ''}
      ${canConfigure ? `<a href="${workspace}/presentation">Page appearance</a>` : ''}
      ${grants.some(({ role }) => role === 'org_admin') ? `<a href="${workspace}/transfer">Public data transfer</a>` : ''}
      <small>${escapeHtml(scope.orgId)} / ${escapeHtml(scope.productId)} / ${escapeHtml(info?.name ?? env)} · ${escapeHtml(page.key)}</small></nav>`;
    const hasPublicHost = stores.registry.get("SELECT 1 FROM host_bindings WHERE env_id=? AND page_id=? AND state='active'", [env, pageId]);
    const summary = `<section class="card" id="publication"><h2>Publication and delivery</h2><dl class="staff-status">
      <div><dt>Public page</dt><dd>${!hasPublicHost ? 'Private workspace' : pending?.count ? 'Projection pending' : 'Projection current'}</dd><small>Published revision ${page.last_published_revision}</small></div>
      <div><dt>Editorial workspace</dt><dd>Version ${page.editorial_version}</dd></div>
      <div><dt>Email delivery</dt><dd>${sendState?.enabled ? 'Local mail sink enabled' : 'Mail delivery held'}</dd><small>${pendingMail} pending</small></div></dl></section>`;
    const receiptMessage = receipt ? `<div class="card receipt" role="status">
      <strong>${receipt.projection === 'private' ? 'Private draft saved' : 'Update approved for publication'}</strong>
      <p>${escapeHtml(receipt.report)} · Revision ${receipt.revision} · Editorial version ${receipt.editorialVersion}</p>
      </div>` : '';
    const records = mayDraft ? `<section class="card" id="editorial-timeline"><h2>Editorial timeline</h2>
      <details${intent && !receipt ? ' open' : ''}><summary>Look up a submission receipt</summary>
      <form method="get" action="${workspace}"><div class="field"><label for="intent">Your submission reference</label>
      <input id="intent" name="intent" value="${escapeHtml(intent ?? '')}"></div>
      <button class="secondary">Look up receipt</button></form>
      ${intent && !receipt ? '<p>No matching receipt for this page and staff account.</p>' : ''}</details>
      ${timeline.length ? `<ol class="rows">${timeline.map((entry) => `<li><strong>${escapeHtml(entry.report)} · Revision ${entry.revision}</strong>
      <p>${escapeHtml(stageLabel(entry.stage, 'en'))} · ${escapeHtml(entry.action)} · ${timeTag(entry.created_at)}
      ${entry.source_revision ? ` · source ${entry.source_revision}` : ''}</p><p class="notice-copy" lang="${entry.lang}">${escapeHtml(entry.text)}</p>
      ${entry.action === 'draft' ? `<a href="${workspace}?report=${encodeURIComponent(entry.report)}&amp;draft=${entry.revision}">Load this draft</a>` : ''}</li>`).join('')}</ol>`
      : '<p>No editorial revisions yet.</p>'}</section>` : '';
    const isAdministrator = grants.some((grant) => grant.role === 'org_admin');
    const hostRows = isAdministrator ? stores.registry.all<{ id: string; hostname: string; state: string; generation: number }>(
      'SELECT id,hostname,state,generation FROM host_bindings WHERE env_id=? AND page_id=? ORDER BY hostname,generation DESC', [env, pageId]) : [];
    const domainsPanel = isAdministrator ? `<details id="domain-controls" class="card operation-group"><summary>Domain bindings</summary>
      <ul class="rows">${hostRows.map((host) => `<li><strong>${escapeHtml(host.hostname)}</strong> · ${escapeHtml(host.state)} · Generation ${host.generation}
      <br><code>${escapeHtml(host.id)}</code></li>`).join('')}</ul>
      <form method="post" action="${workspace}/domain">${hidden('csrf', session.csrf)}
      <div class="field"><label for="host-name">Synthetic hostname</label><input id="host-name" name="hostname"></div>
      <div class="field"><label for="binding-id">Existing binding ID</label><input id="binding-id" name="binding"></div>
      <div class="grid"><div class="field"><label for="proof-a">Resolver A TXT result</label><input id="proof-a" name="proofA" autocomplete="off"></div>
      <div class="field"><label for="proof-b">Resolver B TXT result</label><input id="proof-b" name="proofB" autocomplete="off"></div></div>
      <div class="field"><label for="certificate-expiry">Synthetic certificate expiry in UTC</label><input id="certificate-expiry" name="expiry"></div>
      <label><input type="checkbox" name="zone" value="yes"> Confirm synthetic zone control</label>
      <div class="field"><label for="domain-change">Action for dual review</label><select id="domain-change" name="change">
      <option value="activate">Activate</option><option value="retire">Retire</option></select></div>
      <div class="field"><label for="domain-approval">Approval ID</label><input id="domain-approval" name="approval"></div>
      <p><button name="action" value="reserve">Reserve</button> <button name="action" value="renew">Renew challenge</button> <button name="action" value="prove">Verify proof</button>
      <button name="action" value="prepare">Prepare</button> <button name="action" value="suspend">Suspend</button></p>
      <p><button name="action" value="request">Request review</button> <button name="action" value="approve">Second approval</button>
      <button name="action" value="apply">Apply approved action</button></p></form></details>` : '';
    const restorePanel = isAdministrator && db.get('SELECT 1 FROM restore_public_holds WHERE page_id=? AND reviewed_at IS NULL', [pageId])
      ? `<section class="card"><h2>Restored audience held</h2><p>Review these restored records against current disclosure and withdrawal evidence. Select only items and revisions approved for a new projection.</p>
      <form method="post" action="${workspace}/restore-review">${hidden('csrf', session.csrf)}
      <fieldset><legend>Approved component keys</legend>${items.map((item) => `<label><input type="checkbox" name="keys" value="${escapeHtml(item.key)}"> ${escapeHtml(item.label)}</label>`).join('')}</fieldset>
      <div class="field"><label for="approved-revisions">Reviewed report revisions, one report-key:revision per line</label><textarea id="approved-revisions" name="revisions"></textarea></div>
      <div class="field"><label for="restore-reference">Approval ID</label><input id="restore-reference" name="approval"></div>
      <button name="action" value="request">Request review</button> <button name="action" value="approve">Second approval</button>
      <button name="action" value="apply">Release reviewed audience</button></form></section>` : '';
    const uncertain = isAdministrator ? db.all<{ id: string; reason: string | null; updated_at: number }>(
      "SELECT id,reason,updated_at FROM delivery_intents WHERE state='uncertain' AND page_id=? ORDER BY updated_at,id LIMIT 100", [pageId]) : [];
    const deliveryPanel = isAdministrator ? `<details class="card operation-group"><summary>Local mail control</summary><form method="post" action="${workspace}/delivery">
      ${hidden('csrf', session.csrf)}<div class="field"><label for="send-approval">Approval ID</label><input id="send-approval" name="approval"></div>
      <div class="field"><label for="reconcile-intent">Uncertain deliveries on this page</label>
      <select id="reconcile-intent" name="intent"><option value="">${uncertain.length ? 'Select a delivery' : 'No uncertain deliveries'}</option>
      ${uncertain.map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.id)} · ${escapeHtml(item.reason ?? 'uncertain')} · ${formatUtc(Math.floor(item.updated_at / 1000) * 1000)}</option>`).join('')}</select></div>
      <p><button name="action" value="hold">Hold sends</button> <button name="action" value="reconcile">Check local receipt</button></p>
      <p>If the receipt is permanently unavailable, two administrators can abandon this intent. It will never be retried.</p>
      <p><button name="action" value="request-abandon">Request abandonment</button>
      <button name="action" value="approve-abandon">Approve abandonment</button>
      <button name="action" value="abandon">Abandon uncertain intent</button></p>
      <p><button name="action" value="request">Request send authority</button> <button name="action" value="approve">Second approval</button>
      <button name="action" value="enable">Enable local sink</button></p></form></details>` : '';
    const numericPanel = isAdministrator ? `<details class="card operation-group"><summary>Public measurement approval</summary>
      <p>${page.numeric_public_approved ? 'Approved' : 'Disabled'} · Version ${page.numeric_approval_version}</p>
      <form method="post" action="${workspace}/numeric">${hidden('csrf', session.csrf)}
      <div class="field"><label for="disclosure">Public disclosure</label><select id="disclosure" name="choice">
      <option value="off">Disable percentages</option><option value="day">Daily component measures</option><option value="month">Monthly component measures</option></select></div>
      <div class="field"><label for="approval-reason">Approval reason</label><input id="approval-reason" name="reason" maxlength="240" required></div>
      <div class="field"><label for="numeric-id">Approval ID</label><input id="numeric-id" name="approval"></div>
      <p>Reverify your authenticator in <a href="/staff/authority">Staff authority</a> before requesting, reviewing or applying.</p>
      <button name="action" value="request">Request review</button> <button name="action" value="approve">Second approval</button>
      <button name="action" value="apply">Apply disclosure decision</button></form></details>` : '';
    const privacyQueue = grants.some((grant) => grant.role === 'privacy_reviewer') ? db.all<{ id: string; requested_at: number }>(
      'SELECT id,requested_at FROM privacy_requests WHERE page_id=? AND reviewed_at IS NULL ORDER BY requested_at LIMIT 30', [pageId]) : [];
    const maskPanel = grants.some((grant) => grant.role === 'privacy_reviewer') ? `<details class="card operation-group"><summary>Mask sensitive public text</summary>
      <form method="post" action="${workspace}/mask">${hidden('csrf', session.csrf)}
      <div class="field"><label for="mask-report">Report key</label><input id="mask-report" name="report" required></div>
      <div class="field"><label for="mask-revision">Revision</label><input type="number" min="1" id="mask-revision" name="revision" required></div>
      <div class="field"><label for="mask-reason">Opaque review reference</label><input id="mask-reason" name="reason" required></div>
      <button>Mask public copy</button></form></details>` : '';
    const privacyPanel = privacyQueue.length ? `<details class="card operation-group" open><summary>Deletion requests</summary><ul class="rows">
      ${privacyQueue.map((item) => `<li>${timeTag(formatUtc(Math.floor(item.requested_at / 1000) * 1000))}
      <form method="post" action="${workspace}/privacy">${hidden('csrf', session.csrf)}${hidden('request', item.id)}
      <label>Review purpose<select name="purpose" required><option value="">Choose purpose</option>
      <option value="erasure">Verify erasure</option><option value="retention">Verify retention requirements</option></select></label>
      <button>Record deletion review</button></form></li>`).join('')}</ul></details>` : '';
    const verification = grants.some((grant) => grant.role === 'responder') ? `<section class="card" id="recovery-evidence"><h2>Record recovery evidence</h2>
      <form method="post" action="${workspace}/verify-recovery">${hidden('csrf', session.csrf)}
      <div class="field"><label for="verify-report">Report key</label><input id="verify-report" name="report" required></div>
      <div class="field"><label for="verify-reference">Opaque evidence reference</label><input id="verify-reference" name="reference" required></div>
      <button>Record independent verification</button></form></section>` : '';
    const cases = grants.some((grant) => grant.role === 'responder') ? db.all<{
      id: string; symptom: string; state: CaseState; label_en: string; latest_at: number; owner_id: string | null; next_check: number | null; detail_json: string | null;
      reference: string | null; expires_at: number | null;
    }>(`SELECT k.id,k.symptom,k.state,p.label_en,k.latest_at,k.owner_id,k.next_check,d.reference,d.expires_at,
      (SELECT detail_json FROM case_evidence WHERE case_id = k.id ORDER BY slot DESC LIMIT 1) AS detail_json
      FROM cases k JOIN page_items p ON p.component_id = k.component_id
      LEFT JOIN dismissal_requests d ON d.case_id=k.id AND d.generation=k.generation AND d.latest_at=k.latest_at
        AND d.transition_count=k.transition_count AND d.expires_at>?
      WHERE p.page_id = ? AND p.env_id = ? AND p.active = 1 AND k.state <> 'closed'
        AND (p.visible_until IS NULL OR p.visible_until>?)
      ORDER BY k.latest_at DESC,k.id LIMIT 50`, [config.clock(), pageId, env, config.clock()]) : [];
    const caseList = cases.length ? `<section class="card" id="open-cases"><h2>Open cases</h2><ul class="rows">${cases.map((item) => `<li>
      <strong>${escapeHtml(item.label_en)} · ${escapeHtml(item.symptom)}</strong>
      <p>${escapeHtml(item.state)} · ${timeTag(formatUtc(Math.floor(item.latest_at / 1_000) * 1_000))}
      · ${item.owner_id ? 'Assigned' : 'Unassigned'}</p>
      ${item.next_check ? `<p>Next responder check ${timeTag(formatUtc(Math.floor(item.next_check / 1_000) * 1_000))}</p>` : ''}
      ${item.detail_json ? `<details><summary>Latest evidence</summary><p class="notice-copy">${escapeHtml(item.detail_json)}</p></details>` : ''}
      ${item.reference && item.expires_at ? `<p>Dismissal pending a second responder. Review <strong>${escapeHtml(item.reference)}</strong> before ${timeTag(formatUtc(Math.floor(item.expires_at / 1000) * 1000))}.</p>` : ''}
      <form method="post" action="${workspace}/case">${hidden('csrf', session.csrf)}${hidden('case', item.id)}
      <div class="field"><label for="${escapeHtml(item.id)}">Next case state</label><select id="${escapeHtml(item.id)}" name="state">
      ${CASE_TRANSITIONS[item.state].map((state) => `<option value="${state}">${state}</option>`).join('')}
      </select></div><div class="field"><label for="${escapeHtml(item.id)}-checkpoint">Next check in UTC</label>
      <input id="${escapeHtml(item.id)}-checkpoint" name="checkpoint" placeholder="YYYY-MM-DDTHH:MM:SSZ"></div>
      <div class="field"><label for="${escapeHtml(item.id)}-reference">Reviewed dismissal reference, if applicable</label>
      <input id="${escapeHtml(item.id)}-reference" name="reference" placeholder="false-alert-example"><small>To dismiss a false alert, two different responders must submit the same reviewed reference.</small></div>
      <button>Update case</button></form></li>`).join('')}</ul></section>` : '';
    const form = mayDraft ? `<section class="card" id="prepare-update"><h2>Prepare an update</h2>
      ${!submitted && !selected ? `<details><summary>Start with a template</summary><ul>
      <li>Incident · <a href="${workspace}?template=incident&amp;lang=en#prepare-update">English</a> · <a href="${workspace}?template=incident&amp;lang=tr#prepare-update" lang="tr">Türkçe</a></li>
      <li>Maintenance · <a href="${workspace}?template=maintenance&amp;lang=en#prepare-update">English</a> · <a href="${workspace}?template=maintenance&amp;lang=tr#prepare-update" lang="tr">Türkçe</a></li></ul></details>` : ''}
      <form class="workspace-form" method="post" action="${workspace}/preview">
      ${hidden('csrf', session.csrf)}${hidden('version', page.editorial_version)}
      <div class="grid"><div class="field"><label for="report">Existing incident reference</label><input id="report" name="report" pattern="[a-z][a-z0-9-]{0,63}" value="${value('report')}" aria-describedby="reference-help">
      <small id="reference-help">Leave blank to start a new incident or maintenance notice.</small></div>
      <div class="field"><label for="action">Action</label><select name="action" id="action"><option value="draft"${pick('action', 'draft')}>Save private draft</option>
      ${mayPublish ? `<option value="publish"${pick('action', 'publish')}>Publish approved update</option><option value="correct"${pick('action', 'correct')}>Correct a revision</option><option value="translate"${pick('action', 'translate')}>Translate a revision</option>` : ''}</select></div></div>
      <div class="grid"><div class="field"><label for="stage">Stage</label><select id="stage" name="stage">${EDITORIAL_STAGES.map((stage) => `<option value="${stage}"${pick('stage', stage)}>${escapeHtml(stageLabel(stage, 'en'))}</option>`).join('')}</select></div>
      <div class="field"><label for="lang">Language</label><select id="lang" name="lang"><option value="en"${pick('lang', 'en')}>English</option><option value="tr"${pick('lang', 'tr')}>Türkçe</option></select></div></div>
      <fieldset><legend>Affected components</legend><div class="choice-grid">${items.map((item) => `<label><input type="checkbox" name="keys" value="${escapeHtml(item.key)}"${Array.isArray(draft.keys) && draft.keys.includes(item.key) ? ' checked' : ''}> ${escapeHtml(item.label)}</label>`).join('')}</div></fieldset>
      <div class="field"><label for="text">Public wording</label><textarea id="text" name="text" maxlength="1000" required>${value('text')}</textarea></div>
      <div class="grid"><div class="field"><label for="reason">Reason</label><select id="reason" name="reason">${EDITORIAL_REASONS.map((reason) => `<option value="${reason}"${pick('reason', reason)}>${reason.replaceAll('-', ' ')}</option>`).join('')}</select></div>
      <div class="field"><label for="next">Next update in UTC</label><input id="next" name="next" value="${value('next')}" aria-describedby="utc-format">
      <small id="utc-format">YYYY-MM-DDTHH:MM:SSZ. Leave empty for resolved or scheduled reports.</small></div></div>
      <details class="form-extras"${showExtras ? ' open' : ''}><summary>Maintenance, reported impact and source revision</summary>
      <div class="grid"><div class="field"><label for="impact">Reported impact</label><select id="impact" name="impact">
      <option value="">No override</option>${['unknown','degraded','down'].map(state => `<option value="${state}"${pick('impact', state)}>${state}</option>`).join('')}</select></div>
      <div class="field"><label for="until">Impact expires in UTC</label><input id="until" name="until" value="${value('until')}" aria-describedby="impact-format"></div></div>
      <small id="impact-format">Use both fields for a temporary report of up to one hour. Keep the exact source values when translating.</small>
      <div class="grid"><div class="field"><label for="begins">Maintenance starts in UTC</label><input id="begins" name="begins" value="${value('begins')}" aria-describedby="maintenance-format"></div>
      <div class="field"><label for="ends">Maintenance ends in UTC</label><input id="ends" name="ends" value="${value('ends')}" aria-describedby="maintenance-format"></div></div>
      <small id="maintenance-format">YYYY-MM-DDTHH:MM:SSZ</small>
      <div class="field"><label for="source">Source revision for a correction or translation</label><input id="source" name="source" type="number" min="1" value="${value('sourceRevision')}"></div>
      </details>
      ${mayPublish ? `<label><input type="checkbox" name="notify" value="yes"${draft.notify === true ? ' checked' : ''}> Request a subscriber notice after publication. Scheduled maintenance also authorizes a notice when work starts.</label>` : ''}
      <p><button>Preview update</button></p></form></section>` : '<p>Your current grant allows page review.</p>';
    const warning = message ? `<p class="alert" tabindex="-1" autofocus>${escapeHtml(message)}</p>` : '';
    const competing = conflict && timeline.find((entry) => entry.report === submitted?.report);
    const comparison = competing ? `<section class="card"><h2>Most recent saved revision of this report</h2>
      <p>Revision ${competing.revision} · ${escapeHtml(competing.action)}</p>
      <p class="notice-copy" lang="${competing.lang}">${escapeHtml(competing.text)}</p></section>` : '';
    const operations = privacyPanel + numericPanel + deliveryPanel + domainsPanel + maskPanel;
    const navigation = `<nav aria-label="Workspace sections" class="actions workspace-nav"><a href="#publication">Publication</a>
      ${mayDraft ? '<a href="#prepare-update">Prepare an update</a><a href="#editorial-timeline">Editorial timeline</a>' : ''}
      ${caseList ? '<a href="#open-cases">Open cases</a>' : ''}${verification ? '<a href="#recovery-evidence">Recovery evidence</a>' : ''}
      ${operations ? '<a href="#operations">Operations and privacy</a>' : ''}</nav>`;
    const translated = c.req.query('lang') === 'tr';
    const back = translated
      ? '<p lang="tr"><a href="/staff?lang=tr">Durum sayfalarına dön</a> · Bu çalışma alanı İngilizcedir.</p>'
      : '';
    return c.html(
      staffHtml(
        translated ? page.title_tr : page.title_en,
        back +
          context +
          warning +
          receiptMessage +
          navigation +
          summary +
          restorePanel +
          caseList +
          comparison +
          form +
          verification +
          records +
          (operations
            ? `<section class="section-gap" id="operations"><h2>Operations and privacy</h2>${operations}</section>`
            : ''),
        session
      ),
      conflict ? 412 : message ? 422 : 200
    );
  }

  app.get('/staff/pages/:env/:page', (c) => {
    const { env, page } = c.req.param();
    return workspace(c, user(c), env, page);
  });
  app.post('/staff/pages/:env/:page/verify-recovery', async (c) => {
    const session = user(c);
    const { env, page } = c.req.param();
    const target = scopeFor(session, env, page);
    const form = await readForm(c, 4096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    editorial.verifyRecovery(session, target.scope, field(form, 'report'), field(form, 'reference'));
    return c.redirect(`/staff/pages/${env}/${page}`, 303);
  });

  app.post('/staff/pages/:env/:page/case', async (c) => {
    const session = user(c);
    const { env, page } = c.req.param();
    const target = scopeFor(session, env, page);
    const form = await readForm(c, 4096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const state = field(form, 'state');
    if (state !== 'acknowledged' && state !== 'mitigating' && state !== 'watching' && state !== 'closed') {
      throw new AppError(422, 'invalid', 'choose a case state');
    }
    const checkpoint = field(form, 'checkpoint');
    const reference = field(form, 'reference');
    try {
      evaluator.transition(session, target.scope, field(form, 'case'), state, reference || undefined,
        checkpoint ? parseUtc(checkpoint) : undefined);
    } catch (error) {
      if (error instanceof AppError && (error.status === 409 || error.status === 422)) return workspace(c, session, env, page, undefined, error.message);
      if (error instanceof TimeFormatError) return workspace(c, session, env, page, undefined, 'Use a valid UTC checkpoint.');
      throw error;
    }
    return c.redirect(`/staff/pages/${env}/${page}`, 303);
  });

  app.post('/staff/pages/:env/:page/mask', async (c) => {
    const session = user(c);
    const { env, page } = c.req.param();
    const target = scopeFor(session, env, page);
    const form = await readForm(c, 4096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    editorial.mask(session, target.scope, field(form, 'report'), Number(field(form, 'revision')), field(form, 'reason'));
    return c.redirect(`/staff/pages/${env}/${page}`, 303);
  });

  app.post('/staff/pages/:env/:page/privacy', async (c) => {
    const session = user(c);
    const { env, page } = c.req.param();
    const form = await readForm(c, 4096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const target = scopeFor(session, env, page);
    access.requireFresh(session);
    const purpose = field(form, 'purpose');
    if (purpose !== 'erasure' && purpose !== 'retention') throw new AppError(422, 'invalid', 'choose a review purpose');
    stores.registry.transaction(() => {
      access.requireFresh(session);
      access.requireGrant(session, target.scope, ['privacy_reviewer']);
      const request = field(form, 'request');
      const db = stores.environment(env);
      db.transaction(() => {
        if (!reviewDeletionRequest(db, request, page, session.userId, purpose, config.clock()))
          throw new AppError(404, 'missing', 'deletion request unavailable');
        audit.record({ scope: target.scope, actor: { type: 'staff', id: session.userId }, action: 'privacy.deletion-reviewed',
          targetType: 'privacy-request', targetId: request, outcome: 'allowed', detail: { purpose } });
      }, false);
    });
    return c.redirect(`/staff/pages/${env}/${page}`, 303);
  });

  app.post('/staff/pages/:env/:page/numeric', async (c) => {
    const session = user(c);
    const { env, page } = c.req.param();
    const target = scopeFor(session, env, page);
    const form = await readForm(c, 4096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    access.requireGrant(session, target.scope, ['org_admin']);
    const option = field(form, 'choice');
    const granularity: 'day' | 'month' | null = option === 'day' || option === 'month' ? option : null;
    const choice = { approved: granularity !== null, granularity, reason: field(form, 'reason') };
    const change = numeric.change(target.scope, choice);
    const action = field(form, 'action');
    let approval = field(form, 'approval');
    if (action === 'request') approval = controls.request(session, change);
    else if (action === 'approve') controls.approve(session, approval, change);
    else if (action === 'apply') numeric.apply(session, target.scope, approval, choice);
    else throw new AppError(422, 'invalid', 'choose an approval action');
    return c.html(staffHtml('Public measurement decision', `<p>Approval reference <code>${escapeHtml(approval)}</code></p>
      <p><a href="/staff/pages/${escapeHtml(env)}/${escapeHtml(page)}">Return to page workspace</a></p>`, session));
  });

  app.post('/staff/pages/:env/:page/restore-review', async (c) => {
    const session = user(c);
    const { env, page } = c.req.param();
    const target = scopeFor(session, env, page);
    const form = await readForm(c, MAX_FORM);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    access.requireFresh(session);
    access.requireGrant(session, target.scope, ['org_admin']);
    const keys = form.getAll('keys');
    const revisions = field(form, 'revisions').split(/\r?\n/u).map((entry) => entry.trim()).filter(Boolean);
    const change = archives.audienceChange(target.scope, keys, revisions);
    let approval = field(form, 'approval');
    const action = field(form, 'action');
    if (action === 'request') approval = controls.request(session, change);
    else if (action === 'approve') controls.approve(session, approval, change);
    else if (action === 'apply') archives.reviewAudience(controls, session, target.scope, approval, keys, revisions);
    else throw new AppError(422, 'invalid', 'choose an audience review action');
    return c.html(staffHtml('Restored audience review', `<p>Approval reference <code>${escapeHtml(approval)}</code></p>
      <p><a href="/staff/pages/${escapeHtml(env)}/${escapeHtml(page)}">Return to page workspace</a></p>`, session));
  });

  app.post('/staff/pages/:env/:page/domain', async (c) => {
    const session = user(c);
    const { env, page } = c.req.param();
    const target = scopeFor(session, env, page);
    try {
      const form = await readForm(c, 8192);
      access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
      access.requireFresh(session);
      access.requireGrant(session, target.scope, ['org_admin']);
      const action = field(form, 'action');
      const id = field(form, 'binding');
      const hostname = field(form, 'hostname');
      let reference = field(form, 'approval');
      if (action === 'reserve' || action === 'renew') {
        const reserved = action === 'reserve' ? domains.reserve(session, target.scope, hostname) : domains.renewChallenge(session, target.scope, id);
        return c.html(staffHtml('Synthetic host reserved', `<p>Binding <code>${escapeHtml(reserved.id)}</code></p>
          <p>Publish the following fixture TXT result on both synthetic resolvers.</p><p><code>${escapeHtml(reserved.challenge)}</code></p>`, session));
      }
      if (action === 'prove') domains.prove(session, target.scope, id, { a: field(form, 'proofA'), b: field(form, 'proofB') });
      else if (action === 'prepare') domains.prepare(session, target.scope, id, { hostname, zoneControlled: field(form, 'zone') === 'yes', expiresAt: field(form, 'expiry') });
      else if (action === 'suspend') domains.suspend(session, target.scope, id);
      else {
        const changeAction = field(form, 'change') === 'retire' ? 'retire' : 'activate';
        const change = domains.change(target.scope, id, changeAction);
        if (action === 'request') reference = controls.request(session, change);
        else if (action === 'approve') controls.approve(session, reference, change);
        else if (action === 'apply' && changeAction === 'activate') domains.activate(session, target.scope, id, reference);
        else if (action === 'apply') domains.retire(session, target.scope, id, reference);
        else throw new AppError(422, 'invalid', 'choose a domain action');
      }
      return c.html(staffHtml('Domain binding updated', `<p>${escapeHtml(reference || id)}</p>
        <p><a href="/staff/pages/${escapeHtml(env)}/${escapeHtml(page)}">Return to page workspace</a></p>`, session));
    } catch (error) {
      audit.record({ scope: target.scope, actor: { type: 'staff', id: session.userId }, action: 'domain.change-denied',
        targetType: 'page', targetId: target.scope.pageId, outcome: 'denied',
        detail: { code: error instanceof AppError ? error.code : 'unavailable' } }, 'registry');
      throw error;
    }
  });

  app.post('/staff/pages/:env/:page/delivery', async (c) => {
    const session = user(c);
    const { env, page } = c.req.param();
    const target = scopeFor(session, env, page);
    const form = await readForm(c, 4096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const scope = { orgId: target.scope.orgId, productId: target.scope.productId, envId: env };
    access.requireFresh(session);
    access.requireGrant(session, scope, ['org_admin']);
    const action = field(form, 'action');
    let reference = field(form, 'approval');
    if (action === 'hold') delivery.hold(env, 'operator', session.userId);
    else if (action === 'reconcile') {
      if (!delivery.reconcile(env, field(form, 'intent'), session.userId)) throw new AppError(409, 'conflict', 'local receipt unavailable');
    } else if (action === 'request-abandon' || action === 'approve-abandon' || action === 'abandon') {
      const intent = field(form, 'intent');
      const change = delivery.abandonChange(scope, intent);
      if (action === 'request-abandon') reference = controls.request(session, change);
      else if (action === 'approve-abandon') controls.approve(session, reference, change);
      else delivery.abandon(session, scope, intent, reference);
    } else {
      const change = delivery.authorityChange(scope);
      if (action === 'request') reference = controls.request(session, change);
      else if (action === 'approve') controls.approve(session, reference, change);
      else if (action === 'enable') delivery.enable(session, scope, reference);
      else throw new AppError(422, 'invalid', 'choose a delivery action');
    }
    return c.html(staffHtml('Local mail controls updated', `<p>${escapeHtml(reference)}</p>
      <p><a href="/staff/pages/${escapeHtml(env)}/${escapeHtml(page)}">Return to page workspace</a></p>`, session));
  });

  app.post('/staff/pages/:env/:page/preview', async (c) => {
    const session = user(c);
    const { env, page } = c.req.param();
    const target = scopeFor(session, env, page);
    const form = await readForm(c, MAX_FORM);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const source = field(form, 'source');
    const impact = field(form, 'impact');
    const until = field(form, 'until');
    const begins = field(form, 'begins');
    const ends = field(form, 'ends');
    const action = field(form, 'action');
    const suppliedReference = field(form, 'report');
    const command = {
      schema: '1.0', action, report: suppliedReference || (action === 'draft' || action === 'publish' ? `update-${randomBytes(16).toString('hex')}` : ''), stage: field(form, 'stage'),
      keys: form.getAll('keys'), lang: field(form, 'lang'), text: field(form, 'text'), notify: field(form, 'notify') === 'yes',
      ...(impact || until ? { impact, until } : {}),
      reason: field(form, 'reason'), next: field(form, 'next') || null, ...(source ? { sourceRevision: Number(source) } : {}), ...(begins || ends ? { begins, ends } : {}),
    };
    try { validateEditorialCommandV1(command); }
    catch (error) {
      if (error instanceof ContractError) return workspace(c, session, env, page, command, error.message);
      throw error;
    }
    access.requireGrant(session, target.scope, command.action === 'draft' ? ['responder', 'communications_owner'] : ['communications_owner']);
    return c.html(previewHtml(session, target.page, env, page, command, field(form, 'version'), `edit-${randomBytes(16).toString('hex')}`));
  });

  function previewHtml(session: StaffSession, target: PageRow, env: string, page: string, body: unknown, expected: string, intent: string) {
    const command = validateEditorialCommandV1(body);
    const url = `/staff/pages/${escapeHtml(env)}/${escapeHtml(page)}`;
    const title = 'Review this update';
    const labels = stores.environment(env).all<{ public_key: string; label_en: string; label_tr: string }>(
      'SELECT public_key,label_en,label_tr FROM page_items WHERE env_id = ? AND page_id = ? AND active = 1', [env, page]);
    const affected = command.keys.map((key) => {
      const label = labels.find((item) => item.public_key === key);
      return (command.lang === 'tr' ? label?.label_tr : label?.label_en) ?? key;
    });
    const maintenance = command.beginsAt !== undefined && command.endsAt !== undefined;
    return staffHtml(title, `<p class="muted"><strong>Page</strong> ${escapeHtml(target.title_en)} · <strong>Environment</strong> ${escapeHtml(env)}</p>
      <section class="card notice${maintenance ? ' maintenance' : ''}"><h2 lang="${command.lang}">${escapeHtml(stageLabel(command.stage, command.lang))}</h2>
      <p>${escapeHtml(affected.join(', '))}</p><p lang="${command.lang}" class="notice-copy">${escapeHtml(command.text)}</p>
      ${command.beginsAt !== undefined && command.endsAt !== undefined ? `<p>Maintenance ${timeTag(formatUtc(command.beginsAt))} – ${timeTag(formatUtc(command.endsAt))}</p>` : ''}
      ${command.impact && command.untilAt !== undefined ? `<p>Reported impact <strong>${escapeHtml(command.impact)}</strong> until ${timeTag(formatUtc(command.untilAt))}</p>` : ''}
      ${command.nextAt !== null ? `<p>Next update ${timeTag(formatUtc(command.nextAt))}</p>` : ''}
      <p>${command.notify ? 'Subscriber notice requested' : 'Subscriber notice disabled'}</p>
      <details><summary>Submission details</summary>
      <p>Editorial version ${escapeHtml(expected)} · Submission reference <code>${escapeHtml(intent)}</code></p></details></section>
      <form method="post" action="${url}/submit">${hidden('csrf', session.csrf)}${hidden('version', expected)}
      ${hidden('intent', intent)}${hidden('body', JSON.stringify(body))}<div class="actions"><button name="decision" value="commit">${command.action === 'draft' ? 'Save private draft' : 'Approve for publication'}</button>
      <button class="secondary" name="decision" value="edit">Return to editor</button></div></form>`, session);
  }

  app.post('/staff/pages/:env/:page/submit', async (c) => {
    const session = user(c);
    const { env, page } = c.req.param();
    scopeFor(session, env, page);
    const form = await readForm(c, MAX_FORM);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const body = parseStrictJson(field(form, 'body'), config.maxEditorialBytes);
    const decision = field(form, 'decision');
    if (decision === 'edit') {
      validateEditorialCommandV1(body);
      return workspace(c, session, env, page, body as Record<string, unknown>);
    }
    if (decision && decision !== 'commit') throw new AppError(422, 'invalid', 'choose a review action');
    const expected = field(form, 'version');
    const intent = field(form, 'intent');
    try {
      editorial.submit({ session, envId: env, pageId: page, expected: version(`"${expected}"`), intent, body });
      return c.redirect(`/staff/pages/${env}/${page}?intent=${encodeURIComponent(intent)}`, 303);
    } catch (error) {
      if (error instanceof AppError && error.status === 412) {
        return workspace(c, session, env, page, body as Record<string, unknown>,
          'Another editor changed this page. Compare the latest revision with your wording and preview it again before approving.', true);
      }
      if (error instanceof AppError && (error.status === 409 || error.status === 422)) {
        return workspace(c, session, env, page, body as Record<string, unknown>, error.message);
      }
      throw error;
    }
  });

  app.post('/v1/pages/:page/updates', async (c) => {
    const session = user(c);
    access.checkMutation(session, c.req.header('origin'), c.req.header('x-csrf-token'));
    const env = c.req.query('env');
    if (!env) throw new AppError(403, 'scope', 'environment required');
    const body = await readJson(c, config.maxEditorialBytes);
    return c.json(editorial.submit({
      session, body, envId: env, pageId: c.req.param('page'),
      expected: version(c.req.header('if-match') ?? ''), intent: c.req.header('idempotency-key') ?? '',
    }), 201);
  });
  return app;
}
