import type { Context } from 'hono';
import { compatibleNoticeText } from '../../domain/contracts.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { button, form, input, link, t, type Actor, type Store } from '../core.ts';
import { languages, locales } from '../public.ts';
import { date } from '../setup.ts';
import { subscriberBrand } from '../branding/model.ts';
import { publicLabels } from '../branding/locale-data.ts';
import { deliveryState } from './bridge.ts';
import { overlaps } from './calendar.ts';
import { notificationContent } from './notification.ts';
import { details } from './display.ts';
import { decisions, timeline } from './engine.ts';
import { controls, labels, type Scope } from './portal-form.ts';
import type { Entry, Report } from './types.ts';

export const path = (id: string, report?: string) =>
  '/updates?id=' + encodeURIComponent(id) + (report ? '&report=' + encodeURIComponent(report) : '');
function words(c: Context) {
  const tr = t(c);
  return {
    draft: tr('Private draft', 'Özel taslak'),
    submitted: tr('Submitted', 'İncelemede'),
    approved: tr('Approved', 'Onaylandı'),
    returned: tr('Changes requested', 'Düzeltme istendi'),
    cancelled: tr('Cancelled', 'İptal edildi'),
    rejected: tr('Rejected', 'Reddedildi'),
    published: tr('Publication accepted', 'Yayın kabul edildi'),
    withdrawn: tr('Withdrawn', 'Geri çekildi'),
  };
}
export function status(c: Context, r: Report) {
  return words(c)[r.withdrawn ? 'withdrawn' : (r.draft?.state ?? r.live?.state ?? 'cancelled')];
}
export const holdLabel = (c: Context) => t(c)('Automatic transitions paused', 'Otomatik geçişler duraklatıldı');
function sent(c: Context, e: Entry) {
  const tr = t(c);
  if (e.startNotify) return tr('Page only now · Notify at start', 'Şimdi yalnızca sayfa · Başlangıçta bildir');
  return e.candidate.notify
    ? tr('Notify matching subscribers', 'İlgili abonelere bildir')
    : tr('Page only', 'Yalnızca sayfa');
}
const reviewTime = (n: number) =>
  new Date(n)
    .toISOString()
    .replace('T', ' ')
    .slice(0, n % 60000 ? 19 : 16) + ' UTC';
function info(c: Context, s: Scope, e: Entry) {
  const tr = t(c),
    names = labels(c),
    v = e.candidate,
    w = v.interval;
  const services = v.keys
    .map((k) => s.catalog.find((x) => x.publicKey === k)?.label ?? k)
    .map(esc)
    .join(' · ');
  const until = v.until ? reviewTime(v.until) : '—';
  const audience =
    s.role === 'responder' || v.draftWindow
      ? ''
      : `<p>${tr('Estimated audience', 'Tahmini alıcı sayısı')} · ${e.audience.count}</p>`;
  return `<p><strong>${names.stage[v.stage]} · ${names.change[v.change]}</strong> · ${names.reason[v.reason]}
 ${v.sourceRevision ? ' · ' + tr('Source', 'Kaynak') + ' r' + v.sourceRevision : ''}</p>
 <p>${tr('Affected services', 'Etkilenen hizmetler')} · ${services || '—'}</p>
 ${w ? `<p>${esc(w.zone)} · ${esc(w.start)} ${esc(w.startOffset)} – ${esc(w.end)} ${esc(w.endOffset)}<br>${date(w.begins)} – ${date(w.ends)}</p>` : ''}
 ${v.next ? `<p>${tr('Next update', 'Sonraki güncelleme')} · ${reviewTime(v.next)}</p>` : ''}
 ${v.impact && v.impact !== 'operational' ? `<p>${names.impact[v.impact]} · ${until}</p>` : ''}
 ${v.verified ? `<p>${tr('Verified by responder', 'Müdahale sorumlusu doğruladı')}</p>` : ''}
 ${v.template ? `<p>${tr('Template', 'Şablon')} · ${esc(v.template.id)} · v${v.template.revision}</p>` : ''}
 ${audience}<p><strong>${sent(c, e)}</strong></p>`;
}
export function summary(c: Context, s: Scope, e: Entry) {
  return (
    info(c, s, e) +
    locales
      .map((l) =>
        e.candidate.text[l]
          ? `<p class="verbatim" lang="${l}"><strong>${languages[l]}</strong> · ${esc(e.candidate.text[l]!)}</p>`
          : ''
      )
      .join('')
  );
}

function holdGuidance(c: Context, store: Store, r: Report, e: Entry) {
  const window = e.candidate.interval;
  if (!window || !r.held) return '';
  const tr = t(c);
  const next = store.now < window.begins
    ? tr(
        'Check permissions, then reschedule or cancel the work with a fresh review.',
        'Yetkileri kontrol edip yeni bir incelemeyle bakımı yeniden planlayın veya iptal edin.'
      )
    : tr(
        'Check permissions and submit a new review for the same services and window. Select Page only. Use Work in progress during the window or Awaiting verification after it ends.',
        'Yetkileri kontrol edin ve aynı hizmetlerle saat aralığını yeniden incelemeye gönderin. Yalnızca sayfa seçeneğini kullanın. Bakım sırasında Bakım sürüyor, bittikten sonra Doğrulama bekleniyor aşamasını seçin.'
      );
  return `<p role="alert">${holdLabel(c)}. ${next}</p>`;
}
function publication(c: Context, store: Store, s: Scope, r: Report) {
  if (!r.live || r.notice === null) return '';
  const tr = t(c),
    e = r.live;
  const delivery = deliveryState(store, r.page, r.notice);
  const meaning: Record<string, string> = {
    uncertain: tr('Uncertain · reconcile before retrying', 'Belirsiz · tekrar denemeden önce kontrol edin'),
    superseded: tr('Superseded', 'Yerine yeni sürüm geçti'),
    planning: tr('Preparing', 'Hazırlanıyor'),
    pending: tr('Pending', 'Bekliyor'),
    off: tr('Off', 'Kapalı'),
    finished: tr('Processing finished', 'İşlem tamamlandı'),
  };
  const hold = holdGuidance(c, store, r, e);
  const visibility = delivery.visible
    ? tr('Visible since', 'Görünürlük başlangıcı') + ' · ' + date(delivery.visible)
    : tr(
        'Awaiting public confirmation. Refresh to check. Contact operations if delayed.',
        'Yayın doğrulaması bekleniyor. Yenileyip kontrol edin. Gecikirse operasyon ekibine ulaşın.'
      );
  const anchor =
    delivery.visible && r.anchor
      ? `<a href="https://${esc(s.r.host)}/history?lang=${s.s.primary}&amp;report=${encodeURIComponent(r.anchor)}">${tr('Public timeline', 'Herkese açık geçmiş')}</a>`
      : '';
  return `<section><div class="record"><h2>${tr('Latest publication', 'Son yayın')} · r${e.revision}</h2>${anchor}</div><p>${visibility}</p>${hold}
 ${s.role === 'responder' ? '' : `<p>${tr('Notification processing', 'Bildirim işlemi')} · ${meaning[delivery.state]} · ${delivery.pending} ${tr('pending', 'bekleyen')} · ${delivery.uncertain} ${tr('uncertain', 'belirsiz')}</p>`}
 ${e.startNotify && !r.held && e.candidate.interval && store.now < e.candidate.interval.begins ? `<p>${startReminder(c, e)}</p>` : ''}
 <p>${tr('Real email is paused.', 'Gerçek e-posta gönderimi duraklatıldı.')}</p>
 <details${r.draft ? '' : ' open'}><summary>${tr('Published content', 'Yayın içeriği')}</summary>${summary(c, s, e)}</details></section>`;
}
function history(c: Context, store: Store, s: Scope, r: Report, revisions: Entry[]) {
  const tr = t(c);
  const rows = revisions
    .map(
      (e) =>
        `<li><details><summary>r${e.revision} · ${words(c)[e.state]} · ${date(e.at)}</summary>${summary(c, s, e)}</details></li>`
    )
    .join('');
  const actions: Record<string, string> = {
    save: tr('Saved', 'Kaydedildi'),
    submit: words(c).submitted,
    approve: words(c).approved,
    return: words(c).returned,
    reject: words(c).rejected,
    cancel: words(c).cancelled,
    publish: words(c).published,
    withdraw: words(c).withdrawn,
    active: labels(c).stage.active,
    'awaiting-verification': labels(c).stage['awaiting-verification'],
  };
  const reasons: Record<string, string> = labels(c).reason;
  const trail = decisions(store, r.page, r.binding, r.report)
    .map((d) => {
      const reason = Object.hasOwn(reasons, d.reason) ? reasons[d.reason]! : d.reason;
      const action = Object.hasOwn(actions, d.action) ? actions[d.action] : esc(d.action);
      return `<li>r${d.revision} · ${action} · ${date(d.at)} · ${esc(d.actor)}${d.reason ? ' · ' + esc(reason) : ''}</li>`;
    })
    .join('');
  return `<section><h2>${tr('Report history', 'Kayıt geçmişi')}</h2><details><summary>${tr('Recent decisions', 'Son kararlar')}</summary><ol reversed>${trail}</ol></details>
 <details><summary>${tr('Recent revisions', 'Son sürümler')}</summary><ol reversed>${rows}</ol></details></section>`;
}
function differences(c: Context, s: Scope, e: Entry, previous?: Entry) {
  if (!previous) return '';
  const tr = t(c),
    v = e.candidate,
    prior = previous.candidate;
  const fields = {
    stage: tr('Stage', 'Aşama'),
    reason: tr('Reason', 'Gerekçe'),
    keys: tr('Services', 'Hizmetler'),
    impact: tr('Impact', 'Etki'),
    until: tr('Expiry', 'Bitiş'),
    interval: tr('Window', 'Bakım aralığı'),
    next: tr('Next update', 'Sonraki güncelleme'),
    notify: tr('Notification', 'Bildirim'),
    verified: tr('Verification', 'Doğrulama'),
    change: tr('Revision type', 'Sürüm türü'),
    template: tr('Template', 'Şablon'),
  };
  const changed = (Object.keys(fields) as (keyof typeof fields)[])
    .filter((k) => JSON.stringify(v[k]) !== JSON.stringify(prior[k]))
    .map((k) => fields[k]);
  for (const l of locales) if (v.text[l] !== prior.text[l]) changed.push(languages[l]);
  return `<p>${tr('Changed since', 'Değişiklikler')} r${previous.revision} · ${changed.join(', ') || '—'}</p><details><summary>${tr('Compare previous version', 'Önceki sürümü karşılaştır')}</summary>${summary(c, s, previous)}</details>`;
}

function checked(f: URLSearchParams | undefined, key: string) {
  return f?.get(key) === 'on' ? ' checked' : '';
}
function preview(c: Context, store: Store, s: Scope, r: Report, e: Entry, confirm: boolean, retry?: URLSearchParams) {
  const tr = t(c),
    v = e.candidate;
  const brand = subscriberBrand(store, r.page);
  const translated = publicLabels(store, r.page, r.binding);
  return [...s.s.languages, ...locales.filter((l) => !s.s.languages.includes(l) && v.text[l])]
    .map((l) => {
      const names = s.catalog
        .filter((x) => v.keys.includes(x.publicKey))
        .map((x) => translated?.[x.publicKey]?.[l] ?? x.label)
        .join(' · ');
      const service = esc(names);
      const notification = notificationContent(
        e.startNotify ? { ...v, stage: 'active', change: 'update' } : v,
        l,
        names,
        v.text[l] ?? ''
      );
      const title = `<span lang="${l}">${languages[l]}</span>`;
      const content = v.text[l];
      const stage = { ...v, revision: e.revision, at: e.at, begins: v.interval?.begins, ends: v.interval?.ends };
      const heading = `<article><h3>${title} · ${s.s.languages.includes(l) ? tr('Enabled', 'Etkin') : tr('Prepared', 'Hazırlandı')}</h3>`;
      if (!content) return heading + `<p>${tr('Missing translation', 'Eksik çeviri')}</p></article>`;
      const mail = `<details><summary>${tr('Notification preview', 'Bildirim önizlemesi')}</summary><div lang="${l}"><strong>${esc(brand.title)} · ${esc(notification.stage)}</strong><p class="verbatim">${esc(notification.lines.join('\n\n'))}</p><small>${esc(s.r.host)}</small></div></details>`;
      const review = `<label><input name="review_${l}" type="checkbox" required${checked(retry, 'review_' + l)}> ${tr('I reviewed this translation', 'Bu metni kontrol ettim')} · ${title}</label>`;
      return (
        heading +
        `<section class="page-preview" lang="${l}" data-color="${esc(brand.color)}">
 <small>${esc(s.r.host)}</small><h4>${esc(brand.title)}</h4>${details(stage, l, store.now, reviewTime)}
 <p>${service}</p><p class="verbatim">${esc(content)}</p></section>
 ${v.notify || e.startNotify ? mail : ''}${confirm ? review : ''}</article>`
      );
    })
    .join('');
}
function decision(c: Context, user: Actor, r: Report, action: string, title: string, f?: URLSearchParams) {
  const tr = t(c),
    mask = action === 'withdraw';
  const confirm = mask
    ? `<label><input type="checkbox" name="confirm" required> ${tr('Restrict every revision and stop queued delivery. Past copies may require follow-up.', 'Tüm sürümleri kısıtla ve bekleyen gönderimleri durdur. Önceki kopyalar için takip gerekebilir.')}</label>`
    : '';
  const reason = input(
    'note',
    tr('Reason · omit private details', 'Gerekçe · özel bilgi yazmayın'),
    f?.get('action') === action ? (f.get('note') ?? '') : '',
    'maxlength="240" required'
  );
  return `<details${f?.get('action') === action ? ' open' : ''}><summary>${title}</summary>${form(c, '/updates', controls(r) + reason + confirm + button(title, action, true), user)}</details>`;
}
function reviewInstructions(c: Context, e: Entry, r: Report, expired: boolean, complete: boolean, action: string) {
  const tr = t(c);
  if (e.candidate.draftWindow)
    return tr('Complete the maintenance window before review.', 'İncelemeden önce bakım aralığını tamamlayın.');
  if (e.state === 'returned' && r.live && r.live.revision > e.revision)
    return tr(
      'Maintenance advanced. Compare the latest publication, then edit and resubmit.',
      'Bakım aşaması değişti. Son yayını karşılaştırın, ardından düzenleyip tekrar gönderin.'
    );
  if (expired) return tr('Review expired. Edit and resubmit.', 'İnceleme süresi doldu. Düzenleyip tekrar gönderin.');
  if (!complete) return tr('Complete all required translations.', 'Gerekli tüm çevirileri tamamlayın.');
  if (action) return action;
  if (e.state === 'submitted') return tr('Waiting for another publisher.', 'Başka bir yayıncı bekleniyor.');
  if (e.state === 'approved') return tr('Waiting for publication.', 'Yayın bekleniyor.');
  return tr('The author can submit after saving edits.', 'Yazar değişiklikleri kaydettikten sonra gönderebilir.');
}
function reviewHeader(c: Context, user: Actor, s: Scope, r: Report, f?: URLSearchParams) {
  const tr = t(c),
    e = r.draft,
    publisher = s.role !== 'responder',
    direct = s.s.plan === 'launch';
  const editLabel = e ? tr('Edit draft', 'Taslağı düzenle') : tr('Prepare revision', 'Yeni sürüm hazırla');
  const edit =
    !publisher && e && e.author !== user.id ? '' : link(c, path(r.page, r.report) + '&edit=1', editLabel, !e);
  const mask =
    publisher && r.live ? decision(c, user, r, 'withdraw', tr('Urgent withdrawal', 'Acil geri çekme'), f) : '';
  return `<section class="review-state"><div><span class="eyebrow">v${r.version} · ${status(c, r)}</span><h2>${esc(s.s.title)}</h2>
 <small>${direct ? tr('Direct publication after preview', 'Önizleme sonrası doğrudan yayın') : tr('A publisher other than the author must approve and publish', 'Yazardan farklı bir yayıncı onaylamalı ve yayımlamalı')}</small></div>${edit}${mask}</section>`;
}
function reviewAction(c: Context, store: Store, user: Actor, s: Scope, e: Entry) {
  const tr = t(c),
    direct = s.s.plan === 'launch',
    publisher = s.role !== 'responder';
  const own = e.author === user.id,
    expired = !!e.deadline && store.now >= e.deadline;
  const approve = e.state === 'submitted' && !direct && publisher && !own;
  const submit = e.state === 'draft' && own;
  const publish = publisher && (direct ? e.state === 'submitted' : !own && e.state === 'approved');
  const complete = s.s.languages.every((l) => e.candidate.text[l]);
  const ready = (submit || approve || publish) && !expired && complete && !e.candidate.draftWindow;
  let step: 'submit' | 'approve' | 'publish' = 'publish';
  if (submit) step = 'submit';
  else if (approve) step = 'approve';
  const label = {
    submit: direct ? tr('Confirm preview', 'Önizlemeyi doğrula') : tr('Submit for review', 'İncelemeye gönder'),
    approve: tr('Approve revision', 'Sürümü onayla'),
    publish: tr('Publish revision', 'Sürümü yayımla'),
  }[step];
  return { own, submit, approve, expired, complete, ready, step, label };
}
function startReminder(c: Context, e: Entry) {
  const tr = t(c);
  if (e.startNotify)
    return tr(
      'The approved start notification remains scheduled with its original recipient cutoff.',
      'Onaylanan başlangıç bildirimi planlı kalır. İlk onaydan sonra katılan aboneler alıcı listesine eklenmez.'
    );
  return e.candidate.notify
    ? tr('This also authorizes a start notification.', 'Bu seçim başlangıç bildirimini de onaylar.')
    : tr('This also cancels the start notification.', 'Bu seçim başlangıç bildirimini de iptal eder.');
}
function reviewWarnings(c: Context, s: Scope, e: Entry) {
  const tr = t(c);
  const warning = e.candidate.stage === 'scheduled' && !e.candidate.draftWindow ? `<p>${startReminder(c, e)}</p>` : '';
  const issues = s.s.languages.filter((l) => e.candidate.text[l] && !compatibleNoticeText(e.candidate.text[l]));
  const guidance = issues.length
    ? `<p>${tr('Status API needs review. Use up to 1,000 plain characters for', 'Durum API’si için en fazla 1.000 karakterlik düz metin kullanın')} · ${issues.map((l) => languages[l]).join(', ')}</p>`
    : '';
  return { warning, guidance };
}
export function review(c: Context, store: Store, user: Actor, s: Scope, r: Report, f?: URLSearchParams, retry = false) {
  const tr = t(c),
    e = r.draft;
  const heading = reviewHeader(c, user, s, r, f);
  const revisions = timeline(store, r.page, r.binding, r.report);
  const tail = publication(c, store, s, r) + history(c, store, s, r, revisions);
  if (!e) return heading + tail;
  const { own, submit, approve, expired, complete, ready, step, label } = reviewAction(c, store, user, s, e);
  const conflicts = overlaps(store, r.page, r.binding, r.report, e.candidate);
  const overlap = conflicts.length
    ? `<p>${tr('Overlapping work', 'Çakışan bakımlar')} · ${conflicts.map((key, i) => link(c, path(r.page, key), '#' + (i + 1))).join(' · ')}</p>`
    : '';
  const instructions = reviewInstructions(c, e, r, expired, complete, ready ? label : '');
  const { warning, guidance } = reviewWarnings(c, s, e);
  const previous = f?.get('action') === step ? f : undefined;
  const attestations = retry ? previous : undefined;
  const confirm = `<label><input type="checkbox" name="confirm" required${checked(attestations, 'confirm')}> ${tr('I confirm this revision, services and notification choice', 'Bu sürümü, hizmetleri ve bildirim kararını onaylıyorum')} · ${sent(c, e)}</label>`;
  const note = submit
    ? input(
        'note',
        tr('Review note or reason for correction', 'İnceleme notu veya düzeltme gerekçesi'),
        previous?.get('note') ?? '',
        'maxlength="240"'
      )
    : '';
  const content = preview(c, store, s, r, e, ready, attestations);
  const confirmForm = ready
    ? form(c, '/updates', controls(r) + content + note + confirm + button(label, step), user)
    : content;
  const prior = r.live ?? revisions.find((x) => x.revision < e.revision);
  const more =
    (approve
      ? decision(c, user, r, 'return', tr('Request changes', 'Düzeltme iste'), f) +
        decision(c, user, r, 'reject', tr('Reject revision', 'Sürümü reddet'), f)
      : '') +
    (e.state !== 'rejected' && (own || s.role === 'owner')
      ? decision(c, user, r, 'cancel', tr('Cancel draft', 'Taslağı iptal et'), f)
      : '');
  return (
    heading +
    `<section><h2>${instructions} · r${e.revision}</h2>
 <p>${tr('Author', 'Yazar')} · ${own ? tr('You', 'Siz') : esc(e.author)} · ${date(e.at)}</p>
 ${e.reviewer ? `<p>${tr('Reviewer', 'İnceleyen')} · ${esc(e.reviewer)}</p>` : ''}
 ${e.deadline ? `<p>${tr('Review deadline', 'İnceleme sonu')} · ${date(e.deadline)}</p>` : ''}
 ${info(c, s, e)}${warning}<p>${tr('Real email is paused.', 'Gerçek e-posta gönderimi duraklatıldı.')}</p>
 ${overlap}${differences(c, s, e, prior)}</section>
 <section><h2>${tr('Private preview', 'Özel önizleme')}</h2>${guidance}${confirmForm}${more}</section>` +
    tail
  );
}
