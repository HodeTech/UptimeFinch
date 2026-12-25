import { monitoringLimits } from './monitoring.mjs';
import { icon } from './icons.mjs';
import { trialDays } from './offers.mjs';

// Public, read-only walkthrough. Account details belong exclusively on management.
export function setupPreview(t, urls, plan) {
  const { id, name, seats, pages, components } = plan;
  const steps = [
    [t('Verify your account', 'Hesabınızı doğrulayın'),
      t('Confirm your email, then scan a QR code with Google Authenticator or enter the setup key by hand. Enter a six-digit code to finish.', 'E-postanızı doğrulayın. Google Authenticator ile QR kodunu okutun veya kurulum anahtarını elle girin. Altı haneli kodla işlemi tamamlayın.')],
    [t('Describe your services', 'Hizmetlerinizi tanımlayın'),
      t('Name your page and choose the languages visitors can read. Add a separate service for each feature, such as Sign in and Search. Choose manual updates, an HTTP/HTTPS address and expected reply, or a traffic series and region. Already have an UptimeFinch JSON file? Import it and review the same preview.', 'Sayfanıza ad verip ziyaretçi dillerini seçin. Oturum açma ve Arama gibi işlevleri ayrı hizmetler olarak ekleyin. Elle güncelleme seçin ya da HTTP/HTTPS adresi ve beklenen yanıtı veya trafik serisi ve bölgesini girin. Hazır bir UptimeFinch JSON dosyanız varsa içe aktararak aynı önizlemeye ulaşabilirsiniz.')],
    [t('Send for review', 'İncelemeye gönderin'),
      t('Review the service names in each selected language. Save the draft, then submit it for review. Our team will review ownership and your configuration. You can track and correct your application while you wait. Review time costs no trial days.', 'Hizmet adlarını seçtiğiniz her dilde kontrol edin. Taslağı kaydedip incelemeye gönderin. Ekibimiz sahipliği ve ayarlarınızı incelerken başvurunuzu takip edebilir ve düzeltebilirsiniz. İnceleme süresi denemenizden düşmez.')],
    [t('Open your workspace', 'Çalışma alanınıza geçin'),
      urls.signup ? t('Follow the review in the customer portal. When your workspace is ready, invite test teammates and rehearse an incident. This preview stays private.', 'İncelemeyi müşteri panelinden takip edin. Çalışma alanınız hazır olduğunda test ekibinizi davet edin ve örnek bir olay duyurusu hazırlayın. Önizleme gizli kalır.') :
      t('Follow approval in the portal. Invite teammates, rehearse an incident and follow the DNS and HTTPS checks to publish on your domain.', 'Onay sürecini panelden izleyin. Ekibinizi davet edin, örnek bir olay duyurusu hazırlayın ve kendi alan adınızda yayın için DNS ve HTTPS kontrollerini izleyin.')],
  ];
  return `<main id="main" class="wrap setup-preview">
    <div>
      <p class="overline">${t('Setup preview', 'Kurulum önizlemesi')}</p>
      <h1>${t(`Getting started <br>with <em>${name}.</em>`, `<em>${name}</em> ile <br>ilk adımlar.`)}</h1>
      <p>${urls.signup ? t('Continue to the private test with a fictional account. No real messages or payments.', 'Özel teste örnek bir hesapla devam edin. Gerçek gönderim veya ödeme yapılmaz.') : t('Registration is closed during private testing. Explore the steps below or contact us about a pilot.', 'Kapalı test sırasında kayıt alınmıyor. Kurulum adımlarını inceleyebilir veya pilot kullanım için bize yazabilirsiniz.')}</p>
      <ol>${steps.map(([title, detail], index) => `<li><details name="setup" ${index ? '' : 'open'}>
        <summary><span aria-hidden="true">0${index + 1}</span>${title}${icon('plus')}</summary>
        <p>${detail}</p></details></li>`).join('')}</ol>
    </div>
    <aside aria-label="${t('Selected plan','Seçilen paket')}">
      <h2>${name}</h2>
      <p>${t(`${pages} status page${pages === 1 ? '' : 's'} · ${components} services per page · ${seats} seats`,
        `${pages} durum sayfası · Sayfa başına ${components} hizmet · ${seats} ekip üyesi`)}</p>
      <p>${monitoringLimits(t, plan)}</p>
      <a class="more" href="${urls.faq}#q-monitoring">${t('Connection test and approval','Bağlantı testi ve onayı')}</a>
      <strong>${t(`${trialDays} days free`, `${trialDays} gün ücretsiz deneme`)}</strong>
      <p>${urls.signup ? t('Once per customer and platform, starting when the approved workspace is ready. No automatic charge.', 'Her müşteri aynı platform için bir kez deneyebilir. Süre, onaylanan çalışma alanı hazır olduğunda başlar. Otomatik ödeme alınmaz.') : t('One pilot trial per platform, starting at approval. No automatic charge.', 'Pilot denemesi her platform için bir kez, onay anında başlar. Otomatik ödeme alınmaz.')}</p>
      <a class="button" href="${urls.signup ? urls.signup(id) : urls.contact + '?plan=' + id}">${urls.signup ? t('Apply for a trial','Denemeye başvur') : icon('mail') + t('Ask about a pilot', 'Pilot kullanım için yazın')}</a>
      <a class="more" href="${urls.pricing}#${id}">${t('Compare plans', 'Paketleri karşılaştır')}</a>
    </aside>
  </main>`;
}
