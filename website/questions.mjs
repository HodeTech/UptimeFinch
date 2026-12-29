import { monitoringQuestions } from './monitoring.mjs';
import { trialDays, plans } from './offers.mjs';
import { icon } from './icons.mjs';
import { intro, closing } from './pages.mjs';

function trialAnswer(t, local) {
  return local ? t(`Choose an available plan for a ${trialDays}-day trial. The trial starts once your approved workspace is ready. Changing your email or plan does not restart it for the same customer and platform. No automatic payment.`, `Başvuruya açık paketlerde ${trialDays} gün ücretsiz deneme hakkınız var. Süre, onaylanan çalışma alanınız hazır olduğunda başlar. E-posta veya paket değiştirmek aynı müşteriye aynı platform için yeni bir deneme hakkı vermez. Otomatik ödeme alınmaz.`) :
        t(`Every plan includes one ${trialDays}-day trial per platform starting at approval. No automatic charge.`,`Tüm paketlerde platform başına onayla başlayan tek seferlik ${trialDays} gün deneme vardır. Otomatik ödeme alınmaz.`);
}

function accessAnswer(t, local) {
  if (local) return t('Choose a plan on the pricing page and use a fictional .test address to create your account. Existing users can sign in from the top of the page.', 'Fiyatlar sayfasında bir paket seçin ve .test uzantılı örnek bir e-posta adresiyle hesap oluşturun. Hesabınız varsa sayfanın üstünden giriş yapabilirsiniz.');
  return t('Explore setup from the pricing page.', 'Fiyatlar sayfasından kurulum adımlarını inceleyin.');
}

export function publishingQuestions(t, limited = false) {
  return [
    ['manual', t('Can I add services without connecting monitoring?', 'İzleme bağlantısı olmadan hizmet ekleyebilir miyim?'),
      t('Yes. Enter a name for the first service and choose Manual updates. Use Add service for the next one. Your team posts updates until monitoring is connected. Choose additional languages only if you can provide updates in them.',
        'Evet. İlk hizmetin adını yazıp Elle güncelleme seçin. Diğerleri için Hizmet ekle düğmesini kullanın. İzleme bağlanana kadar duyuruları ekibiniz yayımlar. Yalnızca duyuru hazırlayabileceğiniz dilleri ekleyin.')],
    ['approval', t('Who approves an incident or maintenance notice?', 'Olay veya bakım duyurusunu kim onaylar?'),
      limited ? t('Approval rules depend on your plan. When review is required, another team member publishes the approved text.',
        'Onay kuralları paketinize bağlıdır. Onay gereken paketlerde onaylı metni ekipten başka biri yayımlar.') :
      t('On Launch, authors with publishing access can publish their own submissions. Team and Scale provide templates and require independent review. A team member other than the author publishes the approved version.',
        'Launch paketinde yayın yetkisi olan yazar kendi gönderisini yayımlayabilir. Team ve Scale paketlerinde şablon kullanabilirsiniz. Bağımsız onay gerekir ve onaylanan sürümü yazardan başka biri yayımlar.')],
    ['branding', t('How can I customize the page?', 'Sayfanın görünümünü nasıl özelleştirebilirim?'),
      limited ? t('Choose from four themes. Preview your logo, accent color and service groups on mobile and desktop. You can restore the previous appearance.',
        'Dört temadan birini seçin. Logonuzu, vurgu renginizi ve hizmet gruplarınızı telefon ve masaüstü görünümlerinde inceleyin. Önceki görünüme dönebilirsiniz.') :
      t('Choose from four themes. Preview your logo, accent color and service groups on mobile and desktop. You can restore the previous appearance. Maintain a shared theme on Team or individual page designs on Scale.',
        'Dört temadan birini seçin. Logonuzu, vurgu renginizi ve hizmet gruplarınızı telefon ve masaüstü görünümlerinde inceleyin. Önceki görünüme dönebilirsiniz. Team ile ortak tema, Scale ile sayfaya özel tasarım kullanabilirsiniz.')],
    ['archive', t('Can I look up a past incident?', 'Geçmiş bir olayı bulabilir miyim?'),
      t('Filter the history by service and date. Select a report to read its updates. Planned maintenance appears separately from measured outages.',
        'Geçmişi hizmete ve tarihe göre filtreleyin. Gelişmeleri okumak için ilgili kaydı açın. Planlı bakım ve ölçülen kesinti ayrı gösterilir.')],
    ['feed', t('Can I use service status in another tool?', 'Hizmet durumunu başka bir araçta kullanabilir miyim?'),
      t('Use the public JSON status feed for the published service state. It does not expose private monitoring settings.',
        'Yayımlanan hizmet durumunu herkese açık JSON verisinden alabilirsiniz. Özel izleme ayarları paylaşılmaz.')],
  ];
}

function questions(t, { local, release, applicationPlans }) {
  const paused = applicationPlans?.length === 0;
  const hold = t('New applications and trials are paused.', 'Yeni başvurular ve denemeler duraklatıldı.');
  return [
    [t('Getting started', 'Başlangıç'), [
      ['access', t('How do I get access?', 'Nasıl erişim alabilirim?'),
        paused ? hold : accessAnswer(t, local)],
      ['languages',t('Which languages can visitors use?', 'Ziyaretçiler hangi dilleri kullanabilir?'),t('Every plan includes English, Turkish, German, French and Spanish. Select the ones you need and enter an update in each selected language.', 'Her pakette Türkçe, İngilizce, Almanca, Fransızca ve İspanyolca bulunur. İhtiyacınız olan dilleri seçin ve duyurunuzu her dilde yazın.')],
      ['domain', t('Can I use my own domain?', 'Kendi alan adımı kullanabilir miyim?'),
        local ? t('Use a fictional domain such as example.test. The local preview does not change your DNS or publish on the internet.', 'example.test gibi örnek bir alan adı kullanın. Yerel önizleme DNS ayarlarınızı değiştirmez ve internette yayın yapmaz.') :
        t('Each plan supports a custom address such as status.example.com. The setup process verifies domain ownership and HTTPS before customers are directed there.', 'Tüm paketler status.example.com gibi özel bir adresi destekler. Kullanıcılar yönlendirilmeden önce alan adı sahipliği ve HTTPS erişimi doğrulanır.')],
      ['setup', t('What do I need to integrate?', 'Entegrasyon için ne gerekiyor?'),
        t('Start with a list of services that customers recognize. For each one, decide whether your team will publish manually, check an HTTP endpoint or provide aggregated measurements.', 'Müşterilerin tanıdığı hizmetleri listeleyin. Her hizmet için elle duyuru yayımlama, HTTP kontrolü veya toplu ölçüm gönderme yöntemlerinden birini belirleyin.')],
      ['review', t('What happens after I submit my setup?', 'Kurulumu gönderdikten sonra ne olacak?'),
        local ? t('Follow the review or edit your application in the Management Portal. Notifications go to the private test inbox. This test sends no real email.', 'Başvurunuzu Yönetim Panelinden takip edebilir veya düzenleyebilirsiniz. Bildirimler özel test kutusuna gider. Gerçek e-posta gönderilmez.') :
        t('Our team will check ownership and your service settings. During review you can track and edit your application. Check the portal for updates or requested corrections. Publishing on your domain requires separate DNS and HTTPS checks.', 'Ekibimiz sahiplik ve hizmet ayarlarınızı kontrol edecek. İnceleme sırasında başvurunuzu takip edip düzeltebileceksiniz. Değişiklik taleplerini panelde görebilirsiniz. Kendi alan adınızda yayın için ayrıca DNS ve HTTPS kontrolleri gerekir.')],
      ['migration', t('Can I move an existing status page?', 'Mevcut durum sayfamı taşıyabilir miyim?'),
        t('We can assess your current provider, public history and subscription consent with you. Send approximate volumes first. Subscriber lists and credentials should stay out of the initial request.', 'Mevcut sağlayıcınızı, duyuru geçmişini ve abonelik izinlerini birlikte değerlendirebiliriz. İlk görüşme için yaklaşık sayılar yeterli. Abone listelerini ve giriş bilgilerini göndermeyin.')],
    ]],
    monitoringQuestions(t,{local,release}),
    [t('Service status','Hizmet durumu'), [
      ...publishingQuestions(t, applicationPlans?.length < plans.length),
      ['availability', t('Can customers read updates if my app goes down?', 'Uygulamam çalışmazsa müşteriler duyuruları okuyabilir mi?'),
        t('Yes. The public page runs separately from your app and its sign-in. People can read the last published update without a product account.', 'Evet. Herkese açık durum sayfası, uygulamanızdan ve giriş sisteminizden bağımsız çalışır. Son duyuruyu okumak için ürün hesabı gerekmez.')],
      ['gap', t('What happens when measurements stop?', 'Ölçümler kesilirse ne olur?'),
        t('Missing measurements leave the service “Unknown”. Visitors can still read the latest report.', 'Ölçüm kesildiğinde hizmet “Bilinmiyor” olarak işaretlenir. Ziyaretçiler son duyuruyu okumaya devam edebilir.')],
      ['bars', t('How do I read the history bars?', 'Geçmiş çubuklarını nasıl okurum?'),
        t('Each bar shows the worst observed state in one UTC day. Select a bar for its date and status. The example shows 90 days on large screens and 30 on small ones.', 'Her çubuk bir UTC gününde gözlenen en olumsuz durumu gösterir. Tarihi ve durumu görmek için çubuğu seçin. Örnekte geniş ekranlarda 90, dar ekranlarda 30 gün gösterilir.')],
      ['recovery', t('Why is a bar still amber after recovery?', 'Hizmet düzelince çubuk neden sarı kalıyor?'),
        t('The service label shows the current state. A day with a slowdown keeps its warning in history even if the service has already recovered.', 'Hizmet etiketi güncel durumu gösterir. Hizmet normale dönse bile o gün yaşanan yavaşlama geçmişte görünür kalır.')],
    ]],
    [t('Notifications','Bildirimler'), [
      ['scope', t('Can subscribers choose which updates they get?', 'Aboneler alacakları bildirimleri seçebilir mi?'),
        t('Subscriber email is paused. Choose services in the demo to preview a message. The demo collects no addresses and sends no email.', 'Abone e-postaları kapalı. Örnek mesajı görmek için demoda hizmet seçin. Demo adres toplamaz ve e-posta göndermez.')],
      ['unsubscribe', t('How do people stop emails?', 'E-postalar nasıl durdurulur?'),
        t('Subscribers can manage preferences or unsubscribe via a personal link without signing in to your product. Delivery is paused.', 'Aboneler kişisel bağlantı üzerinden ürününüze giriş yapmadan tercihlerini değiştirebilir veya ayrılabilir. Gönderim şu anda kapalı.')],
      ['sample', t('Does the demo send a message?', 'Demo e-posta gönderir mi?'),
        t('No. All incidents and emails in the demo are fictional. Choose services to see a preview in your browser.', 'Hayır. Demodaki olaylar ve e-postalar örnektir. Hizmetleri seçerek tarayıcınızda bir önizleme görebilirsiniz.')],
    ]],
    [paused ? t('Pricing','Fiyatlar') : t('Pricing and pilots','Fiyatlar ve pilot kullanım'), [
      ['plan', t('How do I choose a plan?', 'Hangi paketi seçmeliyim?'),
        paused ? hold : t('Use the plan finder to check page, team, service, HTTP/HTTPS and traffic limits. Contact us if you need custom capacity.', 'Paket seçimi aracında sayfa, ekip, hizmet, HTTP/HTTPS ve trafik sınırlarını karşılaştırın. Özel kapasite için bize yazın.')],
      ['trial', t('Is a trial available?', 'Deneme süresi var mı?'),
        paused ? hold : trialAnswer(t, local)],
      ['terms', t('Are the prices final?', 'Fiyatlar kesinleşti mi?'),
        t('These are proposed monthly prices in USD per platform domain before tax. We confirm the plan, scope and any additional costs in writing. This site does not take payments.', 'Platform alan adı başına aylık ön fiyatları vergiler hariç ABD doları olarak gösteriyoruz. Paket, kapsam ve ek maliyetleri yazılı olarak netleştiriyoruz. Bu sitede ödeme alınmaz.')],
    ]],
  ];
}

function row([key, question, answer]) {
  return `<details id="q-${key}"><summary>${question}${icon('plus')}</summary><p>${answer}</p></details>`;
}

export function faq(t, urls) {
  const items = questions(t, urls).flatMap(([, entries]) => entries);
  const featured = ['monitoring','availability','gap','bars','scope','trial','access'];
  return `<section id="faq" class="wrap faq" aria-labelledby="faq-title">
    <div><h2 id="faq-title">${t('Common <br><em>questions.</em>', 'Sık sorulan <br><em>sorular.</em>')}</h2>
    <a class="more" href="${urls.faq}">${t('View all questions', 'Tüm sorular')}</a></div>
    <div>${featured.map(id=>row(items.find(([key])=>key===id))).join('')}</div>
  </section>`;
}

function faqIntro(t, urls) {
  if (urls.shared || urls.applicationPlans?.length === 0)
    return t('Applications are paused. Find answers about setup, monitoring, publishing and plans.', 'Başvurular duraklatıldı. Kurulum, izleme, yayın ve paketlerle ilgili sorularınızı arayın.');
  if (urls.release && !urls.signup)
    return t('Invite-only access · Find answers about setup, monitoring, publishing and plans.', 'Davetle katılım · Kurulum, izleme, yayın ve paketlerle ilgili sorularınızı arayın.');
  return t('Explore automatic monitoring, publication and plan limits.', 'Otomatik izleme, yayın ve paket sınırlarını inceleyin.');
}

export function faqPage(t, urls, sections = questions(t, urls)) {
  return `<main id="main">
    ${intro(t('Common <em>questions.</em>', 'Sık sorulan <em>sorular.</em>'),
      faqIntro(t, urls))}
    <div class="wrap inset answers">
      <div class="lookup js page-tool">
        <label class="search-box">${icon('search')}<input type="search" aria-label="${t('Search questions and answers','Sorularda ve yanıtlarda ara')}" placeholder="${t('Search questions and answers','Sorularda ve yanıtlarda ara')}"></label>
        <div role="group" class="pills" aria-label="${t('Topics', 'Konular')}">
          ${[t('All','Tümü'),...sections.map(([name])=>name)].map((name,i)=>`<button aria-pressed="${!i}">${name}</button>`).join('')}
        </div>
        <p class="count" role="status"></p>
        <button class="more clear" hidden>${t('Clear search and filters', 'Aramayı ve filtreleri temizle')}</button>
      </div>
      ${sections.map(([name,items])=>`<section class="faq"><h2>${name}</h2><div>${items.map(row).join('')}</div></section>`).join('')}
      ${urls.applicationPlans?.length === 0 ? '' : `<a class="more" href="${urls.pricing}#compare">${t('Compare plans', 'Paketleri karşılaştırın')}</a>`}
    </div>
    ${closing(t, urls, false)}
  </main>`;
}
