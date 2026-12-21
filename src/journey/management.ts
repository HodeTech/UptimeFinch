import { chooser } from '../release/access.ts';
import { Hono, type Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import qrcode from 'qrcode-generator';
import { PLANS, PLAN_CATALOG } from '../services/commercial.ts';
import { clientNetwork, configureHttp, readForm } from '../web/http.ts';
import { mountPortalAssets } from '../web/portal-assets.ts';
import { hidden } from '../web/staff-session.ts';
import { escapeHtml as esc } from '../web/html.ts';
import { randomToken, sha256Hex, safeEqualText } from '../lib/crypto.ts';
import { ensure, plan, type Session } from './identity.ts';
import type { Applications } from './applications.ts';
import { failure, get, input, select, submit, view, type View } from './view.ts';
import { wizard } from './wizard.ts';

import { mountWorkspace } from './workspace.ts';
import type { Pages } from './pages.ts';
import type { PortalLogin } from './federation.ts';

function check(s: Session, form: URLSearchParams) {
  ensure(safeEqualText(s.csrf, get(form)('csrf')), 403);
}

function credentials(c: Context, signup = false) {
  const { t } = view(c);
  return (
    input(
      'email',
      t('Test email', 'Test e-postası'),
      '',
      'type="email" placeholder="ada@acme.test" autocomplete="username" maxlength="160" required'
    ) +
    input(
      'password',
      t('Password · 12–256 characters', 'Parola · 12–256 karakter'),
      '',
      `type="password" autocomplete="${signup ? 'new' : 'current'}-password" minlength="12" maxlength="256" required`
    )
  );
}

function verificationTitle(stage: Session['stage'], t: View['t']) {
  if (stage === 'email') return t('Verify your email', 'E-postanızı doğrulayın');
  if (stage === 'login') return t('Sign-in code', 'Giriş kodu');
  return t('Set up two-step verification', 'İki adımlı doğrulama');
}

export function management(apps: Applications, pages?: Pages, issuer?: PortalLogin) {
  const app = new Hono();
  const auth = apps.accounts;
  const config = auth.stores.config;
  const accountCookie = config.cookieSecure ? '__Host-finch-account' : 'finch-account-local';
  const cookie = issuer ? '__Host-finch-customer-oidc' : accountCookie;
  const session = (c: Context) => {
    const token = getCookie(c, cookie) ?? '';
    return auth.session(issuer ? issuer.resolve(token) : token);
  };
  const rotate = (c: Context, token: string) =>
    setCookie(c, cookie, token, {
      path: '/',
      sameSite: 'Strict',
      httpOnly: true,
      secure: config.cookieSecure,
      maxAge: token ? 1800 : 0,
    });
  configureHttp(app, config.staffOrigin);
  app.onError((e, c) => failure(e, c));
  app.use('*', async (c, next) => {
    ensure((c.req.header('host') ?? new URL(c.req.url).host) === new URL(config.staffOrigin).host, 403);
    if (c.req.method === 'POST') ensure(c.req.header('origin') === config.staffOrigin, 403);
    await next();
  });
  mountPortalAssets(app);
  issuer?.mount(app, 'customer', config.staffOrigin, cookie, (id, age, offer) => auth.issueLinkedAccount(id, age, offer));
  app.get('/', (c) => c.redirect(view(c).url('/signin'), 303));
  app.get('/signup', (c) => {
    const { t, lang, link, form, page } = view(c);
    const p = c.req.query('plan') ?? '';
    const query = new URL(c.req.url).searchParams;
    if (
      !plan(p) ||
      query.getAll('plan').length !== 1 ||
      query.getAll('lang').length > 1 ||
      (query.has('lang') && query.get('lang') !== lang) ||
      [...query.keys()].some((k) => !['plan', 'lang'].includes(k))
    ) {
      return c.html(
        page(
          t('Choose your plan', 'Paketinizi seçin'),
          chooser(c) + link('/signin', t('Sign in', 'Giriş yap')),
          true
        )
      );
    }
    return c.html(
      page(
        t('Create your account', 'Hesabınızı oluşturun'),
        `<span class="tag">${PLANS[p].name} · ${t('15 days', '15 gün')}</span> · ${link('/signup', t('Change', 'Değiştir'))}
      <p>${t('Your one-time trial starts when your workspace is ready. No automatic payment.', 'Tek seferlik denemeniz çalışma alanınız hazır olduğunda başlar. Otomatik ödeme alınmaz.')}</p>
      <section>${form(
        '/signup',
        hidden('plan', p) +
          hidden('catalog', PLAN_CATALOG) +
          '<div class="grid">' +
          input('name', t('Full name', 'Ad soyad'), '', 'autocomplete="name" maxlength="100" required') +
          input('company', t('Organization', 'Kuruluş'), '', 'autocomplete="organization" maxlength="100" required') +
          '</div>' +
          credentials(c, true) +
          select(
            'zone',
            t('Time zone', 'Saat dilimi'),
            Object.fromEntries(['UTC', ...Intl.supportedValuesOf('timeZone')].map((z) => [z, z])),
            t('UTC', 'Europe/Istanbul')
          ) +
          `<details><summary>${t('Test terms v1','Test koşulları v1')}</summary><p>${t('Use fictional data only. All messages and payments are local simulations. Records can be cleared at any time. Do not use the preview for live operations.','Sadece örnek veri kullanın. Mesajlar ve ödemeler yerel simülasyonlardır. Kayıtlar her an silinebilir. Önizlemeyi canlı işlemlerde kullanmayın.')}</p></details><label><input type="checkbox" name="terms" value="test-v1" required> ${t('I agree to test terms v1. Use fictional data only.', 'Test koşullarını (v1) kabul ediyorum. Yalnızca örnek veri kullanacağım.')}</label>` +
          submit(t('Verify email', 'E-postamı doğrula'))
      )}</section>
      ${link('/signin?plan=' + p, t('Already have an account? Sign in', 'Hesabınız var mı? Giriş yapın'))}`,
        true
      )
    );
  });
  app.get('/signin', (c) => {
    const { t, page, form, link } = view(c);
    return c.html(
      page(
        t('Welcome back', 'Tekrar hoş geldiniz'),
        `<section>${form('/signin', hidden('plan', c.req.query('plan') ?? '') + credentials(c) + submit(t('Continue', 'Devam et')))}</section>${link(plan(c.req.query('plan') ?? '') ? '/signup?plan=' + c.req.query('plan') : '/signup', t('Create account', 'Hesap aç'))}`,
        true
      )
    );
  });
  async function enter(c: Context) {
    const { t, page, link, url } = view(c);
    const f = get(await readForm(c, 4096));
    const p = f('plan');
    const signup = c.req.path === '/signup';
    if (signup) ensure(plan(p) && f('terms') === 'test-v1');
    const token = await auth.enter(
      f('email'),
      f('password'),
      clientNetwork(c, config),
      signup && plan(p)
        ? { name: f('name'), company: f('company'), email: f('email'), plan: p, catalog: f('catalog'), zone: f('zone') }
        : undefined
    );
    rotate(c, token ?? randomToken());
    if (token && !signup && plan(p)) auth.db.run('INSERT INTO plan_intent VALUES(?,?)', [sha256Hex(token), p]);
    if (signup)
      return c.html(
        page(
          t('Check your inbox', 'E-postanızı kontrol edin'),
          `<p>${t('New accounts receive a code in the private test inbox. Existing users can sign in to resume.', 'Yeni hesapların kodu özel test kutusuna gelir. Mevcut kullanıcılar giriş yaparak devam edebilir.')}</p><nav>${link('/resume?plan=' + p, t('Enter code', 'Kodu gir'), true)} ${link('/signin?plan=' + p, t('Sign in', 'Giriş yap'))}</nav>`,
          true,
          false
        )
      );
    return c.redirect(url(plan(p) ? '/resume?plan=' + p : '/resume'), 303);
  }
  app.post('/signup', enter);
  app.post('/signin', enter);
  app.post('/logout', async (c) => {
    const s = session(c);
    check(s, await readForm(c, 2048));
    auth.logout(s);
    issuer?.forget(getCookie(c, cookie) ?? '');
    rotate(c, '');
    return c.redirect(view(c).url(issuer ? '/identity/signed-out' : '/signin'), 303);
  });
  app.get('/resume', (c) => {
    const s = session(c);
    const { t, url, page, form, link } = view(c, s.csrf);
    const a = auth.account(s.subject);
    if (s.stage === 'ready') return c.redirect(url('/applications'), 303);
    const title = verificationTitle(s.stage, t);
    let help = '';
    if (s.stage === 'email') {
      const issued = auth.db.get<{ issued: number }>(
        'SELECT issued FROM challenges WHERE subject=? AND attempts<5 AND issued>?',
        [a.id, auth.now - 600000]
      )?.issued;
      const wait = issued ? Math.max(0, Math.ceil((issued + 60000 - auth.now) / 1000)) : 0;
      const waitHint = wait ? `<small>${t('Wait one minute after each request before asking for another code.', 'Yeni kod istemek için son isteğinizden sonra bir dakika bekleyin.')}</small>` : '';
      help = `<p>${esc(a.email[0] + '•••@' + a.email.split('@')[1])} · ${issued ? t('Code valid for 10 minutes', 'Kod 10 dakika geçerli') : t('Delivery held. Retry.', 'Gönderim bekliyor. Tekrar deneyin.')}</p>
        ${waitHint}
        ${form('/prove', submit(t('Resend code', 'Kodu yeniden gönder'), 'resend', true))}${link('/signup?plan=' + a.plan, t('Use another email', 'Başka e-posta kullan'))}`;
    }
    if (s.stage === 'enroll') {
      const key = auth.setup(s);
      const qr = qrcode(0, 'M');
      qr.addData(
        `otpauth://totp/UptimeFinch:${encodeURIComponent(a.email)}?secret=${key}&issuer=UptimeFinch&algorithm=SHA1&digits=6&period=30`
      );
      qr.make();
      help = `<p>${t('In Google Authenticator, tap + and scan this QR. Keep the recovery codes on the next screen.', 'Google Authenticator’da + düğmesine dokunup QR kodu okutun. Sonraki ekranda kurtarma kodlarını saklayın.')}</p>
        <div role="img" aria-label="Google Authenticator QR">${qr.createSvgTag(5, 20)}</div><details><summary>${t('Manual setup key', 'Elle kurulum anahtarı')}</summary><code>${key}</code></details>`;
    }
    let recovery = '';
    if (s.stage === 'login') {
      recovery = a.elevated
        ? `<p>${t('Lost your device? Contact the designated test custodian for independently witnessed recovery.', 'Cihazınızı kaybettiyseniz bağımsız doğrulama için yetkili test sorumlusuna başvurun.')}</p>`
        : `<details><summary>${t('Lost your device?', 'Cihazınıza erişemiyor musunuz?')}</summary>${form('/prove', input('recovery', t('Recovery code', 'Kurtarma kodu')) + submit(t('Replace factor', 'Doğrulamayı yenile'), 'recover'))}</details>`;
    }
    return c.html(
      page(
        title,
        `<section>${help}${form('/prove', input('code', t('Six-digit code', 'Altı haneli kod'), '', 'inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required') + submit(t('Verify', 'Doğrula'), 'verify'))}
      ${recovery}</section>`,
        true
      )
    );
  });
  app.post('/prove', async (c) => {
    const f = await readForm(c, 2048);
    const s = session(c);
    check(s, f);
    const { page, url, link, t } = view(c);
    const action = get(f)('action');
    if (action === 'resend') auth.send(s);
    else {
      const recovery = action === 'recover';
      const { token, codes } = auth.prove(s, get(f)(recovery ? 'recovery' : 'code'), clientNetwork(c, config), recovery);
      rotate(c, token);
      if (codes.length)
        return c.html(
          page(
            t('Save your recovery codes', 'Kurtarma kodlarınızı saklayın'),
            `<section><p>${t('One use each, until privileged access is granted. Store privately.', 'Yetkili erişim tanımlanana kadar her kod bir kez kullanılabilir. Güvenli bir yerde saklayın.')}</p><p lang="${t('tr', 'en')}">${t('Kurtarma kodlarını şimdi saklayın. Tekrar gösterilmez.', 'Save the recovery codes now. They will only be shown once.')}</p><pre>${codes.join('\n')}</pre></section>${link('/applications', t('Set up platform', 'Platformumu kur'), true)}`,
            true,
            false
          )
        );
    }
    return c.redirect(url('/resume'), 303);
  });
  function ready(c: Context) {
    const s = session(c);
    ensure(s.stage === 'ready', 403);
    return s;
  }
  wizard(app, apps, ready, check, pages);
  if (pages) mountWorkspace(app, pages, ready, check);
  return app;
}
