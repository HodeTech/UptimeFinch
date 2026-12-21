import { AppError } from '../lib/errors.ts';
import { randomInt } from 'node:crypto';
import { getCookie, setCookie } from 'hono/cookie';
import type { Context, Hono } from 'hono';
import qrcode from 'qrcode-generator';
import { randomToken, sha256Hex, generateTotpSecret, totpStep, safeEqualText } from '../lib/crypto.ts';
import { PLANS, type Plan } from '../domain/plans.ts';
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
const locked = { secure: true, httpOnly: true, sameSite: 'Strict', path: '/' } as const;

export function chooser(c: Context) {
  const tr = t(c);
  const current = c.req.query('compare');
  const expanded = current && Object.hasOwn(PLANS, current) ? current : 'team';
  const audiences = {
    launch: tr('A single product and a small team', 'Tek ürün ve küçük bir ekip'),
    team: tr('Several products in one workspace', 'Birden çok ürünü yöneten ekipler'),
    scale: tr('Operations across many services', 'Çok sayıda hizmeti olan platformlar'),
  };
  const options = (Object.keys(PLANS) as Plan[]).map((key) => {
    const p = PLANS[key];
    const capacity = [
      [p.pages, tr('Status pages', 'Durum sayfası')],
      [p.staff, tr('Team seats', 'Ekip üyesi')],
      [p.components, tr('Services per page', 'Sayfa başına hizmet')],
    ];
    return `<details class="offer" name="plan" ${key === expanded ? 'open' : ''}>
      <summary><span>${p.name}<small>${audiences[key]}</small></span>
      <strong>$${p.monthlyCents / 100}${key === 'scale' ? '+' : ''}<small> / ${tr('mo', 'ay')}</small></strong></summary>
      <div><dl>${capacity.map(([count, label]) => `<div><dt>${label}</dt><dd>${count}</dd></div>`).join('')}</dl>
      <div class="offer-actions">${link(c, '/signup?plan=' + key, tr('Continue with ' + p.name, p.name + ' ile devam et') + ' →', true)}
      ${link(c, '/signin?plan=' + key, tr('Already registered? Sign in', 'Hesabınız var mı? Giriş yapın'))}</div></div></details>`;
  });
  return `<p class="lead">${tr('Capacity is per platform domain. All plans include manual updates and five languages.', 'Paket sınırları platform alan adı başına uygulanır. Her pakette beş dilde duyuru yayımlayabilirsiniz.')}</p>
  <div class="plan-picker"><div class="offers">${options.join('')}</div>
  <aside class="plan-note"><strong>${tr('15 days free', '15 gün ücretsiz')}</strong>
  <p>${tr('Your trial starts when the first page is approved. One trial per customer and platform. No automatic charge.', 'Deneme, ilk sayfanız onaylandığında başlar. Müşteri ve platform başına bir kez kullanılabilir. Otomatik ödeme alınmaz.')}</p>
  <hr><p>${tr('Use your invited work email to register.', 'Kayıtta davet aldığınız iş adresini kullanın.')}</p>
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
function start(
  c: Context,
  portal: Portal,
  offer?: Plan,
  intent?: Plan,
  retry?: { status: 429 | 422; fields: URLSearchParams }
) {
  const tr = t(c);
  const staff = portal === 'admin';
  const customerHeading = offer
    ? tr('Create your account', 'Hesabınızı oluşturun')
    : tr('Welcome back', 'Tekrar hoş geldiniz');
  const heading = staff ? tr('Staff sign-in', 'Ekip girişi') : customerHeading;
  const context = offer
    ? tr(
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
    ? `<p><span class="tag">${PLANS[offer].name}</span> ${link(c, '/signup?compare=' + choice, tr('Compare plans', 'Paketleri karşılaştır'))}</p>`
    : '';
  const ticket = staff ? (retry?.fields.get('ticket') ?? c.req.query('ticket') ?? '') : '';
  const fields =
    hidden('plan', offer ?? '') +
    hidden('intent', intent ?? '') +
    hidden('ticket', ticket) +
    input(
      'email',
      tr('Work email', 'İş e-postası'),
      retry?.fields.get('email')?.slice(0, 254) ?? '',
      'type="email" maxlength="254" required autocomplete="username"' +
        (retry?.status === 422 ? ' aria-invalid="true" aria-describedby="access-error"' : '')
    ) +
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
    `<p class="eyebrow">${tr('Step 1 of 2 · Email', 'Adım 1 / 2 · E-posta')}</p>${selected}<p>${context}</p>` +
    (retry
      ? `<p id="access-error" role="alert" tabindex="-1" autofocus>${retry.status === 422 ? tr('Enter a valid work email.', 'Geçerli bir iş e-postası girin.') : tr('Too many attempts. Wait before trying again.', 'Çok fazla deneme yaptınız. Tekrar denemeden önce bekleyin.')}</p>`
      : '') +
    form(c, '/access', fields) +
    (staff ? '' : customerLink) +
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
  if (row.ticket) return '/verify?id=' + row.ticket;
  return row.plan ? '/verify?plan=' + row.plan : '/verify';
}
function restartPath(row: Challenge) {
  if (row.plan) return (row.register ? '/signup?plan=' : '/signin?plan=') + row.plan;
  return row.ticket ? '/signin?ticket=' + row.ticket : '/signin';
}
function verifyScreen(c: Context, portal: Portal, row: Challenge, key?: string, retry = false) {
  const tr = t(c);
  let help = tr(
    'If the address is eligible, a code will arrive shortly. It expires in 10 minutes.',
    'Adres uygunsa kodunuz kısa süre içinde ulaşır. Kod 10 dakika geçerlidir.'
  );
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
  const digits = row.enrollment ? 6 : 8;
  const title = row.enrollment
    ? tr('Two-step verification', 'İki adımlı doğrulama')
    : tr('Check your email', 'E-postanızı kontrol edin');
  const alert = retry
    ? `<p id="invalid" role="alert">${tr('Code not accepted. Try a fresh code.', 'Kod kabul edilmedi. Yeni kodla tekrar deneyin.')}</p>`
    : '';
  const attrs = `${retry ? 'autofocus aria-invalid="true" aria-describedby="invalid"' : ''} autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{${digits}}" maxlength="${digits}" required`;
  const fields = input('code', tr('Verification code', 'Doğrulama kodu'), '', attrs) + button(tr('Verify', 'Doğrula'));
  const content =
    `<p class="eyebrow">${row.enrollment ? tr('Step 2 of 2 · Authenticator', 'Adım 2 / 2 · Authenticator') : tr('Step 1 of 2 · Email', 'Adım 1 / 2 · E-posta')}</p>${alert}<div>${help}</div>` +
    form(c, verificationPath(row), fields) +
    link(c, restartPath(row), tr('Start again', 'Tekrar başla')) +
    accessHelp(c, portal);
  return c.html(page(c, portal, title, content, undefined, true), retry ? 401 : 200);
}
function verifyEmail(c: Context, store: Store, row: Challenge, digest: string, code: string, existing: boolean) {
  const staff = row.portal === 'admin';
  const person = store.person(row.email);
  if (!staff && !existing && !store.config.customers?.some((x) => x.email === row.email))
    return verifyScreen(c, row.portal, row, undefined, true);
  if (!safeEqualText(row.proof, store.hash(digest, code)) || (staff && (!person || !device(c, person)))) {
    check(row.attempts < 7, 401);
    return verifyScreen(c, row.portal, row, undefined, true);
  }
  const secret = !staff && !existing ? generateTotpSecret() : undefined;
  row.enrollment = secret ? store.seal('join/' + digest, secret) : 'bound';
  store.db.run("UPDATE challenges SET enrollment=?,proof='',attempts=0 WHERE digest=?", [row.enrollment, digest]);
  return verifyScreen(c, row.portal, row, secret);
}
export function access(app: Hono, store: Store, portal: Portal) {
  const { db } = store;
  const staff = portal === 'admin';
  app.get('/signin', (c) => {
    const key = c.req.query('plan');
    check((c.req.queries('plan')?.length ?? 0) <= 1, 400);
    return start(c, portal, undefined, !staff && key ? plan(key) : undefined);
  });
  if (!staff)
    app.get('/signup', (c) => {
      const values = c.req.queries('plan');
      if (values?.length !== 1 || !Object.hasOwn(PLANS, values[0]!))
        return c.html(page(c, portal, t(c)('Choose a plan', 'Paketinizi seçin'), chooser(c)));
      return start(c, portal, plan(values[0]!));
    });
  app.post('/access', async (c) => {
    const f = await body(c, 1024),
      offer = field(f, 'plan');
    const intent = field(f, 'intent');
    if (intent) check(!staff && !offer && plan(intent));
    if (offer) check(!staff && plan(offer));
    let to: string;
    try {
      store.limit('access-ip', ip(c), 15);
      to = email(field(f, 'email'));
    } catch (error) {
      if (!(error instanceof AppError) || (error.status !== 422 && error.status !== 429)) throw error;
      return start(c, portal, offer ? plan(offer) : undefined, intent ? plan(intent) : undefined, {
        status: error.status,
        fields: f,
      });
    }
    const nonce = randomToken(),
      digest = sha256Hex(nonce),
      code = String(randomInt(10000000, 100000000));
    const row: Challenge = {
      portal,
      email: to,
      plan: offer || intent ? plan(offer || intent) : null,
      register: Number(!!offer),
      ticket: staff && /^[\w-]{24}$/u.test(field(f, 'ticket')) ? field(f, 'ticket') : '',
      proof: store.hash(digest, code),
      attempts: 0,
      expires: store.now + 10 * minute,
      enrollment: null,
    };
    const person = store.person(to);
    const customer = offer
      ? store.config.customers?.some((row) => row.email === to)
      : !!db.get('SELECT 1 FROM principals WHERE portal=? AND email=?', [portal, to]);
    const allowed = staff
      ? !!person && device(c, person)
      : customer && !store.config.staff.some((s) => mailbox(s.email) === mailbox(to));
    db.transaction(() => {
      db.run('DELETE FROM challenges WHERE digest=?', [sha256Hex(getCookie(c, binding) ?? '')]);
      db.run(
        'INSERT INTO challenges(digest,portal,email,plan,register,ticket,proof,expires) VALUES (?,?,?,?,?,?,?,?)',
        [digest, portal, to, row.plan, row.register, row.ticket, allowed ? row.proof : '', row.expires]
      );
      if (allowed) {
        try {
          db.transaction(() => {
            store.limit('access-recipient-' + portal, to, 5);
            store.limit('access-mail-' + portal, 'mail', staff ? 20 : 100, minute);
          });
        } catch (e) {
          if (!(e instanceof AppError) || e.status !== 429) throw e;
          db.run("UPDATE challenges SET proof='' WHERE digest=?", [digest]);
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
    });
    setCookie(c, binding, nonce, { ...locked, maxAge: 600 });
    return verifyScreen(c, portal, row);
  });
  app.get('/verify', (c) => {
    const digest = sha256Hex(getCookie(c, binding) ?? '');
    const row = db.get<Challenge>('SELECT * FROM challenges WHERE digest=? AND portal=? AND attempts<7 AND expires>?', [
      digest,
      portal,
      store.now,
    ]);
    check(row, 401);
    return verifyScreen(
      c,
      portal,
      row,
      row.enrollment && row.enrollment !== 'bound' ? store.open('join/' + digest, row.enrollment) : undefined
    );
  });
  app.post('/verify', async (c) => {
    store.limit('proof-ip', ip(c), 50);
    const code = field(await body(c, 1024), 'code');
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
    if (!row.enrollment) return verifyEmail(c, store, row, digest, code, !!existing);
    const person = staff ? store.person(row.email) : undefined;
    check(!staff || (person && device(c, person)), 403);
    if (row.enrollment !== 'bound')
      check(
        !existing && !staff && row.register && row.plan && store.config.customers?.some((x) => x.email === row.email),
        409
      );
    const factor =
      person?.factor ??
      (row.enrollment === 'bound'
        ? store.open('factor/' + existing!.id, existing!.factor)
        : store.open('join/' + digest, row.enrollment));
    const step = totpStep(factor, code, store.now);
    if (step === null || step <= (existing?.counter ?? -1)) {
      check(row.attempts < 7, 401);
      return verifyScreen(c, portal, row, row.enrollment === 'bound' ? undefined : factor, true);
    }
    const id = existing?.id ?? randomToken(18),
      token = randomToken();
    db.transaction(() => {
      const stored = person ? store.credential(person) : store.seal('factor/' + id, factor);
      db.run(
        'INSERT INTO principals VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET counter=excluded.counter,factor=excluded.factor',
        [id, portal, row.email, stored, step]
      );
      db.run('DELETE FROM challenges WHERE portal=? AND email=?', [portal, row.email]);
      db.run('DELETE FROM sessions WHERE principal=?', [id]);
      db.run('INSERT INTO sessions VALUES(?,?,?,?,?,?)', [
        sha256Hex(token),
        id,
        randomToken(),
        store.now,
        store.now + 30 * minute,
        existing ? null : row.plan,
      ]);
      store.event(id, 'login', id);
    });
    setCookie(c, binding, '', { ...locked, maxAge: 0 });
    setCookie(c, cookie, token, { ...locked, maxAge: 1800 });
    return c.redirect(url(c, staff && row.ticket ? '/inbox?id=' + row.ticket : '/'), 303);
  });
  app.post('/logout', async (c) => {
    const f = await body(c, 512);
    const actor = account(c, store, portal, f);
    db.run('DELETE FROM sessions WHERE principal=?', [actor.id]);
    setCookie(c, cookie, '', { ...locked, maxAge: 0 });
    return c.redirect(url(c, '/signin'), 303);
  });
}
