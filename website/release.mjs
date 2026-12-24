import { pilotTools } from './pricing.mjs';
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
const details = (t, shared) => [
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
      shared ? 'Applications are paused. Check access and support for availability.' : 'Request an invitation for your work address and product. Verify your email and authenticator, submit the setup form or JSON, and keep the requested DNS records in place.',
      shared ? 'Başvurular duraklatıldı. Güncel durum için erişim ve destek sayfasına bakın.' : 'İş adresiniz ve ürününüz için davet isteyin. E-postanızı ve doğrulayıcınızı onaylayın. Formu doldurun veya JSON yükleyin. İstenen DNS kayıtlarını yayında tutun.'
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
  <div>${details(t, urls.shared)
    .map(([q, a]) => `<details><summary>${q}${icon('plus')}</summary><p>${a}</p></details>`)
    .join('')}</div></section>`;
}

function guide(t, urls) {
  const rows = details(t, urls.shared).map(([q, a], i) => ['topic-' + i, q, a]);
  return faqPage(t, urls, [
    [
      t('First steps', 'İlk adımlar'),
      [
        rows[2],
        [
          'domain',
          t('What address should I use?', 'Hangi adresi kullanmalıyım?'),
          t(
            'Choose an unused subdomain that you control. Add the TXT and CNAME records shown after submission.',
            'Kontrolünüzdeki boş bir alt alan adı seçin. Başvurunun ardından gösterilen TXT ve CNAME kayıtlarını DNS yöneticiniz eklemeli.'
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
      t(`${pages} status page${pages === 1 ? '' : 's'} · ${seats} team members`, `${pages} durum sayfası · ${seats} ekip üyesi`),
      t(`${components} services per page`, `Sayfa başına ${components} hizmet`),
      t('Your subdomain and accent color', 'Kendi adresiniz ve vurgu renginiz'),
      t('Incident and maintenance posts','Olay ve bakım duyuruları'),
      'EN · TR · DE · FR · ES',
    ];
    const list = features.map((text) => `<li>${icon('check')}${text}</li>`).join('');
    const badge = id === 'team' ? `<small>${t('For teams','Ekipler için')}</small>` : '';
    return `<article class="tier tier-${id}" id="${id}" data-plan-name="${name}"><h2>${name}${badge}</h2><p>${audience(t)[id]}</p>
    <div class="amount"><span>$${price}${startingAt ? '+' : ''}</span> ${t('/ month', '/ ay')}</div>
    <ul>${list}</ul>${urls.shared ? `<a class="button outline" href="#compare">${t('Compare', 'Karşılaştır')} · ${name}</a>` : `<a href="${urls.signup ? urls.signup(id) : urls.invite(id)}" class="button outline">${urls.signup ? t('Apply for a trial', 'Denemeye başvur') : t('Request an invite', 'Davet iste')} · ${name}</a>
    <a class="invited" href="${urls.signin(id)}">${t(`Sign in with ${name}`, `${name} ile giriş yap`)} →</a>`}</article>`;
  });
  const links = `<div class="quick-links"><a href="#compare">${t('Compare plans','Paketleri karşılaştır')}</a>${urls.shared ? '' : `<a class="js" href="#finder">${t('Find my plan','Paketimi bul')}</a>`}</div>`;
  const lead = urls.shared ? t("Applications and purchases are paused. Monthly estimates per platform in USD before tax.", "Başvuru ve satın alma duraklatıldı. Platform başına tahmini aylık fiyatlar ABD doları cinsindendir. Vergiler hariçtir.") : t(`Invite-only access. Try any plan for ${trialDays} days after approval. Estimated monthly prices per platform domain in USD, before tax.`,`Davetle katılım. Her pakette onaydan sonra ${trialDays} gün ücretsiz deneme. Tahmini aylık fiyatlar platform alan adı başına ABD doları cinsindendir. Vergiler hariçtir.`);
  return `<main id="main" class="pilot-pricing">${intro(t('Plans &amp; <em>pricing.</em>', 'Paketler ve <em>fiyatlar.</em>'), lead,links)}
    <div class="wrap inset"><div class="tiers">${cards.join('')}</div>${pilotTools(t,urls,trial(t))}</div>
    ${closing(t, urls, false)}</main>`;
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

export function publishing(t, urls) {
  return `<section id="publishing" class="wrap reasons" aria-labelledby="publishing-title">
    <div><h2 id="publishing-title">${t('How publishing <em>works.</em>', 'Yayın süreci <em>nasıl işler?</em>')}</h2>
    <a class="button outline" href="${urls.faq}">${t('Setup questions', 'Kurulum soruları')}</a></div>
    <div>${benefits(t).map(([symbol,title,body]) => `<article>${icon(symbol)}<h3>${title}</h3><p>${body}</p></article>`).join('')}</div>
  </section>`;
}

export function availability(t, urls) {
  const topics = [
    ['pulse', t('I want to check a service', 'Bir hizmetin durumunu öğrenmek istiyorum'),
      t('Open the status page shared by the service provider. You can read public updates without signing in. For help with your own account, contact that provider.',
        'Hizmeti sunan kuruluşun paylaştığı durum sayfasını açın. Herkese açık duyuruları giriş yapmadan okuyabilirsiniz. Hesabınıza özel sorularınız için hizmet sağlayıcınıza ulaşın.')],
    ['web', t('I manage a status page', 'Durum sayfası yönetiyorum'),
      t('Sign-in and online requests are paused. Use the support channel agreed with your organization. Include the page address, the affected service and when the issue started.',
        'Şu anda panele giriş yapılamıyor ve internet üzerinden talep alınmıyor. Kuruluşunuz için belirlenen destek kanalından sayfa adresini, etkilenen hizmeti ve sorunun başladığı saati iletin.')],
    ['feather', t('I want to set up a page', 'Yeni bir sayfa açmak istiyorum'),
      t('New applications are paused. You can still check which plan fits your services and team.',
        'Yeni başvurular geçici olarak kapalı. Hizmet ve ekip üyesi sayınıza uygun paketi inceleyebilirsiniz.'),
      `<a href="${urls.pricing}#compare">${t('Compare plans', 'Paketleri karşılaştırın')}</a>`],
  ];
  return `<main id="main" class="support-guide">${intro(t('Access and <em>support.</em>', 'Erişim ve <em>destek.</em>'),
    t('Sign-in and new requests are paused. Find the next step for your situation below.',
      'Giriş ve yeni talepler geçici olarak kapalı. Aşağıdan size uygun adımı seçebilirsiniz.'))}
    <div class="wrap inset support-body">
      <div><h2>${t('How can we help?', 'Nasıl yardımcı olabiliriz?')}</h2>
        <a class="more" href="${urls.faq}">${t('Browse all questions', 'Sık sorulan sorular')}</a></div>
      <div class="support-topics">${topics.map(([mark, title, text, link]) =>
        `<details><summary>${icon(mark)}${title}${icon('plus')}</summary><p>${text}</p>${link ?? ''}</details>`
      ).join('')}</div>
      <section id="privacy"><h2>${t('Privacy', 'Gizlilik')}</h2>
        <p>${t('This page does not collect personal data through a form. Never share passwords, verification codes or subscriber lists with support.',
          'Bu sayfada form aracılığıyla kişisel bilgi toplanmaz. Destek ekibiyle şifrenizi, doğrulama kodlarınızı veya abone listelerinizi paylaşmayın.')}</p>
      </section>
    </div></main>`;
}
