import { trialDays } from './offers.mjs';
import { icon } from './icons.mjs';
import { intro, closing } from './pages.mjs';

function accessAnswer(t, local, release) {
  if (local) return t('Choose a plan on the pricing page and use a fictional .test address to create your account. Existing users can sign in from the top of the page.', 'Fiyatlar sayfasında bir paket seçin ve .test uzantılı örnek bir e-posta adresiyle hesap oluşturun. Hesabınız varsa sayfanın üstünden giriş yapabilirsiniz.');
  if (!release) return t('Explore setup from the pricing page.', 'Fiyatlar sayfasından kurulum adımlarını inceleyin.');
  return t('Choose a plan and verify your email in the Management Portal. Set up your authenticator, then follow the setup guide.', 'Paketinizi seçin ve Yönetim Panelinde e-postanızı doğrulayın. Kimlik doğrulayıcıyı kurduktan sonra sihirbazı izleyin.');
}

function questions(t, local, release) {
  return [
    [t('Getting started', 'Başlangıç'), [
      ['access', t('How do I get access?', 'Nasıl erişim alabilirim?'),
        accessAnswer(t, local, release)],
      ['languages',t('Which languages can visitors use?', 'Ziyaretçiler hangi dilleri kullanabilir?'),t('Every plan includes English, Turkish, German, French and Spanish. Select the ones you need and enter an update in each selected language.', 'Her pakette Türkçe, İngilizce, Almanca, Fransızca ve İspanyolca bulunur. İhtiyacınız olan dilleri seçin ve duyurunuzu her dilde yazın.')],
      ['domain', t('Can I use my own domain?', 'Kendi alan adımı kullanabilir miyim?'),
        local ? t('Use a fictional domain such as example.test. The local preview does not change your DNS or publish on the internet.', 'example.test gibi örnek bir alan adı kullanın. Yerel önizleme DNS ayarlarınızı değiştirmez ve internette yayın yapmaz.') :
        t('Each proposed plan includes a custom address such as status.example.com. The setup process verifies domain ownership and HTTPS before customers are directed there.', 'Her paket için status.example.com gibi özel bir adres öngörülüyor. Kullanıcılar yönlendirilmeden önce alan adı sahipliği ve HTTPS erişimi doğrulanır.')],
      ['setup', t('What do I need to integrate?', 'Entegrasyon için ne gerekiyor?'),
        t('Start with a list of services that customers recognize. For each one, decide whether your team will publish manually, check an HTTP endpoint or provide aggregated measurements.', 'Müşterilerin tanıdığı hizmetleri listeleyin. Her hizmet için elle duyuru yayımlama, HTTP kontrolü veya toplu ölçüm gönderme yöntemlerinden birini belirleyin.')],
      ['review', t('What happens after I submit my setup?', 'Kurulumu gönderdikten sonra ne olacak?'),
        local ? t('Follow the review or edit your application in the Management Portal. Notifications go to the private test inbox. This test sends no real email.', 'Başvurunuzu Yönetim Panelinden takip edebilir veya düzenleyebilirsiniz. Bildirimler özel test kutusuna gider. Gerçek e-posta gönderilmez.') :
        t('Our team will check ownership and your service settings. During review you can track and edit your application. We’ll email you when the workspace is ready or a correction is needed. Publishing on your domain requires separate DNS and HTTPS checks.', 'Ekibimiz sahiplik ve hizmet ayarlarınızı kontrol edecek. İnceleme sırasında başvurunuzu takip edip düzeltebileceksiniz. Çalışma alanınız hazır olduğunda veya düzeltme gerektiğinde e-posta göndereceğiz. Kendi alan adınızda yayın için ayrıca DNS ve HTTPS kontrolleri gerekir.')],
      ['migration', t('Can I move an existing status page?', 'Mevcut durum sayfamı taşıyabilir miyim?'),
        t('We can assess your current provider, public history and subscription consent with you. Send approximate volumes first. Subscriber lists and credentials should stay out of the initial request.', 'Mevcut sağlayıcınızı, duyuru geçmişini ve abonelik izinlerini birlikte değerlendirebiliriz. İlk görüşme için yaklaşık sayılar yeterli. Abone listelerini ve giriş bilgilerini göndermeyin.')],
    ]],
    [t('Service status','Hizmet durumu'), [
      ['availability', t('Can customers read updates if my app goes down?', 'Uygulamam çalışmazsa müşteriler duyuruları okuyabilir mi?'),
        t('Yes. The public page runs separately from your app and its sign-in. People can read the last published update without a product account.', 'Evet. Herkese açık durum sayfası, uygulamanızdan ve giriş sisteminizden bağımsız çalışır. Son duyuruyu okumak için ürün hesabı gerekmez.')],
      ['gap', t('What happens when measurements stop?', 'Ölçümler kesilirse ne olur?'),
        t('Automatic monitoring is planned. In the example, missing measurements leave the service “Unknown”. Visitors can still read the latest report.', 'Otomatik izleme planlanıyor. Örnekte ölçüm kesildiğinde hizmet “Bilinmiyor” olarak işaretlenir. Ziyaretçiler son duyuruyu okumaya devam edebilir.')],
      ['bars', t('How do I read the history bars?', 'Geçmiş çubuklarını nasıl okurum?'),
        t('Each bar shows the worst observed state in one UTC day. Select a bar for its date and status. The example shows 90 days on large screens and 30 on small ones.', 'Her çubuk bir UTC gününde gözlenen en olumsuz durumu gösterir. Tarihi ve durumu görmek için çubuğu seçin. Örnekte geniş ekranlarda 90, dar ekranlarda 30 gün gösterilir.')],
      ['recovery', t('Why is a bar still amber after recovery?', 'Hizmet düzelince çubuk neden sarı kalıyor?'),
        t('The service label shows the current state. A day with a slowdown keeps its warning in history even if the service has already recovered.', 'Hizmet etiketi güncel durumu gösterir. Hizmet normale dönse bile o gün yaşanan yavaşlama geçmişte görünür kalır.')],
    ]],
    [t('Notifications','Bildirimler'), [
      ['scope', t('Can subscribers choose which updates they get?', 'Aboneler alacakları bildirimleri seçebilir mi?'),
        t('Subscriber email is planned. Choose services in the demo to preview a message. The demo collects no addresses and sends no email.', 'Abone e-postaları planlanıyor. Örnek mesajı görmek için demoda hizmet seçin. Demo adres toplamaz ve e-posta göndermez.')],
      ['unsubscribe', t('How do people stop emails?', 'E-postalar nasıl durdurulur?'),
        t('We plan to include a link in each email so subscribers can update preferences or unsubscribe without signing in to your product.', 'Abonelerin ürününüzde oturum açmadan tercihlerini güncelleyebilmesi veya abonelikten ayrılabilmesi için her e-postaya bir bağlantı eklemeyi planlıyoruz.')],
      ['sample', t('Does the demo send a message?', 'Demo e-posta gönderir mi?'),
        t('No. All incidents and emails in the demo are fictional. Choose services to see a preview in your browser.', 'Hayır. Demodaki olaylar ve e-postalar örnektir. Hizmetleri seçerek tarayıcınızda bir önizleme görebilirsiniz.')],
    ]],
    [t('Pricing and pilots','Fiyatlar ve pilot kullanım'), [
      ['plan', t('How do I choose a plan?', 'Hangi paketi seçmeliyim?'),
        t('Use the plan finder to check page, team, subscription and email limits. Open the advanced options for domains, services and integrations. Contact us if you need custom capacity.', 'Paket seçimi aracında sayfa, ekip, abonelik ve e-posta sınırlarını kontrol edin. Alan adları, hizmetler ve entegrasyonlar için ek seçenekleri açın. Özel kapasite için bize yazın.')],
      ['trial', t('Is a trial available?', 'Deneme süresi var mı?'),
        local ? t(`Choose Launch, Team or Scale for a ${trialDays}-day trial. The trial starts once your approved workspace is ready. Changing your email or plan does not restart it for the same customer and platform. No automatic payment.`, `Launch, Team ve Scale paketlerinde ${trialDays} gün ücretsiz deneme hakkınız var. Süre, onaylanan çalışma alanınız hazır olduğunda başlar. E-posta veya paket değiştirmek aynı müşteriye aynı platform için yeni bir deneme hakkı vermez. Otomatik ödeme alınmaz.`) :
        t(`Every plan includes one ${trialDays}-day trial per platform starting at approval. No automatic charge.`,`Tüm paketlerde platform başına onayla başlayan tek seferlik ${trialDays} gün deneme vardır. Otomatik ödeme alınmaz.`)],
      ['terms', t('Are the prices final?', 'Fiyatlar kesinleşti mi?'),
        t('These are proposed monthly prices in USD per platform domain before tax. We confirm the plan, scope and any additional costs in writing. This site does not take payments.', 'Platform alan adı başına aylık ön fiyatları vergiler hariç ABD doları olarak gösteriyoruz. Paket, kapsam ve ek maliyetleri yazılı olarak netleştiriyoruz. Bu sitede ödeme alınmaz.')],
      ['volume', t('How is email volume counted?', 'E-posta adedi nasıl hesaplanıyor?'),
        t('Under the proposed limits, one update accepted for delivery to 50 addresses would count as 50 emails. Verified subscriptions would count separately across your pages.', 'Önerilen sınırlara göre 50 adres için gönderimi kabul edilen bir duyuru 50 e-posta sayılacak. Doğrulanmış abonelikler tüm sayfalarınız için ayrıca hesaplanacak.')],
    ]],
  ];
}

function row([key, question, answer]) {
  return `<details id="q-${key}"><summary>${question}${icon('plus')}</summary><p>${answer}</p></details>`;
}

export function faq(t, urls) {
  const items = questions(t, urls.local, urls.release).flatMap(([, entries]) => entries);
  const featured = ['availability','gap','bars','scope','trial','access'];
  return `<section id="faq" class="wrap faq" aria-labelledby="faq-title">
    <div><h2 id="faq-title">${t('Common <br><em>questions.</em>', 'Sık sorulan <br><em>sorular.</em>')}</h2>
    <a class="more" href="${urls.faq}">${t('View all questions', 'Tüm sorular')}</a></div>
    <div>${featured.map(id=>row(items.find(([key])=>key===id))).join('')}</div>
  </section>`;
}

export function faqPage(t, urls, sections = questions(t, urls.local, urls.release)) {
  return `<main id="main">
    ${intro(t('Common <em>questions.</em>', 'Sık sorulan <em>sorular.</em>'),
      urls.shared ? t('Applications are paused. Find answers about setup, publishing and plans.', 'Başvurular duraklatıldı. Kurulum, yayın ve paketlerle ilgili sorularınızı arayın.') : urls.release ? t('Invite-only access · Find answers about setup, publishing and plans.', 'Davetle katılım · Kurulum, yayın ve paketlerle ilgili sorularınızı arayın.') : t('Explore the demo and the proposed plans for monitoring and notifications.', 'Demoyu ve izleme ile bildirimler için önerilen özellikleri inceleyin.'))}
    <div class="wrap inset answers">
      <div class="lookup js">
        <label class="search-box">${icon('search')}<input type="search" aria-label="${t('Search questions and answers','Sorularda ve yanıtlarda ara')}" placeholder="${t('Search questions and answers','Sorularda ve yanıtlarda ara')}"></label>
        <div role="group" class="pills" aria-label="${t('Topics', 'Konular')}">
          ${[t('All','Tümü'),...sections.map(([name])=>name)].map((name,i)=>`<button aria-pressed="${!i}">${name}</button>`).join('')}
        </div>
        <p class="count" role="status"></p>
        <button class="more clear" hidden>${t('Clear search and filters', 'Aramayı ve filtreleri temizle')}</button>
      </div>
      ${sections.map(([name,items])=>`<section class="faq"><h2>${name}</h2><div>${items.map(row).join('')}</div></section>`).join('')}
      <a class="more" href="${urls.pricing}#compare">${t('Compare all plans', 'Tüm paketleri karşılaştırın')}</a>
    </div>
    ${closing(t, urls, false)}
  </main>`;
}
