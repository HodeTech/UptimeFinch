import { type Context, type Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { AppError } from '../lib/errors.ts';
import { generateTotpSecret } from '../lib/crypto.ts';
import { syntheticAddress } from '../services/mail.ts';
import type { PageScope } from '../services/registry.ts';
import type { StaffAccess, StaffSession } from '../services/staff.ts';
import { documentHtml, escapeHtml } from './html.ts';
import { portalHeader, portalHead } from './portal.ts';
import { mountPortalAssets } from './portal-assets.ts';
import { clientNetwork, configureHttp, readForm } from './http.ts';

export function workspacePath(scope: PageScope): string {
  return `/staff/pages/${encodeURIComponent(scope.envId)}/${encodeURIComponent(scope.pageId)}`;
}

export function field(form: URLSearchParams, name: string): string {
  const all = form.getAll(name);
  if (all.length > 1) throw new AppError(400, 'invalid', 'duplicate form field');
  return all[0] ?? '';
}

export function hidden(name: string, value: string | number): string {
  return `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
}

function renderStaffPage(staff: boolean, title: string, content: string, session?: StaffSession, lang: 'en' | 'tr' = 'en', switcher = ''): string {
  const suffix = lang === 'tr' ? '?lang=tr' : '';
  const logoutLabel = lang === 'tr' ? 'Çıkış yap' : 'Sign out';
  const recoveryLabel = lang === 'tr' ? 'Kurtarma görevlerim' : 'My recovery assignments';
  const recovery = session && !session.recoveryRequired
    ? `<p class="recovery"><a href="/staff/custody/claim${suffix}">${recoveryLabel}</a></p>`
    : '';
  const logout = session ? `<form method="post" action="/staff/logout${suffix}">
    ${hidden('csrf', session.csrf)}<button class="secondary">${logoutLabel}</button></form>` : '';
  const signedOut = `<div class="entry"><section><h1>${escapeHtml(title)}</h1>${content}</section></div>`;
  return documentHtml({
    title: title + ' · UptimeFinch', lang, portalHead,
    header: portalHeader(lang, staff, (session ? '/staff' : '/staff/login') + suffix, switcher + logout),
    main: session ? `${recovery}<div class="page-heading"><h1>${escapeHtml(title)}</h1></div>${content}`
      : signedOut,
  });
}

export function mountStaffSession(app: Hono, access: StaffAccess, cookieName = 'uptimefinch',
  issuer?: import('../journey/federation.ts').PortalLogin) {
  const config = access.stores.config;
  const workforce = cookieName !== 'uptimefinch';
  const staffHtml = (title: string, content: string, session?: StaffSession, lang?: 'en' | 'tr', switcher = '') => renderStaffPage(workforce, title, content, session, lang, switcher);
  const origin = new URL(config.staffOrigin);
  const staffCookie = config.cookieSecure ? `__Host-${cookieName}` : `${cookieName}-local`;
  const sessionCookie = issuer ? '__Host-finch-workforce-oidc' : staffCookie;
  const challengeCookie = `${sessionCookie}-mfa`;
  const cookieSettings = { path: '/', httpOnly: true, sameSite: 'Strict' as const, secure: config.cookieSecure };
  configureHttp(app, config.staffOrigin, workforce);
  app.use('*', async (c, next) => {
    if ((c.req.header('host') ?? new URL(c.req.url).host).toLowerCase() !== origin.host) return c.notFound();
    await next();
  });

  mountPortalAssets(app);
  issuer?.mount(app, 'workforce', config.staffOrigin, sessionCookie, (id, age) => access.issueLinkedAccount(id, age));

  function user(c: Context) {
    const token = getCookie(c, sessionCookie) ?? '';
    return access.authenticate(issuer ? issuer.resolve(token) : token);
  }

  function checkOrigin(c: Context): void {
    if (c.req.header('origin') !== config.staffOrigin) throw new AppError(403, 'scope', 'request verification failed');
  }

  function localized(c: Context) {
    const lang = c.req.query('lang') === 'tr' ? 'tr' : 'en';
    const copy = (en: string, tr: string) => lang === 'tr' ? tr : en;
    const suffix = copy('', '?lang=tr');
    const alternate = copy('tr', 'en');
    // Changing language must never replace a setup key or discard a one-time response.
    const canSwitch = c.req.method === 'GET' && !['/staff/enroll', '/staff/rotate'].includes(c.req.path);
    const switcher = canSwitch ? `<a href="?lang=${alternate}" lang="${alternate}">${copy('Türkçe', 'English')}</a>` : '';
    const page = (title: string, content: string, session?: StaffSession) => staffHtml(title, content, session, lang, switcher);
    const translation = (en: string, tr: string) => `<details lang="${alternate}"><summary>${copy('Türkçe', 'English')}</summary><p>${alternate === 'tr' ? tr : en}</p></details>`;
    return { copy, page, suffix, lang, translation } as const;
  }

  function signInHtml(c: Context, email = '', error = '') {
    const { copy, page, suffix } = localized(c);
    return page(cookieName === 'uptimefinch' ? copy('Staff sign-in', 'Personel girişi') : copy('Workforce sign-in', 'Yönetim ekibi girişi'), `<p>${copy('Sign in with your assigned account, then verify with your authenticator.', 'Hesabınızla giriş yapın ve doğrulama uygulamanızdaki kodu girin.')}</p>
    ${error ? `<p class="alert" id="auth-error" tabindex="-1" autofocus>${escapeHtml(error)}</p>` : ''}
    <form method="post" action="/staff/login${suffix}">
    <div class="field"><label for="email">${copy('Staff email', 'Personel e-posta adresi')}</label><input id="email" name="email" type="email" autocomplete="username" maxlength="160" value="${escapeHtml(email)}" required></div>
    <div class="field"><label for="password">${copy('Password', 'Parola')}</label><input id="password" name="password"${error ? ' aria-invalid="true" aria-describedby="auth-error"' : ''} type="password" autocomplete="current-password" maxlength="256" required></div>
    <button>${copy('Continue to verification', 'Doğrulamaya devam et')}</button></form><p><a href="/staff/recover${suffix}">${copy('Recover a staff account', 'Personel hesabını kurtar')}</a></p>
    <p><a href="/staff/enroll${suffix}">${copy('Accept a staff invitation', 'Personel davetini kabul et')}</a></p>`);
  }
  app.get('/staff/login', (c) => c.html(signInHtml(c)));
  app.post('/staff/login', async (c) => {
    const { copy, suffix } = localized(c);
    checkOrigin(c);
    const form = await readForm(c, 4096);
    const email = field(form, 'email');
    try {
      const challenge = await access.beginLogin(email, field(form, 'password'), clientNetwork(c, config));
      setCookie(c, challengeCookie, challenge.challenge, { ...cookieSettings, maxAge: 300 });
      return c.redirect(`/staff/verify${suffix}`, 303);
    } catch (error) {
      if (!(error instanceof AppError) || (error.status !== 401 && error.status !== 429)) throw error;
      let retainedEmail = '';
      try { if (email.length <= 160) retainedEmail = syntheticAddress(email); } catch { /* Retain synthetic addresses only. */ }
      if (error.retryAfterSeconds !== undefined) c.header('Retry-After', String(error.retryAfterSeconds));
      return c.html(signInHtml(c, retainedEmail, error.status === 401
        ? copy('Check your staff email and password.', 'Personel e-posta adresinizi ve parolanızı kontrol edin.') : copy('Too many attempts. Wait a few minutes and try again.', 'Çok sayıda deneme yapıldı. Birkaç dakika bekleyip tekrar deneyin.')), error.status);
    }
  });
  function verifyHtml(c: Context, csrf: string, error = '') {
    const { copy, page, suffix } = localized(c);
    const alert = error ? `<p class="alert" id="auth-error" tabindex="-1" autofocus>${escapeHtml(error)}</p>` : '';
    return page(copy('Verify your sign-in', 'Girişinizi doğrulayın'), `${alert}<form method="post" action="/staff/verify${suffix}">
      ${hidden('csrf', csrf)}<div class="field"><label for="code">${copy('Six-digit authenticator code', 'Altı haneli doğrulama kodu')}</label>
      <input id="code" name="code"${error ? ' aria-invalid="true" aria-describedby="auth-error"' : ''} inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code" required></div><button>${copy('Sign in', 'Giriş yap')}</button></form><p><a href="/staff/login${suffix}">${copy('Restart sign-in', 'Girişi yeniden başlat')}</a></p>`);
  }
  app.get('/staff/verify', (c) => {
    try { return c.html(verifyHtml(c, access.challengeCsrf(getCookie(c, challengeCookie) ?? ''))); }
    catch (error) {
      if (error instanceof AppError && error.status === 401) return c.redirect(`/staff/login${localized(c).suffix}`, 303);
      throw error;
    }
  });
  app.post('/staff/verify', async (c) => {
    const { copy, suffix } = localized(c);
    checkOrigin(c);
    const form = await readForm(c, 4096);
    const challenge = getCookie(c, challengeCookie) ?? '';
    try {
      const result = access.finishLogin(challenge, field(form, 'csrf'), field(form, 'code'));
      deleteCookie(c, challengeCookie, cookieSettings);
      setCookie(c, sessionCookie, result.token, { ...cookieSettings, maxAge: config.sessionAbsoluteMs / 1000 });
      return c.redirect(`/staff${suffix}`, 303);
    } catch (error) {
      if (error instanceof AppError && error.status === 401) {
        try { return c.html(verifyHtml(c, access.challengeCsrf(challenge), copy('Code could not be verified. Try the current code.', 'Kod doğrulanamadı. Güncel kodu deneyin.')), 401); }
        catch { return c.redirect(`/staff/login${localized(c).suffix}`, 303); }
      }
      throw error;
    }
  });
  app.post('/staff/logout', async (c) => {
    const session = user(c);
    const form = await readForm(c, 4096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    access.logout(session);
    issuer?.forget(getCookie(c, sessionCookie) ?? '');
    deleteCookie(c, sessionCookie, cookieSettings);
    return c.redirect((issuer ? '/identity/signed-out' : '/staff/login') + localized(c).suffix, 303);
  });
  app.get('/staff/enroll', (c) => {
    const { copy, page, translation } = localized(c);
    const secret = generateTotpSecret();
    return c.html(page(copy('Accept a staff invitation', 'Personel davetini kabul et'), `<p>${copy('Use the invitation delivered privately to you. Save this new setup key in your own authenticator.', 'Size iletilen özel davet kodunu kullanın. Yeni kurulum anahtarını kendi doğrulama uygulamanıza kaydedin.')}</p>
      ${translation('Add this key to your authenticator. Enter your invitation code, a new password and a six-digit code. Reloading replaces the key.', 'Bu anahtarı doğrulama uygulamanıza ekleyin. Davet kodunuzu, yeni bir parola ve altı haneli doğrulama kodunu girin. Sayfayı yenilediğinizde anahtar değişir.')}
      <p><code>${escapeHtml(secret)}</code></p><form method="post">${hidden('secret', secret)}
      <div class="field"><label for="invite-token">${copy('One-time invitation code', 'Tek kullanımlık davet kodu')}</label>
      <input id="invite-token" type="password" name="invitation" autocomplete="off" required maxlength="43"></div>
      <div class="field"><label for="enroll-password">${copy('New password', 'Yeni parola')}</label>
      <input id="enroll-password" type="password" name="password" minlength="12" maxlength="256" autocomplete="new-password" required></div>
      <div class="field"><label for="enroll-code">${copy('Six-digit code from your authenticator', 'Uygulamanızdaki altı haneli doğrulama kodu')}</label>
      <input id="enroll-code" name="code" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" required></div>
      <button>${copy('Set up my account', 'Hesabımı oluştur')}</button></form>`));
  });
  app.post('/staff/enroll', async (c) => {
    const { copy, page, suffix } = localized(c);
    checkOrigin(c);
    const form = await readForm(c, 4096);
    try {
      await access.enroll(field(form, 'invitation'), field(form, 'password'), field(form, 'secret'), field(form, 'code'), clientNetwork(c, config));
    } catch (error) {
      if (!(error instanceof AppError) || error.status !== 422) throw error;
      return c.html(page(copy('Check the invitation and both factors', 'Daveti, parolayı ve doğrulama kodunu kontrol edin'),
        `<p><a href="/staff/enroll${suffix}">${copy('Start again with a new setup key', 'Yeni bir kurulum anahtarıyla tekrar deneyin')}</a></p>`), 422);
    }
    return c.html(page(copy('Account created', 'Hesap oluşturuldu'), `<p>
      ${copy('Wait for the next authenticator code. Access requires separate approval.', 'Yeni bir doğrulama kodu bekleyin. Erişim yetkileri ayrıca onaylanır.')}
      <a href="/staff/login${suffix}">${copy('Sign in', 'Giriş yap')}</a></p>`));
  });

  app.get('/staff/custody/claim', (c) => {
    const { copy, page } = localized(c);
    const session = user(c);
    const pending = access.pendingCustody(session);
    const claims = pending.length ? pending.map(({ id, display_name }) => `<form method="post">${hidden('csrf', session.csrf)}${hidden('subject', id)}
        <p>${escapeHtml(display_name)} · ${escapeHtml(id)}</p><label>${copy('New authenticator code', 'Yeni doğrulama kodu')}
        <input name="code" inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code" required></label>
        <button>${copy('Claim my code', 'Kodumu al')}</button></form>`).join('') : `<p>${copy('No codes to claim.', 'Alınacak kod yok.')}</p>`;
    return c.html(page(copy('Your recovery assignments', 'Kurtarma görevleriniz'), `<section class="card">
      <p>${copy('Claim each code once. Store it separately and release it only after independently verifying the recovery request.', 'Her kodu bir kez alabilirsiniz. Kodları ayrı saklayın ve yalnızca kurtarma talebini bağımsız olarak doğruladıktan sonra paylaşın.')}</p>
      ${claims}</section>`, session));
  });
  app.post('/staff/custody/claim', async (c) => {
    const { copy, page, suffix, translation } = localized(c);
    const session = user(c);
    const form = await readForm(c, 4096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    access.reverify(session, field(form, 'code'));
    const subject = field(form, 'subject');
    const code = access.claimCustody(session, subject);
    return c.html(page(copy('Store your code privately', 'Kodu güvenli bir yerde saklayın'), `<p>${copy('Account', 'Hesap')} ${escapeHtml(subject)}</p>
      <p><code>${escapeHtml(code)}</code></p><p>${copy('You can only see this code once.', 'Bu kodu yalnızca bir kez görüntüleyebilirsiniz.')}</p>
      ${translation('Save this code privately before leaving. It will only be displayed once.', 'Ayrılmadan önce bu kodu güvenle saklayın. Kod yalnızca bir kez gösterilir.')}
      <a href="/staff/custody/claim${suffix}">${copy('Return to your assignments', 'Görevlerinize dönün')}</a>`, session));
  });
  app.get('/staff/recover', (c) => {
    const { copy, page, suffix } = localized(c);
    return c.html(page(copy('Recover a staff account', 'Personel hesabını kurtar'), `<form method="post" action="/staff/recover${suffix}">
    <div class="field"><label for="address">${copy('Staff email', 'Personel e-posta adresi')}</label><input id="address" name="email" type="email" required></div>
    <div class="field"><label for="first-code">${copy('Code from the first custodian', 'İlk sorumlunun kodu')}</label><input id="first-code" name="first" type="password" autocomplete="off" required></div>
    <div class="field"><label for="second-code">${copy('Code from the second custodian', 'İkinci sorumlunun kodu')}</label><input id="second-code" name="second" type="password" autocomplete="off" required></div>
    <button>${copy('Verify both recovery codes', 'Kurtarma kodlarını doğrula')}</button></form>`));
  });
  app.post('/staff/recover', async (c) => {
    const { copy, page, suffix } = localized(c);
    checkOrigin(c);
    const form = await readForm(c, 4096);
    try {
      const result = access.recover(field(form, 'email'), [field(form, 'first'), field(form, 'second')], clientNetwork(c, config));
      setCookie(c, sessionCookie, result.token, { ...cookieSettings, maxAge: config.sessionAbsoluteMs / 1000 });
      return c.redirect(`/staff/rotate${suffix}`, 303);
    } catch (error) {
      if (error instanceof AppError && error.status === 401) {
        return c.html(page(copy('Recovery could not be verified', 'Kurtarma doğrulanamadı'),
          `<p><a href="/staff/recover${suffix}">${copy('Check both custodian codes', 'Her iki sorumlunun kodlarını kontrol edin')}</a></p>`), 401);
      }
      throw error;
    }
  });
  app.get('/staff/rotate', (c) => {
    const { copy, page, suffix, translation } = localized(c);
    const session = user(c);
    if (!session.recoveryRequired) return c.redirect(`/staff${suffix}`, 303);
    const secret = generateTotpSecret();
    return c.html(page(copy('Replace staff sign-in factors', 'Personel giriş bilgilerini yenile'), `<p>${copy('Add this setup key to a new authenticator entry.', 'Kurulum anahtarıyla doğrulama uygulamanızda yeni bir kayıt oluşturun.')}</p>
      ${translation('Add this new key to your authenticator. Enter your new password and verification code. Reloading replaces the key.', 'Yeni anahtarı doğrulama uygulamanıza ekleyin. Yeni parolanızı ve doğrulama kodunu girin. Sayfayı yenilediğinizde anahtar değişir.')}
      <p><code>${escapeHtml(secret)}</code></p><form method="post" action="/staff/rotate${suffix}">${hidden('csrf', session.csrf)}${hidden('secret', secret)}
      <div class="field"><label for="new-password">${copy('New password', 'Yeni parola')}</label><input id="new-password" name="password" type="password" autocomplete="new-password" minlength="12" maxlength="256" required></div>
      <div class="field"><label for="new-code">${copy('Code from the replacement authenticator', 'Yeni kayıttaki doğrulama kodu')}</label><input id="new-code" name="code" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" required></div>
      <button>${copy('Rotate factors', 'Giriş bilgilerini yenile')}</button></form>`));
  });
  app.post('/staff/rotate', async (c) => {
    const { copy, page, suffix } = localized(c);
    const session = user(c);
    const form = await readForm(c, 4096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    await access.rotateRecovery(session, field(form, 'password'), field(form, 'secret'), field(form, 'code'));
    deleteCookie(c, sessionCookie, cookieSettings);
    return c.html(page(copy('Sign-in factors replaced', 'Giriş bilgileri yenilendi'), `<p>${copy('The two assigned custodians each need to claim their replacement code separately.', 'İki kurtarma sorumlusu da kendi yeni kodunu ayrı ayrı almalıdır.')}</p>
      <p><a href="/staff/login${suffix}">${copy('Sign in again', 'Tekrar giriş yap')}</a></p>`));
  });
  return { user, staffHtml, localized };
}
