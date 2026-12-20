import { icon } from './icons.mjs';
import { plans } from './offers.mjs';

const address = 'info@hodetech.io';

export function intro(title, text, extra = '') {
  return `<div class="page-intro">
    <div class="wrap"><h1>${title}</h1><p>${text}</p>${extra}</div>
  </div>`;
}

export function closing(t, urls, showPlans = true) {
  return `<section id="contact" class="contact" aria-labelledby="contact-title">
    <h2 id="contact-title">${t('Let’s talk <em>status.</em>', '<em>Tanışalım.</em>')}</h2>
    <p>${t('Tell us which services your customers rely on. We’ll help you plan a pilot.', 'Müşterilerinizin hangi hizmetlere ihtiyaç duyduğunu anlatın. Pilot çalışmayı birlikte planlayalım.')}</p>
    <div class="address">
      <a class="button" href="${urls.contact}">${icon('mail')}${t('Get in touch', 'Bize ulaşın')}</a>
      ${showPlans ? `<a class="button outline" href="${urls.pricing}">${t('Compare plans', 'Paketleri karşılaştır')}</a>` : ''}
    </div>
  </section>`;
}

export function why(t, urls) {
  const reasons = [
    [ 'globe', t('Reach people during a sign-in failure', 'Giriş sorunu yaşayanlara ulaşın'),
      t('A public status page runs separately from your app. A customer locked out of their account can still read your last published update.', 'Durum sayfası uygulamanızdan bağımsız çalışır. Hesabına giriş yapamayan bir müşteri de son duyurunuzu okuyabilir.') ],
    [ 'pulse', t('Separate an outage from a gap in data', 'Ölçüm eksikliği ile kesintiyi ayırın'),
      t('If measurements stop, the page shows “Unknown” and the last verified time. The history keeps a record of the gap, even after checks resume.', 'Ölçüm kesildiğinde sayfa “Bilinmiyor” durumunu ve son doğrulama saatini gösterir. Ölçümler yeniden başladığında da eksik dönem geçmişte görünür.') ],
    [ 'feather', t('Give support and engineering the same answer', 'Destek ve mühendislik aynı bilgiyi paylaşsın'),
      t('Your team can review a draft before publishing. Put customer impact, a workaround and the next check-in time together in English and Turkish.', 'Ekibiniz duyuruyu yayımlamadan önce inceleyebilir. Sorunun etkisini, geçici çözümü ve bir sonraki duyurunun saatini Türkçe ve İngilizce paylaşın.') ],
    [ 'bell', t('Keep updates relevant', 'Yalnızca ilgili kişilere haber verin'),
      t('A developer watching the API can opt in to API updates without getting every notice about the web app. Subscribers choose a language and can leave at any time.', 'API’yi izleyen bir geliştirici sadece API bildirimlerini alabilir. Aboneler dili kendileri seçer ve istedikleri zaman abonelikten çıkabilir.') ],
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
      t('When something breaks, customers want to know what they can still do. Give them a clear answer, even if your app is down.', 'Bir aksaklıkta müşterileriniz hangi işlemlere devam edebileceklerini bilmek ister. Uygulamanız kapalıyken bile onlara net bir yanıt verin.'))}
    <section class="wrap stories inset">
      <div class="story-choices">
        <p class="overline">${t('Sample incidents','Örnek olaylar')}</p>
        <h2>${t('What customers <em>ask.</em>','Müşterinin <em>sorusu.</em>')}</h2>
        <div class="js pills" role="group" aria-label="${t('Example by industry','Sektöre göre örnek')}">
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
    </section>
    <section class="wrap reasons">
      <div><h2>${t('A page people can <em>rely on.</em>', 'Güven veren bir <em>durum sayfası.</em>')}</h2>
        <a class="button" href="${urls.home}#demo">${icon('play')}${t('Explore demo','Demoyu dene')}</a>
      </div>
      <div>${reasons.map(([symbol, title, body]) => `<article>${icon(symbol)}<h3>${title}</h3><p>${body}</p></article>`).join('')}</div>
    </section>
    ${closing(t, urls)}
  </main>`;
}

function select(id, label, options) {
  return `<label>${label}<span class="select">
    <select id="${id}">${options.map(([key, text]) => `<option value="${key}">${text}</option>`).join('')}</select>${icon('chevron')}
  </span></label>`;
}

export function contactPage(t, urls) {
  const subjects = [
    ['pilot', t('Pilot access', 'Pilot kullanım')],
    ['plans', t('Pricing and plans', 'Paketler ve fiyatlar')],
    ['migration', t('Migration', 'Başka bir sağlayıcıdan geçiş')],
    ['integration', t('Technical integration', 'Teknik entegrasyon')],
    ['general', t('General question','Genel soru')],
  ];
  const choices = [
    ['', t('Help me decide', 'Birlikte seçelim')],
    ...plans.map(({id, name}) => [id, name]),
    ['custom', t('Custom capacity', 'Özel kapasite')],
  ];
  return `<main id="main">
    ${intro(t('Get in <em>touch.</em>', 'Bize <em>ulaşın.</em>'),
      t('Planning a pilot or moving an existing status page? Write to the UptimeFinch team at HodeTech.', 'Pilot kullanım, entegrasyon veya mevcut durum sayfanızı taşıma hakkında HodeTech ekibine yazın.'))}
    <div class="wrap correspondence inset">
      <section class="mailbox">
        <h2>${t('Contact the team', 'Doğrudan iletişim')}</h2>
        <div class="recipient">
          <a href="mailto:${address}?subject=UptimeFinch">${address}</a>
          <button type="button" class="js" aria-label="${t('Copy email address','E-posta adresini kopyala')}" data-copy="${address}">${icon('copy')}</button>
        </div>
        <div class="feedback" role="status"></div>
        <h3>${t('What helps us reply?', 'Neleri paylaşabilirsiniz?')}</h3>
        <p>${t('A rough count of status pages, services and subscribers is enough to start. For migrations, mention your current provider.', 'Başlangıç için yaklaşık sayfa, hizmet ve abone sayıları yeterli. Geçiş planlıyorsanız mevcut sağlayıcınızı da belirtebilirsiniz.')}</p>
        <a class="more" href="${urls.faq}">${t('Browse common questions', 'Sık sorulan sorulara göz atın')}</a>
      </section>
      <form class="letter js" id="compose" aria-labelledby="letter-title">
        <h2 id="letter-title">${t('Prepare an email', 'E-posta hazırlayın')}</h2>
        <span class="contact-target">${t('To','Alıcı')} · ${address}</span>
        <div class="split">
          ${select('subject', t('Topic','Konu'), subjects)}
          ${select('plan', t('Plan', 'Paket'), choices)}
        </div>
        <label for="message">${t('Your message', 'Mesajınız')}</label>
        <textarea required rows="5" id="message" maxlength="650" aria-describedby="advice" placeholder="${t('What would you like to discuss?', 'Neyi görüşmek istersiniz?')}"></textarea>
        <p id="advice">${t('Keep passwords, subscriber lists and personal customer data out of your message.', 'Parolaları, abone listelerini ve müşteri bilgilerini mesaja eklemeyin.')}</p>
        <div class="letter-actions">
          <button class="button" type="submit">${icon('mail')}${t('Open email app', 'E-posta uygulamasını aç')}</button>
          <button type="button" class="plain" id="copy-message">${icon('copy')}${t('Copy message', 'Mesajı kopyala')}</button>
        </div>
        <p>${t('The draft stays in this browser until you open it in your email app. Review and send it there.', 'Taslağı e-posta uygulamanızda açana kadar içerik tarayıcınızda kalır. Mesajı uygulamanızda kontrol edip gönderin.')}</p>
        <p role="status" id="mail-result"></p>
        <textarea id="manual" readonly hidden rows="6" aria-label="${t('Email to copy', 'Kopyalanacak e-posta')}"></textarea>
      </form>
    </div>
  </main>`;
}
