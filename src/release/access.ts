import { allowedAddress, signIn } from './hodeconnect/intent.ts';
import { acceptOwner, accepting, intakePlans, pendingOwner } from './admissions/entry.ts';
import { issue, localAllowed, locked } from './accounts/sessions.ts';
import { recoveryProof, finishRecovery, canRecover } from './accounts/recovery.ts';
import { AppError } from '../lib/errors.ts';
import { randomInt } from 'node:crypto';
import { getCookie, setCookie } from 'hono/cookie';
import type { Context, Hono } from 'hono';
import qrcode from 'qrcode-generator';
import { randomToken, sha256Hex, generateTotpSecret, totpStep, safeEqualText } from '../lib/crypto.ts';
import { trialDays,PLANS, type Plan } from '../domain/plans.ts';
import { escapeHtml } from '../web/html.ts';
import {
  account,
  body,
  button,
  check,
  cookie,
  email,
  field,
  form,
  hidden,
  input,
  ip,
  link,
  lang,
  minute,
  mailbox,
  device,
  page,
  plan,
  t,
  url,
  type Store,
} from './core.ts';

type Portal = 'admin' | 'management';
interface Challenge {
  digits: 6 | 8;
  connected: number;
  portal: Portal;
  email: string;
  plan: Plan | null;
  register: number;
  ticket: string;
  proof: string;
  expires: number;
  attempts: number;
  enrollment: string | null;
}
const binding = '__Host-uf-verification';
const startCookie = '__Host-uf-access';
function prepareAccess(c: Context) {
  if (c.get('connectedMail')) setCookie(c, startCookie, randomToken(), { ...locked, maxAge: 600 });
}
declare module 'hono' {
  interface ContextVariableMap {
    connectedMail?: boolean;
    qualifyingAccounts?: boolean;
    issuerAccess?: boolean;
    enterpriseAccess?: boolean;
  }
}

export function chooser(c: Context, store?: Store) {
  const tr = t(c);
  const current = c.req.query('compare');
  const enabled = intakePlans(store);
  if (!enabled.length) return '<p>' + tr('Applications are paused.', 'Başvurular duraklatıldı.') + '</p>' +
    link(c, '/signin', tr('Sign in', 'Giriş yapın'));
  const expanded = enabled.find((key) => key === current) ?? enabled.find((key) => key === 'team') ?? enabled[0];
  const audiences = {
    launch: tr('A single product and a small team', 'Tek ürün ve küçük bir ekip'),
    team: tr('Several products in one workspace', 'Birden çok ürünü yöneten ekipler'),
    scale: tr('Operations across many services', 'Çok sayıda hizmeti olan platformlar'),
  };
  const options = enabled.map((key) => {
    const p = PLANS[key];
    const capacity = [
      [p.pages, tr('Status pages', 'Durum sayfası')],
      [p.staff, tr('Team seats', 'Ekip üyesi')],
      [p.components, tr('Services per page', 'Sayfa başına hizmet')],
      [p.checks, tr('HTTP/HTTPS targets', 'HTTP/HTTPS hedefi')],
      [p.series, tr('Traffic series', 'Trafik serisi')],
    ];
    return `<details class="offer" name="plan" ${key === expanded ? 'open' : ''}>
      <summary><span>${p.name}<small>${audiences[key]}</small></span>
      <strong>$${p.monthlyCents / 100}${key === 'scale' ? '+' : ''}<small> / ${tr('mo', 'ay')}</small></strong></summary>
      <div><dl>${capacity.map(([count, label]) => `<div><dt>${label}</dt><dd>${count}</dd></div>`).join('')}</dl>
      <div class="offer-actions">${link(c, '/signup?plan=' + key, tr('Continue with ' + p.name, p.name + ' ile devam et') + ' →', true)}
      ${link(c, '/signin?plan=' + key, tr('Already registered? Sign in', 'Hesabınız var mı? Giriş yapın'))}</div></div></details>`;
  });
  const capacity = c.get('qualifyingAccounts')
    ? tr(
        'New products share one plan. Seats and page limits are shared across the organization’s domains.',
        'Yeni ürünler aynı paketi kullanır. Kuruluşun tüm alan adları için üye ve sayfa sınırları ortaktır.'
      )
    : tr(
        'Capacity is per platform domain. All plans support automatic monitoring and updates in five languages.',
        'Paket sınırları platform alan adı başına uygulanır. Her pakette otomatik izleme ve beş dilde yayın desteği vardır.'
      );
  return `<p class="lead">${capacity}</p>
  <div class="plan-picker"><div class="offers">${options.join('')}</div>
  <aside class="plan-note"><strong>${tr(`${trialDays} days free`, `${trialDays} gün ücretsiz`)}</strong>
  <p>${c.get('qualifyingAccounts') ? tr('Your trial starts when your private workspace is ready. Apply a coupon at payment. Any balance for the first month must be confirmed by bank transfer or SWIFT before review.', 'Denemeniz özel çalışma alanınız hazır olduğunda başlar. Kuponunuzu ödeme adımında girin. İlk ay için kalan tutar varsa incelemeden önce havale veya SWIFT onayı gerekir.') : tr('Your trial starts when the first page is approved. One trial per customer and platform. No automatic charge.', 'Deneme, ilk sayfanız onaylandığında başlar. Müşteri ve platform başına bir kez kullanılabilir. Otomatik ödeme alınmaz.')}</p>
  <hr><p>${c.get('qualifyingAccounts') ? tr('Use a test email for this exercise.', 'Bu çalışma için bir test adresi kullanın.') : tr('Use your invited work email to register.', 'Kayıtta davet aldığınız iş adresini kullanın.')}</p>
  </aside></div>`;
}
function accessHelp(c: Context, portal: Portal) {
  const tr = t(c);
  const support =
    portal === 'admin'
      ? tr('For lost devices contact your administrator.', 'Cihaz kaybında yöneticinize başvurun.')
      : `<a href="https://uptimefinch.com/${tr('contact', 'iletisim')}.html?topic=general">${tr('Lost device support', 'Kayıp cihaz desteği')}</a>`;
  return `<details><summary>${tr('Trouble signing in?', 'Giriş yapamıyor musunuz?')}</summary><p>${tr('Check spam and sync your phone clock. Never share your code.', 'Spam klasörünü ve telefonunuzun saatini kontrol edin. Kodunuzu paylaşmayın.')} ${support}</p></details>`;
}
interface EmailRetry {
  testOnly?: boolean;
  status: 429 | 422;
  fields: URLSearchParams;
}
function emailField(c: Context, retry?: EmailRetry) {
  const tr = t(c);
  return input(
    'email',
    tr('Work email', 'İş e-postası'),
    retry?.fields.get('email')?.slice(0, 254) ?? '',
    'type="email" maxlength="254" required autocomplete="username"' +
      (retry?.status === 422 ? ' aria-invalid="true" aria-describedby="access-error"' : '')
  );
}
function emailProblem(c: Context, retry?: EmailRetry) {
  if (!retry) return '';
  const tr = t(c);
  let message = tr('Enter a valid work email.', 'Geçerli bir iş e-postası girin.');
  if (retry.testOnly)
    message = tr('This environment accepts designated test addresses only.', 'Bu ortam yalnızca belirlenmiş test adreslerini kabul eder.');
  else if (retry.status === 429)
    message = tr('Too many attempts. Wait before trying again.', 'Çok fazla deneme yaptınız. Tekrar denemeden önce bekleyin.');
  return `<p id="access-error" role="alert" tabindex="-1" autofocus>${message}</p>`;
}
function recoveryScreen(c: Context, portal: Portal, retry?: EmailRetry) {
  const tr = t(c);
  prepareAccess(c);
  const locale = tr('tr', 'en');
  return c.html(
    page(
      c,
      portal,
      tr('Recover access', 'Erişimi kurtar'),
      '<p>' +
        tr(
          'Verify your email. Use a recovery code or ask two custodians to confirm your identity. Staff need a replacement device and authenticator.',
          'E-postanızı doğrulayın. Kurtarma kodunuzu kullanın veya iki yetkiliden kimliğinizi doğrulamasını isteyin. Personel yeni cihaz ve doğrulayıcı kullanmalıdır.'
        ) +
        '</p>' +
        emailProblem(c, retry) +
        form(c, '/access', hidden('recover', '1') + emailField(c, retry) + button(tr('Continue', 'Devam edin'))) +
        link(c, '/signin', tr('Sign in', 'Giriş yapın')),
      undefined,
      true,
      `<a hreflang="${locale}" href="/recover?lang=${locale}">${tr('Türkçe', 'English')}</a>`
    ),
    retry?.status ?? 200
  );
}
function start(
  c: Context,
  portal: Portal,
  offer?: Plan,
  intent?: Plan,
  retry?: EmailRetry
) {
  const tr = t(c);
  const staff = portal === 'admin';
  prepareAccess(c);
  const customerHeading = offer
    ? tr('Create your account', 'Hesabınızı oluşturun')
    : tr('Welcome back', 'Tekrar hoş geldiniz');
  const heading = staff ? tr('Staff sign-in', 'Ekip girişi') : customerHeading;
  const context = offer
    ? c.get('qualifyingAccounts')
      ? tr(
          'Verify your email, then set up Google Authenticator.',
          'E-postanızı doğrulayın, ardından Google Authenticator kurulumunu yapın.'
        )
      : tr(
          'Enter the work email on your invitation. After verifying it, set up Google Authenticator.',
          'Davet aldığınız iş e-postasını girin. Adresi doğruladıktan sonra Google Authenticator kurulumu yapacaksınız.'
        )
    : staff
      ? tr(
          'Use your authorized device and work email. Have the authenticator assigned by your administrator ready.',
          'Yetkili cihazınızdan iş e-postanızı girin. Size tanımlanan doğrulayıcıyı hazır bulundurun.'
        )
      : tr(
          'Enter your email to receive a single-use code. Then confirm with your authenticator.',
          'E-postanıza gelen tek kullanımlık kodu girin. Ardından doğrulayıcınızla onaylayın.'
        );
  const choice = offer ?? intent;
  const selected = offer
    ? `<p>${tr('After verification, add services and choose manual updates, health checks or traffic monitoring.', 'Doğrulamadan sonra hizmetlerinizi ekleyip elle güncelleme, sağlık kontrolü veya trafik izleme seçebilirsiniz.')}</p><p><span class="tag">${PLANS[offer].name}${c.get('qualifyingAccounts') ? ' · ' + PLANS[offer].monthlyCents / 100 + ' USD/' + tr('month', 'ay') : ''}</span> ${link(c, '/signup?compare=' + choice, tr('Compare plans', 'Paketleri karşılaştır'))}</p>`
    : '';
  const paymentNote =
    offer && c.get('qualifyingAccounts')
      ? '<p>' +
        tr(
          'Enter a first-month coupon at payment or pay by bank transfer / SWIFT. No card required.',
          'Ödeme adımında ilk ay kuponu girebilir veya havale / SWIFT ile ödeme yapabilirsiniz. Kart gerekmez.'
        ) +
        '</p>'
      : '';
  const ticket = staff ? (retry?.fields.get('ticket') ?? c.req.query('ticket') ?? '') : '';
  const fields =
    hidden('plan', offer ?? '') +
    hidden('intent', intent ?? '') +
    hidden('ticket', ticket) +
    emailField(c, retry) +
    button(tr('Email my code', 'Kod gönder'));
  const customerLink = offer
    ? link(c, '/signin?plan=' + offer, tr('Already registered? Sign in', 'Hesabınız var mı? Giriş yapın'))
    : intent
      ? link(
          c,
          '/signup?plan=' + intent,
          tr('Have an invitation? Register with ', 'Davetiniz varsa kayıt olun · ') + PLANS[intent].name
        )
      : link(c, '/signup', tr('New here? Compare plans', 'Yeni misiniz? Paketleri karşılaştırın'));
  const content =
    `<p class="eyebrow">${tr('Step 1 of 2 · Email', 'Adım 1 / 2 · E-posta')}</p>${selected}${paymentNote}<p>${context}</p>` +
    emailProblem(c, retry) +
    form(c, '/access', fields) +
    (staff ? '' : customerLink) +
    (c.get('enterpriseAccess')
      ? link(c, '/sso/start', tr('Scale staff sign-in (SAML)', 'Scale ekip girişi (SAML)'))
      : '') +
    (c.get('issuerAccess')
      ? link(
          c,
          '/identity/start' + (choice ? '?plan=' + choice : ''),
          tr('Sign in with your organization', 'Kuruluşunuzla giriş yapın')
        )
      : '') +
    (c.get('qualifyingAccounts') ? link(c, '/recover', tr('Recover access', 'Erişimi kurtar')) : '') +
    accessHelp(c, portal);
  const target = offer ? '/signup' : '/signin';
  const query = choice ? '&amp;plan=' + choice : /^[\w-]{24}$/u.test(ticket) ? '&amp;ticket=' + ticket : '';
  const alternate = tr('tr', 'en');
  const locale = retry
    ? `<a hreflang="${alternate}" href="${target}?lang=${alternate}${query}">${tr('Türkçe', 'English')}</a>`
    : undefined;
  return c.html(page(c, portal, heading, content, undefined, true, locale), retry?.status ?? 200);
}
function verificationPath(row: Challenge) {
  if (row.ticket === 'recovery') return '/verify';
  if (row.ticket) return '/verify?id=' + row.ticket;
  return row.plan ? '/verify?plan=' + row.plan : '/verify';
}
function restartPath(row: Challenge) {
  if (row.plan) return (row.register ? '/signup?plan=' : '/signin?plan=') + row.plan;
  if (row.ticket === 'recovery') return '/recover';
  return row.ticket ? '/signin?ticket=' + row.ticket : '/signin';
}
function verifyScreen(c: Context, portal: Portal, row: Challenge, key?: string, retry = false) {
  const tr = t(c);
  let help = tr(
    'If the address is eligible, a code will arrive shortly. It expires in 10 minutes.',
    'Adres uygunsa kodunuz kısa süre içinde ulaşır. Kod 10 dakika geçerlidir.'
  );
  if (row.connected && !row.enrollment) {
    help =
      (row.digits === 6
        ? tr('If eligible, you will receive a six-digit code.', 'Adres uygunsa altı haneli bir kod alacaksınız.')
        : tr(
            'If eligible, you will receive an eight-digit code.',
            'Adres uygunsa sekiz haneli bir kod alacaksınız.'
          )) +
      tr(
        ' The latest code is valid for up to 10 minutes. You have five attempts. Wait 60 seconds before requesting another code.',
        ' Son kod en fazla 10 dakika geçerlidir. Beş deneme hakkınız var. Yeni kod istemeden önce 60 saniye bekleyin.'
      );
  } else if (c.get('qualifyingAccounts') && !row.enrollment) {
    const [user, domain] = row.email.split('@');
    const destination = escapeHtml(user!.slice(0, 1) + '…@' + domain);
    help =
      tr('If eligible, check the offline inbox for ', 'Uygunsa özel test kutusunu kontrol edin · ') +
      destination +
      '. ' +
      tr(
        'Codes expire in 10 minutes. You have five attempts. Request another code after 60 seconds.',
        'Kod 10 dakika geçerlidir. Beş hakkınız var. 60 saniye sonra yeni bir kod isteyebilirsiniz.'
      );
  }
  if (key) {
    const qr = qrcode(0, 'M');
    qr.addData(`otpauth://totp/UptimeFinch:${encodeURIComponent(row.email)}?secret=${key}&issuer=UptimeFinch`);
    qr.make();
    help = `${tr('In Google Authenticator, tap + and scan the QR code.', 'Google Authenticator’da + düğmesine dokunup QR kodu okutun.')}<div role="img" aria-label="Google Authenticator">${qr.createSvgTag(4, 16)}</div><details><summary>${tr('Manual key', 'Elle kurulum')}</summary><code>${key}</code></details>`;
  } else if (row.enrollment)
    help = tr(
      'Use the current six-digit code from your authenticator.',
      'Doğrulayıcınızdaki güncel altı haneli kodu girin.'
    );
  if (row.enrollment && portal === 'admin') {
    help = tr(
      'Enter the six-digit code from your staff account in Google Authenticator. For first setup use the private setup key or QR code provided separately by your administrator. If you did not receive it, request enrollment before continuing.',
      'Google Authenticator’daki ekip hesabınızın altı haneli kodunu girin. İlk kurulum için yöneticinizin ayrıca ilettiği kurulum anahtarını girin veya QR kodunu okutun. Kod elinize ulaşmadıysa yöneticinizden cihaz kaydı isteyin.'
    );
  }
  const digits = row.enrollment ? 6 : row.digits;
  const title = row.enrollment
    ? tr('Two-step verification', 'İki adımlı doğrulama')
    : tr('Check your email', 'E-postanızı kontrol edin');
  const alert = retry
    ? `<p id="invalid" role="alert">${tr('Code not accepted. Try a fresh code.', 'Kod kabul edilmedi. Yeni kodla tekrar deneyin.')}</p>`
    : '';
  const attrs = `${retry ? 'autofocus aria-invalid="true" aria-describedby="invalid"' : ''} autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{${digits}}" maxlength="${digits}" required`;
  const recoveryCode =
    !row.enrollment && row.ticket === 'recovery' && portal === 'management'
      ? input(
          'recovery',
          tr(
            'Recovery code (leave blank for assisted recovery)',
            'Kurtarma kodu (destekli kurtarma için boş bırakın)'
          ),
          '',
          'autocomplete="off" maxlength="64"'
        )
      : '';
  const fields =
    recoveryCode +
    input('code', tr('Verification code', 'Doğrulama kodu'), '', attrs) +
    button(tr('Verify', 'Doğrula'));
  const content =
    `<p class="eyebrow">${row.enrollment ? tr('Step 2 of 2 · Authenticator', 'Adım 2 / 2 · Authenticator') : tr('Step 1 of 2 · Email', 'Adım 1 / 2 · E-posta')}</p>${alert}<div>${help}</div>` +
    form(c, verificationPath(row), fields) +
    ((c.get('qualifyingAccounts') || c.get('connectedMail')) && !row.enrollment
      ? form(c, '/access', button(tr('Request another code', 'Yeni kod iste'), 'resend', true))
      : '') +
    link(c, restartPath(row), tr('Start again', 'Tekrar başla')) +
    accessHelp(c, portal);
  return c.html(page(c, portal, title, content, undefined, true), retry ? 401 : 200);
}
function verifyEmail(
  c: Context,
  store: Store,
  row: Challenge,
  digest: string,
  code: string,
  existing: string | undefined,
  recovery: string
) {
  const staff = row.portal === 'admin';
  const person = store.person(row.email);
  if (
    !staff &&
    !existing &&
    !store.config.operations &&
    !store.config.customers?.some((x) => x.email === row.email)
  )
    return verifyScreen(c, row.portal, row, undefined, true);
  if (!safeEqualText(row.proof, store.hash(digest, code)) || (staff && (!person || !device(c, person)))) {
    check(row.attempts < 7, 401);
    return verifyScreen(c, row.portal, row, undefined, true);
  }
  const reset = store.config.operations && row.ticket === 'recovery';
  const secret = !staff && (!existing || reset) ? generateTotpSecret() : undefined;
  const nonce = store.config.operations ? randomToken() : undefined;
  const next = nonce ? sha256Hex(nonce) : digest;
  row.enrollment = secret ? store.seal('join/' + next, secret) : 'bound';
  store.db.transaction(() => {
    if (reset) {
      check(existing, 401);
      recoveryProof(store, existing, recovery);
    } else if (existing) check(localAllowed(store, existing), 401);
    check(
      store.db.run(
        "UPDATE challenges SET digest=?,enrollment=?,proof='',attempts=0 WHERE digest=? AND enrollment IS NULL",
        [next, row.enrollment, digest]
      ).changes,
      401
    );
  });
  if (nonce) setCookie(c, binding, nonce, { ...locked, maxAge: Math.ceil((row.expires - store.now) / 1000) });
  return verifyScreen(c, row.portal, row, secret);
}
function challengeKind(row: Challenge) {
  if (row.ticket === 'recovery') return 'recover-access';
  return row.register ? 'verify-account' : 'sign-in-code';
}

function deliverChallenge(c: Context, store: Store, row: Challenge, digest: string, code: string) {
  const { db } = store;
  const { portal, email: to, connected } = row;
  const staff = portal === 'admin';
  try {
    db.transaction(() => {
      if (store.config.operations || connected) store.limit('access-resend-' + portal, to, 1, minute);
      store.limit('access-recipient-' + portal, to, 5);
      store.limit('access-mail-' + portal, 'mail', staff ? 20 : 100, minute);
    });
  } catch (e) {
    if (!(e instanceof AppError) || e.status !== 429) throw e;
    db.run("UPDATE challenges SET proof='' WHERE digest=?", [digest]);
    return;
  }
  if (store.config.operations || connected || store.config.hodeConnect?.accounts)
    db.run('DELETE FROM challenges WHERE portal=? AND email=? AND digest<>?', [portal, to, digest]);
  if (connected) {
    const sent = signIn(store, {
      digest, portal, to, code, lang: lang(c), expires: row.expires, codeKind: challengeKind(row),
    });
    if (!sent) db.run("UPDATE challenges SET proof='' WHERE digest=?", [digest]);
    return;
  }
  store.enqueue(
    'access',
    to,
    digest,
    'UptimeFinch · ' + (staff ? 'Admin' : 'Management'),
    code +
      '\n\n' +
      t(c)(
        'Single-use verification code. Expires in 10 minutes. Never share it.',
        'Tek kullanımlık doğrulama kodu 10 dakika geçerlidir. Kimseyle paylaşmayın.'
      ),
    row.expires
  );
}

export function access(app: Hono, store: Store, portal: Portal) {
  const { db } = store;
  const staff = portal === 'admin';
  app.use('*', async (c, next) => {
    c.set('connectedMail', !!store.config.hodeConnect?.accounts);
    c.set('qualifyingAccounts', store.config.operations === true);
    c.set('enterpriseAccess', portal === 'management' && store.config.operations === true && !!store.config.enterprise);
    c.set('issuerAccess', store.config.operations === true && !!store.config.accounts?.[portal]);
    await next();
  });
  if (store.config.operations) app.get('/recover', (c) => recoveryScreen(c, portal));
  app.get('/signin', (c) => {
    const key = c.req.query('plan');
    check((c.req.queries('plan')?.length ?? 0) <= 1, 400);
    const selected = !staff && key ? plan(key) : undefined;
    return start(c, portal, undefined, selected && accepting(store, selected) ? selected : undefined);
  });
  const unavailablePlan = (c: Context) => {
    const alternate = lang(c) === 'tr' ? 'en' : 'tr';
    return c.html(page(c, portal,
      t(c)('This plan is paused for new applications', 'Bu paket yeni başvurulara kapalı'),
      chooser(c, store), undefined, true,
      `<a lang="${alternate}" hreflang="${alternate}" href="/signup?lang=${alternate}">${t(c)('Türkçe','English')}</a>`
    ), 409);
  };
  if (!staff)
    app.get('/signup', (c) => {
      const values = c.req.queries('plan');
      if (values?.length !== 1 || !Object.hasOwn(PLANS, values[0]!))
        return c.html(page(c, portal, t(c)('Choose a plan', 'Paketinizi seçin'), chooser(c, store)));
      const selected = plan(values[0]!);
      if (!accepting(store, selected)) return unavailablePlan(c);
      return start(c, portal, selected);
    });
  app.post('/access', async (c) => {
    let f = await body(c, 1024);
    if ((store.config.operations || store.config.hodeConnect?.accounts) && field(f, 'action') === 'resend') {
      const previous = db.get<Challenge>(
        'SELECT * FROM challenges WHERE digest=? AND portal=? AND enrollment IS NULL AND expires>?',
        [sha256Hex(getCookie(c, binding) ?? ''), portal, store.now]
      );
      check(previous, 401);
      if (previous.expires > store.now + 9 * minute) return verifyScreen(c, portal, previous);
      f = new URLSearchParams({
        email: previous.email,
        ticket: previous.ticket,
        recover: previous.ticket === 'recovery' ? '1' : '',
        [previous.register ? 'plan' : 'intent']: previous.plan ?? '',
      });
    }
    const offer = field(f, 'plan');
    const requested = field(f, 'intent');
    const recover = field(f, 'recover') === '1';
    if (recover) check(store.config.operations && !offer && !requested, 403);
    if (requested) check(!staff && !offer);
    const intent = requested && accepting(store, plan(requested)) ? requested : '';
    if (offer) {
      check(!staff);
      if (!accepting(store, plan(offer))) return unavailablePlan(c);
    }
    let to: string;
    try {
      store.limit('access-ip', ip(c), 15);
      to = email(field(f, 'email'));
    } catch (error) {
      if (!(error instanceof AppError) || (error.status !== 422 && error.status !== 429)) throw error;
      if (recover) return recoveryScreen(c, portal, { status: error.status, fields: f });
      return start(c, portal, offer ? plan(offer) : undefined, intent ? plan(intent) : undefined, {
        status: error.status,
        fields: f,
      });
    }
    const accountRoute = store.config.hodeConnect?.accounts;
    if (accountRoute?.mode === 'drain') {
      c.header('Retry-After', '60');
      return c.text(
        t(c)('Sign-in is paused. Try again later.', 'Giriş duraklatıldı. Lütfen daha sonra tekrar deneyin.'),
        503
      );
    }
    if (accountRoute && !allowedAddress(store, accountRoute.scope, to, 'accounts')) {
      const retry: EmailRetry = { status: 422, fields: f, testOnly: true };
      if (recover) return recoveryScreen(c, portal, retry);
      return start(c, portal, offer ? plan(offer) : undefined, intent ? plan(intent) : undefined, retry);
    }
    const connected = accountRoute?.mode === 'send';
    const login = connected && !offer && !recover;
    const staffTicket = staff && !recover ? field(f, 'ticket') : '';
    const validTicket = /^[\w-]{24}$/u.test(staffTicket) ? staffTicket : '';
    const ticket = recover ? 'recovery' : validTicket;
    const bound = getCookie(c, binding);
    const seed = getCookie(c, startCookie);
    // Both responses to a double submit must bind the same proof. Never share it across browsers.
    const attempt =
      connected && seed && /^[\w-]{43}$/u.test(seed)
        ? store.hash('access-attempt', JSON.stringify([seed, bound, portal, to, offer, intent, ticket]))
        : undefined;
    if (connected) {
      const previous = db.get<Challenge>(
        'SELECT * FROM challenges WHERE digest=? AND portal=? AND email=? AND enrollment IS NULL AND expires>?',
        [sha256Hex(bound ?? ''), portal, to, store.now + 9 * minute]
      );
      if (previous) {
        if (
          previous.plan === (offer || intent || null) &&
          previous.ticket === ticket &&
          previous.register === Number(!!offer)
        )
          return verifyScreen(c, portal, previous);
        c.header('Retry-After', String(Math.ceil((previous.expires - store.now - 9 * minute) / 1000)));
        if (recover) return recoveryScreen(c, portal, { status: 429, fields: f });
        return start(c, portal, offer ? plan(offer) : undefined, intent ? plan(intent) : undefined, {
          status: 429,
          fields: f,
        });
      }
      if (attempt) {
        const duplicate = db.get<Challenge>('SELECT * FROM challenges WHERE digest=? AND portal=?', [
          sha256Hex(attempt),
          portal,
        ]);
        if (duplicate) {
          check(!duplicate.enrollment && duplicate.expires > store.now, 401);
          setCookie(c, binding, attempt, { ...locked, maxAge: Math.ceil((duplicate.expires - store.now) / 1000) });
          return verifyScreen(c, portal, duplicate);
        }
      }
    }
    const nonce = attempt ?? randomToken(),
      digest = sha256Hex(nonce),
      code = login ? String(randomInt(1000000)).padStart(6, '0') : String(randomInt(10000000, 100000000));
    const row: Challenge = {
      digits: login ? 6 : 8,
      connected: Number(connected),
      portal,
      email: to,
      plan: offer || intent ? plan(offer || intent) : null,
      register: Number(!!offer),
      ticket,
      proof: store.hash(digest, code),
      attempts: 0,
      expires: store.now + 10 * minute,
      enrollment: null,
    };
    const person = store.person(to);
    const known = db.get<{ id: string }>('SELECT id FROM principals WHERE portal=? AND email=?', [portal, to]);
    const customer = offer
      ? store.config.operations || store.config.customers?.some((row) => row.email === to)
      : !!known;
    const eligible = recover ? known && canRecover(store, known.id) : !known || localAllowed(store, known.id);
    const allowed =
      eligible &&
      (staff
        ? !!person && device(c, person)
        : customer && !store.config.staff.some((s) => mailbox(s.email) === mailbox(to)));
    db.transaction(() => {
      if (!store.config.operations && !connected)
        db.run('DELETE FROM challenges WHERE digest=?', [sha256Hex(getCookie(c, binding) ?? '')]);
      db.run(
        'INSERT INTO challenges(digest,portal,email,plan,register,ticket,proof,expires,digits,connected) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [
          digest,
          portal,
          to,
          row.plan,
          row.register,
          row.ticket,
          allowed ? row.proof : '',
          row.expires,
          row.digits,
          row.connected,
        ]
      );
      if (allowed) deliverChallenge(c, store, row, digest, code);
    });
    setCookie(c, binding, nonce, { ...locked, maxAge: 600 });
    if (attempt) setCookie(c, startCookie, '', { ...locked, maxAge: 0 });
    return verifyScreen(c, portal, row);
  });
  app.get('/verify', (c) => {
    const digest = sha256Hex(getCookie(c, binding) ?? '');
    const row = db.get<Challenge>(
      'SELECT * FROM challenges WHERE digest=? AND portal=? AND attempts<7 AND expires>?',
      [digest, portal, store.now]
    );
    check(row && (!(store.config.operations || (row.connected && !row.enrollment)) || row.attempts < 5), 401);
    return verifyScreen(
      c,
      portal,
      row,
      row.enrollment && row.enrollment !== 'bound' ? store.open('join/' + digest, row.enrollment) : undefined
    );
  });
  app.post('/verify', async (c) => {
    store.limit('proof-ip', ip(c), 50);
    const f = await body(c, 1024);
    const code = field(f, 'code');
    const digest = sha256Hex(getCookie(c, binding) ?? '');
    const row = db.get<Challenge>(
      'UPDATE challenges SET attempts=attempts+1 WHERE digest=? AND portal=? AND attempts<7 AND expires>? RETURNING *',
      [digest, portal, store.now]
    );
    check(row, 401);
    const existing = db.get<{ id: string; factor: string; counter: number }>(
      'SELECT * FROM principals WHERE portal=? AND email=?',
      [portal, row.email]
    );
    if (store.config.operations || (row.connected && !row.enrollment)) {
      check(row.attempts <= 5, 401);
      store.limit('account-proof-' + portal, row.email, 20);
    }
    if (row.plan && !accepting(store, row.plan)) {
      if (!existing && row.register) return unavailablePlan(c);
      // A hold can arrive between the email challenge and the second factor.
      row.plan = null;
    }
    if (!row.enrollment) return verifyEmail(c, store, row, digest, code, existing?.id, field(f, 'recovery'));
    const reset = row.ticket === 'recovery';
    if (reset) check(store.config.operations && existing && canRecover(store, existing.id, true), 401);
    else if (existing) check(localAllowed(store, existing.id), 401);
    const person = staff ? store.person(row.email) : undefined;
    check(!staff || (person && device(c, person)), 403);
    if (row.enrollment !== 'bound')
      check(
        !staff &&
          (reset ||
            (!existing &&
              row.register &&
              row.plan &&
              (store.config.operations || store.config.customers?.some((x) => x.email === row.email)))),
        409
      );
    const factor =
      person?.factor ??
      (row.enrollment === 'bound'
        ? store.open('factor/' + existing!.id, existing!.factor)
        : store.open('join/' + digest, row.enrollment));
    const step = totpStep(factor, code, store.now);
    if (step === null || (!reset && step <= (existing?.counter ?? -1))) {
      check(row.attempts < 7, 401);
      return verifyScreen(c, portal, row, row.enrollment === 'bound' ? undefined : factor, true);
    }
    let application = false;
    const id = existing?.id ?? randomToken(18),
      token = randomToken();
    db.transaction(() => {
      const stored = person ? store.credential(person) : store.seal('factor/' + id, factor);
      db.run(
        'INSERT INTO principals VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET counter=excluded.counter,factor=excluded.factor',
        [id, portal, row.email, stored, step]
      );
      db.run('DELETE FROM challenges WHERE portal=? AND email=?', [portal, row.email]);
      if (store.config.operations) {
        if (!existing && !staff) db.run('UPDATE account_state SET isolated=1 WHERE principal=?', [id]);
        if (reset) finishRecovery(store, id);
        application = !staff && (!!row.plan || pendingOwner(store, row.email));
        if (application) acceptOwner(store, id, row.email, row.plan, lang(c));
        issue(c, store, id, row.plan);
        store.event(id, 'login', id, 'account');
        return;
      }
      db.run('DELETE FROM sessions WHERE principal=?', [id]);
      db.run('INSERT INTO sessions VALUES(?,?,?,?,?,?)', [
        sha256Hex(token),
        id,
        randomToken(),
        store.now,
        store.now + 30 * minute,
        existing ? null : row.plan,
      ]);
      store.event(id, 'login', id, 'account');
    });
    setCookie(c, binding, '', { ...locked, maxAge: 0 });
    if (!store.config.operations) setCookie(c, cookie, token, { ...locked, maxAge: 1800 });
    return c.redirect(
      url(c, application ? '/applications' : staff && row.ticket && !reset ? '/inbox?id=' + row.ticket : '/'),
      303
    );
  });
  app.post('/logout', async (c) => {
    const f = await body(c, 512);
    const actor = account(c, store, portal, f);
    if (store.config.operations)
      db.transaction(() => {
        db.run('DELETE FROM sessions WHERE principal=?', [actor.id]);
        db.run('DELETE FROM challenges WHERE portal=? AND email=?', [portal, actor.email]);
        store.event(actor.id, 'sign_out', actor.id, 'account');
      });
    else db.run('DELETE FROM sessions WHERE principal=?', [actor.id]);
    setCookie(c, cookie, '', { ...locked, maxAge: 0 });
    return c.redirect(url(c, '/signin'), 303);
  });
}
