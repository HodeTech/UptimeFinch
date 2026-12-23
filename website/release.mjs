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
    <ul>${list}</ul><a href="${urls.signup ? urls.signup(id) : urls.invite(id)}" class="button outline">${urls.signup ? t('Apply for a trial', 'Denemeye başvur') : t('Request an invite', 'Davet iste')} · ${name}</a>
    <a class="invited" href="${urls.signin(id)}">${t(`Sign in with ${name}`, `${name} ile giriş yap`)} →</a></article>`;
  });
  const links = `<div class="quick-links"><a href="#compare">${t('Compare plans','Paketleri karşılaştır')}</a><a class="js" href="#finder">${t('Find my plan','Paketimi bul')}</a></div>`;
  const lead = t(`Invite-only access. Try any plan for ${trialDays} days after approval. Estimated monthly prices per platform domain in USD, before tax.`,`Davetle katılım. Her pakette onaydan sonra ${trialDays} gün ücretsiz deneme. Tahmini aylık fiyatlar platform alan adı başına ABD doları cinsindendir. Vergiler hariçtir.`);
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

// The public product records notices, not continuous measurements.
export function manualDemo(t) {
  const scenarios = [
    [
      t('Maintenance', 'Bakım'),
      'maintenance',
      t('Scheduled maintenance', 'Planlı bakım'),
      '09:00',
      t(
        'File uploads will pause for ten minutes at 10:00 UTC. Existing files will remain available.',
        'Saat 10.00 UTC’de dosya yüklemeye on dakika ara verilecek. Mevcut dosyalara erişebileceksiniz.'
      ),
    ],
    [
      t('Incident', 'Olay'),
      'incident',
      t('Partial disruption', 'Kısmi aksama'),
      '10:10',
      t(
        'Uploads are still delayed. You can open and share existing files. Next update by 10:40 UTC.',
        'Yeni dosyaların yüklenmesi hâlâ gecikiyor. Mevcut dosyaları açabilir ve paylaşabilirsiniz. Bir sonraki duyuru en geç 10.40 UTC’de.'
      ),
    ],
    [
      t('Resolved', 'Çözüldü'),
      'resolved',
      t('Uploads restored', 'Dosya yükleme normale döndü'),
      '10:32',
      t(
        'Uploads are back to normal. Queued transfers will finish automatically.',
        'Dosyalar yeniden normal hızda yükleniyor. Sıradaki aktarımlar otomatik olarak tamamlanacak.'
      ),
    ],
  ];
  const reports = scenarios.map(
    (
      [name, kind, heading, time, detail],
      i
    ) => `<div class="report" data-kind="${kind}" data-label="${name}" ${i === 2 ? '' : 'hidden'}>
    <div class="badge">${icon(['tune', 'alert', 'check'][i])}</div>
    <div><h2>${heading}</h2><p>${t('Example · Manual update', 'Örnek · Manuel duyuru')} · ${t('12 Jun', '12 Haz')} 2026, ${time} UTC</p></div>
    <p class="explanation">${detail}</p></div>`
  );
  const services = [
    ['api', 'API', t('No report', 'Bildirim yok'), 'none'],
    ['web', t('Web app', 'Web uygulaması'), t('Resolved', 'Çözüldü'), 'resolved'],
    ['cloud', t('File uploads', 'Dosya yükleme'), t('Resolved', 'Çözüldü'), 'resolved'],
  ];
  const calendar = t('30-day notice calendar', '30 günlük duyuru takvimi');
  const date = new Intl.DateTimeFormat(t('en-GB', 'tr-TR'), {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
  const marks = { 3: 'maintenance', 11: 'incident', 12: 'resolved', 23: 'resolved', 29: 'incident' };
  const labels = Object.fromEntries(scenarios.map(([label, kind]) => [kind, label]));
  labels.none = t('No report', 'Bildirim yok');
  const days = Array.from({ length: 30 }, (_, i) => {
    const day = new Date(Date.UTC(2026, 5, 12 - (29 - i)));
    const kind = marks[i] ?? 'none';
    const label = date.format(day) + ' · ' + labels[kind];
    return `<li data-kind="${kind}" title="${label}"><time class="sr" datetime="${day.toISOString().slice(0, 10)}">${date.format(day)} · <span>${labels[kind]}</span></time></li>`;
  });
  return `<section class="demo manual-demo" id="demo" aria-label="${t('Example status page', 'Örnek durum sayfası')}">
    <div class="demo-content">
      <div class="summary"><div aria-live="polite" aria-atomic="true" class="reports">${reports.join('')}</div>
      <a class="follow" href="#how" aria-label="${t('How it works', 'Nasıl çalışır?')}">${icon('feather')}${t('How it works', 'Nasıl çalışır?')}</a></div>
      ${services.map(([glyph, name, label, kind]) => `<div class="service"><div class="row"><h3>${icon(glyph)}${name}</h3><span class="state" data-kind="${kind}">${label}</span></div></div>`).join('')}
      <ol class="days" role="list" aria-label="${calendar}">${days.join('')}</ol>
      <div class="scale">
        <span>${calendar} · ${t('14 May – 12 Jun', '14 May – 12 Haz')} 2026 UTC</span>
        <span class="legend">${scenarios.map(([label, kind]) => `<span data-kind="${kind}">${label}</span>`).join('')}</span>
      </div><p class="calendar-note">${t('Marks show example reports. A blank day means no report. An incident stays marked if resolved the same day.', 'İşaretler örnek duyuruları gösterir. Boş günlerde duyuru yoktur. Aynı gün çözülen olayların işareti kalır.')}</p>
    </div>
    <div class="controls js"><strong>${icon('tune')}${t('Explore the timeline', 'Olayın akışı')}</strong><div class="scenarios" role="group" aria-label="${t('Select a report', 'Duyuru seçin')}">
      ${scenarios.map(([name], i) => `<button type="button" aria-pressed="${i === 2}">${name}</button>`).join('')}
    </div></div>
  </section>`;
}
