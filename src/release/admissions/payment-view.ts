import { transferWindow } from './reservations.ts';
import type { Context } from 'hono';
import { PLANS, trialDays } from '../../domain/plans.ts';
import { randomToken } from '../../lib/crypto.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { button, form, hidden, input, link, page, t, type Actor, type Store } from '../core.ts';
import { currentSession } from '../accounts/sessions.ts';
import { views } from '../management-ui.ts';
import { date } from '../setup.ts';
import { progress } from './editor.ts';
import type { Application } from './entry.ts';
import { checkout, transferOrder, transferScope, type Order } from './payment.ts';

const path = '/applications';
const usd = (c: Context, cents: number) =>
  (cents / 100).toLocaleString(t(c)('en-US', 'tr-TR'), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
  ' USD';
const fields = (a: Application) =>
  hidden('id', a.id) + hidden('version', a.version) + hidden('operation', randomToken(18));
const alert = (message: string) => (message ? `<p role="alert" tabindex="-1" autofocus>${message}</p>` : '');
function totals(c: Context, o: Pick<Order, 'base' | 'percent' | 'total' | 'plan'>, label: string) {
  const tr = t(c);
  return `<dl class="checkout-lines">
    <div><dt>${PLANS[o.plan].name} · ${tr('First month', 'İlk ay')}</dt><dd>${usd(c, o.base)}</dd></div>
    ${o.percent ? `<div><dt>${tr('Coupon discount', 'Kupon indirimi')} · ${tr(o.percent + '%', '%' + o.percent)}</dt><dd>−${usd(c, o.base - o.total)}</dd></div>` : ''}
    <div><dt>${label}</dt><dd>${usd(c, o.total)}</dd></div></dl>`;
}
function method(c: Context, total: number) {
  const tr = t(c);
  return total ? tr('Bank transfer / SWIFT', 'Havale / SWIFT') : tr('No transfer required', 'Havale gerekmiyor');
}
function couponEntry(c: Context, { existing, held, expired }: ReturnType<typeof checkout>) {
  const tr = t(c);
  const update = (label: string, action: 'removeCoupon' | 'coupon') =>
    `<button class="secondary" formnovalidate name="action" value="${action}">${label}</button>`;
  let coupon = '';
  if (held)
    coupon = `<div class="work-row"><span role="status">${
      expired
        ? tr(
            'Coupon expired or revoked. Remove it to continue.',
            'Kuponun süresi doldu veya iptal edildi. Devam etmek için kaldırın.'
          )
        : tr('Coupon applied until ', 'Kupon uygulandı. Son onay zamanı ') + date(held.expires)
    }</span>
    ${update(tr('Remove coupon', 'Kuponu kaldır'), 'removeCoupon')}</div>`;
  else if (!existing)
    coupon = `<div class="coupon-entry">
    ${input('code', tr('Coupon code (optional)', 'Kupon kodu (isteğe bağlı)'), '', 'type="password" autocomplete="off" maxlength="64" spellcheck="false"')}
    ${update(tr('Apply coupon', 'Kuponu uygula'), 'coupon')}</div>
    <small>${tr(
      'Apply a first-month percentage code before submitting. A 100% discount skips transfer approval.',
      'İlk ay için yüzde indirim kodunuzu başvuruyu göndermeden önce uygulayın. %100 indirimde havale onayı gerekmez.'
    )}</small>`;
  return coupon;
}
export function withdrawForm(c: Context, user: Actor, a: Application) {
  const tr = t(c);
  return `<details class="work-more"><summary>${tr('Withdraw application', 'Başvuruyu geri çek')}</summary>${form(
    c, path, fields(a) +
    `<label class="apply-agreement"><input type="checkbox" name="unpaid" value="yes" required><span>${tr(
      'I have not sent a transfer. Close this order and release the address and coupon.',
      'Havale yapmadım. Siparişi kapatıp adresi ve kuponu serbest bırakmak istiyorum.'
    )}</span></label>` + button(tr('Withdraw without payment', 'Ödeme yapmadan geri çek'), 'withdraw'), user
  )}</details>`;
}
function deadline(c: Context, o: Order) {
  return t(c)('Transfer approval deadline', 'Havale onayı için son tarih') + ' · ' + date(o.created + transferWindow);
}

function checkoutNextStep(c: Context, { existing, terms }: ReturnType<typeof checkout>) {
  const tr = t(c);
  if (!terms.total || existing?.confirmed) {
    if (existing)
      return tr(
        'Your original order stays in effect. No second payment is requested.',
        'İlk siparişiniz geçerli kalır. İkinci bir ödeme istenmez.'
      );
    return tr(
      'Your application goes directly to the setup team.',
      'Başvurunuz doğrudan kurulum ekibine iletilir.'
    );
  }
  if (existing)
    return tr(
      'Your original transfer reference is still valid. Setup review will wait for confirmation.',
      'İlk havale referansınız geçerli. Kurulum incelemesi havale onayını bekleyecek.'
    ) + ' ' + deadline(c, existing);
  return tr(
    'Submit to get your transfer reference. Setup review starts once the transfer is confirmed. Card payments are unavailable.',
    'Başvurudan sonra size özel bir havale referansı verilir. Havale onaylanınca kurulum incelemesi başlar. Kartla ödeme alınmaz.'
  ) + ' ' + tr(
    'Unconfirmed orders close seven days after submission. Contact support if you have already paid.',
    'Onaylanmayan siparişler yedi gün sonra kapanır. Ödeme yaptıysanız destek ekibine ulaşın.'
  );
}

export function checkoutPage(
  c: Context,
  store: Store,
  user: Actor,
  a: Application,
  details: string,
  error: string
) {
  const tr = t(c);
  const quote = checkout(store, user, a);
  const { existing, terms, expired, stamp } = quote;
  const edit = link(
    c,
    path + '?id=' + a.id + '&edit=1',
    tr('Review or edit details', 'Bilgileri kontrol et veya düzenle')
  );
  const coupon = couponEntry(c, quote);
  const repeat = !!existing;
  let action = tr('Submit free application', 'Ücretsiz başvuruyu gönder');
  if (repeat) action = tr('Resubmit application', 'Başvuruyu yeniden gönder');
  else if (terms.total) action = tr('Apply for ', 'Başvuruyu gönder · ') + usd(c, terms.total);
  const next = checkoutNextStep(c, quote);
  const note = repeat
    ? tr('Your original plan and domain are fixed.', 'İlk başvurudaki paket ve alan adı sabittir.')
    : tr(
        'Prices are before tax. You can change the plan and domain until submission.',
        'Fiyatlara vergi dahil değildir. Paketi ve alan adını başvuruyu gönderene kadar değiştirebilirsiniz.'
      );
  const html = `${progress(c, 4)}${alert(error)}
    <section class="work-panel checkout"><div class="work-row"><h2>${esc(a.domain)}</h2>${edit}</div>
    <details><summary>${tr('Application details', 'Başvuru ayrıntıları')}</summary>${details}</details>
    ${form(
      c,
      path,
      fields(a) +
        hidden('digest', a.digest) +
        hidden('checkout', stamp) +
        `${coupon}
    ${totals(c, terms, repeat ? tr('Original total', 'İlk başvuru tutarı') : tr('Amount due', 'Ödenecek tutar'))}
    <p class="work-notice"><strong>${method(c, terms.total)}</strong><br>${next}</p>
    <p>${tr(
      `Your ${trialDays}-day trial starts when your private workspace is ready. The first month follows the trial. No automatic renewal.`,
      `Özel çalışma alanınız hazır olduğunda ${trialDays} günlük deneme başlar. İlk ay denemeden sonra başlar. Otomatik yenileme yoktur.`
    )}</p>
    <small>${note}</small>
    ${
      terms.total && !store.config.transfer && !existing?.confirmed
        ? `<p class="work-notice">${tr(
            'You can submit now. Wait for bank details here before sending money.',
            'Başvurunuzu şimdi gönderebilirsiniz. Para göndermeden önce banka bilgilerinin burada görünmesini bekleyin.'
          )}</p>`
        : ''
    }
    ${
      expired
        ? ''
        : `<button type="submit" disabled hidden></button>
      <label class="apply-agreement"><input type="checkbox" name="consent" value="yes" required><span>${tr(
        'I confirm the plan, total and service period.',
        'Paketi, toplam tutarı ve hizmet süresini onaylıyorum.'
      )}</span></label>
      ${button(action, 'submit')}`
    }`,
      user
    )}${existing?.total && !existing.confirmed ? withdrawForm(c, user, a) : ''}</section>`;
  return page(c, 'management', tr('Payment and application', 'Ödeme ve başvuru'), html, user);
}

function paymentTitle(c: Context, o: Order, closed: boolean) {
  const tr = t(c);
  if (!o.total) return tr('100% discount applied', '%100 indirim uygulandı');
  if (o.confirmed) return tr('Transfer confirmed', 'Havale onaylandı');
  if (closed) return tr('Order closed', 'Sipariş kapandı');
  return tr('Awaiting transfer approval', 'Havale onayı bekleniyor');
}

export function paymentStatus(c: Context, store: Store, o: Order, declined: boolean) {
  const tr = t(c);
  const closed = declined || (!o.confirmed && store.now >= o.created + transferWindow);
  const waiting = o.total > 0 && !o.confirmed && !closed;
  const title = paymentTitle(c, o, closed);
  let details = '';
  if (waiting) {
    const bank = store.config.transfer;
    details = bank
      ? `<dl class="work-facts">
      <div><dt>${tr('Beneficiary', 'Alıcı')}</dt><dd>${esc(bank.beneficiary)}</dd></div>
      <div><dt>${tr('Bank', 'Banka')}</dt><dd>${esc(bank.bank)}</dd></div>
      <div><dt>IBAN</dt><dd><code>${esc(bank.iban)}</code></dd></div>
      <div><dt>SWIFT / BIC</dt><dd><code>${esc(bank.swift)}</code></dd></div></dl>
      <p>${tr(
        'Include the reference below. If you already sent the transfer, wait for confirmation. Do not pay twice.',
        'Aşağıdaki kodu havale açıklamasına yazın. Ödemeyi yaptıysanız onay bekleyin. Tekrar göndermeyin.'
      )}</p>`
      : `<p class="work-notice">${tr(
          'Your application is saved. Bank details are pending. Do not send money until they appear here.',
          'Başvurunuz kaydedildi. Banka bilgileri henüz tanımlanmadı. Bilgiler burada görünene kadar para göndermeyin.'
        )}</p>`;
  }
  if (waiting) details += '<p>' + deadline(c, o) + '</p>';
  if (closed && o.total)
    details = `<p>${tr(
      'Contact support with this reference to reconcile the transfer. Do not pay again.',
      'Havalenin incelenmesi için bu referansla destek ekibine ulaşın. Tekrar ödeme yapmayın.'
    )}</p>`;
  return `<section class="work-panel checkout"><h2 role="status">${title}</h2>
    ${totals(c, o, waiting ? tr('Amount due', 'Ödenecek tutar') : tr('Application total', 'Başvuru tutarı'))}
    ${details}<div class="work-row">${o.total ? tr('Transfer reference', 'Havale referansı') : tr('Order reference', 'Sipariş no')}
    <code>${esc(o.reference)}</code></div></section>`;
}

export function transfers(c: Context, store: Store, user: Actor) {
  const scope = transferScope(store, user);
  if (!scope.admin && !scope.domains.length) return '';
  const filter = c.req.query('transfers');
  const history = filter === 'confirmed' || filter === 'closed' ? filter : '';
  const list = history ? path + '?transfers=' + history : path;
  const after = c.req.query('pendingAfter') ?? '';
  const q = c.req.query('transferSearch')?.trim() ?? '';
  if (q.length > 238 || (after && !/^\d{13}\.a[0-9a-f]{32}$/u.test(after))) {
    c.status(422);
    const tr = t(c);
    return (
      alert(tr('Invalid transfer filter.', 'Havale filtresi geçersiz.')) +
      link(c, list, tr('Reset transfer list', 'Havale listesini sıfırla'))
    );
  }
  return transferList(c, store, scope, history, list, after, q);
}

type TransferHistory = 'confirmed' | 'closed' | '';

function transferView(c: Context, history: TransferHistory) {
  const tr = t(c);
  if (history === 'closed')
    return {
      predicate: "s.confirmed IS NULL AND a.state='declined'",
      empty: tr('No closed orders in this view.', 'Bu görünümde kapatılan sipariş yok.'),
      action: tr('View order', 'Siparişi görüntüle'),
      description: tr(
        'Check late transfers by reference or domain. Contact support to reconcile a payment.',
        'Geç gelen havaleyi referans veya alan adıyla arayın. Mutabakat için destek ekibine ulaşın.'
      ),
    };
  if (history === 'confirmed')
    return {
      predicate: 's.confirmed IS NOT NULL',
      empty: tr('No confirmed transfers in this view.', 'Bu görünümde onaylanan havale yok.'),
      action: tr('View confirmation', 'Onayı görüntüle'),
      description: tr(
        'Find a confirmed transfer by reference or domain.',
        'Onaylanan havaleyi referansı veya alan adıyla bulabilirsiniz.'
      ),
    };
  return {
    predicate: "s.confirmed IS NULL AND a.state IN ('draft','submitted')",
    empty: tr('No pending transfers in this view.', 'Bu görünümde bekleyen havale yok.'),
    action: tr('Check transfer', 'Havaleyi kontrol et'),
    description: tr(
      'Match the amount and reference against a received bank transfer to release the application for setup review.',
      'Başvuruyu incelemeye açmak için hesaba geçen tutarı ve havale açıklamasını eşleştirin.'
    ),
  };
}

function transferList(
  c: Context,
  store: Store,
  scope: ReturnType<typeof transferScope>,
  history: TransferHistory,
  list: string,
  after: string,
  q: string
) {
  const tr = t(c);
  const { empty, predicate, action, description } = transferView(c, history);
  const rows = store.db.all<Order>(
    `SELECT o.*,s.confirmed FROM admission_order o JOIN admission_application a ON a.id=o.application
     LEFT JOIN admission_settlement s USING(application)
     WHERE o.total>0 AND ${predicate}
     AND (? OR o.domain IN (SELECT value FROM json_each(?)))
     AND (o.created,o.application)>(?,?) AND instr(lower(o.reference||' '||o.domain),lower(?))>0
     ORDER BY o.created,o.application LIMIT 26`,
    [Number(scope.admin), JSON.stringify(scope.domains), Number(after.slice(0, 13)), after.slice(14), q]
  );
  const last = rows[24];
  const separator = history ? '&' : '?';
  const mode = history ? hidden('transfers', history) : '';
  const content = rows
    .slice(0, 25)
    .map(
      (
        o
      ) => `<li><a class="work-link" href="/applications?transfer=${esc(o.application)}&amp;lang=${tr('en', 'tr')}">
    <span><strong>${esc(o.domain)} · ${usd(c, o.total)}</strong><small>${PLANS[o.plan].name} · ${esc(o.reference)} · ${date(o.confirmed ?? o.created)}</small></span>
    <span class="work-action">${action} →</span></a></li>`
    )
    .join('');
  return `<section id="transfers" class="work-panel"><h2>${tr('Bank transfers', 'Havale onayları')}</h2>
    ${views(c, tr('Transfer status', 'Havale durumu'), [
      [path, tr('Pending transfers', 'Onay bekleyenler'), !history],
      [path + '?transfers=confirmed', tr('Confirmed transfers', 'Onaylananlar'), history === 'confirmed'],
      [path + '?transfers=closed', tr('Closed orders', 'Kapatılan siparişler'), history === 'closed'],
    ])}
    <p>${description}</p>
    ${
      content || q || after
        ? `<form class="coupon-entry" method="get">${hidden('lang', tr('en', 'tr'))}${mode}
      ${input('transferSearch', tr('Transfer reference or domain', 'Havale referansı veya alan adı'), q, 'maxlength="238"')}
      <button type="submit" class="secondary">${tr('Find transfer', 'Havale ara')}</button></form>`
        : ''
    }
    ${content ? `<ul class="work-list">${content}</ul>` : `<p class="work-notice">${empty}</p>`}
    ${last && rows.length > 25 ? link(c, list + separator + 'pendingAfter=' + last.created + '.' + last.application + '&transferSearch=' + encodeURIComponent(q), tr('Next transfers', 'Sonraki havaleler')) : ''}
    ${q || after ? link(c, list, tr('Reset transfer list', 'Havale listesini sıfırla')) : ''}</section>`;
}

function transferReturnPath(a: Application, o: Order) {
  if (o.confirmed) return path + '?transfers=confirmed';
  if (a.state === 'declined') return path + '?transfers=closed';
  return path;
}

function confirmForm(c: Context, user: Actor, a: Application, o: Order, fresh: boolean) {
  const tr = t(c);
  return !fresh
    ? `<p class="work-notice">${tr(
        'Verify your identity again and return here within five minutes to confirm the transfer.',
        'Havaleyi onaylamak için kimliğinizi yeniden doğrulayın ve beş dakika içinde bu sayfaya dönün.'
      )} ${link(c, '/account?transfer=' + a.id, tr('Verify again', 'Yeniden doğrula'))}</p>`
    : `<p>${tr(
        'Only confirm after the bank credits this exact amount in USD. Check the transfer reference. Never enter account details.',
        'Yalnızca belirtilen USD tutarı hesaba geçtiğinde onaylayın. Havale açıklamasını karşılaştırın. Hesap bilgisi girmeyin.'
      )}</p>
    ${form(
      c,
      path,
      fields(a) +
        hidden('reference', o.reference) +
        `<button type="submit" disabled hidden></button>
      <div class="grid">${input('amount', tr('Received amount (USD)', 'Gelen tutar (USD)'), '', 'inputmode="decimal" maxlength="10" required')}
      ${input('movement', tr('Bank transaction ID', 'Banka işlem numarası'), '', 'required minlength="4" maxlength="64" autocomplete="off"')}</div>
      <label class="apply-agreement"><input type="checkbox" required name="verified" value="yes"><span>${tr(
        'I verified the bank credit, currency and transfer reference.',
        'Hesaba geçen tutarı, para birimini ve havale açıklamasını doğruladım.'
      )}</span></label>
      ${button(tr('Confirm transfer', 'Havaleyi onayla'), 'confirmTransfer')}`,
      user
    )}`;
}

function closeForm(c: Context, user: Actor, a: Application, o: Order) {
  const tr = t(c);
  const agreement = `<label class="apply-agreement"><input type="checkbox" name="unpaid" required value="yes"><span>${tr(
    'I verified that no payment arrived for this reference. Release the address and coupon.',
    'Bu referans için ödeme gelmediğini doğruladım. Adresi ve kuponu serbest bırak.'
  )}</span></label>`;
  const content = fields(a) + hidden('reference', o.reference) + agreement +
    button(tr('Close order', 'Siparişi kapat'), 'closeTransfer');
  return `<details><summary>${tr('Close unpaid order', 'Ödenmemiş siparişi kapat')}</summary>${form(c, path, content, user)}</details>`;
}

function transferActions(c: Context, store: Store, user: Actor, a: Application, o: Order) {
  const tr = t(c);
  if (o.confirmed)
    return `<p role="status">${tr('Transfer confirmed', 'Havale onaylandı')} · ${date(o.confirmed)}</p>`;
  if (a.state === 'declined' || store.now >= o.created + transferWindow)
    return tr(
      'Order closed. Reconcile any late transfer with support.',
      'Sipariş kapandı. Geç gelen havaleyi destek ekibiyle inceleyin.'
    );
  const fresh = currentSession(store, user.id, user.sessionId, true);
  const action = a.state === 'submitted'
    ? confirmForm(c, user, a, o, fresh)
    : tr('Application being edited.', 'Başvuru düzenleniyor.');
  return `<p>${deadline(c, o)}</p>` + action + (fresh ? closeForm(c, user, a, o) : '');
}

export function transferPage(c: Context, store: Store, user: Actor, a: Application, error = 0) {
  const tr = t(c);
  const o = transferOrder(store, user, a);
  const message =
    error === 409
      ? tr(
          'This request changed or the bank transaction has already been used. Review the current status.',
          'Başvuru değişti veya banka işlem numarası daha önce kullanıldı. Güncel durumu kontrol edin.'
        )
      : tr(
          'Check the exact USD amount, bank transaction ID and confirmation.',
          'USD tutarını, banka işlem numarasını ve onay kutusunu kontrol edin.'
        );
  return page(
    c,
    'admin',
    tr('Transfer approval', 'Havale onayı'),
    link(c, transferReturnPath(a, o), tr('← Applications', '← Başvurular')) +
      `<section class="work-panel checkout"><h2>${esc(o.domain)}</h2><code>${esc(o.reference)}</code>
    ${totals(c, o, tr('Expected transfer', 'Beklenen havale'))}${error && error !== 401 ? alert(message) : ''}
    ${transferActions(c, store, user, a, o)}</section>`,
    user
  );
}
