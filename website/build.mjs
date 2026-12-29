import { artwork } from '../src/web/artwork.mjs';
import { monitoringSection } from './monitoring.mjs';
import { livePages, featured, publishing, availability } from './release.mjs';
import { cpSync, lstatSync, chmodSync, utimesSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { icon } from './icons.mjs';
import { example } from './example.mjs';
import { identity } from './identity.mjs';
import { why, contactPage, closing } from './pages.mjs';
import { plans } from './offers.mjs';
import { applicationPlans } from '../src/domain/application-intake.mjs';
import { setupPreview } from './setup.mjs';
import { pricing } from './pricing.mjs';
import { faq, faqPage } from './questions.mjs';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const journey = process.argv.includes('--journey');
const release = process.argv.includes('--release');
const applications = release && process.argv.includes('--applications');
if (release && journey) throw new Error('Choose one destination');
const shared = process.argv.includes('--shared');
if (shared && (!release || applications)) throw new Error('Shared host requires the closed release');
// Shared maintenance has its own informational catalog and no intake links.
const offered = shared ? undefined : applicationPlans();
const paused = offered?.length === 0;
const accounts = journey || release;
const management = release ? 'https://management.uptimefinch.com' : 'http://localhost:8897';
const previewDestination = journey ? '../artifacts/journey-site' : 'dist';
const destination = shared ? '../artifacts/shared-site' : applications ? '../artifacts/applications-site' : release ? '../artifacts/release-site' : previewDestination;
rmSync(destination, { recursive: true, force: true });
mkdirSync(destination, { recursive: true });
const approvedAssets=[
  "assets/brand/guide.txt",
  "assets/brand/uptimefinch-en.jpg",
  "assets/brand/uptimefinch-logo-full.svg",
  "assets/brand/uptimefinch-logo-ink.svg",
  "assets/brand/uptimefinch-logo-light.svg",
  "assets/brand/uptimefinch-logo.png",
  "assets/brand/uptimefinch-symbol-full.svg",
  "assets/brand/uptimefinch-symbol-ink.svg",
  "assets/brand/uptimefinch-symbol-light.svg",
  "assets/brand/uptimefinch-symbol.png",
  "assets/brand/uptimefinch-tr.jpg",
  "assets/fonts/dm-sans-latin-ext-normal.woff2",
  "assets/fonts/dm-sans-latin-normal.woff2",
  "assets/fonts/dm-sans-license.txt",
  "assets/fonts/newsreader-latin-ext-italic.woff2",
  "assets/fonts/newsreader-latin-ext-normal.woff2",
  "assets/fonts/newsreader-latin-italic.woff2",
  "assets/fonts/newsreader-latin-normal.woff2",
  "assets/fonts/newsreader-license.txt",
];
for (const file of [...approvedAssets, 'site.css', 'site.js', 'pages.css', 'pages.js', ...(release ? [] : ['preview.js'])]) {
  if(!lstatSync(file).isFile()) throw new Error('Unexpected resource');
  const copy=`${destination}/${file}`;
  cpSync(file,copy);
  chmodSync(copy,0o644);
  utimesSync(copy,946684800,946684800);
}

rmSync(`${destination}/assets/uptimefinch-brand.zip`, { force: true });
execFileSync('/usr/bin/zip', ['-q','-X','-0','uptimefinch-brand.zip', ...approvedAssets.filter(path=>/^assets\/(?:brand|fonts)\//u.test(path)).map(path=>path.slice(7)).sort((a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b)))], {
  cwd: destination+'/assets', env: { LC_ALL: 'C',TZ:'UTC' },
});

const links = tr => ({
  home: tr ? 'tr.html' : 'index.html',
  why: tr ? 'neden.html' : 'why.html',
  pricing: tr ? 'fiyatlar.html' : 'pricing.html',
  faq: tr ? 'sss.html' : 'faq.html',
  contact: tr ? 'iletisim.html' : 'contact.html',
  ...Object.fromEntries(plans.map(({ id }) => [id, (tr ? 'kurulum-' : 'setup-') + id + '.html'])),
  brand: tr ? 'marka.html' : 'brand.html',
});

function destinationFor(tr,page,selected) {
  const file=links(tr)[page];
  return selected ? file.replace('.html','-'+selected+'.html') : file;
}
function header(t, tr, page,selected) {
  const urls = links(tr);
  const root = page === 'home' ? '' : urls.home;
  const nav = [
    ...(release ? [] : [['demo', 'Demo']]),
    ['monitoring', t('Monitoring', 'İzleme')],
    ['why', t('Why UptimeFinch?', 'Neden UptimeFinch?')],
    ['pricing', t('Pricing', 'Fiyatlar')],
    ['faq', t('FAQ', 'SSS')],
  ];
  const contactCurrent = page==='contact' ? ' aria-current="page"' : '';
  return `<a class="skip" href="#main">${t('Skip to content', 'İçeriğe geç')}</a>
  <header class="mast wrap${accounts?' with-account':''}">
    <a class="wordmark" href="${root || '#top'}" aria-label="${t('UptimeFinch home','UptimeFinch ana sayfa')}"><picture>${accounts ? '<source media="(max-width: 28rem)" srcset="assets/brand/uptimefinch-symbol-full.svg" width="56" height="52">' : ''}<img src="assets/brand/uptimefinch-logo-full.svg" width="265" height="52" alt="UptimeFinch"></picture></a>
    <nav id="nav" aria-label="${t('Main','Ana menü')}">
      ${nav.map(([id, label]) => `<a href="${id === 'demo' || id === 'monitoring' ? root + '#' + id : urls[id]}"${id !== 'monitoring' && page === id ? ' aria-current="page"' : ''}>${label}</a>`).join('')}
      <a class="narrow" href="${urls.brand}"${page==='brand'?' aria-current="page"':''}>${t('Brand kit', 'Marka kiti')}</a>
      <a class="${accounts?'':'narrow'}" href="${urls.contact}"${contactCurrent}>${shared ? t('Support','Destek') : t('Get in touch','İletişim')}</a>
    </nav>
    <div class="actions">
      <details class="language">
        <summary aria-label="${t('Language, English', 'Dil, Türkçe')}">${icon('globe')}${tr ? 'TR' : 'EN'}${icon('chevron')}</summary>
        <div class="options">
          ${[false, true].map((turkish) => `<a hreflang="${turkish?'tr':'en'}" lang="${turkish?'tr':'en'}" href="${destinationFor(turkish,page,selected)}" ${tr===turkish?'aria-current="page"':''}>${turkish?'Türkçe':'English'}${tr===turkish?icon('check'):''}</a>`).join('')}
        </div>
      </details>
      ${accounts ? `<a class="button compact account-link" href="${management}/signin?lang=${t('en','tr')}">${shared ? t('Access','Erişim') : t('Sign in','Giriş yap')}</a>` :
        `<a class="button compact" href="${urls.contact}"${contactCurrent}>${t('Get in touch','Bize ulaşın')}</a>`}
      <button class="narrow menu-toggle js" aria-controls="nav" aria-expanded="false" aria-label="${t('Menu','Menü')}">${icon('menu')}${icon('close')}</button>
    </div>
  </header>`;
}

function tour(t, urls) {
  const steps = [
    ['pulse',t('Identify the affected service', 'Etkilenen hizmeti belirtin'),
      t('A file upload can fail while the rest of your app works. Show customers exactly which service is affected.', 'Dosya yükleme aksasa da uygulamanızın kalanı çalışabilir. Hangi hizmetin etkilendiğini açıkça gösterin.')],
    ['feather', t('Publish a clear update','Açık bir duyuru paylaşın'),
      t('Review the impact in plain language. Share what people can still do, and give them a time for the next update.', 'Etkilenen işlemleri sade bir dille anlatın. Kullanıcıların neler yapabildiğini ve bir sonraki duyurunun saatini belirtin.')],
    urls.release ? ['check', t('Confirm the recovery','Çözümü duyurun'),
      t('Post a resolution on the same page. Include the time of recovery and tell customers if they need to retry.', 'Çözümü aynı sayfada yayımlayın. Hizmetin ne zaman düzeldiğini ve kullanıcının işlemi tekrarlaması gerekip gerekmediğini yazın.')] :
    ['bell',t('Preview a subscriber email','Abone e-postasını önizleyin'),
      t('Choose services to see a sample message when uploads recover. This preview sends no email.', 'Yükleme sorunu çözüldüğünde abonelere nasıl bilgi verileceğini görmek için hizmet seçin. Bu önizleme e-posta göndermez.')],
  ];
  return `<section id="how" class="tour wrap" aria-labelledby="tour-title">
    <div>
      <p class="overline">${t('How it works','Nasıl çalışır?')}</p>
      <h2 id="tour-title">${t('From first report <br>to <em>all clear.</em>','İlk bildirimden <br><em>çözüme kadar.</em>')}</h2>
      <div class="steps">
        ${steps.map(([name,title,body],i)=>`<details name="steps" ${i===0?'open':''}>
          <summary>${icon(name)}${title}${icon('plus')}</summary><p>${body}</p>
        </details>`).join('')}
      </div>
      <a class="more" href="${urls.why}">${t('Why UptimeFinch?', 'Neden UptimeFinch?')}</a>
    </div>
    <div class="desk" aria-live="polite">
      <article class="note">
        <div class="postmark">${icon('pulse')}${t('First report','İlk bildirim')}<time>10:05 UTC</time></div>
        <h3>${t('Uploads are slow.','Yüklemeler yavaşladı.')}</h3>
        <p>${t('Uploading a file takes longer than usual. Existing files still open normally.', 'Dosya yüklemek normalden uzun sürüyor. Mevcut dosyalar sorunsuz açılıyor.')}</p>
        <div class="reading">${icon('web')}${t('Web app','Web uygulaması')} <b>${t('Operational','Çalışıyor')}</b></div>
        <div class="reading">${icon('cloud')}${t('File uploads','Dosya yükleme')} <b class="warn">${t('Degraded','Yavaşladı')}</b></div>
      </article>
      <article class="note">
        <div class="postmark">${icon('feather')}${t('Public update','Durum duyurusu')}<time>10:10 UTC</time></div>
        <h3>${t('We’re investigating.','Sorunu inceliyoruz.')}</h3>
        <p>${t('You can still view and share files. If an upload is in progress, leave the window open while it finishes.', 'Dosyalarınızı görüntüleyebilir ve paylaşabilirsiniz. Devam eden bir yüklemeniz varsa tamamlanana kadar pencereyi açık tutun.')}</p>
        <div class="note-foot">${t('Next update by 10:40 UTC', 'Sonraki duyuru en geç 10:40 UTC')}</div>
      </article>
      <article class="note">
        <div class="postmark">${icon('mail')}${urls.release ? t('Resolution','Çözüm') : t('Subscriber email','Abone e-postası')}<time>10:32 UTC</time></div>
        <h3>${t('Uploads are back to normal.','Yüklemeler normale döndü.')}</h3>
        <p>${t('We verified that files are uploading at normal speed again. No action is needed.', 'Dosyaların yeniden normal hızda yüklendiğini doğruladık. Herhangi bir işlem yapmanız gerekmiyor.')}</p>
        <div class="note-foot">${t('File uploads','Dosya yükleme')}</div>
      </article>
    </div>
  </section>`;
}

function showThemes(t) {
  const themes = [
    ['layers', t('Layers', 'Katmanlar')],
    ['comic', t('Is it just me?', 'Sadece bende mi?')],
    ['desktop', t('Desktop 95', 'Masaüstü 95')],
    ['xray', t('X-ray', 'Röntgen')],
  ];
  return `<section class="wrap themes">
    <h2>${t('One status page, four looks.', 'Bir durum sayfası, dört tema.')}</h2>
    <p>${t('Choose a theme and preview it with your logo, accent color and services before publishing.', 'Temanızı seçin. Yayımlamadan önce logonuz, vurgu renginiz ve hizmetlerinizle nasıl göründüğünü inceleyin.')}</p>
    <ul>${themes.map(([id, name])=>`<li><div aria-hidden="true">${artwork[id].replaceAll('dots','theme-dots')}</div>${name}</li>`).join('')}</ul>
  </section>`;
}

function landing(t, urls) {
  return `<main id="main">
    <section class="hero wrap" aria-labelledby="headline">
      <div class="cover-comic">
        <div class="bubble">${t('Is it just<br>me?', 'Sadece<br>bende mi?')}</div>
        ${artwork.comic}
      </div>
      <div class="cover-copy">
        <p class="overline">${t('Service monitoring &amp; communication', 'Hizmet izleme ve iletişim')}</p>
        <h1 id="headline">${t('Status pages,<br>clear as day.', 'Durum sayfaları,<br>sade ve net.')}</h1>
        <p>${t('Monitor your services automatically. When something goes wrong, show customers what’s affected and what they can still do.', 'Hizmetlerinizi otomatik izleyin. Bir sorun çıktığında hangi hizmetlerin etkilendiğini ve müşterilerinizin neler yapabileceğini açıklayın.')}</p>
        <div class="hero-actions">
          ${release ? `<a class="button" href="#publishing">${t('How it works', 'Nasıl çalışır?')}</a>` : `<a class="button" href="#demo">${icon('play')}${t('Explore demo','Demoyu dene')}</a>`}
          ${paused ? '' : `<a class="button outline" href="${urls.pricing}">${t('View plans','Paketleri gör')}</a>`}
        </div>
      </div>
    </section>
    ${release ? '' : example(t)}
    ${monitoringSection(t, urls)}
    ${showThemes(t)}
    ${release ? publishing(t, urls) + featured(t,urls) : tour(t,urls) + faq(t,urls)}
    ${closing(t, urls)}
  </main>`;
}

const renderers = { home: landing, why, pricing, faq: faqPage, contact: contactPage, brand: identity };

function render(tr, page,selected) {
  const t = (en, turkish) => tr ? turkish : en;
  const lang = t('en','tr');
  const urls = links(tr);
  const plan = plans.find(({ id }) => id === page);
  urls.local = journey;
  urls.release = release;
  urls.shared = shared;
  urls.selected = selected;
  if (release) {
    urls.defaultTopic = 'general';
    urls.signin = id => `${management}/signin?${id ? 'plan=' + id + '&amp;' : ''}lang=${lang}`;
  }
  urls.invite = id=>destinationFor(tr,'contact',id);
  urls.applicationPlans = offered;
  if (journey || applications) urls.signup = id => `${management}/signup?plan=${id}&amp;lang=${lang}`;
  const [title, description] = plan ? [
    t(`${plan.name} setup preview`, `${plan.name} kurulum önizlemesi`),
    t('See the steps from account verification to a private workspace.', 'Hesap doğrulamasından özel çalışma alanına kadar tüm adımları inceleyin.'),
  ] : {
    home: [t('Service monitoring and status pages', 'Hizmet izleme ve durum sayfaları'),
      t('Monitor HTTP and HTTPS, response times and real traffic. Share service history and incident updates on your domain.', 'HTTP ve HTTPS erişimini, yanıt sürelerini ve gerçek trafiği izleyin. Hizmet geçmişini ve olay duyurularını kendi alan adınızda paylaşın.')],
    why: [t('Why UptimeFinch?', 'Neden UptimeFinch?'),
      t('Choose HTTP/HTTPS checks, real traffic monitoring or manual updates for each service.', 'Her hizmet için HTTP/HTTPS kontrolü, gerçek trafik izleme veya elle güncelleme seçin.')],
    pricing: [t('Plans and pricing','Paketler ve fiyatlar'),
      paused ? t('New applications are paused.', 'Yeni başvurular duraklatıldı.') :
      t('Compare services, HTTP/HTTPS targets, traffic series, archive and team limits.', 'Hizmet, HTTP/HTTPS hedefi, trafik serisi, arşiv ve ekip sınırlarını karşılaştırın.')],
    faq: [t('Frequently asked questions','Sık sorulan sorular'),
      t('Explore automatic monitoring, service history, publishing and plans.', 'Otomatik izleme, hizmet geçmişi, yayın ve paketler hakkında bilgi alın.')],
    contact: shared ? [t('Access and support','Erişim ve destek'), t('Applications and contact requests are paused.', 'Başvuru ve iletişim talepleri duraklatıldı.')] : [t('Contact','İletişim'),
      paused ? t('Contact HodeTech about your existing UptimeFinch service.', 'Mevcut UptimeFinch hizmetiniz için HodeTech ekibine ulaşın.') :
      t('Contact HodeTech about UptimeFinch plans, pilots and migration.', 'UptimeFinch paketleri, pilot kullanım ve geçiş için HodeTech ekibine ulaşın.')],
    brand: [t('Brand kit','Marka kiti'),
      t('Download the UptimeFinch logo and explore the visual identity.', 'UptimeFinch logosunu indirin ve görsel kimliği inceleyin.')],
  }[page];
  const interior = !['home', 'brand'].includes(page);
  const canonical = page === 'home' && !tr ? '' : urls[page];
  return `<!doctype html>
<html lang="${lang}" id="top">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>UptimeFinch — ${title}</title>
  <meta name="description" content="${description}">
  <meta name="color-scheme" content="light">
  <meta name="theme-color" content="#ded4f6">
  ${release && !shared?`<link rel="canonical" href="https://uptimefinch.com/${canonical}">`:'<meta name="robots" content="noindex">'}
  <meta property="og:title" content="UptimeFinch — ${title}">
  <meta property="og:description" content="${description}">
  <meta property="og:image" content="${release?'https://uptimefinch.com/':''}assets/brand/uptimefinch-${lang}.jpg">
  <link rel="alternate" hreflang="en" href="${destinationFor(false,page,selected)}">
  <link rel="alternate" hreflang="tr" href="${destinationFor(true,page,selected)}">
  <link rel="icon" href="assets/brand/uptimefinch-symbol-full.svg" type="image/svg+xml">
  <link rel="preload" href="assets/fonts/dm-sans-latin-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="site.css">
  <link rel="stylesheet" href="pages.css">
  <script defer src="site.js"></script>
${!release && page==='home' ? '<script defer src="preview.js"></script>' : ''}
${['faq','pricing','why','contact'].includes(page) && !(release && page==='why') && !(shared && ['pricing','contact'].includes(page)) ? '  <script defer src="pages.js"></script>' : ''}
</head>
<body class="${interior ? 'interior' : page}" data-page="${page}">
  ${header(t,tr,page,selected)}
  ${plan ? setupPreview(t, urls, plan) : (shared && page === 'contact' ? availability : release && livePages[page] || renderers[page])(t,urls)}
  <footer><div class="wrap">
    <a class="wordmark" href="${page === 'home' ? '#top' : urls.home}"><img src="assets/brand/uptimefinch-logo-light.svg" width="265" height="52" alt="UptimeFinch"></a>
    <span>© 2026 HodeTech</span>
    <nav aria-label="${t('Footer', 'Alt menü')}">
      <a href="${urls.home}#monitoring">${t('Monitoring','İzleme')}</a>
      <a href="${urls.why}">${t('Why UptimeFinch?', 'Neden UptimeFinch?')}</a>
      <a href="${urls.pricing}">${t('Pricing', 'Fiyatlar')}</a>
      <a href="${urls.faq}">${t('FAQ', 'SSS')}</a>
      <a href="${urls.contact}">${shared ? t('Support','Destek') : t('Contact','İletişim')}</a>
      <a href="${urls.brand}">${t('Brand kit','Marka kiti')}</a>
    </nav>
  </div></footer>
</body>
</html>`;
}

for (const tr of [false, true]) {
  for (const [page, file] of Object.entries(links(tr))) {
    if (plans.some(plan => plan.id === page) && (release || !offered.includes(page))) continue;
    const html = render(tr, page);
    writePage(file, html);
    if (release && !shared && page==='contact') {
      for (const {id} of plans) {
        if (offered && !offered.includes(id)) continue;
        writePage(destinationFor(tr, page, id), render(tr, page, id));
      }
    }
  }
}

function writePage(file, html) {
  if (
    release &&
    /#demo|manual-demo|preview\.js|2026-06-12|\.test\b|localhost|mailto:|private test|test verisi|kapalı test|kurulum önizlemesi/iu.test(
      html
    )
  )
    throw new Error('Development copy in ' + file);
  writeFileSync(`${destination}/${file}`, html);
}
