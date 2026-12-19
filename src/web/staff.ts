import { randomBytes } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { EDITORIAL_STAGES, EDITORIAL_REASONS, ContractError, validateEditorialCommandV1 } from '../domain/contracts.ts';
import type { StoreManager } from '../db/stores.ts';
import { generateTotpSecret } from '../lib/crypto.ts';
import { formatUtc, parseUtc, TimeFormatError } from '../domain/time.ts';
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
import { syntheticAddress } from '../services/mail.ts';
import { covers, pageFor, pageScope, type PageRow } from '../services/registry.ts';
import { ROLES, type StaffAccess, type StaffSession, type Role } from '../services/staff.ts';
import { documentHtml, escapeHtml, stageLabel, timeTag } from './html.ts';
import { configureHttp, readForm, readJson } from './http.ts';

const MAX_FORM = 16 * 1024;

function field(form: URLSearchParams, name: string): string {
  const all = form.getAll(name);
  if (all.length > 1) throw new AppError(400, 'invalid', 'duplicate form field');
  return all[0] ?? '';
}

function hidden(name: string, value: string | number): string {
  return `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
}

function staffHtml(title: string, content: string, session?: StaffSession): string {
  return documentHtml({
    title, header: `<a class="brand" href="/staff">StatusTide staff</a>${session ? `<form class="inline" method="post" action="/staff/logout">
      ${hidden('csrf', session.csrf)}<button class="secondary">Sign out</button></form>` : ''}`,
    main: session ? `<div class="page-heading"><h1>${escapeHtml(title)}</h1></div>${content}`
      : `<section class="card auth-card"><h1>${escapeHtml(title)}</h1>${content}</section>`,
  });
}

function version(value: string): number {
  const match = /^"(0|[1-9]\d{0,9})"$/u.exec(value);
  if (!match) throw new AppError(412, 'version', 'editorial version required');
  return Number(match[1]);
}

export function createStaffApp(stores: StoreManager, access: StaffAccess, editorial: Editorial, controls: Controls, evaluator: Evaluator,
  numeric: NumericApproval, delivery: Delivery, domains: Domains, archives: Archives, retirement: Retirement): Hono {
  const config = stores.config;
  const app = new Hono();
  const origin = new URL(config.staffOrigin);
  const sessionCookie = config.cookieSecure ? '__Host-statustide' : 'statustide-local';
  const challengeCookie = config.cookieSecure ? '__Host-statustide-mfa' : 'statustide-local-mfa';
  const cookieSettings = { path: '/', httpOnly: true, sameSite: 'Strict' as const, secure: config.cookieSecure };
  configureHttp(app);
  app.use('*', async (c, next) => {
    if ((c.req.header('host') ?? new URL(c.req.url).host).toLowerCase() !== origin.host) return c.notFound();
    await next();
  });

  function user(c: Context) {
    return access.authenticate(getCookie(c, sessionCookie) ?? '');
  }

  function checkOrigin(c: Context): void {
    if (c.req.header('origin') !== config.staffOrigin) throw new AppError(403, 'scope', 'request verification failed');
  }

  function scopeFor(session: StaffSession, envId: string, pageId: string) {
    const target = pageFor(stores, envId, pageId);
    if (!target) throw new AppError(403, 'scope', 'access denied for this page');
    const grant = access.requireGrant(session, target.scope, ['org_admin', 'product_operator', 'responder', 'communications_owner', 'privacy_reviewer']);
    return { ...target, grant };
  }

  function signInHtml(email = '', error = '') {
    return staffHtml('Staff sign-in', `<p>Sign in with your staff account, then verify with your authenticator.</p>
    ${error ? `<p class="alert" role="alert">${escapeHtml(error)}</p>` : ''}
    <form method="post" action="/staff/login">
    <div class="field"><label for="email">Staff email</label><input id="email" name="email" type="email" autocomplete="username" maxlength="160" value="${escapeHtml(email)}" required></div>
    <div class="field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" maxlength="256" required></div>
    <button>Continue to verification</button></form><p><a href="/staff/recover">Recover a staff account</a></p>`);
  }
  app.get('/staff/login', (c) => c.html(signInHtml()));
  app.post('/staff/login', async (c) => {
    checkOrigin(c);
    const form = await readForm(c, 4096);
    const email = field(form, 'email');
    try {
      const challenge = await access.beginLogin(email, field(form, 'password'));
      setCookie(c, challengeCookie, challenge.challenge, { ...cookieSettings, maxAge: 300 });
      return c.redirect('/staff/verify', 303);
    } catch (error) {
      if (!(error instanceof AppError) || (error.status !== 401 && error.status !== 429)) throw error;
      let retainedEmail = '';
      try { if (email.length <= 160) retainedEmail = syntheticAddress(email); } catch { /* Retain synthetic addresses only. */ }
      if (error.retryAfterSeconds !== undefined) c.header('Retry-After', String(error.retryAfterSeconds));
      return c.html(signInHtml(retainedEmail, error.status === 401
        ? 'Check your staff email and password.' : 'Too many attempts. Wait a few minutes and try again.'), error.status);
    }
  });
  function verifyHtml(csrf: string, error = '') {
    return staffHtml('Verify your sign-in', `${error ? `<p role="alert">${escapeHtml(error)}</p>` : ''}<form method="post" action="/staff/verify">
      ${hidden('csrf', csrf)}<div class="field"><label for="code">Six-digit authenticator code</label>
      <input id="code" name="code" inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code" required></div><button>Sign in</button></form><p><a href="/staff/login">Restart sign-in</a></p>`);
  }
  app.get('/staff/verify', (c) => {
    try { return c.html(verifyHtml(access.challengeCsrf(getCookie(c, challengeCookie) ?? ''))); }
    catch (error) {
      if (error instanceof AppError && error.status === 401) return c.redirect('/staff/login', 303);
      throw error;
    }
  });
  app.post('/staff/verify', async (c) => {
    checkOrigin(c);
    const form = await readForm(c, 4096);
    const challenge = getCookie(c, challengeCookie) ?? '';
    try {
      const result = access.finishLogin(challenge, field(form, 'csrf'), field(form, 'code'));
      deleteCookie(c, challengeCookie, cookieSettings);
      setCookie(c, sessionCookie, result.token, { ...cookieSettings, maxAge: config.sessionAbsoluteMs / 1000 });
      return c.redirect('/staff', 303);
    } catch (error) {
      if (error instanceof AppError && error.status === 401) {
        try { return c.html(verifyHtml(access.challengeCsrf(challenge), 'Code could not be verified. Try the current code.'), 401); }
        catch { return c.redirect('/staff/login', 303); }
      }
      throw error;
    }
  });
  app.post('/staff/logout', async (c) => {
    const session = user(c);
    const form = await readForm(c, 4096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    access.logout(session);
    deleteCookie(c, sessionCookie, cookieSettings);
    return c.redirect('/staff/login', 303);
  });
  app.get('/staff/recover', (c) => c.html(staffHtml('Recover a staff account', `<form method="post" action="/staff/recover">
    <div class="field"><label for="address">Staff email</label><input id="address" name="email" type="email" required></div>
    <div class="field"><label for="first-code">Code from the first custodian</label><input id="first-code" name="first" autocomplete="off" required></div>
    <div class="field"><label for="second-code">Code from the second custodian</label><input id="second-code" name="second" autocomplete="off" required></div>
    <button>Verify both recovery codes</button></form>`)));
  app.post('/staff/recover', async (c) => {
    checkOrigin(c);
    const form = await readForm(c, 4096);
    try {
      const result = access.recover(field(form, 'email'), [field(form, 'first'), field(form, 'second')]);
      setCookie(c, sessionCookie, result.token, { ...cookieSettings, maxAge: config.sessionAbsoluteMs / 1000 });
      return c.redirect('/staff/rotate', 303);
    } catch (error) {
      if (error instanceof AppError && error.status === 401) {
        return c.html(staffHtml('Recovery could not be verified', '<p><a href="/staff/recover">Check both custodian codes</a></p>'), 401);
      }
      throw error;
    }
  });
  app.get('/staff/rotate', (c) => {
    const session = user(c);
    if (!session.recoveryRequired) return c.redirect('/staff', 303);
    const secret = generateTotpSecret();
    return c.html(staffHtml('Replace staff sign-in factors', `<p>Add this setup key to a new authenticator entry.</p>
      <p><code>${escapeHtml(secret)}</code></p><form method="post" action="/staff/rotate">${hidden('csrf', session.csrf)}${hidden('secret', secret)}
      <div class="field"><label for="new-password">New password</label><input id="new-password" name="password" type="password" autocomplete="new-password" minlength="12" maxlength="256" required></div>
      <div class="field"><label for="new-code">Code from the replacement authenticator</label><input id="new-code" name="code" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" required></div>
      <button>Rotate factors</button></form>`));
  });
  app.post('/staff/rotate', async (c) => {
    const session = user(c);
    const form = await readForm(c, 4096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const packs = await access.rotateRecovery(session, field(form, 'password'), field(form, 'secret'), field(form, 'code'));
    deleteCookie(c, sessionCookie, cookieSettings);
    return c.html(staffHtml('Sign-in factors replaced', `<p>Deliver each synthetic recovery code privately to its named custodian.</p>
      <ul>${packs.map((pack) => `<li>${escapeHtml(pack.custodianId)} <code>${escapeHtml(pack.code)}</code></li>`).join('')}</ul>
      <p><a href="/staff/login">Sign in again</a></p>`));
  });
  app.get('/staff/authority', (c) => {
    const session = user(c);
    const grants = access.grants(session.userId).filter((grant) => grant.role === 'org_admin');
    if (grants.length === 0 || session.recoveryRequired) throw new AppError(403, 'scope', 'administration grant required');
    return c.html(staffHtml('Staff authority', `<section class="card"><h2>Fresh verification</h2>
      <form method="post" action="/staff/reverify">${hidden('csrf', session.csrf)}
      <div class="field"><label for="reauth-code">Current authenticator code</label><input id="reauth-code" name="code" inputmode="numeric" required></div>
      <button>Verify for five minutes</button></form></section>
      <section class="card"><h2>Invite staff</h2><form method="post" action="/staff/invite">${hidden('csrf', session.csrf)}
      <div class="field"><label for="invite-org">Organization key</label><input id="invite-org" name="org" value="${escapeHtml(grants[0]!.orgId)}" required></div>
      <div class="field"><label for="new-address">Synthetic staff email</label><input id="new-address" type="email" name="email" required></div>
      <div class="field"><label for="name">Display name</label><input id="name" name="displayName" required></div>
      <button>Create enrollment</button></form></section>
      <section class="card"><h2>Role approval</h2><form method="post" action="/staff/authority">${hidden('csrf', session.csrf)}
      <div class="grid"><div class="field"><label for="org">Organization key</label><input id="org" name="org" value="${escapeHtml(grants[0]!.orgId)}" required></div>
      <div class="field"><label for="product">Product key</label><input id="product" name="product"></div>
      <div class="field"><label for="env">Environment key</label><input id="env" name="env"></div>
      <div class="field"><label for="page">Page ID</label><input id="page" name="page"></div></div>
      <div class="field"><label for="subject">Staff ID</label><input id="subject" name="subject" required></div>
      <div class="field"><label for="role">Role</label><select id="role" name="role">${ROLES.map((role) => `<option value="${role}">${role.replace(/_/gu, ' ')}</option>`).join('')}</select></div>
      <div class="field"><label for="until">Grant expires in UTC</label><input id="until" name="until" placeholder="${formatUtc(Math.floor(config.clock() / 1000) * 1000 + 86_400_000)}"></div>
      <div class="field"><label for="approval">Approval ID or existing grant ID</label><input id="approval" name="approval"></div>
      <button name="action" value="request">Request review</button> <button name="action" value="approve">Second approval</button>
      <button name="action" value="grant">Apply approved grant</button> <button name="action" value="revoke">Revoke grant</button></form></section>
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
    return c.html(staffHtml('Synthetic staff enrollment', `<p>Deliver these one-time enrollment details privately.</p>
      <dl><dt>Staff ID</dt><dd>${escapeHtml(account.id)}</dd><dt>Password</dt><dd><code>${escapeHtml(account.password)}</code></dd>
      <dt>Authenticator key</dt><dd><code>${escapeHtml(account.totpSecret)}</code></dd></dl>`, session));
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
    if (action === 'revoke') controls.revokeGrant(session, id, staffId);
    else {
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
      const packs = controls.assignCustody(session, id, subject, custodians);
      return c.html(staffHtml('Recovery custody issued', `<p>Give each synthetic custodian only their code.</p>
        <ul>${packs.map((pack) => `<li>${escapeHtml(pack.custodianId)} <code>${escapeHtml(pack.code)}</code></li>`).join('')}</ul>`, session));
    }
    if (action === 'request') id = controls.request(session, change);
    else if (action === 'approve') controls.approve(session, id, change);
    else throw new AppError(422, 'invalid', 'choose a custody action');
    return c.html(staffHtml('Recovery custody review', `<p>Reference <code>${escapeHtml(id)}</code></p>
      <p><a href="/staff/authority">Return to staff authority</a></p>`, session));
  });
  app.get('/staff', (c) => {
    let session: StaffSession;
    try { session = user(c); } catch (error) {
      if (error instanceof AppError && error.status === 401) return c.redirect('/staff/login', 303);
      throw error;
    }
    if (session.recoveryRequired) return c.redirect('/staff/rotate', 303);
    const grants = session.recoveryRequired ? [] : access.grants(session.userId);
    const links = stores.listActiveEnvironmentIds().flatMap((id) => {
      const info = stores.getEnvironmentInfo(id);
      if (!info || !grants.some((grant) => grant.orgId === info.orgId &&
          (!grant.productId || grant.productId === info.productId) && (!grant.envId || grant.envId === id))) return [];
      return stores.environment(id).all<PageRow>('SELECT * FROM pages WHERE env_id = ? AND active = 1 ORDER BY key', [id])
        .filter((page) => grants.some((grant) => covers(grant, pageScope(info, page.id))))
        .map((page) => `<li><a href="/staff/pages/${escapeHtml(id)}/${escapeHtml(page.id)}">${escapeHtml(page.title_en)}</a>
          <span class="muted"> · ${escapeHtml(info.name)}</span></li>`);
    });
    const settings = grants.some((grant) => grant.role === 'org_admin')
      ? '<a class="button secondary" href="/staff/authority">Staff authority</a>' : '';
    const retirementLinks = stores.listActiveEnvironmentIds().flatMap((envId) => {
      const info = stores.getActiveEnvironmentInfo(envId);
      if (!info || info.isProduction || !grants.some((grant) => grant.role === 'org_admin' && covers(grant, { orgId: info.orgId }))) return [];
      return [`<li><a href="/staff/environments/${escapeHtml(envId)}/retire">${escapeHtml(info.name)} · ${escapeHtml(envId)}</a></li>`];
    });
    const retiredPrivacy = stores.registry.all<{ env_id: string }>('SELECT env_id FROM environment_retirements ORDER BY env_id').flatMap(({ env_id: envId }) => {
      const info = stores.getEnvironmentInfo(envId);
      if (!info || !grants.some((grant) => grant.role === 'privacy_reviewer' && covers(grant, { orgId: info.orgId, productId: info.productId, envId }))) return [];
      return [`<li><a href="/staff/environments/${escapeHtml(envId)}/retired-privacy">${escapeHtml(info.name)} · ${escapeHtml(envId)}</a></li>`];
    });
    const verify = !settings && grants.some((grant) => grant.role === 'privacy_reviewer') ? `<section class="card"><h2>Fresh verification</h2>
      <form method="post" action="/staff/reverify">${hidden('csrf', session.csrf)}${hidden('return', 'workspace')}
      <label for="fresh-code">Current authenticator code</label><input id="fresh-code" name="code" inputmode="numeric" required>
      <p><button>Verify for five minutes</button></p></form></section>` : '';
    return c.html(staffHtml('Status pages', `<section class="card"><div class="row"><h2>Your workspaces</h2>${settings}</div>
      ${links.length ? `<ul class="rows service-list">${links.join('')}</ul>` : '<p>No pages are available with your current access.</p>'}</section>` + verify + (retirementLinks.length
      ? `<section class="card"><h2>Environment retirement</h2><ul>${retirementLinks.join('')}</ul></section>` : '') + (retiredPrivacy.length
      ? `<section class="card"><h2>Deletion requests for retired environments</h2><ul>${retiredPrivacy.join('')}</ul></section>` : ''), session));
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
      <form method="post">${hidden('csrf', session.csrf)}${hidden('request', item.id)}<button>Record deletion review</button></form></li>`);
    return c.html(staffHtml('Deletion requests for a retired environment', `<p>${escapeHtml(env)}</p>
      ${rows.length ? `<ul class="rows">${rows.join('')}</ul>` : '<p>No pending deletion requests.</p>'}
      <p><a href="/staff">Back to status pages</a></p>`, session));
  });
  app.post('/staff/environments/:env/retired-privacy', async (c) => {
    const session = user(c);
    const form = await readForm(c, 4_096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const env = c.req.param('env');
    retirement.reviewDeletion(session, env, field(form, 'request'));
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
      FROM page_items WHERE env_id = ? AND page_id = ? AND active = 1 ORDER BY sort_order`, [env, pageId]);
    const pending = db.get<{ count: number }>(`SELECT COUNT(*) AS count FROM projection_requests WHERE page_id = ? AND status = 'pending'`, [pageId]);
    const timeline = mayDraft ? db.all<{
      report: string; revision: number; action: string; stage: string; keys_json: string; text: string; lang: 'en' | 'tr';
      reason: string; next_at: string | null; created_at: string; source_revision: number | null; begins_at: string | null; ends_at: string | null;
    }>(`SELECT r.key AS report, u.* FROM updates u JOIN reports r ON u.report_id = r.id
      WHERE u.env_id = ? AND u.page_id = ? ORDER BY u.created_at DESC, u.rowid DESC LIMIT 50`, [env, pageId]) : [];
    const selected = timeline.find((entry) => entry.action === 'draft' && entry.report === c.req.query('report') &&
      String(entry.revision) === c.req.query('draft'));
    const draft = submitted ?? (selected ? {
      stage: selected.stage, report: selected.report, keys: JSON.parse(selected.keys_json) as string[], lang: selected.lang,
      reason: selected.reason, text: selected.text, next: selected.next_at,
      sourceRevision: selected.source_revision, begins: selected.begins_at, ends: selected.ends_at,
    } : {});
    const showExtras = draft.begins || draft.ends || draft.sourceRevision != null ||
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
    const context = `<nav class="workspace-context actions" aria-label="Page context"><a href="/staff">All status pages</a>
      <small>${escapeHtml(info?.name ?? env)} · ${escapeHtml(page.key)}</small></nav>`;
    const summary = `<section class="card" id="publication"><h2>Publication and delivery</h2><dl class="staff-status">
      <div><dt>Public page</dt><dd>${pending?.count ? 'Projection pending' : 'Projection current'}</dd><small>Published revision ${page.last_published_revision}</small></div>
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
    const domainsPanel = isAdministrator ? `<details class="card operation-group"><summary>Domain bindings</summary>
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
    const deliveryPanel = isAdministrator ? `<details class="card operation-group"><summary>Local mail control</summary><form method="post" action="${workspace}/delivery">
      ${hidden('csrf', session.csrf)}<div class="field"><label for="send-approval">Approval ID</label><input id="send-approval" name="approval"></div>
      <div class="field"><label for="reconcile-intent">Uncertain intent ID</label><input id="reconcile-intent" name="intent"></div>
      <p><button name="action" value="hold">Hold sends</button> <button name="action" value="reconcile">Check local receipt</button></p>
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
      <button>Record deletion review</button></form></li>`).join('')}</ul></details>` : '';
    const verification = grants.some((grant) => grant.role === 'responder') ? `<section class="card" id="recovery-evidence"><h2>Record recovery evidence</h2>
      <form method="post" action="${workspace}/verify-recovery">${hidden('csrf', session.csrf)}
      <div class="field"><label for="verify-report">Report key</label><input id="verify-report" name="report" required></div>
      <div class="field"><label for="verify-reference">Opaque evidence reference</label><input id="verify-reference" name="reference" required></div>
      <button>Record independent verification</button></form></section>` : '';
    const cases = grants.some((grant) => grant.role === 'responder') ? db.all<{
      id: string; symptom: string; state: CaseState; label_en: string; latest_at: number; owner_id: string | null; next_check: number | null; detail_json: string | null;
    }>(`SELECT k.id,k.symptom,k.state,p.label_en,k.latest_at,k.owner_id,k.next_check,
      (SELECT detail_json FROM case_evidence WHERE case_id = k.id ORDER BY slot DESC LIMIT 1) AS detail_json
      FROM cases k JOIN page_items p ON p.component_id = k.component_id
      WHERE p.page_id = ? AND p.env_id = ? AND p.active = 1 AND k.state <> 'closed'
      ORDER BY k.latest_at DESC,k.id LIMIT 50`, [pageId, env]) : [];
    const caseList = cases.length ? `<section class="card" id="open-cases"><h2>Open cases</h2><ul class="rows">${cases.map((item) => `<li>
      <strong>${escapeHtml(item.label_en)} · ${escapeHtml(item.symptom)}</strong>
      <p>${escapeHtml(item.state)} · ${timeTag(formatUtc(Math.floor(item.latest_at / 1_000) * 1_000))}
      · ${item.owner_id ? 'Assigned' : 'Unassigned'}</p>
      ${item.next_check ? `<p>Next responder check ${timeTag(formatUtc(Math.floor(item.next_check / 1_000) * 1_000))}</p>` : ''}
      ${item.detail_json ? `<details><summary>Latest evidence</summary><p class="notice-copy">${escapeHtml(item.detail_json)}</p></details>` : ''}
      <form method="post" action="${workspace}/case">${hidden('csrf', session.csrf)}${hidden('case', item.id)}
      <div class="field"><label for="${escapeHtml(item.id)}">Next case state</label><select id="${escapeHtml(item.id)}" name="state">
      ${CASE_TRANSITIONS[item.state].map((state) => `<option value="${state}">${state}</option>`).join('')}
      </select></div><div class="field"><label for="${escapeHtml(item.id)}-checkpoint">Next check in UTC</label>
      <input id="${escapeHtml(item.id)}-checkpoint" name="checkpoint" placeholder="YYYY-MM-DDTHH:MM:SSZ"></div>
      <div class="field"><label for="${escapeHtml(item.id)}-reference">Reviewed dismissal reference, if applicable</label>
      <input id="${escapeHtml(item.id)}-reference" name="reference" placeholder="false-alert-example"></div>
      <button>Update case</button></form></li>`).join('')}</ul></section>` : '';
    const form = mayDraft ? `<section class="card" id="prepare-update"><h2>Prepare an update</h2><form class="workspace-form" method="post" action="${workspace}/preview">
      ${hidden('csrf', session.csrf)}${hidden('version', page.editorial_version)}
      <div class="grid"><div class="field"><label for="report">Report key</label><input id="report" name="report" pattern="[a-z][a-z0-9-]{0,63}" value="${value('report')}" required></div>
      <div class="field"><label for="action">Action</label><select name="action" id="action"><option value="draft"${pick('action', 'draft')}>Save private draft</option>
      ${mayPublish ? `<option value="publish"${pick('action', 'publish')}>Publish approved update</option><option value="correct"${pick('action', 'correct')}>Correct a revision</option><option value="translate"${pick('action', 'translate')}>Translate a revision</option>` : ''}</select></div></div>
      <div class="grid"><div class="field"><label for="stage">Stage</label><select id="stage" name="stage">${EDITORIAL_STAGES.map((stage) => `<option value="${stage}"${pick('stage', stage)}>${escapeHtml(stageLabel(stage, 'en'))}</option>`).join('')}</select></div>
      <div class="field"><label for="lang">Language</label><select id="lang" name="lang"><option value="en"${pick('lang', 'en')}>English</option><option value="tr"${pick('lang', 'tr')}>Türkçe</option></select></div></div>
      <fieldset><legend>Affected components</legend><div class="choice-grid">${items.map((item) => `<label><input type="checkbox" name="keys" value="${escapeHtml(item.key)}"${Array.isArray(draft.keys) && draft.keys.includes(item.key) ? ' checked' : ''}> ${escapeHtml(item.label)}</label>`).join('')}</div></fieldset>
      <div class="field"><label for="text">Public wording</label><textarea id="text" name="text" maxlength="1000" required>${value('text')}</textarea></div>
      <div class="grid"><div class="field"><label for="reason">Reason</label><select id="reason" name="reason">${EDITORIAL_REASONS.map((reason) => `<option value="${reason}"${pick('reason', reason)}>${reason.replace(/-/gu, ' ')}</option>`).join('')}</select></div>
      <div class="field"><label for="next">Next update in UTC</label><input id="next" name="next" value="${value('next')}" aria-describedby="utc-format">
      <small id="utc-format">YYYY-MM-DDTHH:MM:SSZ. Leave empty for resolved or scheduled reports.</small></div></div>
      <details class="form-extras"${showExtras ? ' open' : ''}><summary>Maintenance times and source revision</summary>
      <div class="grid"><div class="field"><label for="begins">Maintenance starts in UTC</label><input id="begins" name="begins" value="${value('begins')}" aria-describedby="maintenance-format"></div>
      <div class="field"><label for="ends">Maintenance ends in UTC</label><input id="ends" name="ends" value="${value('ends')}" aria-describedby="maintenance-format"></div></div>
      <small id="maintenance-format">YYYY-MM-DDTHH:MM:SSZ</small>
      <div class="field"><label for="source">Source revision for a correction or translation</label><input id="source" name="source" type="number" min="1" value="${value('sourceRevision')}"></div>
      </details>
      ${mayPublish ? `<label><input type="checkbox" name="notify" value="yes"${draft.notify === true ? ' checked' : ''}> Request a subscriber notice after publication</label>` : ''}
      <p><button>Preview update</button></p></form></section>` : '<p>Your current grant allows page review.</p>';
    const warning = message ? `<p class="alert" role="alert">${escapeHtml(message)}</p>` : '';
    const competing = conflict && timeline.find((entry) => entry.report === submitted?.report);
    const comparison = competing ? `<section class="card"><h2>Most recent saved revision of this report</h2>
      <p>Revision ${competing.revision} · ${escapeHtml(competing.action)}</p>
      <p class="notice-copy" lang="${competing.lang}">${escapeHtml(competing.text)}</p></section>` : '';
    const operations = privacyPanel + numericPanel + deliveryPanel + domainsPanel + maskPanel;
    const navigation = `<nav aria-label="Workspace sections" class="actions workspace-nav"><a href="#publication">Publication</a>
      ${mayDraft ? '<a href="#prepare-update">Prepare an update</a><a href="#editorial-timeline">Editorial timeline</a>' : ''}
      ${caseList ? '<a href="#open-cases">Open cases</a>' : ''}${verification ? '<a href="#recovery-evidence">Recovery evidence</a>' : ''}
      ${operations ? '<a href="#operations">Operations and privacy</a>' : ''}</nav>`;
    return c.html(staffHtml(page.title_en, context + warning + receiptMessage + navigation + summary + restorePanel + caseList + comparison + form + verification + records +
      (operations ? `<section class="section-gap" id="operations"><h2>Operations and privacy</h2>${operations}</section>` : ''), session), conflict ? 412 : message ? 422 : 200);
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
    stores.registry.transaction(() => {
      access.requireGrant(session, target.scope, ['privacy_reviewer']);
      const request = field(form, 'request');
      if (stores.environment(env).run('UPDATE privacy_requests SET reviewed_at=?,reviewer_id=? WHERE id=? AND page_id=? AND reviewed_at IS NULL',
        [config.clock(), session.userId, request, page]).changes !== 1) throw new AppError(404, 'missing', 'deletion request unavailable');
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
    if (action === 'hold') delivery.hold(env, 'operator');
    else if (action === 'reconcile') {
      if (!delivery.reconcile(env, field(form, 'intent'))) throw new AppError(409, 'conflict', 'local receipt unavailable');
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
    const begins = field(form, 'begins');
    const ends = field(form, 'ends');
    const command = {
      schema: '1.0', action: field(form, 'action'), report: field(form, 'report'), stage: field(form, 'stage'),
      keys: form.getAll('keys'), lang: field(form, 'lang'), text: field(form, 'text'), notify: field(form, 'notify') === 'yes',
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
