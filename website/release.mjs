import { pilotTools } from './pricing.mjs';
import { trialDays, plans } from './offers.mjs';
import { faqPage, publishingQuestions } from './questions.mjs';
import { intro, closing, why } from './pages.mjs';
import { icon } from './icons.mjs';

import { monitoringQuestions, monitoringLimits } from './monitoring.mjs';

function trial(t,application,shared){
 if(shared)return t(`Applications are paused. The ${trialDays}-day trial is unavailable until applications reopen.`,`Başvurular duraklatıldı. ${trialDays} günlük deneme başvurular yeniden açıldığında kullanılabilir.`);
 return application
  ? t(
    `One ${trialDays}-day trial per customer and platform. It starts when the approved private workspace is ready. No automatic charge.`,
    `Her müşteri ve platform için tek seferlik ${trialDays} günlük deneme. Süre, onaylanan özel çalışma alanı hazır olduğunda başlar. Otomatik ödeme alınmaz.`
  )
  : t(
    `One ${trialDays}-day trial per customer and platform. Two reviewers confirm setup before the trial starts. No automatic charge.`,
    `Her müşteri ve platform için tek seferlik ${trialDays} günlük deneme. Süre iki yetkilinin onayından sonra başlar. Otomatik ödeme alınmaz.`
  );
}
function startingSteps(t, shared, signup) {
  if (shared) return t(
    'Applications are paused. Check access and support for availability.',
    'Başvurular duraklatıldı. Güncel durum için erişim ve destek sayfasına bakın.'
  );
  if (signup) return t(
    'Choose a plan and verify your work email, set up your authenticator and enter a coupon at payment if you have one. A 100% discount skips transfer approval. Include your transfer reference when paying any balance by bank transfer or SWIFT. Setup review follows confirmation.',
    'Paketinizi seçin, iş e-postanızı doğrulayın, doğrulayıcıyı kurun ve varsa kuponunuzu ödeme adımında girin. %100 indirimde havale onayı gerekmez. Kalan tutarı havale veya SWIFT ile gönderirken açıklamaya havale referansınızı yazın. Onaydan sonra kurulum incelemesi başlar.'
  );
  return t(
    'Request an invitation for your work address and product. Verify your email and authenticator, submit the setup form or JSON, and keep the requested DNS records in place.',
    'İş adresiniz ve ürününüz için davet isteyin. E-postanızı ve doğrulayıcınızı onaylayın. Formu doldurun veya JSON yükleyin. İstenen DNS kayıtlarını yayında tutun.'
  );
}
const limited = urls => urls.applicationPlans && urls.applicationPlans.length < plans.length;
function pilotExclusions(t, signup, paused) {
  if (!signup) return t(
    'Subscriber email, independent failover and payment collection are paused.',
    'Abone e-postaları, bağımsız yedek yayına geçiş ve ödeme tahsilatı şu anda kapalı.'
  );
  if (paused) return t(
    'New applications and trials are paused. Sign in to manage your existing service.',
    'Yeni başvurular ve denemeler duraklatıldı. Mevcut hizmetinizi yönetmek için giriş yapın.'
  );
  return t(
    'Payments are by bank transfer or SWIFT only. Cards, subscriber email and independent failover are unavailable.',
    'Ödeme yalnızca havale veya SWIFT ile yapılır. Kartla ödeme, abone e-postası ve bağımsız yedek yayına geçiş kapalıdır.'
  );
}
function details(t, {shared, signup, applicationPlans}) {
 const paused = shared || applicationPlans?.length === 0;
 return [
  [
    t('What can we publish?', 'Neler yayımlayabiliriz?'),
    t(
      'Your editors can publish incident, maintenance, resolution and general updates for each service. Automatic service status and your team’s explanation appear side by side.',
      'Editörleriniz her hizmet için olay, bakım, çözüm ve genel duyuru yayımlayabilir. Otomatik ölçülen hizmet durumu ve ekibinizin açıklamaları birlikte gösterilir.'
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
    startingSteps(t, paused, signup),
  ],
  [t('How does the trial work?', 'Deneme nasıl işler?'), trial(t,signup,paused)],
  [
    t('What is outside the pilot?', 'Pilot kapsamı dışında neler var?'),
    pilotExclusions(t, signup, paused),
  ],
];
}
export function featured(t, urls) {
  return `<section class="wrap faq"><div><h2>${t('Common <br><em>questions.</em>', 'Sık sorulan <br><em>sorular.</em>')}</h2>
  <a class="more" href="${urls.faq}">${t('All questions', 'Tüm sorular')}</a></div>
  <div>${[monitoringQuestions(t, urls)[1][0].slice(1), ...details(t, urls)]
    .map(([q, a]) => `<details><summary>${q}${icon('plus')}</summary><p>${a}</p></details>`)
    .join('')}</div></section>`;
}

function guide(t, urls) {
  const rows = details(t, urls).map(([q, a], i) => ['topic-' + i, q, a]);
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
          limited(urls) ? t('Visitors can read public pages without signing in. Only authorized team members can publish.',
            'Herkese açık sayfalar giriş gerektirmez. Sadece yetkili ekip üyeleri yayın yapabilir.') : t(
            'Visitors can read public pages without signing in. Private Scale pages require verified access. Only authorized team members can publish.',
            'Herkese açık sayfalar giriş gerektirmez. Scale paketindeki özel sayfalarda erişim doğrulanır. Sadece yetkili ekip üyeleri yayın yapabilir.'
          ),
        ],
      ],
    ],
    [
      t('Publishing', 'Yayın'),
      [
        rows[0],
        rows[1],
        ...publishingQuestions(t, limited(urls)),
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
    monitoringQuestions(t, urls),
    [t('Plans', 'Paketler'), [rows[3], rows[4]]],
  ]);
}

function planAction(t, urls, id, name) {
  if (urls.shared) return `<a class="button outline" href="#compare">${t('Compare', 'Karşılaştır')} · ${name}</a>`;
  const target = urls.signup ? urls.signup(id) : urls.invite(id);
  const label = urls.signup ? t('Start application', 'Başvuruyu başlat') : t('Request an invite', 'Davet iste');
  const signIn = t(`Sign in with ${name}`, `${name} ile giriş yap`);
  return `<a href="${target}" class="button outline">${label} · ${name}</a>
    <a class="invited" href="${urls.signin(id)}">${signIn} →</a>`;
}
function pricing(t, urls) {
  const available = urls.applicationPlans ? plans.filter(p => urls.applicationPlans.includes(p.id)) : plans;
  if (!available.length) {
    const signIn = `<a class="button" href="${urls.signin()}">${t('Sign in','Giriş yap')}</a>`;
    const message = intro(
      t('Applications are paused', 'Başvurular duraklatıldı'),
      t('Existing customers can still sign in.', 'Mevcut müşteriler giriş yapabilir.'),
      signIn
    );
    return `<main id="main" class="pilot-pricing">${message}</main>`;
  }
  const cards = available.map(plan => {
    const { name, id, price, startingAt, pages, seats, components } = plan;
    const features = [
      t(`${pages} status page${pages === 1 ? '' : 's'} · ${seats} team members`, `${pages} durum sayfası · ${seats} ekip üyesi`),
      t(`${components} services per page`, `Sayfa başına ${components} hizmet`),
      monitoringLimits(t, plan),
      id === 'launch' ? t('Authors can publish', 'Yazar kendi duyurusunu yayımlayabilir') : t('Templates and approval', 'Şablon ve yayın onayı'),
      'EN · TR · DE · FR · ES',
    ];
    const list = features.map((text) => `<li>${icon('check')}${text}</li>`).join('');
    const badge = id === 'team' ? `<small>${t('For teams','Ekipler için')}</small>` : '';
    return `<article class="tier tier-${id}" id="${id}" data-plan-name="${name}"><h2>${name}${badge}</h2><p>${audience(t)[id]}</p>
    <div class="amount"><span>$${price}${startingAt ? '+' : ''}</span> ${t('/ month', '/ ay')}</div>
    <ul>${list}</ul>${planAction(t, urls, id, name)}</article>`;
  });
  const finder = urls.shared ? '' : `<a class="js page-tool" href="#finder">${t('Find my plan','Paketimi bul')}</a>`;
  const links = `<div class="quick-links"><a href="#compare">${t('Compare plans','Paketleri karşılaştır')}</a>${finder}</div>`;
  let lead;
  if (urls.signup) lead = t('Apply your coupon at payment. Pay the first month by bank transfer or SWIFT before setup review. A 100% discount skips payment approval. Prices in USD per platform, before tax.',
    'Kuponunuzu ödeme adımında girin. İlk ay için havale veya SWIFT onaylandıktan sonra kurulum incelenir. %100 indirimde ödeme onayı gerekmez. Fiyatlar platform başına USD cinsindendir, vergiler hariçtir.');
  else if (urls.shared) lead = t("Applications and purchases are paused. Monthly estimates per platform in USD before tax.", "Başvuru ve satın alma duraklatıldı. Platform başına tahmini aylık fiyatlar ABD doları cinsindendir. Vergiler hariçtir.");
  else lead = t(`Invite-only access. Try any plan for ${trialDays} days after approval. Estimated monthly prices per platform domain in USD, before tax.`,`Davetle katılım. Her pakette onaydan sonra ${trialDays} gün ücretsiz deneme. Tahmini aylık fiyatlar platform alan adı başına ABD doları cinsindendir. Vergiler hariçtir.`);
  return `<main id="main" class="pilot-pricing">${intro(t('Plans &amp; <em>pricing.</em>', 'Paketler ve <em>fiyatlar.</em>'), lead,links)}
    <div class="wrap inset"><div class="tiers">${cards.join('')}</div>${pilotTools(t,urls,trial(t,urls.signup,urls.shared),available)}</div>
    ${closing(t, urls, false)}</main>`;
}
function benefits(t) {
  return [
    ['globe', t('Your address and identity','Adresiniz ve markanız'),
      t('Choose one of four themes and use your domain, logo and accent color. Keep customers informed even when they cannot sign in to your app.',
        'Dört temadan birini seçin. Kendi alan adınızı, logonuzu ve vurgu renginizi kullanın. Uygulamanıza giriş yapılamasa da müşterilerinize bilgi verin.')],
    ['feather', t('Maintenance and incidents','Bakım ve olay duyuruları'),
      t('Prepare maintenance updates in advance. Explain the impact on each service in the languages your customers use.',
        'Bakım duyurularını önceden hazırlayın. Hangi hizmetin nasıl etkilendiğini müşterilerinizin kullandığı dillerde anlatın.')],
    ['history', t('A history people can search','Filtrelenebilir geçmiş'),
      t('Visitors can explore incidents by service and date. Connect other tools to your public JSON status feed.',
        'Ziyaretçiler geçmiş olayları hizmete ve tarihe göre inceleyebilir. Diğer araçlarınızı herkese açık JSON durum verisine bağlayabilirsiniz.')],
  ];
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
  const steps = [
    ['api',t('Select a service','Hizmeti seçin'),t('Start with manual updates or request a connection. Check its test and approval in Monitoring.',
      'Elle güncellemeyle başlayın veya bağlantı talep edin. Test ve onay durumunu İzleme bölümünden takip edin.')],
    ['pulse',t('Review the impact','Etkisini değerlendirin'),t('A verified source detects outages and recovery. Compare service history with your team’s findings.',
      'Doğrulanmış kaynak kesintiyi ve düzelmeyi otomatik algılar. Hizmet geçmişini ekibinizin bulgularıyla karşılaştırın.')],
    ['feather',t('Keep visitors informed','Ziyaretçilere bilgi verin'),limited(urls) ?
      t('Explain the impact and next steps in each enabled language.', 'Etkileri ve sonraki adımları her etkin dilde açıklayın.') :
      t('Explain what changed in every enabled language. Team and Scale include independent approval before publishing.',
      'Gelişmeleri etkin dillerin tümünde paylaşın. Team ve Scale paketlerinde yayın öncesi bağımsız onay gerekir.')],
  ];
  return `<section id="publishing" class="wrap reasons" aria-labelledby="publishing-title">
    <div><h2 id="publishing-title">${t('How publishing <em>works.</em>', 'Yayın süreci <em>nasıl işler?</em>')}</h2>
    <a class="button outline" href="${urls.faq}#q-monitoring">${t('Setup questions', 'Kurulum soruları')}</a></div>
    <div>${steps.map(([symbol,title,body]) => `<article>${icon(symbol)}<h3>${title}</h3><p>${body}</p></article>`).join('')}</div>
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
    ['api', t('My measurements stopped', 'Ölçümlerim kesildi'),
      t('Unknown time means there is too little data to determine service health. Check the source and its last result when panel access resumes.',
        'Bilinmeyen süre, hizmet durumunu belirlemek için yeterli ölçüm olmadığını gösterir. Erişim açıldığında kaynağı ve son test sonucunu kontrol edin.'),
      `<a href="${urls.faq}#q-connection">${t('Check a connection', 'Bağlantı kontrolü')}</a>`],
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
