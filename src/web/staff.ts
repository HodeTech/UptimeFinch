import { randomBytes } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { EDITORIAL_STAGES, EDITORIAL_REASONS, validateEditorialCommandV1 } from '../domain/contracts.ts';
import type { StoreManager } from '../db/stores.ts';
import { AppError } from '../lib/errors.ts';
import { parseStrictJson } from '../lib/strict-json.ts';
import type { Editorial } from '../services/editorial.ts';
import { covers, pageFor, pageScope, type PageRow } from '../services/registry.ts';
import type { Projector } from '../services/snapshots.ts';
import type { StaffAccess, StaffSession } from '../services/staff.ts';
import { documentHtml, escapeHtml, stageLabel } from './html.ts';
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
    title, header: `<a href="/staff"><strong>StatusTide staff</strong></a>${session ? `<form class="inline" method="post" action="/staff/logout">${hidden('csrf', session.csrf)}<button>Sign out</button></form>` : ''}`,
    main: `<h1>${escapeHtml(title)}</h1>${content}`,
  });
}

function version(value: string): number {
  const match = /^"(0|[1-9]\d{0,9})"$/u.exec(value);
  if (!match) throw new AppError(412, 'version', 'editorial version required');
  return Number(match[1]);
}

export function createStaffApp(stores: StoreManager, access: StaffAccess, editorial: Editorial, projector: Projector): Hono {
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

  app.get('/staff/login', (c) => c.html(staffHtml('Staff sign-in', `<form method="post" action="/staff/login">
    <div class="field"><label for="email">Staff email</label><input id="email" name="email" type="email" autocomplete="username" maxlength="160" required></div>
    <div class="field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" maxlength="256" required></div>
    <button>Continue to verification</button></form>`)));
  app.post('/staff/login', async (c) => {
    checkOrigin(c);
    const form = await readForm(c, 4096);
    try {
      const challenge = await access.beginLogin(field(form, 'email'), field(form, 'password'));
      setCookie(c, challengeCookie, challenge.challenge, { ...cookieSettings, maxAge: 300 });
      return c.redirect('/staff/verify', 303);
    } catch (error) {
      if (error instanceof AppError && error.status === 401) {
        return c.html(staffHtml('Sign-in failed', '<p>Check your staff email and password.</p><a href="/staff/login">Try again</a>'), 401);
      }
      throw error;
    }
  });
  function verifyHtml(csrf: string, error = '') {
    return staffHtml('Verify your sign-in', `${error ? `<p role="alert">${escapeHtml(error)}</p>` : ''}<form method="post" action="/staff/verify">
      ${hidden('csrf', csrf)}<div class="field"><label for="code">Six-digit authenticator code</label>
      <input id="code" name="code" inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code" required></div><button>Sign in</button></form>`);
  }
  app.get('/staff/verify', (c) => c.html(verifyHtml(access.challengeCsrf(getCookie(c, challengeCookie) ?? ''))));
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
        return c.html(verifyHtml(access.challengeCsrf(challenge), 'Code could not be verified. Try the current code.'), 401);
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
  app.get('/staff', (c) => {
    if (!getCookie(c, sessionCookie)) return c.redirect('/staff/login', 303);
    const session = user(c);
    const grants = session.recoveryRequired ? [] : access.grants(session.userId);
    const links = stores.listEnvironmentIds().flatMap((id) => {
      const info = stores.getEnvironmentInfo(id);
      if (!info || !grants.some((grant) => grant.orgId === info.orgId &&
          (!grant.productId || grant.productId === info.productId) && (!grant.envId || grant.envId === id))) return [];
      return stores.environment(id).all<PageRow>('SELECT * FROM pages WHERE env_id = ? AND active = 1 ORDER BY key', [id])
        .filter((page) => grants.some((grant) => covers(grant, pageScope(info, page.id))))
        .map((page) => `<li><a href="/staff/pages/${escapeHtml(id)}/${escapeHtml(page.id)}">${escapeHtml(page.title_en)}</a>
          <span class="muted"> · ${escapeHtml(info.name)}</span></li>`);
    });
    return c.html(staffHtml('Status pages', links.length ? `<ul class="rows">${links.join('')}</ul>`
      : '<p>No pages are available with your current access.</p>', session));
  });
  app.get('/staff/pages/:env/:page', (c) => {
    const session = user(c);
    const { env, page: pageId } = c.req.param();
    const { page, scope } = scopeFor(session, env, pageId);
    const grants = access.grants(session.userId).filter((grant) => covers(grant, scope));
    const mayPublish = grants.some((grant) => grant.role === 'communications_owner');
    const mayDraft = mayPublish || grants.some((grant) => grant.role === 'responder');
    const info = stores.getEnvironmentInfo(env);
    const db = stores.environment(env);
    const items = db.all<{ key: string; label: string }>(`SELECT public_key AS key,label_en AS label
      FROM page_items WHERE env_id = ? AND page_id = ? AND active = 1 ORDER BY sort_order`, [env, pageId]);
    const pending = db.get<{ count: number }>(`SELECT COUNT(*) AS count FROM projection_requests WHERE page_id = ? AND status = 'pending'`, [pageId]);
    const workspace = `/staff/pages/${escapeHtml(env)}/${escapeHtml(pageId)}`;
    const summary = `<p><strong>Environment</strong> ${escapeHtml(info?.name ?? env)} · <strong>Page</strong> ${escapeHtml(page.key)}</p>
      <section class="card"><h2>Publication</h2><p>${pending?.count ? 'Projection pending' : 'Projection current'}</p>
      <p>Published revision ${page.last_published_revision} · Editorial version ${page.editorial_version}</p>
      <p>Mail delivery is held in the local reference.</p></section>`;
    const form = mayDraft ? `<section class="card"><h2>Prepare an update</h2><form method="post" action="${workspace}/preview">
      ${hidden('csrf', session.csrf)}${hidden('version', page.editorial_version)}
      <div class="grid"><div class="field"><label for="report">Report key</label><input id="report" name="report" pattern="[a-z][a-z0-9-]{0,63}" required></div>
      <div class="field"><label for="action">Action</label><select name="action" id="action"><option value="draft">Save private draft</option>
      ${mayPublish ? '<option value="publish">Publish approved update</option><option value="correct">Correct a revision</option><option value="translate">Translate a revision</option>' : ''}</select></div></div>
      <fieldset><legend>Affected components</legend>${items.map((item) => `<label><input type="checkbox" name="keys" value="${escapeHtml(item.key)}"> ${escapeHtml(item.label)}</label>`).join('')}</fieldset>
      <div class="grid"><div class="field"><label for="stage">Stage</label><select id="stage" name="stage">${EDITORIAL_STAGES.map((stage) => `<option value="${stage}">${escapeHtml(stageLabel(stage, 'en'))}</option>`).join('')}</select></div>
      <div class="field"><label for="lang">Language</label><select id="lang" name="lang"><option value="en">English</option><option value="tr">Türkçe</option></select></div></div>
      <div class="field"><label for="text">Public wording</label><textarea id="text" name="text" maxlength="1000" required></textarea></div>
      <div class="grid"><div class="field"><label for="reason">Reason</label><select id="reason" name="reason">${EDITORIAL_REASONS.map((reason) => `<option value="${reason}">${reason.replace(/-/gu, ' ')}</option>`).join('')}</select></div>
      <div class="field"><label for="next">Next update in UTC</label><input id="next" name="next" aria-describedby="utc-format" placeholder="2026-12-01T10:33:00Z"></div>
      <div class="field"><label for="source">Source revision for a correction or translation</label><input id="source" name="source" type="number" min="1"></div></div>
      <p id="utc-format" class="muted">Use YYYY-MM-DDTHH:MM:SSZ. Leave the next update empty for resolved and scheduled reports.</p>
      ${mayPublish ? '<label><input type="checkbox" name="notify" value="yes"> Request a subscriber notice after publication</label>' : ''}
      <button>Preview update</button></form></section>` : '<p>Your current grant allows page review.</p>';
    return c.html(staffHtml(page.title_en, summary + form, session));
  });

  app.post('/staff/pages/:env/:page/preview', async (c) => {
    const session = user(c);
    const { env, page } = c.req.param();
    const target = scopeFor(session, env, page);
    const form = await readForm(c, MAX_FORM);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const source = field(form, 'source');
    const command = {
      schema: '1.0', action: field(form, 'action'), report: field(form, 'report'), stage: field(form, 'stage'),
      keys: form.getAll('keys'), lang: field(form, 'lang'), text: field(form, 'text'), notify: field(form, 'notify') === 'yes',
      reason: field(form, 'reason'), next: field(form, 'next') || null, ...(source ? { sourceRevision: Number(source) } : {}),
    };
    validateEditorialCommandV1(command);
    access.requireGrant(session, target.scope, command.action === 'draft' ? ['responder', 'communications_owner'] : ['communications_owner']);
    return c.html(previewHtml(session, target.page, env, page, command, field(form, 'version'), `edit-${randomBytes(16).toString('hex')}`));
  });

  function previewHtml(session: StaffSession, target: PageRow, env: string, page: string, body: unknown, expected: string, intent: string, conflict = false) {
    const command = validateEditorialCommandV1(body);
    const url = `/staff/pages/${escapeHtml(env)}/${escapeHtml(page)}`;
    const title = conflict ? 'Another editor changed this page' : 'Review this update';
    return staffHtml(title, `<p><strong>Page</strong> ${escapeHtml(target.title_en)} · <strong>Environment</strong> ${escapeHtml(env)}</p>
      ${conflict ? `<p role="alert">Review the current page version before preparing a new update. Your submitted wording is below.</p>
      <p><a href="${url}">Open current workspace</a></p>` : ''}
      <section class="card"><h2>${escapeHtml(stageLabel(command.stage, command.lang))}</h2>
      <p>${escapeHtml(command.keys.join(', '))}</p><p lang="${command.lang}" class="notice-copy">${escapeHtml(command.text)}</p>
      <p>${command.notify ? 'Subscriber notice requested' : 'Subscriber notice disabled'}</p></section>
      ${conflict ? '' : `<form method="post" action="${url}/submit">${hidden('csrf', session.csrf)}${hidden('version', expected)}
      ${hidden('intent', intent)}${hidden('body', JSON.stringify(body))}<button>${command.action === 'draft' ? 'Save private draft' : 'Approve and publish'}</button></form>`}`, session);
  }

  app.post('/staff/pages/:env/:page/submit', async (c) => {
    const session = user(c);
    const { env, page } = c.req.param();
    const target = scopeFor(session, env, page);
    const form = await readForm(c, MAX_FORM);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const body = parseStrictJson(field(form, 'body'), config.maxEditorialBytes);
    const expected = field(form, 'version');
    const intent = field(form, 'intent');
    try {
      const result = editorial.submit({ session, envId: env, pageId: page, expected: version(`"${expected}"`), intent, body });
      if (result.projection === 'pending') {
        try { projector.publish(target.scope); } catch { /* Durable request remains pending for the worker. */ }
      }
      return c.redirect(`/staff/pages/${env}/${page}`, 303);
    } catch (error) {
      if (error instanceof AppError && error.status === 412) return c.html(previewHtml(session, target.page, env, page, body, expected, intent, true), 412);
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
