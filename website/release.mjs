import { trialDays, plans } from './offers.mjs';
import { faqPage } from './questions.mjs';
import { intro, closing, why } from './pages.mjs';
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
export function featured(t, urls) {
  return `<section class="wrap faq"><div><h2>${t('Common <br><em>questions.</em>', 'Sık sorulan <br><em>sorular.</em>')}</h2>
  <a class="more" href="${urls.faq}">${t('All questions', 'Tüm sorular')}</a></div>
  <div>${details(t)
    .map(([q, a]) => `<details><summary>${q}${icon('plus')}</summary><p>${a}</p></details>`)
    .join('')}</div></section>`;
}

function guide(t, urls) {
  const rows = details(t).map(([q, a], i) => ['topic-' + i, q, a]);
  return faqPage(t, urls, [
    [
      t('First steps', 'İlk adımlar'),
      [
        rows[2],
        [
          'domain',
          t('What address should I use?', 'Hangi adresi kullanmalıyım?'),
          t(
            'Choose an unused subdomain like status.example.com. Add the TXT and CNAME records shown after submission.',
            'status.example.com gibi boş bir alt alan adı seçin. Başvurunun ardından gösterilen TXT ve CNAME kayıtlarını DNS yöneticiniz eklemeli.'
          ),
        ],
        [
          'access',
          t('Do visitors need an account?', 'Ziyaretçiler için hesap gerekir mi?'),
          t(
            'Anyone with the address can read your published notices. Only authorized team members can publish.',
            'Adresi bilen herkes yayımlanan duyuruları okuyabilir. Sadece yetkili ekip üyeleri yayın yapabilir.'
          ),
        ],
      ],
    ],
    [
      t('Publishing', 'Yayın'),
      [
        rows[0],
        rows[1],
        [
          'services',
          t('What is a service?', 'Hizmet nedir?'),
          t(
            'A part of your product like sign-in or payments. Publish against one service so people know which tasks are affected.',
            'Giriş veya ödeme gibi, müşterinin kullandığı bir ürün işlevidir. Duyuruyu ilgili hizmetle eşleştirdiğinizde hangi işlemin etkilendiği anlaşılır.'
          ),
        ],
      ],
    ],
    [t('Plans', 'Paketler'), [rows[3], rows[4]]],
  ]);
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
    return `<article class="tier tier-${id}" id="${id}"><h2>${name}</h2><p>${audience(t)[id]}</p><div class="amount"><span>$${price}${startingAt ? '+' : ''}</span> ${t('/ month', '/ ay')}</div>
    <ul>${list}</ul><a href="${urls.invite(id)}" class="button">${t('Request an invite', 'Davet iste')} · ${name}</a></article>`;
  });
  return `<main id="main">${intro(t('Plans & <em>pricing.</em>', 'Paketler ve <em>fiyatlar.</em>'), scope(t))}<div class="wrap inset"><div class="trial-strip"><strong>${t('Indicative pricing in USD', 'USD cinsinden önerilen fiyatlar')}</strong><p>${trial(t)}</p></div><div class="tiers" id="compare">${cards.join('')}</div></div>${featured(t, urls)}${closing(t, urls, false)}</main>`;
}
function benefits(t) {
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
  return reasons.map(([title, text], i) => [['globe', 'feather', 'pulse'][i], title, text]);
}
function audience(t) {
  return {
    launch: t('One product and a small publishing team.', 'Tek ürünü olan küçük ekipler için.'),
    team: t('Several products managed by one team.', 'Birden çok ürünü yöneten ekipler için.'),
    scale: t('More pages and larger operations teams.', 'Geniş ürün portföyleri ve operasyon ekipleri için.'),
  };
}
export const livePages = { pricing, why: (t, urls) => why(t, urls, benefits(t)), faq: guide };
