import { type Context, type Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { AppError } from '../lib/errors.ts';
import { generateTotpSecret } from '../lib/crypto.ts';
import { syntheticAddress } from '../services/mail.ts';
import type { StaffAccess, StaffSession } from '../services/staff.ts';
import { documentHtml, escapeHtml } from './html.ts';
import { configureHttp, readForm } from './http.ts';

export function field(form: URLSearchParams, name: string): string {
  const all = form.getAll(name);
  if (all.length > 1) throw new AppError(400, 'invalid', 'duplicate form field');
  return all[0] ?? '';
}

export function hidden(name: string, value: string | number): string {
  return `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
}

function renderStaffPage(label: string, title: string, content: string, session?: StaffSession, lang: 'en' | 'tr' = 'en'): string {
  return documentHtml({
    title, lang, header: `<a class="brand" href="/staff">${escapeHtml(label)}</a>${session ? `<form class="inline" method="post" action="/staff/logout">
      ${hidden('csrf', session.csrf)}<button class="secondary">${lang === 'tr' ? 'Çıkış yap' : 'Sign out'}</button></form>` : ''}`,
    main: session ? `<div class="page-heading"><h1>${escapeHtml(title)}</h1></div>${content}`
      : `<section class="card auth-card"><h1>${escapeHtml(title)}</h1>${content}</section>`,
  });
}

export function mountStaffSession(app: Hono, access: StaffAccess, label = 'UptimeFinch staff', cookieName = 'uptimefinch') {
  const config = access.stores.config;
  const staffHtml = (title: string, content: string, session?: StaffSession, lang?: 'en' | 'tr') => renderStaffPage(label, title, content, session, lang);
  const origin = new URL(config.staffOrigin);
  const sessionCookie = config.cookieSecure ? `__Host-${cookieName}` : `${cookieName}-local`;
  const challengeCookie = `${sessionCookie}-mfa`;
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

  function signInHtml(email = '', error = '') {
    return staffHtml(cookieName === 'uptimefinch' ? 'Staff sign-in' : 'Workforce sign-in', `<p>Sign in with your assigned account, then verify with your authenticator.</p>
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
  return { user, staffHtml };
}
