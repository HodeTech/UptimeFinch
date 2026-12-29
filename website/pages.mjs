import { mascot } from '../src/web/comic.mjs';
import { icon } from './icons.mjs';
import { plans } from './offers.mjs';

export function intro(title, text, extra = '') {
  return `<div class="page-intro">
    <div class="wrap"><div><h1>${title}</h1><p>${text}</p>${extra}</div>${mascot}</div>
  </div>`;
}

function closingText(t, urls) {
  if (urls.applicationPlans?.length === 0)
    return t('Questions about your current service? Contact our team.', 'Mevcut hizmetinizle ilgili sorularınız için ekibimize ulaşın.');
  if (urls.shared)
    return t('Find out how to check a service or get help with your page.', 'Bir hizmetin durumunu nasıl kontrol edeceğinizi ve sayfanız için nereden destek alabileceğinizi öğrenin.');
  return t('Tell us which services your customers rely on. We’ll help you plan a pilot.', 'Müşterilerinizin hangi hizmetlere ihtiyaç duyduğunu anlatın. Pilot çalışmayı birlikte planlayalım.');
}

export function closing(t, urls, showPlans = true) {
  return `<section id="contact" class="contact" aria-labelledby="contact-title">
    <h2 id="contact-title">${urls.shared ? t('Need <em>help?</em>', 'Yardım mı <em>gerekiyor?</em>') : t('Let’s talk <em>status.</em>', '<em>Tanışalım.</em>')}</h2>
    <p>${closingText(t, urls)}</p>
    <div class="address">
      <a class="button" href="${urls.contact}">${urls.shared ? t('Access and support', 'Erişim ve destek') : icon('mail') + t('Get in touch', 'Bize ulaşın')}</a>
      ${showPlans && urls.applicationPlans?.length !== 0 ? `<a class="button outline" href="${urls.pricing}">${t('Compare plans', 'Paketleri karşılaştır')}</a>` : ''}
    </div>
  </section>`;
}

export function why(t, urls, benefits) {
  const reasons = [
    [ 'globe', t('Reach people during a sign-in failure', 'Giriş sorunu yaşayanlara ulaşın'),
      t('A public status page runs separately from your app. A customer locked out of their account can still read your last published update.', 'Durum sayfası uygulamanızdan bağımsız çalışır. Hesabına giriş yapamayan bir müşteri de son duyurunuzu okuyabilir.') ],
    [ 'pulse', t('Separate an outage from a gap in data', 'Ölçüm eksikliği ile kesintiyi ayırın'),
      urls.shared ? t('Automatic monitoring is paused. No live checks are running.', 'Otomatik izleme beklemede. Şu anda canlı kontrol yapılmıyor.') : t('Automatic monitoring keeps unknown time separate from downtime. A missing measurement stays visible in history when checks resume.', 'Otomatik izleme, ölçülemeyen süreleri kesintiden ayrı gösterir. Kontroller yeniden başladığında da eksik dönem geçmişte görünür.') ],
    [ 'feather', t('Give support and engineering the same answer', 'Destek ve mühendislik aynı bilgiyi paylaşsın'),
      t('Your team can review a draft before publishing. Put customer impact, a workaround and the next check-in time together in English and Turkish.', 'Ekibiniz duyuruyu yayımlamadan önce inceleyebilir. Sorunun etkisini, geçici çözümü ve bir sonraki duyurunun saatini Türkçe ve İngilizce paylaşın.') ],
    [ 'history', t('Explore service history', 'Geçmişi ayrıntılarıyla inceleyin'),
      t('Filter the archive by date and service. Review maintenance and incident reports alongside daily service history.', 'Arşivi tarihe ve hizmete göre filtreleyin. Bakım ve olay duyurularını günlük hizmet geçmişiyle birlikte inceleyin.') ],
  ];
  const stories = [
    [ 'SaaS', t('Can I open yesterday’s files?', 'Dünkü dosyaları açabilir miyim?'),
      t('File uploads are delayed', 'Dosya yükleme yavaşladı'),
      t('Yes. You can open and share existing files. Leave the upload window open until new files finish transferring.', 'Evet. Mevcut dosyaları açabilir ve paylaşabilirsiniz. Yeni dosyalar aktarılırken yükleme penceresini açık tutun.') ],
    [ 'API', t('Should I retry my request?', 'İsteği tekrar göndermeli miyim?'),
      t('Report generation is delayed', 'Rapor oluşturma gecikiyor'),
      t('If you received a job ID, your request is queued. Check that job’s status before submitting another request. Other API calls are working.', 'İş kimliği aldıysanız isteğiniz sırada. Tekrar göndermeden önce o işin durumunu kontrol edin. Diğer API çağrıları çalışıyor.') ],
    [ t('Education', 'Eğitim'), t('Can I still study?', 'Ders çalışmaya devam edebilir miyim?'),
      t('Live classrooms are unavailable', 'Canlı derslere erişilemiyor'),
      t('Yes. You can read lessons, watch recordings and submit assignments. Joining a live classroom is temporarily unavailable.', 'Evet. Ders notlarına ve kayıtlara ulaşabilir, ödevlerinizi teslim edebilirsiniz. Canlı sınıfa katılım geçici olarak kullanılamıyor.') ],
  ];
  return `<main id="main">
    ${intro(t('Why <em>UptimeFinch?</em>', 'Neden <em>UptimeFinch?</em>'),
      t('Track each service from the first sign of trouble through recovery. Show customers what they can still do.', 'İlk aksaklıktan iyileşmeye kadar her hizmeti ayrı izleyin. Müşterileriniz hangi işlemlere devam edebileceklerini bilsin.'))}
    ${urls.release ? '' : `<section class="wrap stories inset">
      <div class="story-choices">
        <p class="overline">${t('Sample incidents','Örnek olaylar')}</p>
        <h2>${t('What customers <em>ask.</em>','Müşterinin <em>sorusu.</em>')}</h2>
        <div class="js pills page-tool" role="group" aria-label="${t('Example by industry','Sektöre göre örnek')}">
          ${stories.map(([name], i) => `<button type="button" aria-pressed="${!i}">${name}</button>`).join('')}
        </div>
      </div>
      <div class="story-list" aria-live="polite">
        ${stories.map(([name, question, headline, answer]) => `<article aria-label="${name}">
          <h3>“${question}”</h3>
          <div><strong>${headline}</strong><p>${answer}</p>
            <small>${t('Next update by 10:40 UTC', 'Sonraki duyuru en geç 10:40 UTC’de')}</small>
          </div></article>`).join('')}
      </div>
    </section>`}
    <section class="wrap reasons">
      <div><h2>${t('A page people can <em>rely on.</em>', 'Güven veren bir <em>durum sayfası.</em>')}</h2>
        <a class="button" href="${urls.home}${urls.release ? '#publishing' : '#demo'}">${urls.release ? t('How it works','Nasıl çalışır?') : icon('play') + t('Explore demo','Demoyu dene')}</a>
      </div>
      <div>${(benefits ?? reasons).map(([symbol, title, body]) => `<article>${icon(symbol)}<h3>${title}</h3><p>${body}</p></article>`).join('')}</div>
    </section>
    <section class="wrap monitoring-methods" aria-labelledby="methods">
      <div><p class="overline">${t('Automatic monitoring','Otomatik izleme')}</p>
      <h2 id="methods">${t('Choose what to <em>measure.</em>', 'Neyi <em>izlemeli?</em>')}</h2>
      <p>${t('Choose one method for each service. You can change it later.', 'Her hizmet için bir yöntem seçin. Seçiminizi daha sonra değiştirebilirsiniz.')}</p></div>
      <div class="steps">${[
        [t('Can customers reach the service?', 'Hizmete erişilebiliyor mu?'),t('Choose an HTTP or HTTPS check. Two regions test the expected response every minute. HTTPS also verifies the TLS certificate.','HTTP veya HTTPS kontrolünü seçin. İki bölge her dakika beklenen yanıtı denetler. HTTPS ile sertifika da doğrulanır.')],
        [t('Are real requests succeeding?', 'Gerçek istekler başarılı mı?'),t('Connect a traffic series. Your product sends success and error totals for each minute, without individual customer records.', 'Bir trafik serisi bağlayın. Ürününüz her dakika başarı ve hata sayılarını toplu olarak gönderir. Müşteri kayıtları gerekmez.')],
        [t('Does the team confirm every update?', 'Durumu ekibiniz mi belirliyor?'),t('Start with manual updates. Add a connection later when the endpoint or exporter is ready.', 'Elle güncellemeyle başlayın. Hizmet adresi veya veri aktarımı hazır olduğunda bağlantı ekleyin.')],
      ].map(([q,a],i)=>`<details ${i?'':'open'}><summary>${q}${icon('plus')}</summary><p>${a}</p></details>`).join('')}
      <a class="more" href="${urls.faq}#q-monitoring">${t('Setup and approval','Kurulum ve onay')}</a></div>
    </section>
    ${closing(t, urls)}
  </main>`;
}

function select(id, label, options,selected) {
  return `<label>${label}<span class="select">
    <select id="${id}" name="${id}">${options.map(([key, text]) => `<option value="${key}"${key===selected?" selected":""}>${text}</option>`).join('')}</select>${icon('chevron')}
  </span></label>`;
}

export function contactPage(t, urls) {
  const paused = urls.applicationPlans?.length === 0;
  const subjects = [
    ...paused ? [] : [['pilot', t('Pilot access', 'Pilot kullanım')]],
    ['plans', t('Pricing and plans', 'Paketler ve fiyatlar')],
    ['migration', t('Migration', 'Başka bir sağlayıcıdan geçiş')],
    ['integration', t('Technical integration', 'Teknik entegrasyon')],
    ['general', t('General question','Genel soru')],
  ];
  const choices = [
    ['', t('Help me decide', 'Birlikte seçelim')],
    ...plans.filter(({id}) => !urls.applicationPlans || urls.applicationPlans.includes(id)).map(({id, name}) => [id, name]),
    ...paused ? [] : [['custom', t('Custom capacity', 'Özel kapasite')]],
  ];
  return `<main id="main">
    ${intro(t('Get in <em>touch.</em>', 'Bize <em>ulaşın.</em>'),
      paused ? t('New applications are paused. Contact us about your existing service.', 'Yeni başvurular duraklatıldı. Mevcut hizmetiniz için bize ulaşabilirsiniz.') : t('Planning a pilot or moving an existing status page? Write to the UptimeFinch team at HodeTech.', 'Pilot kullanım, entegrasyon veya mevcut durum sayfanızı taşıma hakkında HodeTech ekibine yazın.'))}
    <div class="wrap correspondence inset">
      <section class="mailbox">
        <h2>${t('Contact the team', 'Doğrudan iletişim')}</h2>
        <p>${t('Choose a topic so your request reaches the right team. For monitoring, choose Technical integration.', 'Talebinizin doğru ekibe ulaşması için konuyu seçin. İzleme için Teknik entegrasyon’u seçebilirsiniz.')}</p>
        <h3>${t('What helps us reply?', 'Neleri paylaşabilirsiniz?')}</h3>
        <p>${t('Share the number of pages, services and HTTP/HTTPS checks you need. Mention any traffic integration. Keep addresses for private checks, keys and logs out of this form.', 'Kaç sayfa, hizmet ve HTTP/HTTPS kontrolü gerektiğini belirtin. Gerçek trafik izlemek istiyorsanız ekleyin. Özel kontrol adreslerini, anahtarları ve günlükleri paylaşmayın.')}</p>
        <a class="more" href="${urls.faq}#q-connection">${t('Troubleshoot monitoring', 'İzleme bağlantısını kontrol edin')}</a>
      </section>
      <form ${urls.release?`method="post" action="/contact?lang=${t('en','tr')}"`:''} class="letter" id="compose" aria-labelledby="letter-title">
        <h2 id="letter-title">${t('Send a message', 'Mesaj gönder')}</h2>
        ${urls.release?'':`<p>${t('Preview only. This form cannot send messages.', 'Önizleme. Bu formdan mesaj gönderilemez.')}</p>`}
        <fieldset ${urls.release?'':'disabled'}>
        <label>${t('Your email address' ,'E-posta adresiniz')}<input name="email" type="email" autocomplete="email" maxlength="254" pattern=".+@.+[.].+" required></label>
        <label hidden>Website<input name="website" tabindex="-1" autocomplete="off"></label>
        <div class="split">
          ${select('subject', t('Topic','Konu'), subjects,urls.selected?'plans':urls.defaultTopic)}
          ${paused ? '<input type="hidden" id="plan" name="plan" value="">' : select('plan', t('Plan', 'Paket'), choices,urls.selected)}
        </div>
        <label for="message">${t('Your message', 'Mesajınız')}</label>
        <textarea required rows="5" id="message" name="message" minlength="10" maxlength="3000" aria-describedby="advice" placeholder="${t('What would you like to discuss?', 'Neyi görüşmek istersiniz?')}"></textarea>
        <p id="advice">${t('Keep passwords, subscriber lists and personal customer data out of your message.', 'Parolaları, abone listelerini ve müşteri bilgilerini mesaja eklemeyin.')}</p>
        <div class="letter-actions"><button type="submit" class="button">${t('Send message','Gönder')}${icon('mail')}</button></div>
        </fieldset><p>${t('Text only. We keep your message for 90 days after closure to follow up on your request.', 'Yalnızca metin gönderebilirsiniz. Takip için mesajınız talep kapandıktan sonra 90 gün saklanır.')}</p>
      </form>
      <section class="mailbox" id="privacy"><h2>${paused ? t('Terms and privacy', 'Koşullar ve gizlilik') : t('Pilot terms and privacy','Pilot koşulları ve gizlilik')}</h2><p>${t('Use your own verified work account and only authorized domains. On public pages, anyone can see published service names and updates. HodeTech processes account and contact details for access, support and service operation. Request access, correction or deletion using this form. Your agreement governs service and data handling.','Doğrulanmış iş hesabınızı ve yalnızca yetkili olduğunuz alan adlarını kullanın. Açık sayfalarda yayımlanan hizmet adlarını ve duyuruları herkes görebilir. HodeTech hesap ve iletişim bilgilerini erişim, destek ve hizmet işletimi için işler. Erişim, düzeltme veya silme talebiniz için bu formu kullanın. Hizmet ve veri işleme koşullarını sözleşmeniz belirler.')}</p>
      <p>${t('If you save display preferences, the management portal stores your language choice and, where available, time zone in a cookie for 180 days. Anyone using this browser shares these preferences. Clear them under Settings → Display → Reset.',
        'Görünüm tercihlerinizi kaydederseniz yönetim paneli dil seçimini ve varsa saat dilimini 180 gün boyunca bir çerezde saklar. Bu tarayıcıyı kullanan herkes aynı tercihleri kullanır. Ayarlar → Görünüm → Sıfırla ile çerezi kaldırabilirsiniz.')}</p></section>
    </div>
  </main>`;
}
