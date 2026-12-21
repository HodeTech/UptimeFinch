import { trialDays, plans } from './offers.mjs';
import { intro, closing } from './pages.mjs';
import { icon } from './icons.mjs';

// Only capabilities exercised by the packaged manual publication journey.
const offers = plans.map(({ id, name, price, startingAt, pages, seats, components }) => ({
  id,
  name,
  price,
  startingAt,
  pages,
  seats,
  components,
}));
const trial = (t) =>
  t(
    `One ${trialDays}-day trial per customer and platform. Two reviewers confirm setup before the trial starts. No automatic charge.`,
    `Her müşteri ve platform için tek seferlik ${trialDays} günlük deneme. Süre iki yetkilinin onayından sonra başlar. Otomatik ödeme alınmaz.`
  );
const scope = (t) => t('Invite-only access · Manual status updates', 'Davetle katılım · Manuel durum duyuruları');
const details = (t) => [
  [
    t('What can we publish?', 'Neler yayımlayabiliriz?'),
    t(
      'Your editors can publish incident, maintenance, resolution and general updates for each service. Visitors see your latest reports and the 30 most recent updates. Your team provides the status information.',
      'Editörleriniz her hizmet için olay, bakım, çözüm ve genel duyuru yayımlayabilir. Ziyaretçiler en güncel bildirimleri ve son 30 duyuruyu görür. Durum bilgisini ekibiniz sağlar.'
    ),
  ],
  [
    t('Can visitors choose a language?', 'Ziyaretçiler dil seçebilir mi?'),
    t(
      'Every plan includes English, Turkish, German, French and Spanish. Choose the languages you can maintain. Each published message requires text in each enabled language.',
      'Tüm paketlerde İngilizce, Türkçe, Almanca, Fransızca ve İspanyolca bulunur. Ekibinizin destekleyebileceği dilleri seçin. Her duyuruda tüm etkin dillerde metin girmeniz gerekir.'
    ),
  ],
  [
    t('How do we start?', 'Nasıl başlarız?'),
    t(
      'Request an invitation for your work address and product. Verify your email and authenticator, submit the setup form or JSON, and keep the requested DNS records in place.',
      'İş adresiniz ve ürününüz için davet isteyin. E-postanızı ve doğrulayıcınızı onaylayın. Formu doldurun veya JSON yükleyin. İstenen DNS kayıtlarını yayında tutun.'
    ),
  ],
  [t('How does the trial work?', 'Deneme nasıl işler?'), trial(t)],
  [
    t('What is outside the pilot?', 'Pilot kapsamı dışında neler var?'),
    t(
      'Automated monitoring, subscriber notifications, independent failover and payment collection are outside this release.',
      'Otomatik izleme, abone bildirimleri, bağımsız yedek yayın ve ödeme tahsilatı bu sürümün kapsamı dışındadır.'
    ),
  ],
];
function questions(t) {
  return `<section class="wrap inset pilot"><h2>${scope(t)}</h2>${details(t)
    .map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`)
    .join('')}</section>`;
}
export function sample(t) {
  return `<section class="wrap pilot example" id="demo"><p class="overline">${t('Example · Manual update', 'Örnek · Manuel duyuru')}</p>
  <h2>${t('File uploads are delayed', 'Dosya yükleme işlemleri gecikiyor')}</h2>
  <p>${t('You can still open and share existing files. We’re investigating the delay. Our next update will be here by 10:40 UTC.', 'Mevcut dosyaları açabilir ve paylaşabilirsiniz. Gecikmeyi inceliyoruz. Bir sonraki duyuruyu en geç 10.40 UTC’de burada yayımlayacağız.')}</p>
  <small>${t('Incident', 'Olay')} · 10:10 UTC</small></section>${questions(t)}`;
}
function pricing(t, urls) {
  const cards = offers.map(({ name, id, price, startingAt, pages, seats, components }) => {
    const features = [
      t(`Status pages · ${pages}`, `Durum sayfası · ${pages}`),
      t(`Team members · ${seats}`, `Ekip üyesi · ${seats}`),
      t(`Services per page · ${components}`, `Sayfa başına hizmet · ${components}`),
      'EN · TR · DE · FR · ES',
    ];
    const list = features.map((text) => `<li>${icon('check')}${text}</li>`).join('');
    return `<article class="tier tier-${id}" id="${id}"><h2>${name}</h2><div class="amount"><span>$${price}${startingAt ? '+' : ''}</span> ${t('/ month', '/ ay')}</div>
    <ul>${list}</ul><a href="${urls.invite(id)}" class="button">${t('Request an invite', 'Davet iste')} · ${name}</a></article>`;
  });
  return `<main id="main">${intro(t('Pilot pricing', 'Pilot fiyatları'), scope(t))}<div class="wrap inset"><div class="trial-strip"><strong>${t('Indicative pricing in USD', 'USD cinsinden önerilen fiyatlar')}</strong><p>${trial(t)}</p></div><div class="tiers">${cards.join('')}</div></div>${questions(t)}${closing(t, urls, false)}</main>`;
}
function why(t, urls) {
  const reasons = [
    [
      t('A familiar address', 'Tanıdık bir adres'),
      t(
        'Give customers one address on your domain to bookmark. Visitors can read updates without an account.',
        'Müşterilerinize kendi alan adınızda kaydedebilecekleri tek bir adres verin. Ziyaretçiler hesap açmadan duyuruları okuyabilir.'
      ),
    ],
    [
      t('One update for every audience', 'Her dilde eksiksiz bilgi'),
      t(
        'Choose the languages you support. Before publication we check that your team has supplied each translation.',
        'Desteklediğiniz dilleri seçin. Yayın öncesinde ekibinizin her dil için metin girdiğini kontrol ederiz.'
      ),
    ],
    [
      t('Clear responsibility', 'Belirli yetkiler'),
      t(
        'Assign publishing roles and let other teammates follow along with read-only access.',
        'Yayın rollerini atayın. Diğer ekip üyeleriniz değişiklikleri salt okuma erişimiyle izleyebilir.'
      ),
    ],
  ];
  const sections = reasons.map(([title, text]) => `<h2>${title}</h2><p>${text}</p>`).join('');
  return `<main id="main">${intro(t('One place for updates', 'Tüm duyurular tek yerde'), scope(t))}<section class="wrap inset pilot">${sections}</section>${closing(t, urls)}</main>`;
}
function guide(t, urls, title) {
  return `<main id="main">${intro(title, t('Share service updates on your own domain in up to five languages. Each visitor sees the latest message from your team.', 'Kendi alan adınızda beş dile kadar hizmet duyuruları paylaşın. Ziyaretçileriniz ekibinizin son açıklamalarını görsün.'))}${questions(t)}${closing(t, urls)}</main>`;
}
export const livePages = {
  pricing,
  why,
  faq: (t, urls) => guide(t, urls, t('Common questions', 'Sık sorulan sorular')),
};
